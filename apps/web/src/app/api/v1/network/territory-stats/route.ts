import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '../../../../../lib/supabase/server';

export const dynamic = 'force-dynamic';

export interface TerritoryLiveCounts {
  members: number;
  posts: number;
  communities: number;
  businesses: number;
  events: number;
}

export interface NetworkTerritoryStatsResponse {
  available: boolean;
  source: 'supabase' | 'unconfigured';
  updatedAt: string;
  totals: {
    members: number;
    posts: number;
    communities: number;
    businesses: number;
    events: number;
    liveStreams: number;
  };
  territories: Record<string, TerritoryLiveCounts>;
}

function normalizeIso(raw?: string | null): string | null {
  if (!raw) return null;
  const upper = raw.trim().toUpperCase();
  if (!upper) return null;
  if (upper === 'CUR') return 'CUW';
  return upper;
}

function ensureBucket(
  map: Record<string, TerritoryLiveCounts>,
  iso: string
): TerritoryLiveCounts {
  if (!map[iso]) {
    map[iso] = { members: 0, posts: 0, communities: 0, businesses: 0, events: 0 };
  }
  return map[iso];
}

/**
 * GET /api/v1/network/territory-stats
 *
 * Returns real, anonymized aggregate counts per Caribbean territory from Supabase.
 * Respects RLS policies: only queries public profiles (is_private = false),
 * public identity rows (visibility = 'public'), public posts, and public
 * community/business/event listings. Never exposes PII or synthetic fallback metrics.
 */
export async function GET() {
  const supabase = await createSupabaseServerClient();
  const updatedAt = new Date().toISOString();

  if (!supabase) {
    const payload: NetworkTerritoryStatsResponse = {
      available: false,
      source: 'unconfigured',
      updatedAt,
      totals: { members: 0, posts: 0, communities: 0, businesses: 0, events: 0, liveStreams: 0 },
      territories: {},
    };
    return NextResponse.json(payload, { status: 200 });
  }

  try {
    const [
      countriesRes,
      profilesRes,
      totalProfilesRes,
      identityRes,
      postsRes,
      totalPostsRes,
      communitiesRes,
      totalCommunitiesRes,
      businessesRes,
      totalBusinessesRes,
      eventsRes,
      totalEventsRes,
      liveRes,
    ] = await Promise.all([
      supabase.from('countries').select('id, iso_code'),
      supabase
        .from('profiles')
        .select('id, origin_country_id')
        .eq('is_private', false)
        .neq('status', 'suspended')
        .not('origin_country_id', 'is', null)
        .limit(5000),
      supabase
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .eq('is_private', false)
        .neq('status', 'suspended'),
      supabase
        .from('profile_identity')
        .select('profile_id, origin_country_iso')
        .eq('visibility', 'public')
        .not('origin_country_iso', 'is', null)
        .limit(5000),
      supabase
        .from('posts')
        .select('country_id')
        .eq('visibility', 'public')
        .not('country_id', 'is', null)
        .limit(5000),
      supabase
        .from('posts')
        .select('id', { count: 'exact', head: true })
        .eq('visibility', 'public'),
      supabase
        .from('communities')
        .select('country_iso')
        .not('country_iso', 'is', null)
        .limit(5000),
      supabase.from('communities').select('id', { count: 'exact', head: true }),
      supabase
        .from('businesses')
        .select('country_iso')
        .not('country_iso', 'is', null)
        .limit(5000),
      supabase.from('businesses').select('id', { count: 'exact', head: true }),
      supabase
        .from('events')
        .select('country_iso')
        .not('country_iso', 'is', null)
        .limit(5000),
      supabase.from('events').select('id', { count: 'exact', head: true }),
      supabase.from('livestreams').select('id', { count: 'exact', head: true }).eq('state', 'live'),
    ]);

    const countryIdToIso = new Map<string, string>();
    for (const c of countriesRes.data || []) {
      const row = c as { id?: string; iso_code?: string };
      const iso = normalizeIso(row.iso_code);
      if (row.id && iso) countryIdToIso.set(row.id, iso);
    }

    const territories: Record<string, TerritoryLiveCounts> = {};
    const countedProfileIds = new Set<string>();

    for (const row of identityRes.data || []) {
      const r = row as { profile_id?: string; origin_country_iso?: string | null };
      const iso = normalizeIso(r.origin_country_iso);
      if (iso && r.profile_id && !countedProfileIds.has(r.profile_id)) {
        countedProfileIds.add(r.profile_id);
        ensureBucket(territories, iso).members += 1;
      }
    }

    for (const row of profilesRes.data || []) {
      const r = row as { id?: string; origin_country_id?: string | null };
      const iso = r.origin_country_id ? countryIdToIso.get(r.origin_country_id) || null : null;
      if (iso && r.id && !countedProfileIds.has(r.id)) {
        countedProfileIds.add(r.id);
        ensureBucket(territories, iso).members += 1;
      }
    }

    for (const row of postsRes.data || []) {
      const r = row as { country_id?: string | null };
      const iso = r.country_id ? countryIdToIso.get(r.country_id) || null : null;
      if (iso) ensureBucket(territories, iso).posts += 1;
    }

    for (const row of communitiesRes.data || []) {
      const iso = normalizeIso((row as { country_iso?: string | null }).country_iso);
      if (iso) ensureBucket(territories, iso).communities += 1;
    }

    for (const row of businessesRes.data || []) {
      const iso = normalizeIso((row as { country_iso?: string | null }).country_iso);
      if (iso) ensureBucket(territories, iso).businesses += 1;
    }

    for (const row of eventsRes.data || []) {
      const iso = normalizeIso((row as { country_iso?: string | null }).country_iso);
      if (iso) ensureBucket(territories, iso).events += 1;
    }

    const payload: NetworkTerritoryStatsResponse = {
      available: true,
      source: 'supabase',
      updatedAt,
      totals: {
        members: totalProfilesRes.count ?? 0,
        posts: totalPostsRes.count ?? 0,
        communities: totalCommunitiesRes.count ?? 0,
        businesses: totalBusinessesRes.count ?? 0,
        events: totalEventsRes.count ?? 0,
        liveStreams: liveRes.count ?? 0,
      },
      territories,
    };

    return NextResponse.json(payload, {
      status: 200,
      headers: {
        'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300',
      },
    });
  } catch (err) {
    console.error('GET /api/v1/network/territory-stats error:', err);
    const payload: NetworkTerritoryStatsResponse = {
      available: false,
      source: 'supabase',
      updatedAt,
      totals: { members: 0, posts: 0, communities: 0, businesses: 0, events: 0, liveStreams: 0 },
      territories: {},
    };
    return NextResponse.json(payload, { status: 200 });
  }
}
