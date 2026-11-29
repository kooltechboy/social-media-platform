import { supabase } from './supabase';

export const UGC_TERMS_VERSION = '2026-11-28';

/**
 * Canonical mobile report reasons matching `@caribbean/trust-safety` `REPORT_REASONS`
 * and `public.submit_content_report` allowed `p_reason` values.
 */
export const MOBILE_REPORT_REASONS = [
  'spam',
  'harassment',
  'hate_speech',
  'scam_fraud',
  'misinformation',
  'impersonation',
  'self_harm',
  'child_safety',
  'copyright',
  'other',
] as const;

export type MobileReportReason = (typeof MOBILE_REPORT_REASONS)[number];

export type MobileReportTargetType =
  | 'post'
  | 'comment'
  | 'profile'
  | 'message'
  | 'community'
  | 'livestream'
  | 'video'
  | 'story'
  | 'product'
  | 'sound'
  | 'podcast';

export const MOBILE_REPORT_REASON_META: Record<
  MobileReportReason,
  { label: string; description: string }
> = {
  spam: {
    label: 'Spam or unsolicited promotion',
    description: 'Repetitive posts, fake engagement, or unwanted commercial links.',
  },
  harassment: {
    label: 'Harassment or bullying',
    description: 'Targeted abuse, threats, intimidation, or unwanted contact.',
  },
  hate_speech: {
    label: 'Hate speech or discrimination',
    description: 'Attacks or slurs targeting people based on protected characteristics.',
  },
  scam_fraud: {
    label: 'Scam or financial fraud',
    description: 'Phishing, deceptive schemes, counterfeit sales, or payment fraud.',
  },
  misinformation: {
    label: 'Harmful misinformation',
    description: 'Demonstrably false claims that risk public or personal harm.',
  },
  impersonation: {
    label: 'Impersonation',
    description: 'Pretending to be another person, creator, brand, or official entity.',
  },
  self_harm: {
    label: 'Self-harm or suicide',
    description: 'Encouraging, instructing, or depicting suicide or self-injury.',
  },
  child_safety: {
    label: 'Child safety (CSAE / CSAM)',
    description: 'Any exploitation, grooming, or endangerment involving minors.',
  },
  copyright: {
    label: 'Copyright or IP infringement',
    description: 'Unauthorized use of copyrighted audio, video, or creative work.',
  },
  other: {
    label: 'Other guideline violation',
    description: 'Another safety or Community Guidelines issue not listed above.',
  },
};

export interface SafetySupabaseClient {
  from: (table: string) => any;
  rpc: (fn: string, params?: Record<string, unknown>) => any;
}

export interface MobileReportResult {
  success: boolean;
  reportId?: string;
  caseId?: string;
  priority?: string;
  autoHidden?: boolean;
  duplicate?: boolean;
  error: string | null;
}

export interface MobileSafetyActionResult {
  success: boolean;
  error: string | null;
}

export interface BlockedAndMutedResult {
  blockedIds: string[];
  mutedIds: string[];
  error: string | null;
}

export interface UgcTermsStatus {
  accepted: boolean;
  acceptedAt: string | null;
  version: string | null;
  error: string | null;
}

export interface AcceptUgcTermsResult {
  success: boolean;
  acceptedAt: string | null;
  version: string | null;
  error: string | null;
}

const VALID_REPORT_REASONS = new Set<string>(MOBILE_REPORT_REASONS);

/**
 * Submit a user-generated content or profile report via the atomic
 * `public.submit_content_report` RPC.
 */
export async function submitMobileReport(
  supabaseClient: SafetySupabaseClient,
  params: {
    targetType: MobileReportTargetType;
    targetId: string;
    reason: MobileReportReason;
    details?: string | null;
  }
): Promise<MobileReportResult> {
  const targetId = (params.targetId || '').trim();
  if (!targetId) {
    return { success: false, error: 'A valid target item is required to submit a report.' };
  }

  if (!VALID_REPORT_REASONS.has(params.reason)) {
    return { success: false, error: 'Please select a valid report reason.' };
  }

  const cleanDetails = params.details?.trim() ? params.details.trim().slice(0, 2000) : null;

  try {
    const { data, error } = await supabaseClient.rpc('submit_content_report', {
      p_target_type: params.targetType,
      p_target_id: targetId,
      p_reason: params.reason,
      p_details: cleanDetails,
    });

    if (error) {
      return {
        success: false,
        error: error.message || 'Unable to submit report right now.',
      };
    }

    const payload = (data && typeof data === 'object' ? data : {}) as {
      report_id?: string;
      case_id?: string;
      priority?: string;
      auto_hidden?: boolean;
      duplicate?: boolean;
    };

    return {
      success: true,
      reportId: payload.report_id,
      caseId: payload.case_id,
      priority: payload.priority,
      autoHidden: Boolean(payload.auto_hidden),
      duplicate: Boolean(payload.duplicate),
      error: null,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unable to submit report right now.';
    return { success: false, error: message };
  }
}

/**
 * Block a user cleanly: severs bilateral follows and friendships first,
 * then inserts/upserts the block record in `public.blocks`.
 */
export async function blockMobileUser(
  supabaseClient: SafetySupabaseClient,
  userId: string,
  targetUserId: string
): Promise<MobileSafetyActionResult> {
  const actorId = (userId || '').trim();
  const blockedId = (targetUserId || '').trim();

  if (!actorId || !blockedId) {
    return { success: false, error: 'Both user IDs are required to block a user.' };
  }

  if (actorId === blockedId) {
    return { success: false, error: 'You cannot block your own account.' };
  }

  try {
    const { error: followError } = await supabaseClient
      .from('follows')
      .delete()
      .or(
        `and(follower_id.eq.${actorId},following_id.eq.${blockedId}),and(follower_id.eq.${blockedId},following_id.eq.${actorId})`
      );

    if (followError) {
      return {
        success: false,
        error: followError.message || 'Failed to clear follow relationships before blocking.',
      };
    }

    const { error: friendshipError } = await supabaseClient
      .from('friendships')
      .delete()
      .or(
        `and(requester_id.eq.${actorId},addressee_id.eq.${blockedId}),and(requester_id.eq.${blockedId},addressee_id.eq.${actorId})`
      );

    if (friendshipError) {
      return {
        success: false,
        error:
          friendshipError.message || 'Failed to clear friend relationships before blocking.',
      };
    }

    const { error: blockError } = await supabaseClient.from('blocks').upsert({
      blocker_id: actorId,
      blocked_id: blockedId,
    });

    if (blockError) {
      return {
        success: false,
        error: blockError.message || 'Failed to block user.',
      };
    }

    return { success: true, error: null };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to block user.';
    return { success: false, error: message };
  }
}

/**
 * Remove an active block created by `userId` against `targetUserId`.
 */
export async function unblockMobileUser(
  supabaseClient: SafetySupabaseClient,
  userId: string,
  targetUserId: string
): Promise<MobileSafetyActionResult> {
  const actorId = (userId || '').trim();
  const blockedId = (targetUserId || '').trim();

  if (!actorId || !blockedId) {
    return { success: false, error: 'Both user IDs are required to unblock a user.' };
  }

  try {
    const { error } = await supabaseClient
      .from('blocks')
      .delete()
      .eq('blocker_id', actorId)
      .eq('blocked_id', blockedId);

    if (error) {
      return { success: false, error: error.message || 'Failed to unblock user.' };
    }

    return { success: true, error: null };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to unblock user.';
    return { success: false, error: message };
  }
}

/**
 * Fetch bidirectional block counterparty IDs from `public.blocks` and muted
 * profile IDs from `public.mutes` for client-side feed/thread suppression.
 */
export async function fetchBlockedAndMutedIds(
  supabaseClient: SafetySupabaseClient,
  userId: string | null | undefined
): Promise<BlockedAndMutedResult> {
  const actorId = (userId || '').trim();
  if (!actorId) {
    return { blockedIds: [], mutedIds: [], error: null };
  }

  try {
    const [blocksRes, mutesRes] = await Promise.all([
      supabaseClient
        .from('blocks')
        .select('blocker_id, blocked_id')
        .or(`blocker_id.eq.${actorId},blocked_id.eq.${actorId}`),
      supabaseClient.from('mutes').select('muted_profile_id').eq('profile_id', actorId),
    ]);

    if (blocksRes.error) {
      return {
        blockedIds: [],
        mutedIds: [],
        error: blocksRes.error.message || 'Failed to load blocked users.',
      };
    }

    if (mutesRes.error) {
      return {
        blockedIds: [],
        mutedIds: [],
        error: mutesRes.error.message || 'Failed to load muted users.',
      };
    }

    const blockedSet = new Set<string>();
    for (const row of (blocksRes.data || []) as Array<{
      blocker_id?: string | null;
      blocked_id?: string | null;
    }>) {
      const counterparty = row.blocker_id === actorId ? row.blocked_id : row.blocker_id;
      if (counterparty && counterparty !== actorId) {
        blockedSet.add(counterparty);
      }
    }

    const mutedSet = new Set<string>();
    for (const row of (mutesRes.data || []) as Array<{ muted_profile_id?: string | null }>) {
      if (row.muted_profile_id && row.muted_profile_id !== actorId) {
        mutedSet.add(row.muted_profile_id);
      }
    }

    return {
      blockedIds: Array.from(blockedSet),
      mutedIds: Array.from(mutedSet),
      error: null,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to load safety filters.';
    return { blockedIds: [], mutedIds: [], error: message };
  }
}

/**
 * Build a combined lookup set of blocked and muted profile IDs.
 */
export function buildExcludedAuthorIdSet(
  blockedIds: readonly string[],
  mutedIds: readonly string[]
): Set<string> {
  return new Set<string>([...blockedIds, ...mutedIds]);
}

/**
 * Check whether the user has already accepted the UGC Safety & Community Guidelines.
 */
export async function ensureUgcTermsAccepted(
  supabaseClient: SafetySupabaseClient,
  userId: string | null | undefined
): Promise<UgcTermsStatus> {
  const actorId = (userId || '').trim();
  if (!actorId) {
    return {
      accepted: false,
      acceptedAt: null,
      version: null,
      error: 'Please sign in to verify Community Guidelines acceptance.',
    };
  }

  try {
    const { data, error } = await supabaseClient
      .from('profiles')
      .select('ugc_terms_accepted_at, ugc_terms_version')
      .eq('id', actorId)
      .maybeSingle();

    if (error) {
      return {
        accepted: false,
        acceptedAt: null,
        version: null,
        error: error.message || 'Unable to verify UGC guidelines status.',
      };
    }

    const acceptedAt = data?.ugc_terms_accepted_at ?? null;
    const version = data?.ugc_terms_version ?? null;
    return {
      accepted: Boolean(acceptedAt),
      acceptedAt,
      version,
      error: null,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unable to verify UGC guidelines status.';
    return {
      accepted: false,
      acceptedAt: null,
      version: null,
      error: message,
    };
  }
}

/**
 * Record explicit user acceptance of TUKUBI's zero-tolerance UGC Safety Guidelines.
 */
export async function acceptMobileUgcTerms(
  supabaseClient: SafetySupabaseClient,
  userId: string | null | undefined,
  version: string = UGC_TERMS_VERSION
): Promise<AcceptUgcTermsResult> {
  const actorId = (userId || '').trim();
  if (!actorId) {
    return {
      success: false,
      acceptedAt: null,
      version: null,
      error: 'Please sign in to accept the Community Guidelines.',
    };
  }

  const cleanVersion = (version || UGC_TERMS_VERSION).trim().slice(0, 20) || UGC_TERMS_VERSION;
  const acceptedAt = new Date().toISOString();

  try {
    const { error } = await supabaseClient
      .from('profiles')
      .update({
        ugc_terms_accepted_at: acceptedAt,
        ugc_terms_version: cleanVersion,
      })
      .eq('id', actorId);

    if (error) {
      return {
        success: false,
        acceptedAt: null,
        version: cleanVersion,
        error: error.message || 'Unable to save guideline acceptance.',
      };
    }

    return {
      success: true,
      acceptedAt,
      version: cleanVersion,
      error: null,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unable to save guideline acceptance.';
    return {
      success: false,
      acceptedAt: null,
      version: cleanVersion,
      error: message,
    };
  }
}

export interface MobileTextScreenResult {
  ok: boolean;
  decision: 'allow' | 'review' | 'restrict';
  csamDetected: boolean;
  termsRequired?: boolean;
  message?: string;
  error: string | null;
}

function resolveSafetyApiBaseUrl(explicitBaseUrl?: string): string {
  const raw =
    explicitBaseUrl ||
    process.env.EXPO_PUBLIC_API_URL ||
    process.env.EXPO_PUBLIC_WEB_URL ||
    process.env.EXPO_PUBLIC_APP_URL ||
    'https://tukubi.com';
  return raw.trim().replace(/\/+$/, '');
}

/**
 * Screens user-generated text via `POST /api/v1/moderation/screen-text` before
 * persisting posts, comments, or direct messages from mobile clients.
 * Fails closed on `restrict`, CSAM detection, missing terms acceptance, or network/server errors.
 */
export async function screenMobilePublishText(params: {
  surface: 'post' | 'comment' | 'video' | 'message';
  text: string;
  urls?: string[];
  apiBaseUrl?: string;
}): Promise<MobileTextScreenResult> {
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData?.session?.access_token;
    if (!accessToken) {
      return {
        ok: false,
        decision: 'restrict',
        csamDetected: false,
        error: 'Please sign in to verify your content.',
      };
    }

    const apiBaseUrl = resolveSafetyApiBaseUrl(params.apiBaseUrl);
    const res = await fetch(`${apiBaseUrl}/api/v1/moderation/screen-text`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        surface: params.surface,
        text: params.text,
        urls: params.urls,
      }),
    });

    let payload: any = null;
    try {
      payload = await res.json();
    } catch {
      payload = null;
    }

    if (res.status === 403 && payload?.status === 'terms_required') {
      return {
        ok: false,
        decision: 'restrict',
        csamDetected: false,
        termsRequired: true,
        error: payload?.error || 'Please accept the TUKUBI Community Safety Guidelines first.',
      };
    }

    if (res.status === 422 || payload?.decision === 'restrict' || payload?.csamDetected) {
      return {
        ok: false,
        decision: 'restrict',
        csamDetected: Boolean(payload?.csamDetected),
        error: payload?.error || 'Content violates Tukubi Safety Policies.',
      };
    }

    if (!res.ok) {
      return {
        ok: false,
        decision: 'restrict',
        csamDetected: false,
        error: payload?.error || 'Safety screening service is temporarily unavailable.',
      };
    }

    if (payload?.decision === 'review') {
      return {
        ok: true,
        decision: 'review',
        csamDetected: false,
        message: payload?.message || 'Your content has been held for safety review.',
        error: null,
      };
    }

    if (payload?.decision === 'allow') {
      return {
        ok: true,
        decision: 'allow',
        csamDetected: false,
        error: null,
      };
    }

    return {
      ok: false,
      decision: 'restrict',
      csamDetected: false,
      error: 'Unexpected safety verification response.',
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unable to verify content safety.';
    return {
      ok: false,
      decision: 'restrict',
      csamDetected: false,
      error: message,
    };
  }
}
