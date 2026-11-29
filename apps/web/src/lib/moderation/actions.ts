'use server';

import { revalidatePath } from 'next/cache';
import { AppealPolicy, type AppealRecord, type AppealState } from '@caribbean/trust-safety';
import { createServiceSupabaseClient, getStaffUser } from '../supabase/server';
import {
  applyTargetModerationDecision,
  auditEntityTypeForTarget,
  recordAppealOutcomeNotification,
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

  // Fetch case details before recording action
  const { data: caseRow } = await supabase
    .from('moderation_cases')
    .select('id, target_type, target_id, report_id, is_csam_redacted')
    .eq('id', caseId)
    .maybeSingle();

  if (!caseRow) {
    return { error: 'Moderation case not found.', success: null };
  }

  if (caseRow.is_csam_redacted && !['superadmin', 'super_admin'].includes(user.role || '')) {
    return {
      error: 'Forbidden: CSAM legal-hold cases require Superadmin Safety Officer clearance.',
      success: null,
    };
  }

  const { error: actionErr } = await supabase.from('moderation_actions').insert({
    case_id: caseId,
    moderator_id: user.id,
    action,
    rationale,
  });

  if (actionErr) return { error: actionErr.message, success: null };

  const newStatus = action === 'escalate' ? 'escalated' : 'decided';
  await supabase
    .from('moderation_cases')
    .update({ status: newStatus, decided_at: new Date().toISOString() })
    .eq('id', caseId);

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

  const { data: caseRow } = await supabase
    .from('moderation_cases')
    .select('id, target_type, target_id, appeal_status, appellant_id, is_csam_redacted')
    .eq('id', caseId)
    .maybeSingle();

  if (!caseRow) return { error: 'Case not found.', success: null };

  if (caseRow.is_csam_redacted) {
    return {
      error: 'Forbidden: CSAM legal-hold cases cannot be appealed or overturned.',
      success: null,
    };
  }

  const { data: latestAction } = await supabase
    .from('moderation_actions')
    .select('moderator_id')
    .eq('case_id', caseId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  const originalModeratorId = latestAction?.moderator_id ?? null;
  if (originalModeratorId && user.id === originalModeratorId) {
    return {
      error: 'Two-person rule violation: original moderator cannot adjudicate this appeal.',
      success: null,
    };
  }

  const policy = new AppealPolicy();
  const appealState = (caseRow.appeal_status || 'none') as AppealState;
  const appealRecord: AppealRecord = {
    id: caseRow.id,
    caseId: caseRow.id,
    appellantId: caseRow.appellant_id || '',
    originalModeratorId,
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

  const nowIso = new Date().toISOString();
  await supabase
    .from('moderation_cases')
    .update({
      appeal_status: resolvedAppeal.state,
      appeal_rationale: rationale,
      appeal_decided_by: user.id,
      appeal_decided_at: nowIso,
      status: 'decided',
    })
    .eq('id', caseId);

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

  await recordAppealOutcomeNotification({
    supabase,
    actorId: user.id,
    caseId,
    targetType: caseRow.target_type,
    targetId: caseRow.target_id,
    appellantId: caseRow.appellant_id,
    decision: resolvedAppeal.state as 'upheld' | 'overturned',
    rationale,
  });

  const { error: auditErr } = await supabase.from('audit_logs').insert({
    actor_id: user.id,
    action: `appeal_${resolvedAppeal.state}`,
    entity_type: 'moderation_cases',
    entity_id: caseId,
    metadata: {
      decision: resolvedAppeal.state,
      rationale,
      original_moderator_id: originalModeratorId,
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
