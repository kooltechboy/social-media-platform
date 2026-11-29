'use server';

import { revalidatePath } from 'next/cache';
import { AppealPolicy, type AppealRecord, type AppealState } from '@caribbean/trust-safety';
import { createServiceSupabaseClient, getStaffUser } from '../supabase/server';
import {
  applyTargetModerationDecision,
  auditEntityTypeForTarget,
  recordAppealOutcomeNotification,
  resolveTargetOwnerId,
} from './case-effects';

export type ModerationAction = 'remove' | 'restrict' | 'allow' | 'escalate';

export interface ModerationActionState {
  error: string | null;
  success: string | null;
}

function safeRevalidatePath(path: string) {
  try {
    revalidatePath(path);
  } catch {
    // Graceful no-op outside active Next.js request store
  }
}

export async function submitModerationActionAction(
  _prev: ModerationActionState,
  formData: FormData,
): Promise<ModerationActionState> {
  const caseId = String(formData.get('caseId') ?? '').trim();
  const action = String(formData.get('action') ?? '').trim() as ModerationAction;
  const rationale = String(formData.get('rationale') ?? '').trim() || null;

  if (!caseId) return { error: 'Missing case ID.', success: null };
  if (!['remove', 'restrict', 'allow', 'escalate'].includes(action))
    return { error: 'Invalid action.', success: null };

  const user = await getStaffUser('moderator');
  if (!user) return { error: 'Moderator authorization required.', success: null };

  const supabase = await createServiceSupabaseClient();
  if (!supabase) return { error: 'Service unavailable.', success: null };

  // 1. Fetch case details before side-effects or recording action
  const { data: caseRow, error: caseFetchErr } = await supabase
    .from('moderation_cases')
    .select('id, target_type, target_id, report_id, is_csam_redacted')
    .eq('id', caseId)
    .maybeSingle();

  if (caseFetchErr) {
    return { error: caseFetchErr.message || 'Failed to load case.', success: null };
  }

  if (!caseRow) {
    return { error: 'Moderation case not found.', success: null };
  }

  if (caseRow.is_csam_redacted && !['superadmin', 'super_admin'].includes(user.role || '')) {
    return {
      error: 'Forbidden: CSAM legal-hold cases require Superadmin Safety Officer clearance.',
      success: null,
    };
  }

  // 2. Apply target side-effects & legal-hold checks BEFORE mutating case/action state
  const effect = await applyTargetModerationDecision({
    supabase,
    actorId: user.id,
    caseId,
    targetType: caseRow.target_type,
    targetId: caseRow.target_id,
    reportId: caseRow.report_id,
    isCsamRedacted: caseRow.is_csam_redacted,
    rationale,
    action,
  });

  if (!effect.ok) {
    return { error: effect.error || 'Failed to apply moderation side-effect.', success: null };
  }

  // 3. Record moderation action
  const { error: actionErr } = await supabase.from('moderation_actions').insert({
    case_id: caseId,
    moderator_id: user.id,
    action,
    rationale,
  });

  if (actionErr) return { error: actionErr.message, success: null };

  // 4. Advance moderation case status
  const newStatus = action === 'escalate' ? 'escalated' : 'decided';
  const { error: caseUpdateErr } = await supabase
    .from('moderation_cases')
    .update({ status: newStatus, decided_at: new Date().toISOString() })
    .eq('id', caseId);

  if (caseUpdateErr) {
    return { error: caseUpdateErr.message, success: null };
  }

  // 5. Append audit log
  const { error: auditErr } = await supabase.from('audit_logs').insert({
    actor_id: user.id,
    action: `moderation_${action}`,
    entity_type: auditEntityTypeForTarget(caseRow.target_type),
    entity_id: caseRow.target_id,
    metadata: { case_id: caseId, action, rationale },
  });

  if (auditErr) {
    return { error: auditErr.message, success: null };
  }

  safeRevalidatePath('/moderation');
  safeRevalidatePath('/moderation/cases');
  return { error: null, success: `Action '${action}' recorded.` };
}

export async function resolveAppealAction(
  _prev: ModerationActionState,
  formData: FormData,
): Promise<ModerationActionState> {
  const caseId = String(formData.get('caseId') ?? '').trim();
  const decision = String(formData.get('decision') ?? '').trim() as 'upheld' | 'overturned';
  const rationale = String(formData.get('rationale') ?? '').trim() || null;

  if (!caseId) return { error: 'Missing case ID.', success: null };
  if (!['upheld', 'overturned'].includes(decision))
    return { error: 'Invalid decision.', success: null };

  const user = await getStaffUser('moderator');
  if (!user) return { error: 'Moderator authorization required.', success: null };

  const supabase = await createServiceSupabaseClient();
  if (!supabase) return { error: 'Service unavailable.', success: null };

  const { data: caseRow, error: caseFetchErr } = await supabase
    .from('moderation_cases')
    .select('id, target_type, target_id, appeal_status, appellant_id, is_csam_redacted')
    .eq('id', caseId)
    .maybeSingle();

  if (caseFetchErr) return { error: caseFetchErr.message || 'Failed to load case.', success: null };
  if (!caseRow) return { error: 'Case not found.', success: null };

  if (caseRow.is_csam_redacted) {
    return {
      error: 'Forbidden: CSAM legal-hold cases cannot be appealed or overturned.',
      success: null,
    };
  }

  const targetOwnerId = await resolveTargetOwnerId(
    supabase,
    caseRow.target_type,
    caseRow.target_id,
    caseRow.appellant_id
  );
  if (
    (caseRow.appellant_id && caseRow.appellant_id === user.id) ||
    (targetOwnerId && targetOwnerId === user.id)
  ) {
    return {
      error: 'Forbidden: staff cannot adjudicate appeals on their own content or appeals.',
      success: null,
    };
  }

  const { data: priorActions, error: priorActionsErr } = await supabase
    .from('moderation_actions')
    .select('moderator_id')
    .eq('case_id', caseId)
    .order('created_at', { ascending: false });

  if (priorActionsErr) {
    return {
      error: priorActionsErr.message || 'Failed to inspect moderation history.',
      success: null,
    };
  }

  const priorModeratorIds: string[] = Array.from(
    new Set(
      (priorActions ?? [])
        .map((row: any) => row?.moderator_id)
        .filter((id: unknown): id is string => typeof id === 'string' && id.length > 0)
    )
  );
  const originalModeratorId = priorModeratorIds[0] ?? null;

  if (priorModeratorIds.includes(user.id)) {
    return {
      error: 'Two-person rule violation: prior moderator cannot adjudicate this appeal.',
      success: null,
    };
  }

  const policy = new AppealPolicy();
  const appealState = (caseRow.appeal_status || 'none') as AppealState;
  const appealRecord: AppealRecord = {
    id: caseRow.id,
    caseId: caseRow.id,
    appellantId: caseRow.appellant_id || targetOwnerId || '',
    originalModeratorId,
    priorModeratorIds,
    reviewModeratorId: null,
    state: appealState,
    isCsamRedacted: Boolean(caseRow.is_csam_redacted),
  };

  let resolvedAppeal: AppealRecord;
  try {
    if (appealState === 'submitted') {
      if (!policy.canAssignReviewer(appealRecord, user.id)) {
        return { error: 'Forbidden: appeal is not eligible for review by this moderator.', success: null };
      }
      resolvedAppeal = policy.resolve(
        { ...appealRecord, reviewModeratorId: user.id, state: 'under_review' },
        decision === 'overturned',
        user.id
      );
    } else if (appealState === 'under_review') {
      resolvedAppeal = policy.resolve(appealRecord, decision === 'overturned', user.id);
    } else {
      return { error: 'Appeal must be submitted or under_review before resolving.', success: null };
    }
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Appeal resolution failed.', success: null };
  }

  // Execute restoration side-effect BEFORE mutating case appeal status
  if (resolvedAppeal.state === 'overturned') {
    const restore = await applyTargetModerationDecision({
      supabase,
      actorId: user.id,
      caseId,
      targetType: caseRow.target_type,
      targetId: caseRow.target_id,
      appellantId: caseRow.appellant_id,
      isCsamRedacted: caseRow.is_csam_redacted,
      rationale,
      action: 'allow',
    });
    if (!restore.ok) {
      return { error: restore.error || 'Failed to restore overturned content.', success: null };
    }
  }

  const nowIso = new Date().toISOString();
  const { error: caseUpdateErr } = await supabase
    .from('moderation_cases')
    .update({
      appeal_status: resolvedAppeal.state,
      appeal_rationale: rationale,
      appeal_decided_by: user.id,
      appeal_decided_at: nowIso,
      status: 'decided',
    })
    .eq('id', caseId);

  if (caseUpdateErr) {
    return { error: caseUpdateErr.message, success: null };
  }

  const notifRes = await recordAppealOutcomeNotification({
    supabase,
    actorId: user.id,
    caseId,
    targetType: caseRow.target_type,
    targetId: caseRow.target_id,
    appellantId: caseRow.appellant_id,
    decision: resolvedAppeal.state as 'upheld' | 'overturned',
    rationale,
  });

  if (!notifRes.ok) {
    console.warn('[moderation/actions] Failed to record appeal outcome notification after deciding case:', {
      caseId,
      error: notifRes.error,
    });
  }

  const { error: auditErr } = await supabase.from('audit_logs').insert({
    actor_id: user.id,
    action: `appeal_${resolvedAppeal.state}`,
    entity_type: 'moderation_cases',
    entity_id: caseId,
    metadata: {
      decision: resolvedAppeal.state,
      rationale,
      original_moderator_id: originalModeratorId,
      prior_moderator_ids: priorModeratorIds,
    },
  });

  if (auditErr) {
    return { error: auditErr.message, success: null };
  }

  safeRevalidatePath('/moderation/appeals');
  return { error: null, success: `Appeal ${resolvedAppeal.state}.` };
}

export interface ModeratorApplicationData {
  fullName: string;
  email: string;
  country: string;
  experience: string;
  reasons: string;
  dialects: string[];
}

export async function submitModeratorApplicationAction(
  data: ModeratorApplicationData
): Promise<{ success: boolean; error: string | null }> {
  if (!data.fullName || !data.email || !data.country) {
    return { success: false, error: 'Full name, email, and country are required.' };
  }

  const { getCurrentUser } = await import('../supabase/server');
  const user = await getCurrentUser();
  const serviceClient = await createServiceSupabaseClient();
  if (!serviceClient) {
    return { success: false, error: 'Database service unavailable.' };
  }

  const { error } = await serviceClient.from('audit_logs').insert({
    actor_id: user?.id || null,
    action: 'moderator_application_submitted',
    entity_type: 'moderator_applications',
    entity_id: user?.id || null,
    metadata: {
      fullName: data.fullName,
      email: data.email,
      country: data.country,
      experience: data.experience,
      reasons: data.reasons,
      dialects: data.dialects,
      submittedAt: new Date().toISOString(),
    },
  });

  if (error) {
    return { success: false, error: error.message };
  }

  return { success: true, error: null };
}
