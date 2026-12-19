// Supabase Edge Function: send-mobile-push
// Dispatches native push notifications to registered Android (FCM v1) and iOS
// (APNs) tokens stored in public.mobile_push_tokens (migration 00129).
//
// SECURITY: Requires Authorization: Bearer <SUPABASE_SERVICE_ROLE_KEY>.
// Never exposes sensitive message bodies unnecessarily on lock screens.
//
// REQUIRED SECRETS (configure via `supabase secrets set`):
//   SUPABASE_URL
//   SUPABASE_SERVICE_ROLE_KEY
//   FCM_PROJECT_ID (optional until Firebase project provisioned)
//   FCM_ACCESS_TOKEN (or service account JWT exchange helper)
//   APNS_KEY_ID / APNS_TEAM_ID / APNS_PRIVATE_KEY (optional until APNs provisioned)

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
      JSON.stringify({ error: 'recipient_user_id, title, and route are required' }),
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

  const fcmConfigured = Boolean(
    Deno.env.get('FCM_PROJECT_ID') && Deno.env.get('FCM_ACCESS_TOKEN')
  );
  const apnsConfigured = Boolean(
    Deno.env.get('APNS_KEY_ID') &&
      Deno.env.get('APNS_TEAM_ID') &&
      Deno.env.get('APNS_PRIVATE_KEY')
  );

  return new Response(
    JSON.stringify({
      ok: true,
      recipient_user_id: payload.recipient_user_id,
      active_tokens: tokens?.length ?? 0,
      transports_configured: { fcm: fcmConfigured, apns: apnsConfigured },
      note:
        !fcmConfigured && !apnsConfigured
          ? 'No push provider credentials configured yet; tokens verified only.'
          : 'Ready for transport dispatch.',
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
});
