export type VerificationSource = 'none' | 'subscription' | 'application' | 'admin' | 'official';
export type VerificationTargetType = 'profile' | 'business';
export type VerificationTriggerReason =
  | 'applicant_request'
  | 'handle_change_rereview'
  | 'display_name_rereview';

export const QUALIFYING_BLUE_STAR_TIERS = new Set<string>([
  'user_premium',
  'creator_plus',
  'creator_pro',
  'seller_pro',
  'business_plus',
  'enterprise',
]);

const BUSINESS_BLUE_STAR_TIERS = new Set<string>([
  'seller_pro',
  'business_plus',
  'enterprise',
]);

const CREATOR_BLUE_STAR_TIERS = new Set<string>([
  'creator_plus',
  'creator_pro',
]);

const NON_DOWNGRADABLE_SOURCES = new Set<string>(['application', 'admin', 'official']);
const INELIGIBLE_PROFILE_STATUSES = new Set<string>([
  'suspended',
  'banned',
  'deactivated',
  'deleted',
  'pending_deletion',
]);
const INELIGIBLE_ACCOUNT_STATUSES = new Set<string>([
  'suspended',
  'banned',
  'disabled',
  'deactivated',
]);

export function isQualifyingBlueStarTier(tierId?: string | null): boolean {
  return Boolean(tierId && QUALIFYING_BLUE_STAR_TIERS.has(tierId));
}

function hasFrom(supabase: any): boolean {
  return Boolean(supabase && typeof supabase.from === 'function');
}

async function safeSelectMaybeSingle(
  supabase: any,
  table: string,
  columns: string,
  eqCol: string,
  eqVal: string
): Promise<{ data: any | null; supported: boolean }> {
  if (!hasFrom(supabase) || !eqVal) return { data: null, supported: false };
  try {
    const ref = supabase.from(table);
    if (!ref || typeof ref.select !== 'function') return { data: null, supported: false };
    const sel = ref.select(columns);
    if (!sel || typeof sel.eq !== 'function') return { data: null, supported: false };
    const eqChain = sel.eq(eqCol, eqVal);
    if (!eqChain || typeof eqChain.maybeSingle !== 'function') {
      return { data: null, supported: false };
    }
    const res = await eqChain.maybeSingle();
    if (res?.error) return { data: null, supported: false };
    return { data: res?.data ?? null, supported: true };
  } catch {
    return { data: null, supported: false };
  }
}

async function safeSelectByTwoEq(
  supabase: any,
  table: string,
  columns: string,
  col1: string,
  val1: string,
  col2: string,
  val2: string
): Promise<{ rows: any[]; supported: boolean }> {
  if (!hasFrom(supabase) || !val1) return { rows: [], supported: false };
  try {
    const ref = supabase.from(table);
    if (!ref || typeof ref.select !== 'function') return { rows: [], supported: false };
    const sel = ref.select(columns);
    if (!sel || typeof sel.eq !== 'function') return { rows: [], supported: false };
    const eq1 = sel.eq(col1, val1);
    if (!eq1 || typeof eq1.eq !== 'function') return { rows: [], supported: false };
    const res = await eq1.eq(col2, val2);
    if (res?.error) return { rows: [], supported: false };
    const rows = Array.isArray(res?.data) ? res.data : res?.data ? [res.data] : [];
    return { rows, supported: true };
  } catch {
    return { rows: [], supported: false };
  }
}

async function safeUpdateEq(
  supabase: any,
  table: string,
  payload: Record<string, unknown>,
  eqCol: string,
  eqVal: string
): Promise<{ ok: boolean; error?: string }> {
  if (!hasFrom(supabase) || !eqVal) return { ok: false };
  try {
    const ref = supabase.from(table);
    if (!ref || typeof ref.update !== 'function') return { ok: false };
    const upd = ref.update(payload);
    if (!upd || typeof upd.eq !== 'function') return { ok: false };
    const res = await upd.eq(eqCol, eqVal);
    if (res?.error) {
      return { ok: false, error: res.error.message || 'Update failed' };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message };
  }
}

const REREVIEW_TRIGGER_REASONS = new Set<string>([
  'handle_change_rereview',
  'display_name_rereview',
]);

async function hasPendingIdentityRereview(
  supabase: any,
  targetId: string
): Promise<{ blocked: boolean; error?: string }> {
  if (!hasFrom(supabase) || !targetId) return { blocked: false };
  try {
    const ref = supabase.from('verification_requests');
    if (!ref || typeof ref.select !== 'function') return { blocked: false };
    const sel = ref.select('id, status, trigger_reason');
    if (!sel || typeof sel.eq !== 'function') return { blocked: false };
    const eq1 = sel.eq('target_type', 'profile');
    if (!eq1 || typeof eq1.eq !== 'function') return { blocked: false };
    const eq2 = eq1.eq('target_id', targetId);
    const res = typeof eq2?.eq === 'function' ? await eq2.eq('status', 'pending') : await eq2;
    if (res?.error) {
      return { blocked: true, error: res.error.message || 'Unable to verify pending re-review status' };
    }
    const rows = Array.isArray(res?.data) ? res.data : res?.data ? [res.data] : [];
    const blocked = rows.some(
      (row: any) =>
        row?.status === 'pending' &&
        REREVIEW_TRIGGER_REASONS.has(String(row?.trigger_reason || ''))
    );
    return { blocked };
  } catch (err: any) {
    return { blocked: true, error: err?.message || 'Unable to verify pending re-review status' };
  }
}

export async function isAccountStandingGood(supabase: any, userId: string): Promise<boolean> {
  if (!hasFrom(supabase) || !userId) return false;
  try {
    const ref = supabase.from('accounts');
    if (!ref || typeof ref.select !== 'function') return false;
    const sel = ref.select('status');
    if (!sel) return false;

    let res: any = null;
    if (typeof sel.or === 'function') {
      const orChain = sel.or(`profile_id.eq.${userId},id.eq.${userId}`);
      if (!orChain || typeof orChain.maybeSingle !== 'function') return false;
      res = await orChain.maybeSingle();
    } else if (typeof sel.eq === 'function') {
      const eqChain = sel.eq('profile_id', userId);
      if (!eqChain || typeof eqChain.maybeSingle !== 'function') return false;
      res = await eqChain.maybeSingle();
    } else {
      return false;
    }

    if (!res || res.error) return false;
    if (!res.data) return true;
    const accountStatus = String(res.data.status || 'active').toLowerCase();
    return !INELIGIBLE_ACCOUNT_STATUSES.has(accountStatus);
  } catch {
    return false;
  }
}

async function syncCreatorAccountVerified(
  supabase: any,
  profileId: string,
  isVerified: boolean,
  nowIso: string
): Promise<void> {
  await safeUpdateEq(
    supabase,
    'creator_accounts',
    { is_verified: isVerified, updated_at: nowIso },
    'profile_id',
    profileId
  );
}

export interface GrantVerificationParams {
  targetType: VerificationTargetType;
  targetId: string;
  source: Exclude<VerificationSource, 'none'>;
  verifiedBy?: string | null;
  category?: string | null;
}

export interface GrantVerificationResult {
  granted: boolean;
  preservedExisting?: boolean;
  rereviewBlocked?: boolean;
  reason?: string;
}

export async function grantVerification(
  supabase: any,
  params: GrantVerificationParams
): Promise<GrantVerificationResult> {
  if (!hasFrom(supabase) || !params.targetId) {
    return { granted: false, reason: 'Unavailable' };
  }

  const nowIso = new Date().toISOString();

  if (params.targetType === 'profile') {
    const { data: profile, supported } = await safeSelectMaybeSingle(
      supabase,
      'profiles',
      'id, status, is_verified, is_official, verification_source, verification_category',
      'id',
      params.targetId
    );
    if (!supported || !profile) {
      return { granted: false, reason: 'Profile not found' };
    }

    const status = String(profile.status || 'active').toLowerCase();
    if (INELIGIBLE_PROFILE_STATUSES.has(status)) {
      return { granted: false, reason: 'Profile is suspended, banned, or deactivated' };
    }

    if (
      (params.source === 'subscription' || params.source === 'application') &&
      !(await isAccountStandingGood(supabase, params.targetId))
    ) {
      return { granted: false, reason: 'Account is suspended, banned, or disabled' };
    }

    if (
      params.source === 'subscription' &&
      (profile.is_official === true ||
        (profile.is_verified === true &&
          NON_DOWNGRADABLE_SOURCES.has(String(profile.verification_source || ''))))
    ) {
      return {
        granted: false,
        preservedExisting: true,
        reason: 'Existing merit or official verification preserved',
      };
    }

    if (params.source === 'subscription') {
      const rereview = await hasPendingIdentityRereview(supabase, params.targetId);
      if (rereview.blocked) {
        return {
          granted: false,
          rereviewBlocked: true,
          reason:
            rereview.error ||
            'Pending identity change re-review must be resolved by an administrator',
        };
      }
    }

    const updatePayload: Record<string, unknown> = {
      is_verified: true,
      verification_source: params.source,
      verified_at: nowIso,
      verified_by: params.verifiedBy ?? null,
      updated_at: nowIso,
    };

    if (params.category !== undefined && params.category !== null) {
      // For subscription grants, only populate category if none is already set
      if (params.source !== 'subscription' || !profile.verification_category) {
        updatePayload.verification_category = params.category;
      }
    }

    const upd = await safeUpdateEq(supabase, 'profiles', updatePayload, 'id', params.targetId);
    if (!upd.ok) {
      return { granted: false, reason: upd.error || 'Failed to update profile verification' };
    }

    await syncCreatorAccountVerified(supabase, params.targetId, true, nowIso);
    return { granted: true };
  }

  const { data: business, supported } = await safeSelectMaybeSingle(
    supabase,
    'businesses',
    'id, owner_id, is_verified, verification_source, deleted_at',
    'id',
    params.targetId
  );
  if (!supported || !business || business.deleted_at) {
    return { granted: false, reason: 'Business not found or deleted' };
  }

  if (params.source === 'subscription') {
    if (
      business.is_verified === true &&
      NON_DOWNGRADABLE_SOURCES.has(String(business.verification_source || ''))
    ) {
      return {
        granted: false,
        preservedExisting: true,
        reason: 'Existing merit or admin verification preserved',
      };
    }
  }

  if (
    (params.source === 'subscription' || params.source === 'application') &&
    business.owner_id
  ) {
    const { data: ownerProfile } = await safeSelectMaybeSingle(
      supabase,
      'profiles',
      'id, status',
      'id',
      business.owner_id
    );
    if (
      (ownerProfile &&
        INELIGIBLE_PROFILE_STATUSES.has(String(ownerProfile.status || 'active').toLowerCase())) ||
      !(await isAccountStandingGood(supabase, business.owner_id))
    ) {
      return { granted: false, reason: 'Business owner is not in good standing' };
    }
  }

  const upd = await safeUpdateEq(
    supabase,
    'businesses',
    {
      is_verified: true,
      verification_source: params.source,
      verified_at: nowIso,
      verified_by: params.verifiedBy ?? null,
    },
    'id',
    params.targetId
  );
  if (!upd.ok) {
    return { granted: false, reason: upd.error || 'Failed to update business verification' };
  }

  return { granted: true };
}

export interface RevokeVerificationParams {
  targetType: VerificationTargetType;
  targetId: string;
  expectedSource?: VerificationSource;
  preserveOfficial?: boolean;
}

export interface RevokeVerificationResult {
  revoked: boolean;
  reason?: string;
}

export async function revokeVerification(
  supabase: any,
  params: RevokeVerificationParams
): Promise<RevokeVerificationResult> {
  if (!hasFrom(supabase) || !params.targetId) {
    return { revoked: false, reason: 'Unavailable' };
  }

  const nowIso = new Date().toISOString();

  if (params.targetType === 'profile') {
    const { data: profile, supported } = await safeSelectMaybeSingle(
      supabase,
      'profiles',
      'id, is_verified, is_official, verification_source',
      'id',
      params.targetId
    );
    if (!supported || !profile) {
      return { revoked: false, reason: 'Profile not found' };
    }

    if (
      params.preserveOfficial !== false &&
      (profile.is_official === true || profile.verification_source === 'official')
    ) {
      return { revoked: false, reason: 'Official account cannot be revoked' };
    }

    if (params.expectedSource && profile.verification_source !== params.expectedSource) {
      return { revoked: false, reason: 'Verification source preserved' };
    }

    const upd = await safeUpdateEq(
      supabase,
      'profiles',
      {
        is_verified: false,
        verification_source: 'none',
        verified_at: null,
        verified_by: null,
        updated_at: nowIso,
      },
      'id',
      params.targetId
    );
    if (!upd.ok) {
      return { revoked: false, reason: upd.error || 'Failed to revoke profile verification' };
    }

    await syncCreatorAccountVerified(supabase, params.targetId, false, nowIso);
    return { revoked: true };
  }

  const { data: business, supported } = await safeSelectMaybeSingle(
    supabase,
    'businesses',
    'id, is_verified, verification_source',
    'id',
    params.targetId
  );
  if (!supported || !business) {
    return { revoked: false, reason: 'Business not found' };
  }

  if (params.expectedSource && business.verification_source !== params.expectedSource) {
    return { revoked: false, reason: 'Verification source preserved' };
  }

  const upd = await safeUpdateEq(
    supabase,
    'businesses',
    {
      is_verified: false,
      verification_source: 'none',
      verified_at: null,
      verified_by: null,
    },
    'id',
    params.targetId
  );
  if (!upd.ok) {
    return { revoked: false, reason: upd.error || 'Failed to revoke business verification' };
  }

  return { revoked: true };
}

export async function revokeSubscriptionBlueStarIfUnqualified(
  supabase: any,
  params: { userId: string; businessId?: string | null }
): Promise<{ profileRevoked: boolean; businessRevoked: boolean }> {
  let profileRevoked = false;
  let businessRevoked = false;

  if (!hasFrom(supabase) || !params.userId) {
    return { profileRevoked, businessRevoked };
  }

  const { data: profile, supported: profSupported } = await safeSelectMaybeSingle(
    supabase,
    'profiles',
    'id, is_verified, is_official, verification_source',
    'id',
    params.userId
  );

  if (
    profSupported &&
    profile &&
    profile.is_verified === true &&
    profile.is_official !== true &&
    profile.verification_source === 'subscription'
  ) {
    const { rows: activeSubs, supported: subsSupported } = await safeSelectByTwoEq(
      supabase,
      'commercial_subscriptions',
      'tier_id, status',
      'subscriber_id',
      params.userId,
      'status',
      'active'
    );

    const hasQualifyingSub = activeSubs.some((row) => isQualifyingBlueStarTier(row?.tier_id));
    if (subsSupported && !hasQualifyingSub) {
      const res = await revokeVerification(supabase, {
        targetType: 'profile',
        targetId: params.userId,
        expectedSource: 'subscription',
      });
      profileRevoked = res.revoked;
    }
  }

  if (params.businessId) {
    const { data: business, supported: bizSupported } = await safeSelectMaybeSingle(
      supabase,
      'businesses',
      'id, is_verified, verification_source',
      'id',
      params.businessId
    );

    if (
      bizSupported &&
      business &&
      business.is_verified === true &&
      business.verification_source === 'subscription'
    ) {
      const [bizSubsRes, commBizSubsRes] = await Promise.all([
        safeSelectByTwoEq(
          supabase,
          'business_subscriptions',
          'plan_id, status',
          'business_id',
          params.businessId,
          'status',
          'active'
        ),
        safeSelectByTwoEq(
          supabase,
          'commercial_subscriptions',
          'tier_id, status',
          'target_id',
          params.businessId,
          'status',
          'active'
        ),
      ]);

      const hasQualifyingBizPlan = bizSubsRes.rows.some((r) =>
        isQualifyingBlueStarTier(r?.plan_id)
      );
      const hasQualifyingCommBiz = commBizSubsRes.rows.some((r) =>
        isQualifyingBlueStarTier(r?.tier_id)
      );

      if (
        (bizSubsRes.supported || commBizSubsRes.supported) &&
        !hasQualifyingBizPlan &&
        !hasQualifyingCommBiz
      ) {
        const res = await revokeVerification(supabase, {
          targetType: 'business',
          targetId: params.businessId,
          expectedSource: 'subscription',
        });
        businessRevoked = res.revoked;
      }
    }
  }

  return { profileRevoked, businessRevoked };
}

export interface SyncSubscriberBlueStarParams {
  userId: string;
  businessId?: string | null;
  tierId?: string | null;
  status: string;
}

export async function syncSubscriberBlueStar(
  supabase: any,
  params: SyncSubscriberBlueStarParams
): Promise<void> {
  if (!hasFrom(supabase) || !params.userId) return;

  const normalizedStatus = String(params.status || '').toLowerCase().trim();

  if (normalizedStatus === 'active') {
    if (!isQualifyingBlueStarTier(params.tierId)) return;

    const category = CREATOR_BLUE_STAR_TIERS.has(params.tierId!)
      ? 'creator'
      : BUSINESS_BLUE_STAR_TIERS.has(params.tierId!)
        ? 'business'
        : 'member';

    const profileGrant = await grantVerification(supabase, {
      targetType: 'profile',
      targetId: params.userId,
      source: 'subscription',
      category,
    });

    if (
      params.businessId &&
      BUSINESS_BLUE_STAR_TIERS.has(params.tierId!) &&
      !profileGrant.rereviewBlocked
    ) {
      await grantVerification(supabase, {
        targetType: 'business',
        targetId: params.businessId,
        source: 'subscription',
      });
    }
    return;
  }

  if (
    normalizedStatus === 'canceled' ||
    normalizedStatus === 'cancelled' ||
    normalizedStatus === 'expired' ||
    normalizedStatus === 'past_due' ||
    normalizedStatus === 'suspended'
  ) {
    await revokeSubscriptionBlueStarIfUnqualified(supabase, {
      userId: params.userId,
      businessId: params.businessId,
    });
  }
}

function normalizeIdentityName(val?: string | null): string {
  return String(val ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export interface IdentityChangePrecheckResult {
  allowed: boolean;
  error?: string;
  previousUsername: string;
  previousDisplayName: string;
  wasVerifiedNonOfficial: boolean;
}

/**
 * Shared pre-update check for profile identity mutations.
 * Fails closed when a verified non-official account attempts to change its
 * username or display name while the service-role client is unavailable.
 */
export async function prepareIdentityChangePrecheck(params: {
  supabase: any;
  serviceSupabase: any;
  userId: string;
  fallbackUsername?: string | null;
  fallbackDisplayName?: string | null;
  nextUsername?: string | null;
  nextDisplayName?: string | null;
}): Promise<IdentityChangePrecheckResult> {
  let previousUsername = String(params.fallbackUsername ?? '');
  let previousDisplayName = String(params.fallbackDisplayName ?? '');
  let wasVerifiedNonOfficial = false;

  const reader = params.serviceSupabase ?? params.supabase;
  if (hasFrom(reader)) {
    const { data: prevProfile } = await safeSelectMaybeSingle(
      reader,
      'profiles',
      'username, display_name, is_verified, is_official',
      'id',
      params.userId
    );
    if (prevProfile?.username) previousUsername = prevProfile.username;
    if (prevProfile?.display_name) previousDisplayName = prevProfile.display_name;
    if (prevProfile?.is_verified === true && prevProfile?.is_official !== true) {
      wasVerifiedNonOfficial = true;
    }
  }

  const prevUser = previousUsername.trim().toLowerCase();
  const nextUser = String(params.nextUsername ?? '').trim().toLowerCase();
  const usernameChanged = Boolean(prevUser && nextUser && prevUser !== nextUser);

  const prevName = normalizeIdentityName(previousDisplayName);
  const nextName = normalizeIdentityName(params.nextDisplayName);
  const displayNameChanged = Boolean(prevName && nextName && prevName !== nextName);

  if (wasVerifiedNonOfficial && (usernameChanged || displayNameChanged) && !params.serviceSupabase) {
    return {
      allowed: false,
      error:
        'Verification service temporarily unavailable; verified identity changes cannot be processed right now.',
      previousUsername,
      previousDisplayName,
      wasVerifiedNonOfficial,
    };
  }

  return {
    allowed: true,
    previousUsername,
    previousDisplayName,
    wasVerifiedNonOfficial,
  };
}

export interface IdentityChangeVerificationParams {
  userId: string;
  previousUsername?: string | null;
  nextUsername?: string | null;
  previousDisplayName?: string | null;
  nextDisplayName?: string | null;
  wasVerifiedNonOfficial?: boolean;
}

export async function handleIdentityChangeVerificationCheck(
  supabase: any,
  params: IdentityChangeVerificationParams
): Promise<{ rereviewTriggered: boolean; triggerReason?: VerificationTriggerReason; queueError?: string }> {
  if (!hasFrom(supabase) || !params.userId) {
    return { rereviewTriggered: false };
  }

  const prevUsername = String(params.previousUsername ?? '').trim().toLowerCase();
  const nextUsername = String(params.nextUsername ?? '').trim().toLowerCase();
  const usernameChanged = Boolean(prevUsername && nextUsername && prevUsername !== nextUsername);

  const prevName = normalizeIdentityName(params.previousDisplayName);
  const nextName = normalizeIdentityName(params.nextDisplayName);
  const displayNameChanged = Boolean(prevName && nextName && prevName !== nextName);

  if (!usernameChanged && !displayNameChanged) {
    return { rereviewTriggered: false };
  }

  const { data: profile, supported } = await safeSelectMaybeSingle(
    supabase,
    'profiles',
    'id, username, display_name, is_verified, is_official, verification_source, verification_category',
    'id',
    params.userId
  );

  if (!supported || !profile || profile.is_official === true) {
    return { rereviewTriggered: false };
  }

  const triggerReason: VerificationTriggerReason = usernameChanged
    ? 'handle_change_rereview'
    : 'display_name_rereview';

  if (profile.is_verified !== true) {
    if (params.wasVerifiedNonOfficial) {
      const rereviewCheck = await hasPendingIdentityRereview(supabase, params.userId);
      if (rereviewCheck.blocked) {
        return { rereviewTriggered: true, triggerReason };
      }
    }
    return { rereviewTriggered: false };
  }

  const revokeRes = await revokeVerification(supabase, {
    targetType: 'profile',
    targetId: params.userId,
    preserveOfficial: true,
  });

  if (!revokeRes.revoked) {
    return { rereviewTriggered: false };
  }

  const statementParts: string[] = [];
  if (usernameChanged) {
    statementParts.push(`@username changed from @${prevUsername} to @${nextUsername}`);
  }
  if (displayNameChanged) {
    statementParts.push(
      `display name changed from "${String(params.previousDisplayName).trim()}" to "${String(params.nextDisplayName).trim()}"`
    );
  }

  const nowIso = new Date().toISOString();
  const statement = `Automatic anti-impersonation re-review triggered: ${statementParts.join(' and ')}.`;

  let queueError: string | undefined;
  try {
    const reqRef = supabase.from('verification_requests');
    if (reqRef && typeof reqRef.insert === 'function') {
      const { error } = await reqRef.insert({
        requester_id: params.userId,
        target_type: 'profile',
        target_id: params.userId,
        category: profile.verification_category || 'identity_rereview',
        full_legal_name: String(params.nextDisplayName || profile.display_name || '').trim() || null,
        evidence_links: [],
        statement,
        status: 'pending',
        trigger_reason: triggerReason,
        created_at: nowIso,
        updated_at: nowIso,
      });

      if (error?.code === '23505' && typeof reqRef.update === 'function') {
        const upd = reqRef.update({
          trigger_reason: triggerReason,
          statement,
          updated_at: nowIso,
        });
        if (upd?.eq) {
          const e1 = upd.eq('target_type', 'profile');
          const e2 = e1?.eq ? e1.eq('target_id', params.userId) : null;
          if (e2?.eq) {
            await e2.eq('status', 'pending');
          }
        }
      } else if (error) {
        console.error('[BlueStar] Failed to insert identity re-review request:', error);
        queueError = error.message || 'Failed to record identity re-review request';
      }
    }
  } catch (err: any) {
    console.error('[BlueStar] Unexpected error queueing identity re-review request:', err);
    queueError = err?.message || 'Unexpected error queueing identity re-review request';
  }

  return { rereviewTriggered: true, triggerReason, ...(queueError ? { queueError } : {}) };
}
