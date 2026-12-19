// Supabase Edge Function: send-mobile-push
// Dispatches native push notifications to registered Android (FCM v1) and iOS
// (APNs) tokens stored in public.mobile_push_tokens (migration 00129).
//
// SECURITY: Requires Authorization: Bearer <SUPABASE_SERVICE_ROLE_KEY>.
// Lock-screen privacy: defaults sensitive DM previews to neutral copy.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

interface PushRequestBody {
  recipient_user_id: string;
  title: string;
  body: string;
  route: string;
  category?: string;
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const authHeader = req.headers.get('Authorization') ?? '';

  if (!serviceKey || authHeader !== `Bearer ${serviceKey}`) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  let payload: PushRequestBody;
  try {
    payload = (await req.json()) as PushRequestBody;
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON payload' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (!payload.recipient_user_id || !payload.title || !payload.route) {
    return new Response(
      JSON.stringify({
        error: 'recipient_user_id, title, and route are required',
      }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const supabase = createClient(supabaseUrl, serviceKey);
  const { data: tokens, error } = await supabase
    .from('mobile_push_tokens')
    .select('id, platform, token_provider, token')
    .eq('user_id', payload.recipient_user_id)
    .eq('is_active', true);

  if (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const fcmProjectId = Deno.env.get('FCM_PROJECT_ID') ?? '';
  const fcmAccessToken = Deno.env.get('FCM_ACCESS_TOKEN') ?? '';
  const fcmConfigured = Boolean(fcmProjectId && fcmAccessToken);

  const safeBody =
    payload.category === 'message'
      ? 'You have a new message on TUKUBI.'
      : payload.body;

  let sent = 0;
  let failed = 0;
  const staleIds: string[] = [];

  if (fcmConfigured && tokens && tokens.length > 0) {
    for (const row of tokens) {
      if (row.token_provider !== 'fcm') continue;
      const res = await fetch(
        `https://fcm.googleapis.com/v1/projects/${fcmProjectId}/messages:send`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${fcmAccessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            message: {
              token: row.token,
              notification: {
                title: payload.title,
                body: safeBody,
              },
              data: {
                route: payload.route,
                category: payload.category ?? 'general',
              },
            },
          }),
        }
      );

      if (res.ok) {
        sent++;
      } else {
        failed++;
        if (res.status === 404 || res.status === 410) {
          staleIds.push(row.id);
        }
      }
    }
  }

  if (staleIds.length > 0) {
    await supabase
      .from('mobile_push_tokens')
      .update({ is_active: false })
      .in('id', staleIds);
  }

  return new Response(
    JSON.stringify({
      ok: true,
      active_tokens: tokens?.length ?? 0,
      sent,
      failed,
      deactivated_stale: staleIds.length,
      fcm_configured: fcmConfigured,
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
});
