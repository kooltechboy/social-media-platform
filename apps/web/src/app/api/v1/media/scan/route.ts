import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  createServiceSupabaseClient,
  getCurrentUser,
} from '@/lib/supabase/server';
import { ensureUserProfile } from '@/lib/auth/user-sync';
import { scanAndPromoteQuarantinedMedia } from '@/lib/media/quarantine-scan-service';
import { checkRateLimit, getRateLimitHeaders } from '@/lib/rate-limit/sliding-window';

export const dynamic = 'force-dynamic';

const ScanRequestSchema = z.object({
  quarantinePath: z.string().min(1).max(512),
  targetBucket: z.string().min(1).max(40),
  surface: z.string().min(1).max(30),
  mediaKind: z.enum(['image', 'video', 'audio']),
  mimeType: z.string().min(3).max(100),
  originalFileName: z.string().max(255).optional(),
  posterQuarantinePath: z.string().min(1).max(512).optional(),
  posterMimeType: z.string().min(3).max(100).optional(),
});

export async function POST(request: NextRequest) {
  const serviceClient = await createServiceSupabaseClient();
  if (!serviceClient) {
    return NextResponse.json({ status: 'rejected', error: 'Database service unavailable.' }, { status: 503 });
  }

  // 1. Authenticate caller via Authorization: Bearer <token> OR cookie session
  let userId: string | null = null;
  let bearerToken: string | undefined;

  const authHeader = request.headers.get('authorization') || request.headers.get('Authorization');
  const bearerMatch = authHeader?.match(/^Bearer\s+(.+)$/i);

  if (bearerMatch) {
    bearerToken = bearerMatch[1].trim();
    if (!bearerToken) {
      return NextResponse.json({ status: 'rejected', error: 'Unauthorized' }, { status: 401 });
    }
    const { data: tokenData, error: tokenErr } = await serviceClient.auth.getUser(bearerToken);
    if (tokenErr || !tokenData?.user?.id) {
      return NextResponse.json({ status: 'rejected', error: 'Unauthorized' }, { status: 401 });
    }
    userId = tokenData.user.id;
    await ensureUserProfile(serviceClient, tokenData.user);
  } else {
    const sessionUser = await getCurrentUser();
    if (!sessionUser?.id) {
      return NextResponse.json({ status: 'rejected', error: 'Unauthorized' }, { status: 401 });
    }
    userId = sessionUser.id;
  }

  // 2. Reject suspended / deactivated accounts before scanning or promoting
  try {
    const { data: account } = await serviceClient
      .from('accounts')
      .select('status')
      .or(`profile_id.eq.${userId},id.eq.${userId}`)
      .maybeSingle();

    if (account && account.status && account.status !== 'active') {
      return NextResponse.json(
        { status: 'rejected', error: 'Account is suspended and cannot upload media.' },
        { status: 403 }
      );
    }
  } catch {
    // Continue if account lookup is unavailable
  }

  // 3. Rate limit check per authenticated user
  const rl = await checkRateLimit(`media-scan:${userId}`, 'api');
  if (!rl.success) {
    return NextResponse.json(
      { status: 'rejected', error: 'Too many media scan requests. Please wait a moment.' },
      { status: 429, headers: getRateLimitHeaders(rl) }
    );
  }

  // 4. Parse and validate JSON payload
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ status: 'rejected', error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = ScanRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { status: 'rejected', error: 'Invalid media scan payload.', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const forwardedFor = request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || '';
  const clientIp = forwardedFor.split(',')[0]?.trim() || null;

  const result = await scanAndPromoteQuarantinedMedia({
    serviceClient,
    userId,
    quarantinePath: parsed.data.quarantinePath,
    targetBucket: parsed.data.targetBucket,
    surface: parsed.data.surface,
    mediaKind: parsed.data.mediaKind,
    mimeType: parsed.data.mimeType,
    originalFileName: parsed.data.originalFileName,
    posterQuarantinePath: parsed.data.posterQuarantinePath,
    posterMimeType: parsed.data.posterMimeType,
    bearerToken,
    clientIp,
    userAgent: request.headers.get('user-agent'),
  });

  const { httpStatus, ...body } = result;
  return NextResponse.json(body, { status: httpStatus });
}
