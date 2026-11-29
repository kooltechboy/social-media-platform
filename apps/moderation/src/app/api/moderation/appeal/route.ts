import { NextRequest, NextResponse } from 'next/server';
import { AppealPolicy, type AppealRecord, type AppealState } from '@caribbean/trust-safety';
import { createModerationSupabaseClient, createAnonSupabaseClient } from '../../../../lib/supabase/server';
import {
  applyTargetModerationDecision,
  recordAppealOutcomeNotification,
} from '../../../../lib/moderation-effects';

export async function POST(req: NextRequest) {
  const anonClient = await createAnonSupabaseClient();
  const serviceClient = await createModerationSupabaseClient();
  if (!anonClient || !serviceClient) {
    return NextResponse.json({ error: 'Not configured.' }, { status: 503 });
  }

  const body = await req.json().catch(() => null);
  if (
    !body ||
    typeof body.caseId !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.caseId) ||
    !['upheld', 'overturned'].includes(body.decision)
  ) {
    return NextResponse.json({ error: 'Invalid payload.' }, { status: 400 });
  }

  // Authenticate the moderator caller
  const {
    data: { user },
    error: authErr,
  } = await anonClient.auth.getUser();
  if (authErr || !user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  // Verify active moderator/admin role (reject account === null or inactive accounts)
  const { data: account } = await serviceClient
    .from('accounts')
    .select('role, status')
    .or(`profile_id.eq.${user.id},id.eq.${user.id}`)
    .maybeSingle();

  if (
    !account ||
    account.status !== 'active' ||
    !['moderator', 'admin', 'management', 'superadmin', 'super_admin'].includes(account.role)
  ) {
    return NextResponse.json({ error: 'Forbidden. Moderator privileges required.' }, { status: 403 });
  }

  const decision = body.decision as 'upheld' | 'overturned';
  const rationale = typeof body.rationale === 'string' ? body.rationale.slice(0, 500) : null;

  // 1. Fetch the case details
  const { data: caseRow } = await serviceClient
    .from('moderation_cases')
    .select('id, target_type, target_id, appeal_status, appellant_id, is_csam_redacted, status')
    .eq('id', body.caseId)
    .maybeSingle();

  if (!caseRow) {
    return NextResponse.json({ error: 'Case not found.' }, { status: 404 });
  }

  // Statutory CSAM legal-hold cases cannot be appealed or overturned
  if (caseRow.is_csam_redacted) {
    return NextResponse.json(
      { error: 'Forbidden. CSAM legal-hold cases cannot be appealed or overturned.' },
      { status: 403 }
    );
  }

  // 2. Enforce two-person appeal rule via most recent prior moderation_actions row + AppealPolicy
  const { data: latestAction } = await serviceClient
    .from('moderation_actions')
    .select('moderator_id')
    .eq('case_id', body.caseId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  const originalModeratorId = latestAction?.moderator_id ?? null;
  if (originalModeratorId && user.id === originalModeratorId) {
    return NextResponse.json(
      { error: 'Forbidden. Appeal must be adjudicated by an independent moderator.' },
      { status: 403 }
    );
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
        return NextResponse.json(
          { error: 'Forbidden. Moderator cannot be assigned to adjudicate this appeal.' },
          { status: 403 }
        );
      }
      resolvedAppeal = policy.resolve(
        { ...appealRecord, reviewModeratorId: user.id, state: 'under_review' },
        decision === 'overturned',
        user.id
      );
    } else if (appealState === 'under_review') {
      resolvedAppeal = policy.resolve(appealRecord, decision === 'overturned', user.id);
    } else {
      return NextResponse.json(
        { error: 'Appeal must be submitted before it can be resolved.' },
        { status: 409 }
      );
    }
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Appeal resolution failed.' },
      { status: 403 }
    );
  }

  // 3. Update the appeal record on the case
  await serviceClient
    .from('moderation_cases')
    .update({
      appeal_status: resolvedAppeal.state,
      appeal_rationale: rationale,
      appeal_decided_by: user.id,
      appeal_decided_at: new Date().toISOString(),
      status: 'decided',
    })
    .eq('id', body.caseId);

  // 4. Side-effects: If overturned, restore content visibility across target types
  if (resolvedAppeal.state === 'overturned') {
    const restore = await applyTargetModerationDecision({
      supabase: serviceClient,
      actorId: user.id,
      caseId: body.caseId,
      targetType: caseRow.target_type,
      targetId: caseRow.target_id,
      appellantId: caseRow.appellant_id,
      isCsamRedacted: caseRow.is_csam_redacted,
      rationale,
      action: 'allow',
    });
    if (!restore.ok) {
      return NextResponse.json(
        { error: restore.error || 'Failed to restore content visibility.' },
        { status: restore.status || 500 }
      );
    }
  }

  await recordAppealOutcomeNotification({
    supabase: serviceClient,
    actorId: user.id,
    caseId: body.caseId,
    targetType: caseRow.target_type,
    targetId: caseRow.target_id,
    appellantId: caseRow.appellant_id,
    decision: resolvedAppeal.state as 'upheld' | 'overturned',
    rationale,
  });

  // 5. Audit log entry (using canonical 00006 columns)
  const { error: auditErr } = await serviceClient.from('audit_logs').insert({
    actor_id: user.id,
    action: `appeal_${resolvedAppeal.state}`,
    entity_type: 'moderation_cases',
    entity_id: body.caseId,
    metadata: {
      decision: resolvedAppeal.state,
      rationale,
      original_moderator_id: originalModeratorId,
    },
  });
  if (auditErr) {
    return NextResponse.json({ error: auditErr.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, decision: resolvedAppeal.state });
}
