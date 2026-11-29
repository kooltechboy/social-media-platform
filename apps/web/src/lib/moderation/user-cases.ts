import type { SupabaseClient } from '@supabase/supabase-js';

export interface UserModerationCaseSummary {
  id: string;
  target_type: string;
  target_id: string;
  status: string;
  priority: string;
  appeal_status: string;
  appeal_rationale: string | null;
  appeal_submitted_at: string | null;
  appeal_decided_at: string | null;
  created_at: string;
  decided_at: string | null;
}

/**
 * Fetches non-CSAM moderation cases belonging to the authenticated user
 * across all supported UGC target types (`post`, `comment`, `video`, `media_asset`, `message`, `profile`).
 * CSAM-redacted cases (`is_csam_redacted = true`) are strictly excluded.
 */
export async function fetchUserModerationCases(
  serviceClient: SupabaseClient,
  userId: string
): Promise<{ cases: UserModerationCaseSummary[]; error: string | null }> {
  try {
    const [postsRes, commentsRes, videosRes, assetsRes, messagesRes] = await Promise.all([
      serviceClient
        .from('posts')
        .select('id')
        .or(`author_id.eq.${userId},created_by_user_id.eq.${userId}`)
        .limit(200),
      serviceClient
        .from('comments')
        .select('id')
        .or(`author_id.eq.${userId},created_by_user_id.eq.${userId}`)
        .limit(200),
      serviceClient.from('videos').select('id').eq('creator_id', userId).limit(200),
      serviceClient.from('media_assets').select('id').eq('owner_id', userId).limit(200),
      serviceClient.from('messages').select('id').eq('sender_id', userId).limit(200),
    ]);

    const ownedByType: Record<string, Set<string>> = {
      post: new Set((postsRes.data ?? []).map((r: any) => String(r.id))),
      comment: new Set((commentsRes.data ?? []).map((r: any) => String(r.id))),
      video: new Set((videosRes.data ?? []).map((r: any) => String(r.id))),
      media_asset: new Set((assetsRes.data ?? []).map((r: any) => String(r.id))),
      message: new Set((messagesRes.data ?? []).map((r: any) => String(r.id))),
      profile: new Set([userId]),
    };

    const orClauses: string[] = [
      `appellant_id.eq.${userId}`,
      `and(target_type.eq.profile,target_id.eq.${userId})`,
    ];

    for (const [type, idSet] of Object.entries(ownedByType)) {
      if (type === 'profile' || idSet.size === 0) continue;
      const ids = Array.from(idSet).slice(0, 100);
      orClauses.push(`and(target_type.eq.${type},target_id.in.(${ids.join(',')}))`);
    }

    const { data, error } = await serviceClient
      .from('moderation_cases')
      .select(
        'id, target_type, target_id, status, priority, appeal_status, appeal_rationale, appeal_submitted_at, appeal_decided_at, created_at, decided_at, appellant_id, is_csam_redacted'
      )
      .eq('is_csam_redacted', false)
      .or(orClauses.join(','))
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      return { cases: [], error: error.message || 'Failed to load moderation cases.' };
    }

    const cases = ((data ?? []) as any[])
      .filter((c) => {
        if (c.is_csam_redacted) return false;
        if (c.appellant_id === userId) return true;
        const set = ownedByType[c.target_type];
        return Boolean(set && set.has(String(c.target_id)));
      })
      .map((c) => ({
        id: String(c.id),
        target_type: String(c.target_type),
        target_id: String(c.target_id),
        status: String(c.status),
        priority: String(c.priority ?? 'medium'),
        appeal_status: String(c.appeal_status ?? 'none'),
        appeal_rationale: c.appeal_rationale ?? null,
        appeal_submitted_at: c.appeal_submitted_at ?? null,
        appeal_decided_at: c.appeal_decided_at ?? null,
        created_at: String(c.created_at),
        decided_at: c.decided_at ?? null,
      }));

    return { cases, error: null };
  } catch (err) {
    return {
      cases: [],
      error: err instanceof Error ? err.message : 'Unable to load moderation cases.',
    };
  }
}
