'use server';

import { revalidatePath } from 'next/cache';
import {
  REPORT_REASONS,
  type ReportReason,
  type ReportTargetType,
} from '@caribbean/trust-safety';
import {
  createServiceSupabaseClient,
  createSupabaseServerClient,
  getAuthorizedUser,
  getCurrentUser,
} from '../supabase/server';
import { ensureUserProfile } from '../auth/user-sync';
import { logger } from '../logger';

const ALLOWED_TARGET_TYPES = new Set<ReportTargetType>([
  'post',
  'comment',
  'profile',
  'message',
  'community',
  'livestream',
  'video',
  'story',
  'product',
  'sound',
  'podcast',
]);

const ALLOWED_REASONS = new Set<ReportReason>(REPORT_REASONS);

const LEGACY_REASON_ALIASES: Record<string, ReportReason> = {
  inappropriate: 'other',
  inappropriate_content: 'other',
  violence: 'harassment',
  abuse: 'harassment',
  illegal: 'other',
  scam: 'scam_fraud',
  fraud: 'scam_fraud',
  hate: 'hate_speech',
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function safeRevalidatePath(path: string) {
  try {
    revalidatePath(path);
  } catch {
    // Graceful no-op outside active Next.js request store
  }
}

export async function normalizeReportReason(rawReason: string): Promise<ReportReason | null> {
  const clean = (rawReason || '').trim().toLowerCase();
  if (ALLOWED_REASONS.has(clean as ReportReason)) {
    return clean as ReportReason;
  }
  if (clean in LEGACY_REASON_ALIASES) {
    return LEGACY_REASON_ALIASES[clean];
  }
  return null;
}

export interface ReportContentResult {
  success: boolean;
  reportId?: string;
  caseId?: string;
  priority?: string;
  autoHidden?: boolean;
  duplicate?: boolean;
  error: string | null;
}

export async function reportContentAction(params: {
  targetType: ReportTargetType;
  targetId: string;
  reason: ReportReason;
  details?: string;
}): Promise<ReportContentResult> {
  const user = await getCurrentUser();
  if (!user) {
    return { success: false, error: 'Please sign in to submit a report.' };
  }

  if (!ALLOWED_TARGET_TYPES.has(params.targetType)) {
    return { success: false, error: 'Unsupported report target type.' };
  }

  const targetId = (params.targetId || '').trim();
  if (!targetId) {
    return { success: false, error: 'Target identifier is required.' };
  }

  if (!ALLOWED_REASONS.has(params.reason)) {
    return { success: false, error: 'Invalid report reason.' };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { success: false, error: 'Database is not configured.' };
  }

  await ensureUserProfile(supabase, {
    id: user.id,
    email: user.email,
    user_metadata: {
      username: user.username,
      display_name: user.displayName,
      avatar_url: user.avatarUrl,
    },
  });

  const cleanDetails = params.details?.trim() ? params.details.trim().slice(0, 2000) : null;

  const { data, error } = await supabase.rpc('submit_content_report', {
    p_target_type: params.targetType,
    p_target_id: targetId,
    p_reason: params.reason,
    p_details: cleanDetails,
  });

  if (error) {
    logger.error('[reportContentAction] submit_content_report RPC failed', error, {
      userId: user.id,
      targetType: params.targetType,
      targetId,
    });
    return { success: false, error: error.message || 'Failed to submit report. Please try again.' };
  }

  const payload = (data && typeof data === 'object' ? data : {}) as {
    report_id?: string;
    case_id?: string;
    priority?: string;
    auto_hidden?: boolean;
    duplicate?: boolean;
  };

  if (payload.auto_hidden) {
    safeRevalidatePath('/');
    safeRevalidatePath('/shorts');
  }
  safeRevalidatePath('/moderation');

  return {
    success: true,
    reportId: payload.report_id,
    caseId: payload.case_id,
    priority: payload.priority,
    autoHidden: Boolean(payload.auto_hidden),
    duplicate: Boolean(payload.duplicate),
    error: null,
  };
}

export async function acceptUgcTermsAction(version = '2026-11-28'): Promise<{
  success: boolean;
  acceptedAt?: string;
  version?: string;
  error: string | null;
}> {
  const user = await getCurrentUser();
  if (!user) {
    return { success: false, error: 'Please sign in to accept the Community Safety Guidelines.' };
  }

  const cleanVersion = (version || '2026-11-28').trim().slice(0, 20) || '2026-11-28';
  const acceptedAt = new Date().toISOString();

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { success: false, error: 'Database is not configured.' };
  }

  const { error } = await supabase
    .from('profiles')
    .update({
      ugc_terms_accepted_at: acceptedAt,
      ugc_terms_version: cleanVersion,
    })
    .eq('id', user.id);

  if (error) {
    return { success: false, error: error.message || 'Failed to save guideline acceptance.' };
  }

  const serviceClient = await createServiceSupabaseClient();
  if (serviceClient) {
    try {
      await serviceClient.from('audit_logs').insert({
        actor_id: user.id,
        action: 'ugc_terms.accepted',
        entity_type: 'profiles',
        entity_id: user.id,
        metadata: { version: cleanVersion, accepted_at: acceptedAt },
      });
    } catch {
      // Non-blocking audit log write
    }
  }

  safeRevalidatePath('/');
  return { success: true, acceptedAt, version: cleanVersion, error: null };
}

export type NcmecStatus =
  | 'pending_submission'
  | 'submitted'
  | 'false_positive_cleared'
  | 'closed_expired';

export async function recordNcmecSubmissionAction(params: {
  incidentId: string;
  ncmecStatus: NcmecStatus;
  ncmecReportId?: string;
  notes?: string;
}): Promise<{ success: boolean; error: string | null }> {
  const auth = await getAuthorizedUser(['superadmin', 'super_admin']);
  if (
    !auth.isLoggedIn ||
    !auth.isAuthorized ||
    !auth.user ||
    !['superadmin', 'super_admin'].includes(auth.role)
  ) {
    return { success: false, error: 'Forbidden: Superadmin Safety Officer clearance required.' };
  }

  if (!UUID_REGEX.test(params.incidentId || '')) {
    return { success: false, error: 'Invalid incident ID.' };
  }

  if (
    !['pending_submission', 'submitted', 'false_positive_cleared', 'closed_expired'].includes(
      params.ncmecStatus
    )
  ) {
    return { success: false, error: 'Invalid NCMEC workflow status.' };
  }

  const cleanReportId = params.ncmecReportId?.trim() || null;
  if (params.ncmecStatus === 'submitted' && !cleanReportId) {
    return { success: false, error: 'NCMEC CyberTipline Report ID is required when marking submitted.' };
  }

  const serviceClient = await createServiceSupabaseClient();
  if (!serviceClient) {
    return { success: false, error: 'Service unavailable.' };
  }

  const { data: incident, error: fetchErr } = await serviceClient
    .from('csam_incident_reports')
    .select('id, legal_hold_until, ncmec_status, ncmec_report_id')
    .eq('id', params.incidentId)
    .maybeSingle();

  if (fetchErr || !incident) {
    return { success: false, error: 'CSAM incident report not found.' };
  }

  if (
    params.ncmecStatus === 'closed_expired' &&
    incident.legal_hold_until &&
    new Date(incident.legal_hold_until) > new Date()
  ) {
    return {
      success: false,
      error: 'Cannot close incident while 90-day statutory preservation legal hold is active.',
    };
  }

  const nowIso = new Date().toISOString();
  const updatePayload: Record<string, unknown> = {
    ncmec_status: params.ncmecStatus,
    ncmec_report_id: cleanReportId ?? incident.ncmec_report_id ?? null,
  };
  if (params.ncmecStatus === 'submitted') {
    updatePayload.submitted_by = auth.user.id;
    updatePayload.submitted_at = nowIso;
  }

  const { error: updateErr } = await serviceClient
    .from('csam_incident_reports')
    .update(updatePayload)
    .eq('id', params.incidentId);

  if (updateErr) {
    return { success: false, error: updateErr.message || 'Failed to update NCMEC filing record.' };
  }

  const { error: auditErr } = await serviceClient.from('audit_logs').insert({
    actor_id: auth.user.id,
    action: 'csam.ncmec_status_updated',
    entity_type: 'csam_incident_reports',
    entity_id: params.incidentId,
    metadata: {
      previous_status: incident.ncmec_status,
      ncmec_status: params.ncmecStatus,
      ncmec_report_id: updatePayload.ncmec_report_id,
      notes: params.notes?.trim().slice(0, 500) || null,
    },
  });

  if (auditErr) {
    return { success: false, error: auditErr.message };
  }

  safeRevalidatePath('/admin/trust-safety/ncmec');
  return { success: true, error: null };
}
