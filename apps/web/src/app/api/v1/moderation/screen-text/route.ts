import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createServiceSupabaseClient, getCurrentUser } from '@/lib/supabase/server';
import { ensureUserProfile } from '@/lib/auth/user-sync';
import { queueAutomatedReviewCase, screenPublishText } from '@/lib/moderation/publish-safety';
import { checkRateLimit, getRateLimitHeaders } from '@/lib/rate-limit/sliding-window';

export const dynamic = 'force-dynamic';

const ScreenTextSchema = z.object({
  surface: z.enum(['post', 'comment', 'video', 'message']),
  text: z.string().max(10000),
  urls: z.array(z.string().max(2048)).max(20).optional(),
});

export async function POST(request: NextRequest) {
  const serviceClient = await createServiceSupabaseClient();
  if (!serviceClient) {
    return NextResponse.json({ status: 'rejected', error: 'Database service unavailable.' }, { status: 503 });
  }

  let userId: string | null = null;
  const authHeader = request.headers.get('authorization') || request.headers.get('Authorization');
  const bearerMatch = authHeader?.match(/^Bearer\s+(.+)$/i);

  if (bearerMatch) {
    const token = bearerMatch[1].trim();
    if (!token) {
      return NextResponse.json({ status: 'rejected', error: 'Unauthorized' }, { status: 401 });
    }
    const { data: tokenData, error: tokenErr } = await serviceClient.auth.getUser(token);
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

  try {
    const { data: account } = await serviceClient
      .from('accounts')
      .select('status')
      .or(`profile_id.eq.${userId},id.eq.${userId}`)
      .maybeSingle();

    if (account && account.status && account.status !== 'active') {
      return NextResponse.json(
        { status: 'rejected', decision: 'restrict', error: 'Account is suspended and cannot publish content.' },
        { status: 403 }
      );
    }
  } catch {
    // Continue if account lookup is unavailable
  }

  const rl = await checkRateLimit(`screen-text:${userId}`, 'api');
  if (!rl.success) {
    return NextResponse.json(
      { status: 'rejected', error: 'Too many requests. Please wait a moment.' },
      { status: 429, headers: getRateLimitHeaders(rl) }
    );
  }

  const { data: profileRow, error: profileErr } = await serviceClient
    .from('profiles')
    .select('ugc_terms_accepted_at')
    .eq('id', userId)
    .maybeSingle();

  if (profileErr) {
    return NextResponse.json(
      { status: 'rejected', error: 'Unable to verify Community Safety Guidelines status.' },
      { status: 500 }
    );
  }

  if (!profileRow?.ugc_terms_accepted_at) {
    return NextResponse.json(
      {
        status: 'terms_required',
        decision: 'restrict',
        error: 'Please accept the TUKUBI Community Safety Guidelines before publishing.',
      },
      { status: 403 }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ status: 'rejected', error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = ScreenTextSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { status: 'rejected', error: 'Invalid text screening payload.' },
      { status: 400 }
    );
  }

  const { surface, text, urls } = parsed.data;
  const screened = await screenPublishText({
    userId,
    surface,
    text,
    urls,
  });

  if (screened.csamDetected || screened.decision === 'restrict') {
    return NextResponse.json(
      {
        status: 'rejected',
        decision: 'restrict',
        csamDetected: screened.csamDetected,
        error: 'Content violates Tukubi Safety Policies.',
      },
      { status: 422 }
    );
  }

  if (screened.decision === 'review') {
    if (surface === 'message') {
      const s = screened.outcome.signals;
      if ((s.maliciousUrl ?? 0) >= 0.85 || (s.fraud ?? 0) >= 0.8 || (s.toxicity ?? 0) >= 0.85) {
        await queueAutomatedReviewCase({
          targetType: 'profile',
          targetId: userId,
          actorId: userId,
          outcome: screened.outcome,
        });
        return NextResponse.json(
          {
            status: 'rejected',
            decision: 'restrict',
            csamDetected: false,
            error: 'Message blocked by Tukubi Safety Policies due to suspected scam, phishing, or harmful content.',
          },
          { status: 422 }
        );
      }
    }

    return NextResponse.json(
      {
        status: 'review',
        decision: 'review',
        csamDetected: false,
        message: 'Content has been flagged for safety review.',
      },
      { status: 200 }
    );
  }

  return NextResponse.json(
    {
      status: 'allow',
      decision: 'allow',
      csamDetected: false,
    },
    { status: 200 }
  );
}
