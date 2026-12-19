// Supabase Edge Function: purge-deleted-accounts
// Fulfills 30-day scheduled account deletions from public.account_deletion_requests
// (migration 00116) for App Store Guideline 5.1.1(v) & Google Play compliance.
//
// SECURITY: Requires Authorization: Bearer <SUPABASE_SERVICE_ROLE_KEY>.
// Should be scheduled daily via pg_cron or Supabase Cron.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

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

  const supabase = createClient(supabaseUrl, serviceKey);
  const nowIso = new Date().toISOString();

  const { data: dueRequests, error: fetchError } = await supabase
    .from('account_deletion_requests')
    .select('id, user_id')
    .eq('status', 'scheduled')
    .lte('scheduled_deletion_at', nowIso)
    .limit(50);

  if (fetchError) {
    return new Response(JSON.stringify({ error: fetchError.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  let purged = 0;
  let errors = 0;

  for (const row of dueRequests ?? []) {
    try {
      await supabase
        .from('account_deletion_requests')
        .update({ status: 'processing' })
        .eq('id', row.id);

      const { error: deleteErr } = await supabase.auth.admin.deleteUser(
        row.user_id
      );
      if (deleteErr) throw deleteErr;

      await supabase
        .from('account_deletion_requests')
        .update({ status: 'completed', completed_at: new Date().toISOString() })
        .eq('id', row.id);

      purged++;
    } catch (err) {
      console.error('Failed to purge account deletion request:', row.id, err);
      await supabase
        .from('account_deletion_requests')
        .update({ status: 'scheduled' })
        .eq('id', row.id);
      errors++;
    }
  }

  return new Response(
    JSON.stringify({
      ok: true,
      due: dueRequests?.length ?? 0,
      purged,
      errors,
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
});
