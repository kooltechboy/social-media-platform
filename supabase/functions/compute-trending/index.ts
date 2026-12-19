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

  const supabaseAdmin = createClient(supabaseUrl, serviceKey);

  try {
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    const twentyFourHoursAgo = new Date(
      Date.now() - 24 * 60 * 60 * 1000
    ).toISOString();

    const { data: recentPosts, error: postsError } = await supabaseAdmin
      .from('posts')
      .select('cultural_tags, country_id, created_at')
      .gte('created_at', twentyFourHoursAgo)
      .is('deleted_at', null)
      .eq('is_hidden', false)
      .not('cultural_tags', 'is', null);

    if (postsError) {
      throw postsError;
    }

    const hashtagCounts: Record<string, { last2h: number; last24h: number }> =
      {};
    const cutoff2h = new Date(twoHoursAgo);

    for (const post of recentPosts || []) {
      const tags: string[] = post.cultural_tags || [];
      const isRecent = new Date(post.created_at) > cutoff2h;
      for (const rawTag of tags) {
        const tag = String(rawTag).trim().replace(/^#/, '');
        if (!tag) continue;
        if (!hashtagCounts[tag]) hashtagCounts[tag] = { last2h: 0, last24h: 0 };
        hashtagCounts[tag].last24h++;
        if (isRecent) hashtagCounts[tag].last2h++;
      }
    }

    const signals = Object.entries(hashtagCounts)
      .map(([tag, counts]) => ({
        territory_iso: null,
        signal_type: 'hashtag',
        entity_id: tag,
        entity_label: '#' + tag,
        score: counts.last2h * 3 + counts.last24h,
        post_count_last_2h: counts.last2h,
        post_count_last_24h: counts.last24h,
      }))
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 20);

    await supabaseAdmin
      .from('trending_signals')
      .delete()
      .eq('signal_type', 'hashtag')
      .is('territory_iso', null);

    if (signals.length > 0) {
      await supabaseAdmin.from('trending_signals').insert(signals);
    }

    return new Response(
      JSON.stringify({ success: true, signalsComputed: signals.length }),
      { headers: { 'Content-Type': 'application/json' } }
    );
  } catch (error: unknown) {
    console.error('Trending computation error:', error);
    const message = error instanceof Error ? error.message : 'Internal error';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
});
