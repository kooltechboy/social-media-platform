import { type SupabaseClient } from '@supabase/supabase-js';
import { type FeedMode } from '@caribbean/social';
import { decodeCursor, encodeCursor } from '@caribbean/database';
import { CaribbeanFeedRanker, type CaribbeanGraphSignals } from '@caribbean/recommendations';
import { cacheGet, cacheSet, cacheDeletePattern } from '../cache/redis-cache';

export interface RankedFeedResult {
  data: any[] | null;
  nextCursor?: string;
  error?: any;
}

export async function buildRankedFeed(
  userId: string,
  mode: FeedMode,
  supabase: SupabaseClient,
  cursor?: string,
  options?: { skipCache?: boolean }
): Promise<RankedFeedResult> {
  const isTest = process.env.NODE_ENV === 'test';
  const shouldCache = !isTest && !options?.skipCache;
  const cacheKey = `feed:${userId}:${mode}:${cursor || 'head'}`;

  if (shouldCache) {
    try {
      const cached = await cacheGet<RankedFeedResult>(cacheKey);
      if (cached && cached.data) {
        return cached;
      }
    } catch {
      // Non-blocking cache lookup failure
    }
  }

  try {
    // 1. Check Feature Flag
    const { data: flagData } = await supabase
      .from('feature_flags')
      .select('is_enabled')
      .eq('flag_name', 'new_feed_algorithm')
      .maybeSingle();
      
    const isEnabled = flagData?.is_enabled ?? false;

    // 2. Determine if we should rank & fetch muted authors
    const isRankableMode = mode === 'for_you' || mode === 'caribbean';
    const shouldRank = isEnabled && isRankableMode;
    const limitCount = shouldRank ? 60 : 30;

    const { data: muteRows } = await supabase
      .from('mutes')
      .select('muted_profile_id')
      .eq('profile_id', userId)
      .in('scope', ['posts', 'everywhere']);

    const mutedAuthorIds = Array.from(
      new Set(
        (muteRows ?? [])
          .map((row: any) => row?.muted_profile_id)
          .filter((id: unknown): id is string => typeof id === 'string' && id.length > 0)
      )
    );
    const mutedAuthorSet = new Set<string>(mutedAuthorIds);
    const safeMutedIds = mutedAuthorIds.filter((id) => /^[0-9a-zA-Z_-]+$/.test(id));

    // 3. Build the base query
    let postQuery = supabase
      .from('posts')
      .select(`
        id, author_id, content, created_at, media_urls, cultural_tags, likes_count, comments_count, shares_count, 
        country_id, community_id, is_official, is_pinned, official_content_type, page_id, link_preview, is_hidden,
        profiles:profiles!posts_author_id_fkey(display_name, username, avatar_url, is_verified, is_official),
        businesses:businesses!posts_page_id_fkey(id, name, slug, avatar_url, is_verified)
      `)
      .eq('is_hidden', false)
      .order('created_at', { ascending: false })
      .limit(limitCount);

    if (cursor) {
      const decoded = decodeCursor(cursor);
      postQuery = postQuery.lt('created_at', decoded.sortKey);
    }

    // Apply status filter: published or null (not scheduled/draft/deleted)
    postQuery = postQuery.or('post_status.is.null,post_status.eq.published');

    // Inviolable Rule: Exclude all posts from Bravo Tester and Alpha Tester
    postQuery = postQuery.not('author_id', 'in', '("a5df3d20-e923-4995-ab94-544fef75a751","7102174d-57f0-4140-bbba-5ac21455d777")');

    // Exclude muted authors from public.mutes
    if (safeMutedIds.length > 0) {
      postQuery = postQuery.not(
        'author_id',
        'in',
        `(${safeMutedIds.map((id) => `"${id}"`).join(',')})`
      );
    }

    // Apply mode filters
    if (mode === 'following') {
      const [followsRes, pageFollowsRes] = await Promise.all([
        supabase.from('follows').select('following_id').eq('follower_id', userId),
        supabase.from('page_followers').select('page_id').eq('user_id', userId),
      ]);
      const followingIds = followsRes.data?.map((f: any) => f.following_id).filter(Boolean) || [];
      const followedPageIds = pageFollowsRes.data?.map((pf: any) => pf.page_id).filter(Boolean) || [];

      if (followingIds.length > 0 && followedPageIds.length > 0) {
        postQuery = postQuery.or(`author_id.in.(${followingIds.join(',')}),page_id.in.(${followedPageIds.join(',')})`);
      } else if (followingIds.length > 0) {
        postQuery = postQuery.in('author_id', followingIds);
      } else if (followedPageIds.length > 0) {
        postQuery = postQuery.in('page_id', followedPageIds);
      } else {
        postQuery = postQuery.in('author_id', ['00000000-0000-0000-0000-000000000000']);
      }
    } else if (mode === 'friends') {
      const { data: f1 } = await supabase.from('friendships').select('addressee_id').eq('requester_id', userId).eq('status', 'accepted');
      const { data: f2 } = await supabase.from('friendships').select('requester_id').eq('addressee_id', userId).eq('status', 'accepted');
      const friendIds = [...(f1?.map((f: any) => f.addressee_id) || []), ...(f2?.map((f: any) => f.requester_id) || [])];
      if (friendIds.length > 0) {
        postQuery = postQuery.in('author_id', friendIds);
      } else {
        postQuery = postQuery.in('author_id', ['00000000-0000-0000-0000-000000000000']);
      }
    } else if (mode === 'caribbean') {
      postQuery = postQuery.or('country_id.not.is.null,cultural_tags.cs.{"caribbean"}');
    } else if (mode === 'communities') {
      const { data: memberships } = await supabase
        .from('community_members')
        .select('community_id')
        .eq('profile_id', userId)
        .eq('membership_status', 'active');
      const communityIds = memberships?.map((m: any) => m.community_id).filter(Boolean) || [];

      if (communityIds.length > 0) {
        postQuery = postQuery.in('community_id', communityIds);
      } else {
        // Show posts from public communities so new users can discover hubs
        postQuery = postQuery.not('community_id', 'is', null);
      }
    } else if (mode === 'favorites') {
      const { data: favs } = await supabase
        .from('user_favorites')
        .select('target_id')
        .eq('user_id', userId);
      const favIds = favs?.map((f: any) => f.target_id) || [];
      if (favIds.length > 0) {
        postQuery = postQuery.in('author_id', favIds);
      } else {
        postQuery = postQuery.in('author_id', ['00000000-0000-0000-0000-000000000000']);
      }
    } else if (mode === 'pages') {
      // True Page publishing filter
      postQuery = postQuery.not('page_id', 'is', null);
    } else if (mode === 'creators') {
      // Creator publishing filter: bounded to top 100 recent/verified creators to prevent table-scan & URL overflow (P0-002)
      const { data: creators } = await supabase
        .from('creator_accounts')
        .select('profile_id')
        .order('created_at', { ascending: false })
        .limit(100);
      const creatorProfileIds = creators?.map((c: any) => c.profile_id).filter(Boolean) || [];
      if (creatorProfileIds.length > 0) {
        postQuery = postQuery.in('author_id', creatorProfileIds);
      }
    } else if (mode === 'official') {
      // Official TUKUBI platform announcements & updates
      postQuery = postQuery.eq('is_official', true);
    } else if (mode === 'for_you') {
      const [followsRes, pageFollowsRes] = await Promise.all([
        supabase.from('follows').select('following_id').eq('follower_id', userId),
        supabase.from('page_followers').select('page_id').eq('user_id', userId),
      ]);
      const followingIds = followsRes.data?.map((f: any) => f.following_id).filter(Boolean) || [];
      const followedPageIds = pageFollowsRes.data?.map((pf: any) => pf.page_id).filter(Boolean) || [];

      // In for_you, always include the author's own posts, followed accounts, followed pages, Caribbean tag, or official posts
      const orConditions: string[] = [
        `author_id.eq.${userId}`,
        'country_id.not.is.null',
        'is_official.eq.true',
        'cultural_tags.cs.{"caribbean"}',
      ];
      if (followingIds.length > 0) {
        orConditions.push(`author_id.in.(${followingIds.join(',')})`);
      }
      if (followedPageIds.length > 0) {
        orConditions.push(`page_id.in.(${followedPageIds.join(',')})`);
      }
      postQuery = postQuery.or(orConditions.join(','));
    }

    const { data: rawCandidates, error } = await postQuery;
    
    if (error) {
      return { data: null, error };
    }

    const candidates = (rawCandidates || []).filter(
      (post: any) => post?.is_hidden !== true && !mutedAuthorSet.has(post?.author_id)
    );
    
    if (!candidates || candidates.length === 0) {
      // Fallback for "for_you": return public published posts so feed is never empty
      if (mode === 'for_you') {
        let fallbackQuery = supabase
          .from('posts')
          .select(`
            id, author_id, content, created_at, media_urls, cultural_tags, likes_count, comments_count, shares_count, 
            country_id, community_id, is_official, is_pinned, official_content_type, page_id, link_preview, is_hidden,
            profiles:profiles!posts_author_id_fkey(display_name, username, avatar_url, is_verified, is_official),
            businesses:businesses!posts_page_id_fkey(id, name, slug, avatar_url, is_verified)
          `)
          .eq('is_hidden', false)
          .or('post_status.is.null,post_status.eq.published')
          .not('author_id', 'in', '("a5df3d20-e923-4995-ab94-544fef75a751","7102174d-57f0-4140-bbba-5ac21455d777")')
          .order('created_at', { ascending: false })
          .limit(30);

        if (safeMutedIds.length > 0) {
          fallbackQuery = fallbackQuery.not(
            'author_id',
            'in',
            `(${safeMutedIds.map((id) => `"${id}"`).join(',')})`
          );
        }

        if (cursor) {
          const decoded = decodeCursor(cursor);
          fallbackQuery = fallbackQuery.lt('created_at', decoded.sortKey);
        }

        const { data: rawFallbackPosts } = await fallbackQuery;
        const fallbackPosts = (rawFallbackPosts || []).filter(
          (post: any) => post?.is_hidden !== true && !mutedAuthorSet.has(post?.author_id)
        );
        if (fallbackPosts.length > 0) {
          let nextCursor: string | undefined = undefined;
          if (fallbackPosts.length === 30) {
            const last = fallbackPosts[fallbackPosts.length - 1];
            nextCursor = encodeCursor({ sortKey: last.created_at, id: last.id });
          }
          return { data: fallbackPosts, nextCursor };
        }
      }
      return { data: [] };
    }

    // 4. If no ranking, just return chronological
    if (!shouldRank) {
      let nextCursor: string | undefined = undefined;
      if (candidates.length === limitCount) {
        const last = candidates[candidates.length - 1];
        nextCursor = encodeCursor({ sortKey: last.created_at, id: last.id });
      }
      const unrankedResult = { data: candidates, nextCursor };
      if (shouldCache) {
        cacheSet(cacheKey, unrankedResult, 30).catch(() => {});
      }
      return unrankedResult;
    }

    // 5. Fetch context for signals (follows, friendships, user profile)
    const profileBuilder = supabase
      .from('profiles')
      .select('country_id, current_country_id, origin_country_id')
      .eq('id', userId);

    const profileQueryPromise =
      typeof (profileBuilder as any).single === 'function'
        ? (profileBuilder as any).single()
        : typeof (profileBuilder as any).maybeSingle === 'function'
        ? (profileBuilder as any).maybeSingle()
        : Promise.resolve({ data: null });

    const [followsRes, friendshipsRes, profileRes, pageFollowsRes] = await Promise.all([
      supabase.from('follows').select('following_id').eq('follower_id', userId),
      supabase.from('friendships').select('requester_id, addressee_id, status')
        .or(`requester_id.eq.${userId},addressee_id.eq.${userId}`),
      profileQueryPromise,
      supabase.from('page_followers').select('page_id').eq('user_id', userId),
    ]);

    const followingSet = new Set(followsRes.data?.map((f: any) => f.following_id) || []);
    const followedPagesSet = new Set(pageFollowsRes.data?.map((pf: any) => pf.page_id).filter(Boolean) || []);
    const friendsSet = new Set(friendshipsRes.data?.filter((f: any) => f.status === 'accepted').map((f: any) => f.requester_id === userId ? f.addressee_id : f.requester_id) || []);
    const userCountryId = profileRes.data?.country_id || profileRes.data?.current_country_id || profileRes.data?.origin_country_id;

    // 6. Build Signals and Rank
    const ranker = new CaribbeanFeedRanker();
    
    const rankableItems = candidates.map((post: any) => {
      // Relationship: personal follow, followed page, or accepted friend
      let relationshipScore = 0;
      if (followingSet.has(post.author_id) || (post.page_id && followedPagesSet.has(post.page_id))) {
        relationshipScore = 1.0;
      } else if (friendsSet.has(post.author_id)) {
        relationshipScore = 0.5;
      }

      // Recency
      const recencyHours = (Date.now() - new Date(post.created_at).getTime()) / 3_600_000;

      // Engagement
      const rawEngagement = (post.likes_count || 0) + (post.comments_count || 0) * 2 + (post.shares_count || 0) * 3;
      const engagementScore = Math.min(1.0, rawEngagement / 500);

      // Content Quality
      let contentQualityScore = 0.7;
      if (post.media_urls && post.media_urls.length > 0) contentQualityScore = 0.9;
      else if (!post.content || post.content.length < 10) contentQualityScore = 0.5;

      // Geographic
      let geographicRelevanceScore = 0;
      if (userCountryId && post.country_id === userCountryId) geographicRelevanceScore = 0.8;
      else if (post.country_id) geographicRelevanceScore = 0.4;

      // Caribbean Relevance
      const caribbeanRelevanceScore = post.country_id ? 0.7 : 0.3;

      const signals: CaribbeanGraphSignals = {
        relationshipScore,
        recencyHours,
        engagementScore,
        contentQualityScore,
        creatorAffinityScore: 0,
        communityAffinityScore: 0,
        geographicRelevanceScore,
        caribbeanRelevanceScore,
        languageMatchScore: 0.5,
        negativeFeedbackPenalty: 0,
        safetyScore: 1.0
      };

      return { item: post, signals };
    });

    const ranked = ranker.rank(rankableItems);
    
    // 7. Return top 30
    const top30 = ranked.slice(0, 30).map(r => r.item);
    
    // Use the oldest created_at in the returned page so keyset pagination (lt created_at) never stalls or re-fetches
    let nextCursor: string | undefined = undefined;
    if (top30.length > 0) {
      let oldestItem = top30[0];
      let oldestTs = new Date(oldestItem.created_at).getTime();
      for (let i = 1; i < top30.length; i++) {
        const ts = new Date(top30[i].created_at).getTime();
        if (ts < oldestTs) {
          oldestTs = ts;
          oldestItem = top30[i];
        }
      }
      nextCursor = encodeCursor({ sortKey: oldestItem.created_at, id: oldestItem.id });
    }

    const rankedResult = { data: top30, nextCursor };
    if (shouldCache) {
      cacheSet(cacheKey, rankedResult, 30).catch(() => {});
    }
    return rankedResult;
  } catch (error) {
    return { data: null, error };
  }
}

/**
 * Invalidates feed caches for a user or globally when content changes.
 */
export async function invalidateFeedCache(userId?: string): Promise<void> {
  try {
    if (userId) {
      await cacheDeletePattern(`feed:${userId}:`);
    } else {
      await cacheDeletePattern('feed:');
    }
  } catch (err) {
    console.warn('[ranking] Failed to invalidate feed cache:', err);
  }
}
