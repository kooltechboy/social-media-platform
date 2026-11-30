'use server';

import { revalidatePath } from 'next/cache';
import {
  createServiceSupabaseClient,
  getAuthorizedUser,
  getCurrentUser,
} from '../supabase/server';
import {
  grantVerification,
  isAccountStandingGood,
  revokeVerification,
  type VerificationTargetType,
} from './blue-star-service';

export type VerificationCategory =
  | 'creator'
  | 'business'
  | 'public_figure'
  | 'community_leader'
  | 'journalist_media'
  | 'other';

export type VerificationDecision =
  | 'approved'
  | 'rejected'
  | 'resubmission_required'
  | 'revoked';

export interface VerificationActionResult<T = unknown> {
  success: boolean;
  message?: string;
  error?: string;
  data?: T;
}

export interface SubmitVerificationRequestInput {
  targetType: VerificationTargetType;
  businessId?: string | null;
  category: VerificationCategory;
  fullLegalName: string;
  statement: string;
  evidenceLinks?: string[];
}

export interface ReviewVerificationRequestInput {
  requestId: string;
  decision: VerificationDecision;
  decisionNote?: string;
}

export interface AdminSetBlueStarStatusInput {
  targetType: VerificationTargetType;
  targetId: string;
  grant: boolean;
  category?: VerificationCategory | null;
  reason: string;
}

const VALID_CATEGORIES = new Set<string>([
  'creator',
  'business',
  'public_figure',
  'community_leader',
  'journalist_media',
  'other',
]);

const VALID_DECISIONS = new Set<string>([
  'approved',
  'rejected',
  'resubmission_required',
  'revoked',
]);

const INELIGIBLE_PROFILE_STATUSES = new Set<string>([
  'suspended',
  'banned',
  'deactivated',
  'deleted',
  'pending_deletion',
]);

const ALLOWED_DECISION_TRANSITIONS: Record<string, Set<string>> = {
  pending: new Set(['approved', 'rejected', 'resubmission_required']),
  approved: new Set(['revoked']),
};

function safeRevalidatePath(path: string): void {
  try {
    revalidatePath(path);
  } catch {
    // Graceful no-op outside active Next.js request store
  }
}

function validateEvidenceLinks(rawLinks?: string[]): {
  valid: boolean;
  links: string[];
  error?: string;
} {
  const trimmed = (Array.isArray(rawLinks) ? rawLinks : [])
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter((item) => item.length > 0);

  if (trimmed.length > 5) {
    return { valid: false, links: [], error: 'You may provide up to 5 evidence links.' };
  }

  const normalized: string[] = [];
  for (const candidate of trimmed) {
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol !== 'https:') {
        return {
          valid: false,
          links: [],
          error: 'All evidence links must use https:// URLs.',
        };
      }
      normalized.push(parsed.toString());
    } catch {
      return {
        valid: false,
        links: [],
        error: 'All evidence links must be valid https:// URLs.',
      };
    }
  }

  return { valid: true, links: normalized };
}

async function recordAuditLog(
  supabase: any,
  actorId: string,
  action: string,
  entityType: string,
  entityId: string,
  metadata: Record<string, unknown>
): Promise<void> {
  try {
    const ref = supabase?.from?.('audit_logs');
    if (ref && typeof ref.insert === 'function') {
      await ref.insert({
        actor_id: actorId,
        action,
        entity_type: entityType,
        entity_id: entityId,
        metadata,
      });
    }
  } catch {
    // Non-blocking audit logging
  }
}

export async function submitVerificationRequestAction(
  input: SubmitVerificationRequestInput
): Promise<VerificationActionResult> {
  const user = await getCurrentUser();
  if (!user) {
    return { success: false, error: 'Please sign in to submit a verification request.' };
  }

  if (input.targetType !== 'profile' && input.targetType !== 'business') {
    return { success: false, error: 'Invalid verification target type.' };
  }

  if (!VALID_CATEGORIES.has(String(input.category || ''))) {
    return { success: false, error: 'Please select a valid verification category.' };
  }

  const fullLegalName = String(input.fullLegalName || '').trim();
  if (fullLegalName.length < 2 || fullLegalName.length > 120) {
    return {
      success: false,
      error: 'Full legal or registered name must be between 2 and 120 characters.',
    };
  }

  const statement = String(input.statement || '').trim();
  if (statement.length < 20 || statement.length > 1000) {
    return {
      success: false,
      error: 'Verification statement must be between 20 and 1000 characters.',
    };
  }

  const evidenceCheck = validateEvidenceLinks(input.evidenceLinks);
  if (!evidenceCheck.valid) {
    return { success: false, error: evidenceCheck.error };
  }

  const supabase = await createServiceSupabaseClient();
  if (!supabase) {
    return { success: false, error: 'Verification service is temporarily unavailable.' };
  }

  const { data: profile, error: profileErr } = await supabase
    .from('profiles')
    .select('id, username, display_name, status, is_verified, is_official')
    .eq('id', user.id)
    .maybeSingle();

  if (profileErr || !profile) {
    return { success: false, error: 'Profile record not found.' };
  }

  if (!profile.username || !profile.display_name) {
    return {
      success: false,
      error: 'Please complete your username and display name before applying for verification.',
    };
  }

  const profileStatus = String(profile.status || 'active').toLowerCase();
  if (INELIGIBLE_PROFILE_STATUSES.has(profileStatus)) {
    return {
      success: false,
      error: 'Accounts that are suspended, banned, deactivated, or pending deletion cannot apply.',
    };
  }

  if (!(await isAccountStandingGood(supabase, user.id))) {
    return {
      success: false,
      error: 'Accounts with active restrictions or suspensions are not eligible for verification.',
    };
  }

  let targetId = user.id;

  if (input.targetType === 'profile') {
    if (profile.is_verified === true || profile.is_official === true) {
      return {
        success: false,
        error: 'This profile is already verified.',
      };
    }
  } else {
    const businessId = String(input.businessId || '').trim();
    if (!businessId) {
      return { success: false, error: 'Please select a business page to verify.' };
    }

    const { data: business, error: bizErr } = await supabase
      .from('businesses')
      .select('id, owner_id, deleted_at, is_verified')
      .eq('id', businessId)
      .maybeSingle();

    if (bizErr || !business || business.deleted_at) {
      return { success: false, error: 'Business page not found.' };
    }

    if (business.owner_id !== user.id) {
      return { success: false, error: 'You can only apply for verification on businesses you own.' };
    }

    if (business.is_verified === true) {
      return { success: false, error: 'This business page is already verified.' };
    }

    targetId = business.id;
  }

  const nowIso = new Date().toISOString();
  const { error: insertErr } = await supabase.from('verification_requests').insert({
    requester_id: user.id,
    target_type: input.targetType,
    target_id: targetId,
    category: input.category,
    full_legal_name: fullLegalName,
    evidence_links: evidenceCheck.links,
    statement,
    status: 'pending',
    trigger_reason: 'applicant_request',
    created_at: nowIso,
    updated_at: nowIso,
  });

  if (insertErr) {
    if (insertErr.code === '23505') {
      return {
        success: false,
        error: 'You already have a pending verification request for this account.',
      };
    }
    return {
      success: false,
      error: insertErr.message || 'Failed to submit verification request.',
    };
  }

  safeRevalidatePath('/settings/verification');
  safeRevalidatePath('/admin/verification');

  return {
    success: true,
    message: 'Verification request submitted for review.',
  };
}

export async function reviewVerificationRequestAction(
  input: ReviewVerificationRequestInput
): Promise<VerificationActionResult> {
  const auth = await getAuthorizedUser(['admin', 'management', 'superadmin']);
  if (!auth.isLoggedIn || !auth.user) {
    return { success: false, error: 'Unauthorized: Please sign in.' };
  }
  if (!auth.isAuthorized) {
    return { success: false, error: 'Forbidden: Administrative access required.' };
  }

  const requestId = String(input.requestId || '').trim();
  if (!requestId) {
    return { success: false, error: 'Verification request ID is required.' };
  }

  if (!VALID_DECISIONS.has(String(input.decision || ''))) {
    return { success: false, error: 'Invalid verification decision.' };
  }

  const decisionNote = String(input.decisionNote || '').trim();
  if (
    (input.decision === 'rejected' ||
      input.decision === 'resubmission_required' ||
      input.decision === 'revoked') &&
    decisionNote.length < 5
  ) {
    return {
      success: false,
      error: 'A decision note of at least 5 characters is required for rejections, resubmissions, or revocations.',
    };
  }

  const supabase = await createServiceSupabaseClient();
  if (!supabase) {
    return { success: false, error: 'Verification service is temporarily unavailable.' };
  }

  const { data: existing, error: fetchErr } = await supabase
    .from('verification_requests')
    .select(
      'id, requester_id, target_type, target_id, category, status, trigger_reason, reviewed_by, reviewed_at, decision_note'
    )
    .eq('id', requestId)
    .maybeSingle();

  if (fetchErr || !existing) {
    return { success: false, error: 'Verification request not found.' };
  }

  const allowedNext = ALLOWED_DECISION_TRANSITIONS[String(existing.status || '')];
  if (!allowedNext || !allowedNext.has(input.decision)) {
    return {
      success: false,
      error: `Invalid state transition from '${existing.status}' to '${input.decision}'.`,
    };
  }

  const nowIso = new Date().toISOString();
  const { data: claimed, error: updateErr } = await supabase
    .from('verification_requests')
    .update({
      status: input.decision,
      reviewed_by: auth.user.id,
      reviewed_at: nowIso,
      decision_note: decisionNote || null,
      updated_at: nowIso,
    })
    .eq('id', requestId)
    .eq('status', existing.status)
    .select('id')
    .maybeSingle();

  if (updateErr) {
    return {
      success: false,
      error: updateErr.message || 'Failed to update verification request status.',
    };
  }

  if (!claimed) {
    return {
      success: false,
      error: 'This verification request was already processed by another reviewer.',
    };
  }

  if (input.decision === 'approved') {
    const grantRes = await grantVerification(supabase, {
      targetType: existing.target_type,
      targetId: existing.target_id,
      source: 'application',
      verifiedBy: auth.user.id,
      category: existing.category,
    });
    if (!grantRes.granted) {
      await supabase
        .from('verification_requests')
        .update({
          status: existing.status,
          reviewed_by: existing.reviewed_by ?? null,
          reviewed_at: existing.reviewed_at ?? null,
          decision_note: existing.decision_note ?? null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', requestId)
        .eq('status', input.decision)
        .select('id')
        .maybeSingle();
      return {
        success: false,
        error: grantRes.reason || 'Failed to grant Blue Star verification.',
      };
    }
  } else if (input.decision === 'revoked') {
    const revokeRes = await revokeVerification(supabase, {
      targetType: existing.target_type,
      targetId: existing.target_id,
      preserveOfficial: true,
    });
    if (!revokeRes.revoked) {
      await supabase
        .from('verification_requests')
        .update({
          status: existing.status,
          reviewed_by: existing.reviewed_by ?? null,
          reviewed_at: existing.reviewed_at ?? null,
          decision_note: existing.decision_note ?? null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', requestId)
        .eq('status', input.decision)
        .select('id')
        .maybeSingle();
      return {
        success: false,
        error: revokeRes.reason || 'Failed to revoke Blue Star verification.',
      };
    }
  }

  await recordAuditLog(
    supabase,
    auth.user.id,
    `verification.request.${input.decision}`,
    'verification_request',
    requestId,
    {
      target_type: existing.target_type,
      target_id: existing.target_id,
      requester_id: existing.requester_id,
      trigger_reason: existing.trigger_reason,
      decision_note: decisionNote || null,
    }
  );

  safeRevalidatePath('/admin/verification');
  safeRevalidatePath('/admin/users');
  safeRevalidatePath('/settings/verification');
  safeRevalidatePath('/profile');

  return {
    success: true,
    message: `Verification request marked as ${input.decision.replace('_', ' ')}.`,
  };
}

export async function adminSetBlueStarStatusAction(
  input: AdminSetBlueStarStatusInput
): Promise<VerificationActionResult> {
  const auth = await getAuthorizedUser(['admin', 'management', 'superadmin']);
  if (!auth.isLoggedIn || !auth.user) {
    return { success: false, error: 'Unauthorized: Please sign in.' };
  }
  if (!auth.isAuthorized) {
    return { success: false, error: 'Forbidden: Administrative access required.' };
  }

  if (input.targetType !== 'profile' && input.targetType !== 'business') {
    return { success: false, error: 'Invalid target type.' };
  }

  const targetId = String(input.targetId || '').trim();
  if (!targetId) {
    return { success: false, error: 'Target ID is required.' };
  }

  const reason = String(input.reason || '').trim();
  if (reason.length < 5) {
    return {
      success: false,
      error: 'An audit reason of at least 5 characters is required.',
    };
  }

  if (input.category && !VALID_CATEGORIES.has(String(input.category))) {
    return { success: false, error: 'Invalid verification category.' };
  }

  const supabase = await createServiceSupabaseClient();
  if (!supabase) {
    return { success: false, error: 'Verification service is temporarily unavailable.' };
  }

  if (input.grant) {
    const grantRes = await grantVerification(supabase, {
      targetType: input.targetType,
      targetId,
      source: 'admin',
      verifiedBy: auth.user.id,
      category: input.category ?? null,
    });
    if (!grantRes.granted) {
      return {
        success: false,
        error: grantRes.reason || 'Failed to grant Blue Star verification.',
      };
    }
  } else {
    const revokeRes = await revokeVerification(supabase, {
      targetType: input.targetType,
      targetId,
      preserveOfficial: true,
    });
    if (!revokeRes.revoked) {
      return {
        success: false,
        error: revokeRes.reason || 'Failed to revoke Blue Star verification.',
      };
    }
  }

  await recordAuditLog(
    supabase,
    auth.user.id,
    input.grant ? 'verification.admin.grant' : 'verification.admin.revoke',
    input.targetType,
    targetId,
    {
      reason,
      category: input.category ?? null,
    }
  );

  safeRevalidatePath('/admin/verification');
  safeRevalidatePath('/admin/users');
  safeRevalidatePath('/settings/verification');
  safeRevalidatePath('/profile');

  return {
    success: true,
    message: input.grant
      ? 'Blue Star verification granted.'
      : 'Blue Star verification revoked.',
  };
}
