import type { SupabaseClient } from '@supabase/supabase-js';
import type { ReactionType } from '../../components/reactions/reaction-picker';
import type { FeedPostData } from '../../components/feed-stream';
import { isBannedTesterAccount } from '../auth/banned-testers';

export function formatRelativeTime(iso?: string): string {
  if (!iso) return 'just now';
  const diffMs = Date.now() - new Date(iso).getTime();
  if (isNaN(diffMs)) return 'just now';
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export interface HydratePostsOptions {
  currentUserId?: string | null;
  includeHidden?: boolean;
  defaultLocation?: string;
}

/**
 * Canonical helper that accepts raw post rows from Supabase, batches queries
 * for engagement state (reactions with type, saves, author favorites, hidden posts),
 * and produces unified FeedPostData objects with zero mock metrics.
 */
export async function hydratePostsEngagement(
  rawPosts: any[],
  supabase: SupabaseClient | null,
  options: HydratePostsOptions = {}
): Promise<FeedPostData[]> {
  if (!rawPosts || rawPosts.length === 0) {
    return [];
  }

  // Inviolable Rule: Exclude all posts from Bravo Tester and Alpha Tester
  rawPosts = rawPosts.filter((p) => {
    const rawProfile = p.profiles;
    const profile = Array.isArray(rawProfile) ? rawProfile[0] : rawProfile;
    return !isBannedTesterAccount({
      id: p.author_id || p.authorId,
      username: profile?.username || p.handle,
      displayName: profile?.display_name || p.author,
      author: p.author,
      handle: p.handle,
    });
  });

  if (rawPosts.length === 0) {
    return [];
  }

  const {
    currentUserId,
    includeHidden = false,
    defaultLocation = 'Caribbean 🌴',
  } = options;

  const postIds = rawPosts.map((p) => p.id).filter(Boolean);
  const authorIds = Array.from(
    new Set(rawPosts.map((p) => p.author_id || p.authorId).filter(Boolean))
  );

  let userReactionsMap = new Map<string, ReactionType>();
  let userSavedSet = new Set<string>();
  let favoritedAuthorsSet = new Set<string>();
  let hiddenPostIdsSet = new Set<string>();
  let mutedAuthorsSet = new Set<string>();

  // Collect page IDs, community IDs, and shared post IDs needed for hydration
  const missingPageIds = Array.from(
    new Set(rawPosts.filter((p) => p.page_id && !p.businesses).map((p) => p.page_id))
  );
  const communityIds = Array.from(
    new Set(rawPosts.filter((p) => p.community_id && !p.communities).map((p) => p.community_id))
  );
  const sharedPostIds = Array.from(
    new Set(rawPosts.filter((p) => p.shared_post_id).map((p) => p.shared_post_id))
  );

  let businessesMap = new Map<string, any>();
  let communitiesMap = new Map<string, any>();
  let sharedPostsMap = new Map<string, FeedPostData>();

  if (supabase) {
    try {
      const promises: PromiseLike<any>[] = [];

      if (currentUserId && postIds.length > 0) {
        promises.push(
          supabase
            .from('post_reactions')
            .select('post_id, reaction_type')
            .eq('user_id', currentUserId)
            .in('post_id', postIds)
        );
        promises.push(
          supabase
            .from('saved_posts')
            .select('post_id')
            .eq('profile_id', currentUserId)
            .in('post_id', postIds)
        );
        promises.push(
          authorIds.length > 0
            ? supabase
                .from('user_favorites')
                .select('target_id')
                .eq('user_id', currentUserId)
                .in('target_id', authorIds)
            : Promise.resolve({ data: [] })
        );
        promises.push(
          supabase
            .from('hidden_posts')
            .select('post_id')
            .eq('user_id', currentUserId)
            .in('post_id', postIds)
        );
        promises.push(
          authorIds.length > 0
            ? supabase
                .from('mutes')
                .select('muted_profile_id')
                .eq('profile_id', currentUserId)
                .in('scope', ['posts', 'everywhere'])
            : Promise.resolve({ data: [] })
        );
      } else {
        promises.push(Promise.resolve({ data: [] }));
        promises.push(Promise.resolve({ data: [] }));
        promises.push(Promise.resolve({ data: [] }));
        promises.push(Promise.resolve({ data: [] }));
        promises.push(Promise.resolve({ data: [] }));
      }

      // Batch query missing page profiles
      if (missingPageIds.length > 0) {
        promises.push(
          supabase
            .from('businesses')
            .select('id, name, slug, avatar_url, is_verified')
            .in('id', missingPageIds)
        );
      } else {
        promises.push(Promise.resolve({ data: [] }));
      }

      // Batch query community details
      if (communityIds.length > 0) {
        promises.push(
          supabase
            .from('communities')
            .select('id, name, slug')
            .in('id', communityIds)
        );
      } else {
        promises.push(Promise.resolve({ data: [] }));
      }

      // Batch query original shared posts
      if (sharedPostIds.length > 0) {
        promises.push(
          supabase
            .from('posts')
            .select(`
              id, author_id, content, created_at, media_urls, cultural_tags, likes_count, comments_count, shares_count, 
              page_id, is_official, official_content_type, link_preview,
              profiles:profiles!posts_author_id_fkey(display_name, username, avatar_url, is_verified, is_official),
              businesses:businesses!posts_page_id_fkey(id, name, slug, avatar_url, is_verified)
            `)
            .eq('is_hidden', false)
            .in('id', sharedPostIds)
        );
      } else {
        promises.push(Promise.resolve({ data: [] }));
      }

      const [
        reactionsRes,
        savedRes,
        favoritesRes,
        hiddenRes,
        mutesRes,
        bizRes,
        commRes,
        sharedPostsRes,
      ] = await Promise.all(promises);

      if (reactionsRes.data) {
        for (const r of reactionsRes.data) {
          if (r.post_id && r.reaction_type) {
            userReactionsMap.set(r.post_id, r.reaction_type as ReactionType);
          }
        }
      }

      if (savedRes.data) {
        for (const s of savedRes.data) {
          if (s.post_id) {
            userSavedSet.add(s.post_id);
          }
        }
      }

      if (favoritesRes.data) {
        for (const f of favoritesRes.data) {
          if (f.target_id) {
            favoritedAuthorsSet.add(f.target_id);
          }
        }
      }

      if (hiddenRes.data) {
        for (const h of hiddenRes.data) {
          if (h.post_id) {
            hiddenPostIdsSet.add(h.post_id);
          }
        }
      }

      if (mutesRes?.data) {
        for (const m of mutesRes.data) {
          if (m.muted_profile_id) {
            mutedAuthorsSet.add(m.muted_profile_id);
          }
        }
      }

      if (bizRes.data) {
        for (const b of bizRes.data) {
          businessesMap.set(b.id, b);
        }
      }

      if (commRes.data) {
        for (const c of commRes.data) {
          communitiesMap.set(c.id, c);
        }
      }

      // Hydrate referenced original posts (single-depth to prevent recursion)
      if (sharedPostsRes.data && sharedPostsRes.data.length > 0) {
        for (const sp of sharedPostsRes.data) {
          const spRawProfile = sp.profiles;
          const spProfile = Array.isArray(spRawProfile) ? spRawProfile[0] : spRawProfile;
          const spRawBiz = sp.businesses;
          const spBiz = Array.isArray(spRawBiz) ? spRawBiz[0] : spRawBiz;
          const isSpOfficial = spProfile?.username?.toLowerCase() === 'tukubi' || spProfile?.is_official || sp.is_official || false;

          let spAuthor = spProfile?.display_name || 'Caribbean Member';
          let spHandle = spProfile?.username || 'member';
          let spAvatar = spProfile?.avatar_url || null;
          let spVerified = spProfile?.is_verified ?? false;

          if (sp.publisher_type === 'page' && spBiz) {
            spAuthor = spBiz.name;
            spHandle = spBiz.slug;
            spAvatar = spBiz.avatar_url || null;
            spVerified = spBiz.is_verified ?? false;
          } else if (sp.publisher_type === 'official' || isSpOfficial) {
            spAuthor = 'TUKUBI';
            spHandle = 'tukubi';
            spAvatar = spProfile?.avatar_url || '/brand/tukubi-emblem.png';
            spVerified = true;
          }

          sharedPostsMap.set(sp.id, {
            id: sp.id,
            authorId: sp.author_id,
            author: spAuthor,
            handle: spHandle,
            avatarUrl: spAvatar,
            verified: spVerified,
            isOfficial: isSpOfficial,
            isPinned: sp.is_pinned ?? false,
            officialContentType: sp.official_content_type,
            location: defaultLocation,
            time: formatRelativeTime(sp.created_at),
            content: sp.content || '',
            mediaUrls: Array.isArray(sp.media_urls) ? sp.media_urls : [],
            culturalTags: Array.isArray(sp.cultural_tags) ? sp.cultural_tags : [],
            likes: Number(sp.likes_count ?? 0),
            reposts: Number(sp.shares_count ?? 0),
            comments: Number(sp.comments_count ?? 0),
            publisherType: sp.publisher_type || (sp.page_id ? 'page' : isSpOfficial ? 'official' : 'personal'),
            publisherId: sp.publisher_entity_id || sp.author_id,
            pageId: sp.page_id,
            pageSlug: spBiz?.slug,
            pageName: spBiz?.name,
          });
        }
      }
    } catch (err) {
      console.error('[hydratePostsEngagement] Error fetching engagement details:', err);
    }
  }

  let externalMediaMap = new Map<string, any[]>();
  let postMediaMap = new Map<string, any[]>();

  if (supabase) {
    try {
      const postsWithLinks = rawPosts
        .filter((p) => p.id && p.link_preview && !p.post_external_media && !p.link_previews)
        .map((p) => p.id);
      const postsNeedingMedia = rawPosts
        .filter(
          (p) =>
            p.id &&
            !p.post_media &&
            ((Array.isArray(p.media_urls) && p.media_urls.length > 0) || Boolean(p.link_preview))
        )
        .map((p) => p.id);

      const [extRes, mediaRes] = await Promise.all([
        postsWithLinks.length > 0
          ? supabase
              .from('post_external_media')
              .select(
                'post_id, original_url, canonical_url, provider_id, content_type, title, description, author_name, site_name, thumbnail_url, embed_url, aspect_ratio, duration_seconds, is_embeddable, display_order'
              )
              .in('post_id', postsWithLinks)
          : Promise.resolve({ data: null }),
        postsNeedingMedia.length > 0
          ? supabase
              .from('post_media')
              .select('post_id, public_url, media_type, width, height, duration_sec, thumbnail_url, sort_order')
              .in('post_id', postsNeedingMedia)
          : Promise.resolve({ data: null }),
      ]);

      if (extRes?.data) {
        const sortedExt = [...extRes.data].sort(
          (a: any, b: any) => (a.display_order ?? 0) - (b.display_order ?? 0)
        );
        for (const row of sortedExt) {
          const list = externalMediaMap.get(row.post_id) || [];
          list.push({
            url: row.original_url,
            canonicalUrl: row.canonical_url || row.original_url,
            provider: row.provider_id,
            contentType: row.content_type,
            title: row.title,
            description: row.description,
            authorName: row.author_name,
            siteName: row.site_name,
            thumbnailUrl: row.thumbnail_url,
            embedUrl: row.embed_url,
            aspectRatio: row.aspect_ratio,
            durationSeconds: row.duration_seconds,
            isEmbeddable: row.is_embeddable ?? Boolean(row.embed_url),
          });
          externalMediaMap.set(row.post_id, list);
        }
      }
      if (mediaRes?.data) {
        const sortedMedia = [...mediaRes.data].sort(
          (a: any, b: any) => (a.sort_order ?? 0) - (b.sort_order ?? 0)
        );
        for (const row of sortedMedia) {
          if (!row.public_url) continue;
          const list = postMediaMap.get(row.post_id) || [];
          list.push({
            url: row.public_url,
            type: row.media_type === 'video' ? 'video' : 'image',
            width: row.width ?? undefined,
            height: row.height ?? undefined,
            aspectRatio:
              row.width && row.height && row.height > 0
                ? Number((row.width / row.height).toFixed(4))
                : undefined,
            durationSec: row.duration_sec ?? undefined,
            posterUrl: row.thumbnail_url ?? undefined,
          });
          postMediaMap.set(row.post_id, list);
        }
      }
    } catch {
      // Non-blocking enrichment fallback
    }
  }

  // Filter out platform-hidden, user-hidden, and muted-author posts unless caller explicitly asked to include them
  const eligiblePosts = !includeHidden
    ? rawPosts.filter((p) => {
        if (p.is_hidden === true) return false;
        if (hiddenPostIdsSet.has(p.id)) return false;
        const postAuthorId = p.author_id || p.authorId;
        if (postAuthorId && mutedAuthorsSet.has(postAuthorId)) return false;
        return true;
      })
    : rawPosts;

  return eligiblePosts.map((p) => {
    const rawProfile = p.profiles;
    const profile = Array.isArray(rawProfile) ? rawProfile[0] : rawProfile;
    const authorId = p.author_id || p.authorId || profile?.id;
    const isPostOfficial =
      profile?.username?.toLowerCase() === 'tukubi' ||
      Boolean(profile?.is_official) ||
      Boolean(p.is_official) ||
      p.publisher_type === 'official' ||
      false;

    const rawBiz = p.businesses;
    const joinedBiz = Array.isArray(rawBiz) ? rawBiz[0] : rawBiz;
    const business = joinedBiz || businessesMap.get(p.page_id);

    const rawComm = p.communities;
    const joinedComm = Array.isArray(rawComm) ? rawComm[0] : rawComm;
    const community = joinedComm || communitiesMap.get(p.community_id);

    const publisherType: 'personal' | 'official' | 'page' | 'community' | 'creator' =
      p.publisher_type || (p.page_id ? 'page' : isPostOfficial ? 'official' : 'personal');

    let displayAuthor = profile?.display_name || p.author || 'Caribbean Member';
    let displayHandle = profile?.username || p.handle || 'member';
    let displayAvatar = profile?.avatar_url || p.avatarUrl || null;
    let isVerified = profile?.is_verified ?? p.verified ?? false;

    if (publisherType === 'page' && business) {
      displayAuthor = business.name;
      displayHandle = business.slug;
      displayAvatar = business.avatar_url || null;
      isVerified = business.is_verified ?? false;
    } else if (publisherType === 'official' || isPostOfficial) {
      displayAuthor = 'TUKUBI';
      displayHandle = 'tukubi';
      displayAvatar = profile?.avatar_url || '/brand/tukubi-emblem.png';
      isVerified = true;
    }

    const userReaction = userReactionsMap.get(p.id) || null;
    const isUserLiked = userReaction !== null || Boolean(p.isUserLiked);
    const isSaved = userSavedSet.has(p.id) || Boolean(p.isSaved);
    const isAuthorFavorited = authorId ? favoritedAuthorsSet.has(authorId) : false;

    return {
      id: p.id,
      authorId,
      author: displayAuthor,
      handle: displayHandle,
      avatarUrl: displayAvatar,
      verified: isVerified,
      isOfficial: isPostOfficial,
      isPinned: p.is_pinned ?? p.isPinned ?? false,
      officialContentType: p.official_content_type ?? p.officialContentType,
      publisherType,
      publisherId: p.publisher_entity_id || authorId,
      pageId: p.page_id || business?.id,
      pageSlug: business?.slug,
      pageName: business?.name,
      createdByUserId: p.created_by_user_id || authorId,
      communityId: p.community_id || p.communityId,
      communityName: community?.name,
      communitySlug: community?.slug,
      countryId: p.country_id || p.countryId,
      sharedPostId: p.shared_post_id,
      sharedPost: p.shared_post_id ? sharedPostsMap.get(p.shared_post_id) || null : null,
      shareCommentary: p.share_commentary,
      location: p.location_tag || p.location || defaultLocation,
      time: p.time || formatRelativeTime(p.created_at),
      content: p.content || '',
      mediaUrls: Array.isArray(p.media_urls)
        ? p.media_urls
        : Array.isArray(p.mediaUrls)
        ? p.mediaUrls
        : [],
      mediaItems: p.media_items || p.mediaItems || postMediaMap.get(p.id),
      culturalTags: Array.isArray(p.cultural_tags)
        ? p.cultural_tags
        : Array.isArray(p.culturalTags)
        ? p.culturalTags
        : [],
      likes: Number(p.likes_count ?? p.likes ?? 0),
      reposts: Number(p.shares_count ?? p.reposts ?? 0),
      comments: Number(p.comments_count ?? p.comments ?? 0),
      isUserLiked,
      userReaction,
      isSaved,
      isAuthorFavorited,
      category: p.category || 'caribbean',
      taggedProduct: p.taggedProduct || p.tagged_product,
      poll: p.poll,
      linkPreview: p.link_preview || p.linkPreview || externalMediaMap.get(p.id)?.[0] || null,
      linkPreviews: Array.isArray(p.link_previews)
        ? p.link_previews
        : externalMediaMap.get(p.id)?.length
        ? externalMediaMap.get(p.id)!
        : p.link_preview
        ? [p.link_preview]
        : [],
      isSponsored: p.isSponsored ?? false,
      adId: p.adId,
      headline: p.headline,
      destinationUrl: p.destinationUrl,
      ctaText: p.ctaText,
      bidCpmMinor: p.bidCpmMinor,
    };
  });
}
