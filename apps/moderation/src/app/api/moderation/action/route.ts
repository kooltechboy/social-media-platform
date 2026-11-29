import { NextRequest, NextResponse } from 'next/server';
import { createModerationSupabaseClient, createAnonSupabaseClient } from '../../../../lib/supabase/server';
import {
  applyTargetModerationDecision,
  auditEntityTypeForTarget,
} from '../../../../lib/moderation-effects';

type ModerationAction = 'remove' | 'restrict' | 'allow' | 'escalate';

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
    !['remove', 'restrict', 'allow', 'escalate'].includes(body.action)
  ) {
    return NextResponse.json({ error: 'Invalid payload.' }, { status: 400 });
  }

  // Authenticate the caller
  const { data: { user }, error: authErr } = await anonClient.auth.getUser();
  if (authErr || !user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  const { data: account, error: accountErr } = await serviceClient
    .from('accounts')
    .select('role, status')
    .or(`profile_id.eq.${user.id},id.eq.${user.id}`)
    .maybeSingle();

  if (accountErr) {
    return NextResponse.json({ error: accountErr.message || 'Account lookup failed.' }, { status: 500 });
  }

  if (
    !account ||
    account.status !== 'active' ||
    !['moderator', 'admin', 'management', 'superadmin', 'super_admin'].includes(account.role)
  ) {
    return NextResponse.json({ error: 'Forbidden. Moderator privileges required.' }, { status: 403 });
  }

  const action = body.action as ModerationAction;
  const rationale: string | null = typeof body.rationale === 'string' ? body.rationale.slice(0, 500) : null;

  // 1. Fetch the case details BEFORE executing side-effects or recording an action
  const { data: caseRow, error: caseFetchErr } = await serviceClient
    .from('moderation_cases')
    .select('id, target_type, target_id, report_id, is_csam_redacted')
    .eq('id', body.caseId)
    .maybeSingle();

  if (caseFetchErr) {
    return NextResponse.json({ error: caseFetchErr.message || 'Failed to load case.' }, { status: 500 });
  }

  if (!caseRow) {
    return NextResponse.json({ error: 'Moderation case not found.' }, { status: 404 });
  }

  if (caseRow.is_csam_redacted && !['superadmin', 'super_admin'].includes(account.role)) {
    return NextResponse.json(
      { error: 'Forbidden. CSAM legal-hold cases require Superadmin Safety Officer clearance.' },
      { status: 403 }
    );
  }

  // 2. Execute target side-effects & legal-hold checks BEFORE committing case/action state
  const effect = await applyTargetModerationDecision({
    supabase: serviceClient,
    actorId: user.id,
    caseId: body.caseId,
    targetType: caseRow.target_type,
    targetId: caseRow.target_id,
    reportId: caseRow.report_id,
    isCsamRedacted: caseRow.is_csam_redacted,
    rationale,
    action,
  });

  if (!effect.ok) {
    return NextResponse.json(
      { error: effect.error || 'Failed to execute moderation side-effect.' },
      { status: effect.status || 500 }
    );
  }

  // 3. Insert the moderation action record
  const { error: actionErr } = await serviceClient.from('moderation_actions').insert({
    case_id: body.caseId,
    moderator_id: user.id,
    action,
    rationale,
  });

  if (actionErr) {
    return NextResponse.json({ error: actionErr.message }, { status: 500 });
  }

  // 4. Update the case status
  const newStatus = action === 'escalate' ? 'escalated' : 'decided';
  const { error: caseUpdateErr } = await serviceClient
    .from('moderation_cases')
    .update({ status: newStatus, decided_at: new Date().toISOString() })
    .eq('id', body.caseId);

  if (caseUpdateErr) {
    return NextResponse.json({ error: caseUpdateErr.message }, { status: 500 });
  }

  // 5. Append-only audit log
  const { error: auditError } = await serviceClient.from('audit_logs').insert({
    action: `moderation_${action}`,
    entity_type: auditEntityTypeForTarget(caseRow.target_type),
    entity_id: caseRow.target_id,
    actor_id: user.id,
    metadata: { case_id: body.caseId, action, rationale },
  });
  if (auditError) return NextResponse.json({ error: auditError.message }, { status: 500 });

  return NextResponse.json({ ok: true, action, status: newStatus });
}
