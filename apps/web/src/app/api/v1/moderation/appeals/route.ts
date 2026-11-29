import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AppealPolicy } from '@caribbean/trust-safety';
import { createServiceSupabaseClient, getCurrentUser } from '@/lib/supabase/server';
import { fetchUserModerationCases } from '@/lib/moderation/user-cases';
import { logger } from '@/lib/logger';

export const dynamic = 'force-dynamic';

const AppealSubmissionSchema = z.object({
  caseId: z.string().uuid(),
  rationale: z
    .string()
    .trim()
    .min(5, 'Please provide a brief explanation for your appeal.')
    .max(1500, 'Appeal explanation must be 1500 characters or fewer.'),
});

async function isContentOwner(
  serviceClient: NonNullable<Awaited<ReturnType<typeof createServiceSupabaseClient>>>,
  targetType: string,
  targetId: string,
  userId: string
): Promise<boolean> {
  if (targetType === 'profile') {
    return targetId === userId;
  }
  if (targetType === 'post') {
    const { data } = await serviceClient
      .from('posts')
      .select('author_id, created_by_user_id')
      .eq('id', targetId)
      .maybeSingle();
    return Boolean(data && (data.author_id === userId || data.created_by_user_id === userId));
  }
  if (targetType === 'comment') {
    const { data } = await serviceClient
      .from('comments')
      .select('author_id, created_by_user_id')
      .eq('id', targetId)
      .maybeSingle();
    return Boolean(data && (data.author_id === userId || data.created_by_user_id === userId));
  }
  if (targetType === 'video') {
    const { data } = await serviceClient
      .from('videos')
      .select('creator_id')
      .eq('id', targetId)
      .maybeSingle();
    return Boolean(data && data.creator_id === userId);
  }
  if (targetType === 'media_asset') {
    const { data } = await serviceClient
      .from('media_assets')
      .select('owner_id')
      .eq('id', targetId)
      .maybeSingle();
    return Boolean(data && data.owner_id === userId);
  }
  if (targetType === 'message') {
    const { data } = await serviceClient
      .from('messages')
      .select('sender_id')
      .eq('id', targetId)
      .maybeSingle();
    return Boolean(data && data.sender_id === userId);
  }
  return false;
}

async function resolveAppealUserId(
  request: NextRequest,
  serviceClient: NonNullable<Awaited<ReturnType<typeof createServiceSupabaseClient>>>
): Promise<string | null> {
  const authHeader = request.headers.get('authorization') || request.headers.get('Authorization');
  const bearerMatch = authHeader?.match(/^Bearer\s+(.+)$/i);

  if (bearerMatch) {
    const token = bearerMatch[1].trim();
    if (!token) return null;
    const { data: tokenData, error: tokenErr } = await serviceClient.auth.getUser(token);
    if (tokenErr || !tokenData?.user?.id) return null;
    return tokenData.user.id;
  }

  const user = await getCurrentUser();
  return user?.id ?? null;
}

export async function GET(request: NextRequest) {
  const serviceClient = await createServiceSupabaseClient();
  if (!serviceClient) {
    return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
  }

  const userId = await resolveAppealUserId(request, serviceClient);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { cases, error } = await fetchUserModerationCases(serviceClient, userId);
  if (error) {
    return NextResponse.json({ error }, { status: 500 });
  }

  return NextResponse.json({ cases }, { status: 200 });
}

export async function POST(request: NextRequest) {
  const serviceClient = await createServiceSupabaseClient();
  if (!serviceClient) {
    return NextResponse.json({ error: 'Database service unavailable.' }, { status: 503 });
  }

  const userId = await resolveAppealUserId(request, serviceClient);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = AppealSubmissionSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid appeal payload.' },
      { status: 400 }
    );
  }

  const { caseId, rationale } = parsed.data;

  const { data: caseRow, error: caseErr } = await serviceClient
    .from('moderation_cases')
    .select('id, target_type, target_id, status, appeal_status, is_csam_redacted, appellant_id')
    .eq('id', caseId)
    .maybeSingle();

  if (caseErr || !caseRow) {
    return NextResponse.json({ error: 'Moderation case not found.' }, { status: 404 });
  }

  const ownsTarget = await isContentOwner(
    serviceClient,
    caseRow.target_type,
    caseRow.target_id,
    userId
  );

  if (!ownsTarget) {
    return NextResponse.json(
      { error: 'Forbidden: you can only appeal moderation actions on your own content.' },
      { status: 403 }
    );
  }

  if (caseRow.is_csam_redacted) {
    return NextResponse.json(
      { error: 'This decision is under statutory legal hold and is not eligible for appeal.' },
      { status: 403 }
    );
  }

  const policy = new AppealPolicy();
  if (
    !policy.canSubmitAppeal({
      appealState: caseRow.appeal_status ?? 'none',
      isCsamRedacted: Boolean(caseRow.is_csam_redacted),
    })
  ) {
    return NextResponse.json(
      { error: 'An appeal has already been submitted or decided for this case.' },
      { status: 409 }
    );
  }

  const nowIso = new Date().toISOString();
  const { data: updatedCase, error: updateErr } = await serviceClient
    .from('moderation_cases')
    .update({
      appeal_status: 'submitted',
      appeal_rationale: rationale,
      appellant_id: userId,
      appeal_submitted_at: nowIso,
      status: 'appealed',
    })
    .eq('id', caseId)
    .eq('appeal_status', 'none')
    .select('id')
    .maybeSingle();

  if (updateErr) {
    return NextResponse.json({ error: 'Failed to submit appeal.' }, { status: 500 });
  }

  if (!updatedCase) {
    return NextResponse.json(
      { error: 'An appeal has already been submitted or decided for this case.' },
      { status: 409 }
    );
  }

  const { error: auditErr } = await serviceClient.from('audit_logs').insert({
    actor_id: userId,
    action: 'appeal.submitted',
    entity_type: 'moderation_cases',
    entity_id: caseId,
    metadata: {
      target_type: caseRow.target_type,
      target_id: caseRow.target_id,
      submitted_at: nowIso,
    },
  });

  if (auditErr) {
    logger.error('[api/v1/moderation/appeals] Failed to insert audit_logs record', auditErr, {
      userId,
      caseId,
    });
  }

  return NextResponse.json(
    {
      ok: true,
      caseId,
      appealStatus: 'submitted',
      status: 'appealed',
    },
    { status: 200 }
  );
}
