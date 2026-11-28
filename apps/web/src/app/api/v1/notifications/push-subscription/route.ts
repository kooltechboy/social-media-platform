import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseServerClient, getCurrentUser } from '../../../../../lib/supabase/server';
import {
  savePushSubscription,
  deletePushSubscription,
  listUserPushSubscriptions,
} from '../../../../../lib/pwa/pushSubscription';

export const dynamic = 'force-dynamic';

const PushSubscriptionSchema = z.object({
  endpoint: z.string().url().max(2048),
  expirationTime: z.number().nullable().optional(),
  keys: z.object({
    p256dh: z.string().min(16).max(512),
    auth: z.string().min(8).max(256),
  }),
  platform: z.string().max(64).optional(),
});

const DeletePushSubscriptionSchema = z.object({
  endpoint: z.string().url().max(2048).optional(),
});

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { error: 'Unauthorized', message: 'Authentication required' },
      { status: 401 }
    );
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ error: 'Database service unavailable' }, { status: 503 });
  }

  const result = await listUserPushSubscriptions(supabase, user.id);
  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: 500 });
  }

  return NextResponse.json({ subscriptions: result.subscriptions });
}

export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { error: 'Unauthorized', message: 'Authentication required' },
      { status: 401 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const parsed = PushSubscriptionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid PushSubscription payload', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ error: 'Database service unavailable' }, { status: 503 });
  }

  const { endpoint, expirationTime = null, keys, platform } = parsed.data;
  const userAgent = request.headers.get('user-agent')?.slice(0, 500) || undefined;

  const result = await savePushSubscription(
    supabase,
    user.id,
    { endpoint, expirationTime, keys },
    { platform, userAgent }
  );

  if (!result.ok) {
    return NextResponse.json({ error: result.error || 'Failed to save push subscription' }, { status: 500 });
  }

  return NextResponse.json({ success: true }, { status: 201 });
}

export async function DELETE(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { error: 'Unauthorized', message: 'Authentication required' },
      { status: 401 }
    );
  }

  let endpoint: string | undefined;
  try {
    const text = await request.text();
    if (text.trim()) {
      const parsed = DeletePushSubscriptionSchema.safeParse(JSON.parse(text));
      if (!parsed.success) {
        return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
      }
      endpoint = parsed.data.endpoint;
    }
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ error: 'Database service unavailable' }, { status: 503 });
  }

  const result = await deletePushSubscription(supabase, user.id, endpoint);
  if (!result.ok) {
    return NextResponse.json({ error: result.error || 'Failed to delete push subscription' }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
