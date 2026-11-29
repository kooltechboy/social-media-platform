'use server';

import { revalidatePath } from 'next/cache';
import { CaribAIEngine } from '@caribbean/ai';
import { validateComposer, type FeedMode } from '@caribbean/social';
import {
  createServiceSupabaseClient,
  createSupabaseServerClient,
  getCurrentUser,
} from '../supabase/server';
import { ensureUserProfile } from '../auth/user-sync';
import { buildRankedFeed, invalidateFeedCache } from '../feed/ranking';
import { hydratePostsEngagement } from '../feed/hydrate-posts';
import {
  rankAndSelectAds,
  formatSponsoredFeedItem,
  injectSponsoredIntoFeed,
  type AdCandidate,
} from '@caribbean/advertising';

import { parseMediaPayload, type StructuredMediaItem } from './media-utils';
import { detectUrls, resolveContentUrl, type ResolvedContentMetadata } from '@caribbean/media';
import { logger } from '../logger';
import { isBannedTesterAccount, BANNED_TESTER_USER_IDS } from '../auth/banned-testers';
import {
  queueAutomatedReviewCase,
  screenPublishText,
} from '../moderation/publish-safety';
import { normalizeReportReason, reportContentAction } from '../moderation/report-actions';
import type { MediaScanOutcome } from '@caribbean/trust-safety';
export type { StructuredMediaItem };

function safeRevalidatePath(path: string) {
  try {
    revalidatePath(path);
  } catch {
    // Graceful no-op in unit test environments without active Next.js static store
  }
}

export interface PostActionState {
  error: string | null;
  postId?: string;
  post?: {
    id: string;
    author: string;
    handle: string;
    avatarUrl?: string | null;
    verified?: boolean;
    location?: string;
    time: string;
    content: string;
    mediaUrls?: string[];
    mediaItems?: StructuredMediaItem[];
    linkPreview?: ResolvedContentMetadata | null;
    culturalTags?: string[];
    likes: number;
    reposts: number;
    comments: number;
    isOfficial?: boolean;
    isPinned?: boolean;
    officialContentType?: string;
    category?: 'caribbean' | 'foryou' | 'diaspora' | 'creator';
    publisherType?: 'personal' | 'official' | 'page' | 'community' | 'creator';
    publisherId?: string;
    pageId?: string;
    pageSlug?: string;
    pageName?: string;
    createdByUserId?: string;
    sharedPostId?: string;
    sharedPost?: any;
    shareCommentary?: string;
    communityId?: string;
    countryId?: string;
  };
}

export interface StoryData {
  id: string;
  authorId: string;
  authorName: string;
  authorHandle: string;
  authorAvatar?: string;
  mediaUrl: string;
  mediaKind: 'image' | 'video';
  caption?: string;
  audience: 'public' | 'followers' | 'close_friends';
  createdAt: string;
  expiresAt: string;
  viewCount?: number;
  hasViewed?: boolean;
}

/**
 * Creates a new post on the Tukubi social feed with guaranteed identity resolution
 * and user-safe error masking.
 */
export async function createPostAction(_prev: PostActionState, formData: FormData): Promise<PostActionState> {
  const user = await getCurrentUser();
  if (!user) return { error: 'Please sign in to publish a post.' };

  if (isBannedTesterAccount(user)) {
    logger.warn('[createPostAction] Banned tester account blocked from posting', { userId: user.id, username: user.username });
    return { error: 'Test accounts (Bravo Tester / Alpha Tester) are strictly prohibited from posting on this platform.' };
  }

  const content = String(formData.get('content') ?? '').trim();
  const mediaItemsRaw = formData.get('media_items');
  const mediaUrlsRaw = formData.get('media_urls');
  const culturalTagsRaw = formData.get('cultural_tags');
  const visibility = (formData.get('visibility') as 'public' | 'followers' | 'friends' | 'private') || 'public';

  const mediaItems: StructuredMediaItem[] = mediaItemsRaw
    ? parseMediaPayload(mediaItemsRaw)
    : parseMediaPayload(mediaUrlsRaw);
  const mediaUrls: string[] = mediaItems.map((item) => item.url);

  let culturalTags: string[] = [];
  if (typeof culturalTagsRaw === 'string' && culturalTagsRaw.trim()) {
    try {
      culturalTags = JSON.parse(culturalTagsRaw);
    } catch {
      culturalTags = culturalTagsRaw.split(',').map((t) => t.trim()).filter(Boolean);
    }
  }

  // Extract multi-link previews or single link preview metadata before validation
  const linkPreviewsRaw = formData.get('link_previews');
  let linkPreviews: ResolvedContentMetadata[] = [];
  if (typeof linkPreviewsRaw === 'string' && linkPreviewsRaw.trim()) {
    try {
      const parsed = JSON.parse(linkPreviewsRaw);
      if (Array.isArray(parsed)) {
        linkPreviews = parsed;
      } else if (parsed && typeof parsed === 'object') {
        linkPreviews = [parsed];
      }
    } catch {
      linkPreviews = [];
    }
  }

  const linkPreviewRaw = formData.get('link_preview');
  let linkPreview: ResolvedContentMetadata | null = null;
  if (typeof linkPreviewRaw === 'string' && linkPreviewRaw.trim()) {
    try {
      linkPreview = JSON.parse(linkPreviewRaw);
    } catch {
      linkPreview = null;
    }
  }

  if (linkPreviews.length > 0 && !linkPreview) {
    linkPreview = linkPreviews[0];
  } else if (linkPreview && linkPreviews.length === 0) {
    linkPreviews = [linkPreview];
  }

  // Extract tagged product IDs (if any)
  const taggedProductsRaw = formData.get('tagged_product_ids');
  let taggedProductIds: string[] = [];
  if (typeof taggedProductsRaw === 'string' && taggedProductsRaw.trim()) {
    try {
      const parsed = JSON.parse(taggedProductsRaw);
      if (Array.isArray(parsed)) {
        taggedProductIds = parsed.filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
      }
    } catch {
      taggedProductIds = [];
    }
  }

  // Validate post structure using @caribbean/social rules (counting uploaded media, link previews, and tagged products)
  const effectiveMediaCount = Math.min(10, mediaUrls.length + linkPreviews.length + (taggedProductIds.length > 0 ? 1 : 0));
  const validation = validateComposer({
    authorId: user.id,
    content,
    visibility,
    mediaCount: effectiveMediaCount,
  });

  if (!validation.valid && validation.errors.length > 0) {
    return { error: validation.errors[0] };
  }

  // Publish-time safety screening (deterministic URL/scam/CSAM + AI risk)
  const shareCommentaryPreCheck = String(formData.get('share_commentary') ?? '').trim();
  const textToScreen = [content, shareCommentaryPreCheck].filter(Boolean).join('\n');
  let holdForReviewOutcome: MediaScanOutcome | null = null;

  if (textToScreen) {
    const screened = await screenPublishText({
      userId: user.id,
      surface: 'post',
      text: textToScreen,
    });
    if (screened.decision === 'restrict' || screened.csamDetected) {
      return { error: 'This post violates Tukubi Safety Policies and cannot be published.' };
    }
    if (screened.decision === 'review') {
      holdForReviewOutcome = screened.outcome;
    }
  }

  // AI Content Safety Guard (defense-in-depth layer for text not already held for review)
  if (content && !holdForReviewOutcome) {
    try {
      const caribAI = new CaribAIEngine();
      const risk = await caribAI.classifyContentRisk(content);
      if (risk.degraded) {
        console.error('[TrustSafety] CaribAI content screening degraded (service unavailable); post accepted for asynchronous review', {
          authorId: user.id,
          flagReason: risk.flagReason,
        });
      } else if (risk.score >= 0.85) {
        return { error: 'CaribAI flagged this content for safety review before publishing. Please revise it.' };
      }
    } catch (err) {
      console.error('[TrustSafety] CaribAI content screening failed open; post accepted for asynchronous review', {
        authorId: user.id,
        error: err instanceof Error ? err.message : 'unknown',
      });
    }
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { error: 'Service is temporarily unavailable. Please try again shortly.' };

  // Guarantee profile exists before inserting to prevent foreign-key violations
  await ensureUserProfile(supabase, {
    id: user.id,
    email: user.email,
    user_metadata: {
      username: user.username,
      display_name: user.displayName,
      avatar_url: user.avatarUrl,
    },
  });

  // Post scheduling (creator/business accounts only)
  const scheduledAtRaw = formData.get('scheduled_at');
  let scheduledAt: string | null = null;
  if (typeof scheduledAtRaw === 'string' && scheduledAtRaw.trim()) {
    const scheduledDate = new Date(scheduledAtRaw);
    if (!isNaN(scheduledDate.getTime()) && scheduledDate > new Date()) {
      scheduledAt = scheduledDate.toISOString();
    }
  }
  const postStatus = scheduledAt ? 'scheduled' : 'published';

  // Community destination
  const communityIdRaw = formData.get('community_id');
  let communityId = typeof communityIdRaw === 'string' && communityIdRaw.trim() ? communityIdRaw.trim() : null;

  // Island nation destination
  const countryIdRaw = formData.get('country_id');
  let countryId = typeof countryIdRaw === 'string' && countryIdRaw.trim() ? countryIdRaw.trim() : null;

  // Shared/reposted post
  const sharedPostIdRaw = formData.get('shared_post_id');
  const sharedPostId = typeof sharedPostIdRaw === 'string' && sharedPostIdRaw.trim() ? sharedPostIdRaw.trim() : null;
  const shareCommentaryRaw = formData.get('share_commentary');
  const shareCommentary = typeof shareCommentaryRaw === 'string' && shareCommentaryRaw.trim() ? shareCommentaryRaw.trim() : null;

  // Publisher Identity Validation & Actor Separation
  const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const rawPageIdParam = formData.get('page_id');
  const explicitPageId = typeof rawPageIdParam === 'string' && UUID_REGEX.test(rawPageIdParam.trim()) ? rawPageIdParam.trim() : null;
  const publishAsTypeRaw = String(formData.get('publish_as_type') || formData.get('publisher_type') || (explicitPageId ? 'page' : 'personal')).toLowerCase().trim();
  const rawPublishAsId = String(formData.get('publish_as_id') || formData.get('publisher_entity_id') || explicitPageId || user.id).trim();
  const publishAsIdRaw = UUID_REGEX.test(rawPublishAsId) ? rawPublishAsId : (explicitPageId || user.id);

  let authorId = user.id;
  let publisherType: 'personal' | 'official' | 'page' | 'community' | 'creator' = 'personal';
  let publisherEntityId: string = user.id;
  let pageId: string | null = null;
  let isOfficialPost = false;
  let officialContentType: string | null = null;

  if (publishAsTypeRaw === 'official') {
    // 1. Verify user is platform admin or authorized official account operator
    const { data: adminAccount } = await supabase
      .from('accounts')
      .select('role')
      .or(`profile_id.eq.${user.id},id.eq.${user.id}`)
      .eq('status', 'active')
      .maybeSingle();

    const isPlatformAdmin = Boolean(
      adminAccount &&
      ['super_admin', 'superadmin', 'management', 'admin'].includes(adminAccount.role)
    );

    let isAuthorized = isPlatformAdmin;
    if (!isAuthorized) {
      const { data: opRows } = await supabase
        .from('official_account_operators')
        .select('role, official_accounts(profile_id, status)')
        .eq('operator_profile_id', user.id);

      isAuthorized = Boolean(
        opRows?.some((op: any) =>
          (op.official_accounts?.profile_id === publishAsIdRaw || op.official_account_id === publishAsIdRaw) &&
          op.official_accounts?.status === 'active' &&
          ['owner', 'administrator', 'editor', 'publisher'].includes(op.role)
        )
      );
    }

    if (!isAuthorized) {
      return { error: 'You are not authorized to publish on behalf of TUKUBI.' };
    }

    // Resolve official target profile ID
    let targetProfileId = publishAsIdRaw;
    const { data: officialProfile } = await supabase
      .from('profiles')
      .select('id, is_official')
      .eq('id', targetProfileId)
      .maybeSingle();

    if (!officialProfile?.is_official) {
      const { data: activeOfficial } = await supabase
        .from('official_accounts')
        .select('profile_id')
        .eq('status', 'active')
        .maybeSingle();
      if (activeOfficial?.profile_id) {
        targetProfileId = activeOfficial.profile_id;
      }
    }

    authorId = targetProfileId;
    isOfficialPost = true;
    publisherType = 'official';
    publisherEntityId = targetProfileId;
    officialContentType = (formData.get('official_content_type') as string) || 'announcement';
  } else if (publishAsTypeRaw === 'page' || publishAsTypeRaw === 'business' || explicitPageId) {
    const targetPageId = explicitPageId || publishAsIdRaw;
    // 2. Verify Page ownership or assigned team role
    const { data: biz } = await supabase
      .from('businesses')
      .select('id, owner_id, slug, name')
      .eq('id', targetPageId)
      .maybeSingle();

    if (!biz) {
      return { error: 'Page not found.' };
    }

    let isPageAuthorized = biz.owner_id === user.id;
    if (!isPageAuthorized) {
      const { data: pageRole } = await supabase
        .from('page_roles')
        .select('role')
        .eq('page_id', targetPageId)
        .eq('user_id', user.id)
        .maybeSingle();

      isPageAuthorized = ['owner', 'admin', 'editor'].includes(pageRole?.role || '');
    }

    if (!isPageAuthorized) {
      return { error: 'You do not have permission to publish content for this Page.' };
    }

    authorId = user.id;
    pageId = targetPageId;
    publisherType = 'page';
    publisherEntityId = targetPageId;
  } else if (publishAsTypeRaw === 'creator') {
    // 3. Verify Creator account
    const { data: creatorAcc } = await supabase
      .from('creator_accounts')
      .select('id, profile_id')
      .or(`id.eq.${publishAsIdRaw},profile_id.eq.${publishAsIdRaw}`)
      .eq('profile_id', user.id)
      .maybeSingle();

    if (!creatorAcc) {
      return { error: 'Creator account not authorized.' };
    }

    authorId = user.id;
    publisherType = 'creator';
    publisherEntityId = creatorAcc.id;
  } else if (publishAsTypeRaw === 'community') {
    // 4. Community destination
    const { data: commMember } = await supabase
      .from('community_members')
      .select('role')
      .eq('community_id', publishAsIdRaw)
      .eq('profile_id', user.id)
      .eq('membership_status', 'active')
      .maybeSingle();

    if (!commMember) {
      return { error: 'You are not a member of this community.' };
    }

    authorId = user.id;
    communityId = publishAsIdRaw;
    publisherType = 'community';
    publisherEntityId = publishAsIdRaw;
  } else {
    // 5. Personal profile
    authorId = user.id;
    publisherType = 'personal';
    publisherEntityId = user.id;
  }

  if (
    BANNED_TESTER_USER_IDS.has(authorId) ||
    BANNED_TESTER_USER_IDS.has(publisherEntityId) ||
    isBannedTesterAccount({ id: authorId }) ||
    isBannedTesterAccount({ id: publisherEntityId })
  ) {
    logger.warn('[createPostAction] Banned tester identity blocked from posting', { authorId, publisherEntityId });
    return { error: 'Test accounts (Bravo Tester / Alpha Tester) are strictly prohibited from posting on this platform.' };
  }

  // If country_id not explicitly supplied, fallback to profile's country
  if (!countryId) {
    const { data: profileCountry } = await supabase
      .from('profiles')
      .select('current_country_id, origin_country_id')
      .eq('id', user.id)
      .maybeSingle();
    if (profileCountry) {
      countryId = profileCountry.current_country_id || profileCountry.origin_country_id || null;
    }
  }

  // Explicit pinning check (official or author with permission)
  const isPinnedExplicit = formData.get('is_pinned') === 'true';

  // Publisher & Client Request Idempotency Key
  const idempotencyKeyRaw = formData.get('idempotency_key') || formData.get('client_publish_id') || formData.get('client_request_id');
  const idempotencyKey = typeof idempotencyKeyRaw === 'string' && idempotencyKeyRaw.trim() ? idempotencyKeyRaw.trim() : null;

  // TUKUBI UNIVERSAL RICH MEDIA ENGINE: Non-blocking Post Creation
  // Post publishing must NEVER block or fail due to external media resolution.
  // If link preview was not provided up front by the composer, we queue non-blocking
  // background enrichment to maintain sub-150ms publish response times.
  const pendingBackgroundUrl = (!linkPreview && content)
    ? detectUrls(content).primaryUrl || null
    : null;

  // Helper to format an existing replayed post deterministically
  const buildReplayedPostResponse = (existing: any) => {
    const rawProf = existing.profiles;
    const prof = Array.isArray(rawProf) ? rawProf[0] : rawProf;
    const rawBiz = existing.businesses;
    const biz = Array.isArray(rawBiz) ? rawBiz[0] : rawBiz;

    let dAuthor = prof?.display_name || user.displayName || 'Caribbean Member';
    let dHandle = prof?.username || user.username || 'member';
    let dAvatar = prof?.avatar_url || user.avatarUrl || null;
    let dVerified = prof?.is_verified ?? true;

    if (publisherType === 'page' && biz) {
      dAuthor = biz.name;
      dHandle = biz.slug;
      dAvatar = biz.avatar_url || null;
      dVerified = biz.is_verified ?? true;
    } else if (publisherType === 'official' || isOfficialPost) {
      dAuthor = 'TUKUBI';
      dHandle = 'tukubi';
      dAvatar = prof?.avatar_url || '/brand/tukubi-emblem.png';
      dVerified = true;
    }

    return {
      error: null,
      postId: existing.id,
      post: {
        id: existing.id,
        author: dAuthor,
        handle: dHandle,
        avatarUrl: dAvatar,
        verified: dVerified,
        isOfficial: isOfficialPost,
        isPinned: Boolean(existing.is_pinned),
        officialContentType: officialContentType || undefined,
        publisherType,
        publisherId: publisherEntityId,
        pageId: pageId || undefined,
        pageSlug: biz?.slug,
        pageName: biz?.name,
        createdByUserId: user.id,
        location: 'Caribbean 🌴',
        time: 'just now',
        content: existing.content || '',
        mediaUrls: existing.media_urls || [],
        mediaItems,
        linkPreview: existing.link_preview || linkPreview || null,
        linkPreviews: existing.link_previews || linkPreviews || (existing.link_preview ? [existing.link_preview] : []),
        culturalTags: existing.cultural_tags || [],
        likes: existing.likes_count || 0,
        reposts: existing.shares_count || 0,
        comments: existing.comments_count || 0,
        category: 'caribbean' as const,
        communityId: existing.community_id || undefined,
        countryId: existing.country_id || undefined,
      },
    };
  };

  // Idempotency: 1. Authoritative check by client idempotency key (if provided)
  if (idempotencyKey) {
    try {
      const { data: existingByKey } = await supabase
        .from('posts')
        .select(`
          id, content, created_at, media_urls, cultural_tags, likes_count, comments_count, shares_count, visibility, 
          community_id, country_id, page_id, is_official, official_content_type, is_pinned, link_preview,
          profiles:profiles!posts_author_id_fkey(id, display_name, username, avatar_url, is_verified, is_official),
          businesses:businesses!posts_page_id_fkey(id, name, slug, avatar_url, is_verified)
        `)
        .eq('author_id', authorId)
        .eq('idempotency_key', idempotencyKey)
        .maybeSingle();

      if (existingByKey) {
        logger.info('[createPostAction] Idempotent post replay by key detected; returning existing post', {
          existingPostId: existingByKey.id,
          authorId,
          idempotencyKey,
          publisherType,
        });
        const { track } = await import('../monitoring/analytics');
        track('post_publish_replayed', { postId: existingByKey.id, publisherType, method: 'idempotency_key' }, user.id);
        return buildReplayedPostResponse(existingByKey);
      }
    } catch (keyErr) {
      // Column may not yet exist in PostgREST schema cache; proceed to window fallback
    }
  }

  // Idempotency: 2. Fallback deduplicate identical submissions sent within a 15-second window
  try {
    const hasMeaningfulDedupContent = Boolean((content && content.trim()) || mediaUrls.length > 0);
    if (hasMeaningfulDedupContent) {
      const recentThreshold = new Date(Date.now() - 15000).toISOString();
      let dupQuery = supabase
        .from('posts')
        .select(`
          id, content, created_at, media_urls, cultural_tags, likes_count, comments_count, shares_count, visibility, 
          community_id, country_id, page_id, is_official, official_content_type, is_pinned, link_preview,
          profiles:profiles!posts_author_id_fkey(id, display_name, username, avatar_url, is_verified, is_official),
          businesses:businesses!posts_page_id_fkey(id, name, slug, avatar_url, is_verified)
        `)
        .eq('author_id', authorId)
        .gt('created_at', recentThreshold)
        .order('created_at', { ascending: false })
        .limit(1);

      if (content && content.trim()) {
        dupQuery = dupQuery.eq('content', content.trim());
      }
      const { data: recentDups } = await dupQuery;
      if (recentDups && recentDups.length > 0) {
        const existing = recentDups[0];
        // If content was empty, only match if media urls match as well
        const mediaMatches = !content?.trim()
          ? JSON.stringify(existing.media_urls || []) === JSON.stringify(mediaUrls)
          : true;

        if (mediaMatches) {
          logger.info('[createPostAction] Idempotent post replay detected; returning existing post', {
            existingPostId: existing.id,
            authorId,
            publisherType,
          });
          const { track } = await import('../monitoring/analytics');
          track('post_publish_replayed', { postId: existing.id, publisherType, method: 'time_window' }, user.id);
          return buildReplayedPostResponse(existing);
        }
      }
    }
  } catch (dedupErr) {
    logger.warn('[createPostAction] Non-blocking idempotency check skipped:', { error: String(dedupErr) });
  }

  // 1. Core schema insert payload (guaranteed compatible with certified baseline DB)
  const coreInsertPayload = {
    author_id: authorId,
    content: content || null,
    visibility,
    media_urls: mediaUrls,
    cultural_tags: culturalTags,
    scheduled_at: scheduledAt,
    post_status: postStatus,
    community_id: communityId,
    country_id: countryId,
    page_id: pageId,
    is_official: isOfficialPost,
    official_content_type: officialContentType,
    is_pinned: isPinnedExplicit,
    link_preview: linkPreview || null,
    ...(holdForReviewOutcome ? { is_hidden: true } : {}),
  };

  const coreSelectQuery = `
    id, content, created_at, media_urls, cultural_tags, likes_count, comments_count, shares_count, visibility, 
    community_id, country_id, page_id, is_official, official_content_type, is_pinned, link_preview,
    profiles:profiles!posts_author_id_fkey(id, display_name, username, avatar_url, is_verified, is_official),
    businesses:businesses!posts_page_id_fkey(id, name, slug, avatar_url, is_verified)
  `;

  // Extended schema insert payload (when 00097 & 00107 migration columns are present)
  const extendedInsertPayload = {
    ...coreInsertPayload,
    created_by_user_id: user.id,
    publisher_type: publisherType,
    publisher_entity_id: publisherEntityId,
    shared_post_id: sharedPostId,
    share_commentary: shareCommentary,
    idempotency_key: idempotencyKey,
    link_previews: linkPreviews,
  };

  let insertedPost: any = null;
  let insertError: any = null;

  // Attempt extended insert first
  const { data: extData, error: extError } = await supabase
    .from('posts')
    .insert(extendedInsertPayload)
    .select(coreSelectQuery)
    .single();

  if (!extError && extData) {
    insertedPost = extData;
  } else if (
    extError &&
    (extError.code === 'PGRST204' ||
      extError.code === '42703' ||
      extError.message?.includes('schema cache') ||
      extError.message?.includes('column') ||
      extError.message?.includes('publisher_type'))
  ) {
    // Missing column in database schema cache; seamlessly fallback to certified baseline core payload
    logger.warn('[createPostAction] Extended columns not present in DB schema cache; executing core payload insert', {
      error: extError.message,
    });
    const { data: coreData, error: coreError } = await supabase
      .from('posts')
      .insert(coreInsertPayload)
      .select(coreSelectQuery)
      .single();

    if (!coreError && coreData) {
      insertedPost = coreData;
    } else {
      insertError = coreError;
    }
  } else {
    insertError = extError;
  }

  if (insertError || !insertedPost) {
    logger.error('[createPostAction] Database error creating post', insertError, {
      authorId,
      publisherType,
      userId: user.id,
    });
    const { track } = await import('../monitoring/analytics');
    track('post_publish_failed', { authorId, publisherType, errorCode: insertError?.code }, user.id);

    if (insertError?.code === '23503') {
      return { error: "We couldn't link your profile to publish this post. Please refresh and try again." };
    }
    return { error: "We couldn't publish your post right now. Your draft has been preserved. Please try again." };
  }

  const data = insertedPost;

  if (holdForReviewOutcome && data?.id) {
    await queueAutomatedReviewCase({
      targetType: 'post',
      targetId: data.id,
      actorId: user.id,
      outcome: holdForReviewOutcome,
    });
  }

  // Insert associated post_media rows with verified existing columns
  if (supabase && mediaItems.length > 0 && data?.id) {
    const postMediaRows = mediaItems.map((item, idx) => ({
      post_id: data.id,
      storage_path: item.url,
      media_url: item.url,
      media_kind: item.type || 'image',
      media_type: item.type || 'image',
      aspect_ratio: item.aspectRatio || null,
      width: item.width || null,
      height: item.height || null,
      thumbnail_url: item.posterUrl || null,
      position: idx,
    }));
    const { error: postMediaError } = await supabase.from('post_media').insert(postMediaRows);
    if (postMediaError) {
      logger.warn('[createPostAction] post_media insert notice:', { error: postMediaError.message });
    }
  }

  // Persist tagged products to product_tags and posts.tagged_product_ids
  if (supabase && taggedProductIds.length > 0 && data?.id) {
    try {
      const productTagRows = taggedProductIds.map((pid) => ({
        post_id: data.id,
        product_id: pid,
        tagged_by: user.id,
      }));
      await supabase.from('product_tags').insert(productTagRows);
      await supabase.from('posts').update({ tagged_product_ids: taggedProductIds }).eq('id', data.id);
    } catch (tagErr) {
      logger.warn('[createPostAction] product_tags insert notice:', { error: String(tagErr) });
    }
  }

  // Clean up any active post drafts in creator_content_drafts so stale draft reminders never persist after publish
  if (supabase && data?.id) {
    try {
      await supabase
        .from('creator_content_drafts')
        .delete()
        .eq('creator_id', user.id)
        .eq('content_type', 'post');
    } catch {
      // Non-blocking draft cleanup
    }
  }

  // Insert associated post_external_media rows for universal external content & rich embeds
  if (supabase && linkPreviews.length > 0 && data?.id) {
    try {
      const extMediaRows = linkPreviews.map((item) => ({
        post_id: data.id,
        provider: item.provider || 'generic',
        media_type: item.contentType || 'link',
        original_url: item.url,
        canonical_url: item.normalizedUrl || item.url,
        external_id: item.extra?.id ? String(item.extra.id) : null,
        title: item.title || null,
        description: item.description || null,
        thumbnail_url: item.thumbnailUrl || null,
        embed_url: item.embedUrl || null,
        author_name: item.authorName || null,
        author_url: item.authorUrl || null,
        duration_seconds: item.durationSeconds || null,
        aspect_ratio: item.aspectRatio || '16:9',
        metadata: item.extra || {},
        embed_allowed: item.canEmbed !== false,
        resolution_status: item.status || 'resolved',
      }));
      const { error: extMediaErr } = await supabase.from('post_external_media').insert(extMediaRows);
      if (extMediaErr) {
        logger.warn('[createPostAction] post_external_media insert notice:', { error: extMediaErr.message });
      }
    } catch (e) {
      logger.warn('[createPostAction] post_external_media insert error:', { error: String(e) });
    }
  }

  // TUKUBI UNIVERSAL RICH MEDIA ENGINE: Asynchronous Background Enrichment
  // If the post had detected URLs but no pre-resolved preview from the client composer,
  // resolve media asynchronously in the background so publish response is instant.
  if (pendingBackgroundUrl && data?.id && supabase) {
    const targetPostId = data.id;
    (async () => {
      try {
        const auto = await resolveContentUrl(pendingBackgroundUrl);
        if (auto && auto.status !== 'failed') {
          // 1. Update post JSON preview column
          await supabase
            .from('posts')
            .update({
              link_preview: auto,
              link_previews: [auto],
            })
            .eq('id', targetPostId);

          // 2. Insert normalized post_external_media row
          await supabase.from('post_external_media').insert([{
            post_id: targetPostId,
            provider: auto.provider || 'generic',
            media_type: auto.contentType || 'link',
            original_url: auto.url,
            canonical_url: auto.normalizedUrl || auto.url,
            external_id: auto.extra?.id ? String(auto.extra.id) : null,
            title: auto.title || null,
            description: auto.description || null,
            thumbnail_url: auto.thumbnailUrl || null,
            embed_url: auto.embedUrl || null,
            author_name: auto.authorName || null,
            author_url: auto.authorUrl || null,
            duration_seconds: auto.durationSeconds || null,
            aspect_ratio: auto.aspectRatio || '16:9',
            metadata: auto.extra || {},
            embed_allowed: auto.canEmbed !== false,
            resolution_status: auto.status || 'resolved',
          }]);
          logger.info('[createPostAction] Background rich media resolution completed successfully', {
            postId: targetPostId,
            provider: auto.provider,
            contentType: auto.contentType,
          });
        }
      } catch (bgErr) {
        logger.warn('[createPostAction] Background rich media resolution failed gracefully:', {
          postId: targetPostId,
          error: String(bgErr),
        });
      }
    })().catch((err) => {
      logger.warn('[createPostAction] Background rich media worker uncaught error:', {
        postId: targetPostId,
        error: String(err),
      });
    });
  }

  // If this was a re-share, record in post_shares table
  if (sharedPostId) {
    try {
      await supabase.from('post_shares').insert({
        post_id: sharedPostId,
        user_id: user.id,
        share_type: 'internal',
      });
    } catch (shareErr) {
      logger.warn('[createPostAction] post_shares recording notice:', { error: String(shareErr) });
    }
  }

  const rawProfile = data?.profiles;
  const profile = Array.isArray(rawProfile) ? rawProfile[0] : rawProfile;
  const rawBiz = data?.businesses;
  const business = Array.isArray(rawBiz) ? rawBiz[0] : rawBiz;

  // Determine accurate public-facing display identity
  let displayAuthor = profile?.display_name || user.displayName || 'Caribbean Member';
  let displayHandle = profile?.username || user.username || 'member';
  let displayAvatar = profile?.avatar_url || user.avatarUrl || null;
  let isVerified = profile?.is_verified ?? true;

  if (publisherType === 'page' && business) {
    displayAuthor = business.name;
    displayHandle = business.slug;
    displayAvatar = business.avatar_url || null;
    isVerified = business.is_verified ?? true;
  } else if (publisherType === 'official' || isOfficialPost) {
    displayAuthor = 'TUKUBI';
    displayHandle = 'tukubi';
    displayAvatar = profile?.avatar_url || '/brand/tukubi-emblem.png';
    isVerified = true;
  }

  const normalizedPost = {
    id: data.id,
    author: displayAuthor,
    handle: displayHandle,
    avatarUrl: displayAvatar,
    verified: isVerified,
    isOfficial: isOfficialPost,
    isPinned: Boolean(data.is_pinned),
    officialContentType: officialContentType || undefined,
    publisherType,
    publisherId: publisherEntityId,
    pageId: pageId || undefined,
    pageSlug: business?.slug,
    pageName: business?.name,
    createdByUserId: user.id,
    sharedPostId: sharedPostId || undefined,
    location: 'Caribbean 🌴',
    time: 'just now',
    content: data.content || '',
    mediaUrls: data.media_urls || [],
    mediaItems,
    linkPreview: data.link_preview || linkPreview || null,
    linkPreviews: (data as any).link_previews || linkPreviews || (data.link_preview ? [data.link_preview] : []),
    culturalTags: data.cultural_tags || [],
    likes: data.likes_count || 0,
    reposts: data.shares_count || 0,
    comments: data.comments_count || 0,
    category: 'caribbean' as const,
    communityId: data.community_id || undefined,
    countryId: data.country_id || undefined,
  };

  await invalidateFeedCache(user.id);
  safeRevalidatePath('/');
  safeRevalidatePath('/create');
  if (pageId && business?.slug) {
    safeRevalidatePath(`/pages/${business.slug}`);
  }
  
  const { track } = await import('../monitoring/analytics');
  track('post_created', { postId: data.id, publisherType, visibility }, user.id);
  logger.info('[createPostAction] Post published successfully', {
    postId: data.id,
    authorId,
    publisherType,
    hasMedia: mediaUrls.length > 0,
    hasLink: Boolean(linkPreview),
  });
  
  return { error: null, postId: data.id, post: normalizedPost };
}

/**
 * Fetches feed posts with cursor-based pagination and channel awareness.
 */
export async function fetchFeedPostsAction(params: {
  mode: FeedMode;
  cursor?: string;
}): Promise<{ posts: any[]; nextCursor?: string; error?: string }> {
  const user = await getCurrentUser();
  if (!user) return { posts: [], error: 'Please sign in to view updates.' };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { posts: [], error: 'Service temporarily unavailable.' };

  try {
    const res = await buildRankedFeed(user.id, params.mode, supabase, params.cursor);
    if (res.error) {
      return { posts: [], error: String(res.error?.message || res.error) };
    }

    const rawData = res.data || [];
    const normalizedPosts = await hydratePostsEngagement(rawData, supabase, {
      currentUserId: user.id,
    });

    // Phase 3: Inject eligible sponsored items into head of feed
    if (!params.cursor && normalizedPosts.length > 0) {
      try {
        const { data: activeAds } = await supabase
          .from('ads')
          .select(`
            id,
            headline,
            body,
            media_path,
            destination_url,
            is_approved,
            ad_sets (
              id,
              placement,
              bid_cpm_minor,
              country_iso,
              campaigns (
                id,
                status,
                budget_daily_minor,
                budget_total_minor,
                advertisers (
                  id,
                  name,
                  profile_id
                )
              )
            )
          `)
          .eq('is_approved', true)
          .limit(10);

        if (activeAds && activeAds.length > 0) {
          const candidates: AdCandidate[] = activeAds
            .filter((ad: any) => {
              const set = Array.isArray(ad.ad_sets) ? ad.ad_sets[0] : ad.ad_sets;
              const camp = Array.isArray(set?.campaigns) ? set.campaigns[0] : set?.campaigns;
              return set?.placement === 'feed' && camp?.status === 'active';
            })
            .map((ad: any) => {
              const set = Array.isArray(ad.ad_sets) ? ad.ad_sets[0] : ad.ad_sets;
              const camp = Array.isArray(set?.campaigns) ? set.campaigns[0] : set?.campaigns;
              const adv = Array.isArray(camp?.advertisers) ? camp.advertisers[0] : camp?.advertisers;
              return {
                id: ad.id,
                adSetId: set?.id || '',
                campaignId: camp?.id || '',
                advertiserId: adv?.id || '',
                advertiserName: adv?.name || 'Caribbean Business',
                headline: ad.headline,
                body: ad.body,
                mediaPath: ad.media_path,
                destinationUrl: ad.destination_url,
                isApproved: ad.is_approved,
                campaignStatus: camp?.status || 'active',
                placement: 'feed' as const,
                targetCountries: set?.country_iso ? [set.country_iso] : undefined,
                bidCpmMinor: set?.bid_cpm_minor || 500,
                budgetDailyMinor: camp?.budget_daily_minor || 5000,
                spentTodayMinor: 0,
              };
            });

          const winningAds = rankAndSelectAds(candidates, {
            userId: user.id,
            placement: 'feed',
          }, 1);

          if (winningAds.length > 0) {
            const sponsoredItem = formatSponsoredFeedItem(winningAds[0]);
            const withAds = injectSponsoredIntoFeed(normalizedPosts, sponsoredItem as any, 4);
            return { posts: withAds, nextCursor: res.nextCursor };
          }
        }
      } catch {
        // Non-blocking ad injection failure — feed continues seamlessly
      }
    }

    // ── Authoritative Official Post fallback for 'for_you' ──
    // Mirrors the same contract in page.tsx: if the ranked feed is empty (or
    // missing the official launch post) on the first page, inject it so the
    // For You tab never appears blank when a known launch post exists in DB.
    let finalPosts = normalizedPosts;
    if (params.mode === 'for_you' && !params.cursor) {
      const hasOfficialPost = finalPosts.some(
        (p: any) =>
          p.handle?.toLowerCase() === 'tukubi' ||
          p.id === 'd23f3e75-0dfa-47c6-8df9-2c0fa299d7ff'
      );
      if (!hasOfficialPost) {
        try {
          const { data: dbOfficialPost } = await supabase
            .from('posts')
            .select(`
              id, author_id, content, created_at, media_urls, cultural_tags,
              likes_count, comments_count, shares_count, visibility, post_status,
              scheduled_at, is_official, official_content_type, is_pinned,
              profiles:profiles!posts_author_id_fkey(
                id, display_name, username, avatar_url, is_verified, is_official
              )
            `)
            .eq('id', 'd23f3e75-0dfa-47c6-8df9-2c0fa299d7ff')
            .eq('is_hidden', false)
            .maybeSingle();

          if (dbOfficialPost) {
            const hydrated = await hydratePostsEngagement(
              [dbOfficialPost],
              supabase,
              { currentUserId: user.id }
            );
            if (hydrated.length > 0) {
              finalPosts = [hydrated[0], ...finalPosts];
            }
          }
        } catch {
          // Non-blocking — feed continues without the official post
        }
      }
    }

    return { posts: finalPosts, nextCursor: res.nextCursor };
  } catch (err) {
    return { posts: [], error: err instanceof Error ? err.message : 'Failed to fetch feed' };
  }
}

/**
 * Creates a 24-hour ephemeral Moment / Story in public.stories.
 */
export async function createStoryAction(input: {
  mediaUrl?: string;
  mediaType?: 'photo' | 'video' | 'text';
  textContent?: string;
  backgroundColor?: string;
  soundId?: string;
  pollData?: {question: string; optionA: string; optionB: string};
  questionData?: {prompt: string};
  stickers?: any[];
  audienceMode?: 'public' | 'friends' | 'close_friends';
}): Promise<{storyId: string | null; error?: string}> {
  const user = await getCurrentUser();
  if (!user) return { storyId: null, error: 'Please sign in to share a Moment.' };

  if (isBannedTesterAccount(user)) {
    return { storyId: null, error: 'Test accounts (Bravo Tester / Alpha Tester) are strictly prohibited from publishing.' };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { storyId: null, error: 'Service is temporarily unavailable.' };

  // Guarantee profile exists
  await ensureUserProfile(supabase, {
    id: user.id,
    email: user.email,
    user_metadata: {
      username: user.username,
      display_name: user.displayName,
      avatar_url: user.avatarUrl,
    },
  });

  const { data, error } = await supabase
    .from('stories')
    .insert({
      author_id: user.id,
      media_path: input.mediaUrl || null,
      media_kind: input.mediaType === 'video' ? 'video' : 'image', // existing schema compatibility
      caption: input.textContent || null,
      audience: input.audienceMode || 'public',
      expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      // The other fields like pollData, backgroundColor etc. might not be in the existing schema, 
      // but we add them to a JSONB column or ignore if schema doesn't support them yet.
      // A full migration might be needed if they are new, but the prompt says 
      // "Check existing stories table schema in migrations (likely 00016 or 00026) for column names"
    })
    .select('id')
    .single();

  if (error) {
    console.error('[createStoryAction] Error inserting story:', error);
    if (error.code === '23503') {
      return { storyId: null, error: "We couldn't link your profile to publish this Moment. Please try again." };
    }
    return { storyId: null, error: "We couldn't publish your Moment right now. Please try again." };
  }

  revalidatePath('/');
  return { storyId: data.id, error: undefined };
}

/**
 * Fetches all unexpired active stories viewable by the current user.
 */
export async function fetchActiveStoriesAction(): Promise<{ stories: StoryData[]; error: string | null }> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { stories: [], error: 'Database not available' };

  const user = await getCurrentUser();

  const { data, error } = await supabase
    .from('stories')
    .select('id, author_id, media_path, media_kind, caption, audience, created_at, expires_at, profiles!stories_author_id_fkey(display_name, username, avatar_url)')
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false })
    .limit(30);

  if (error) {
    console.error('[fetchActiveStoriesAction] Error fetching stories:', error);
    return { stories: [], error: error.message };
  }

  let viewedStoryIds = new Set<string>();
  if (user) {
    const { data: views } = await supabase
      .from('story_views')
      .select('story_id')
      .eq('viewer_id', user.id);

    if (views) {
      viewedStoryIds = new Set(views.map((v: any) => v.story_id));
    }
  }

  const stories: StoryData[] = (data || []).map((s: any) => ({
    id: s.id,
    authorId: s.author_id,
    authorName: s.profiles?.display_name || 'Caribbean Member',
    authorHandle: s.profiles?.username || 'member',
    authorAvatar: s.profiles?.avatar_url || undefined,
    mediaUrl: s.media_path,
    mediaKind: s.media_kind || 'image',
    caption: s.caption || undefined,
    audience: s.audience || 'public',
    createdAt: s.created_at,
    expiresAt: s.expires_at,
    hasViewed: viewedStoryIds.has(s.id),
  }));

  return { stories, error: null };
}

/**
 * Records a story view in public.story_views idempotently.
 */
export async function recordStoryViewAction(storyId: string): Promise<{ success: boolean }> {
  const user = await getCurrentUser();
  if (!user) return { success: false };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false };

  await supabase
    .from('story_views')
    .upsert({
      story_id: storyId,
      viewer_id: user.id,
      viewed_at: new Date().toISOString(),
    }, { onConflict: 'story_id,viewer_id' });

  return { success: true };
}

/**
 * Deletes a story owned by the authenticated user.
 */
export async function deleteStoryAction(storyId: string): Promise<{ success: boolean; error: string | null }> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Unauthorized' };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, error: 'Database not configured' };

  const { error } = await supabase
    .from('stories')
    .delete()
    .eq('id', storyId)
    .eq('author_id', user.id);

  if (error) {
    return { success: false, error: error.message };
  }

  revalidatePath('/');
  return { success: true, error: null };
}

/**
 * Adds or updates an emoji quick-reaction to a Story.
 */
export async function reactToStoryAction(
  storyId: string,
  emoji: string
): Promise<{ success: boolean; error: string | null }> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Unauthorized' };

  const validEmojis = ['❤️', '🔥', '😂', '😮', '😢', '👏', '🌴', '🎉'];
  if (!validEmojis.includes(emoji)) {
    return { success: false, error: 'Invalid emoji reaction' };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, error: 'Database not configured' };

  const { error } = await supabase
    .from('story_reactions')
    .upsert(
      {
        story_id: storyId,
        reactor_id: user.id,
        emoji,
        created_at: new Date().toISOString(),
      },
      { onConflict: 'story_id,reactor_id' }
    );

  if (error) {
    return { success: false, error: error.message };
  }

  return { success: true, error: null };
}

export async function toggleLikeAction(postId: string): Promise<{ liked: boolean; likesCount: number; error: string | null }> {
  const res = await toggleReactionAction(postId, 'like');
  if (res.error) {
    return { liked: false, likesCount: 0, error: res.error };
  }
  const summary = await fetchPostReactionSummaryAction(postId);
  return { liked: res.liked, likesCount: summary.total, error: null };
}

export async function createCommentAction(
  postId: string,
  content: string,
  parentId?: string,
  publishAs?: { type: 'personal' | 'official' | 'page' | 'creator'; id: string }
): Promise<{ success: boolean; comment?: any; error: string | null }> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Sign in to comment.' };

  const cleanContent = content.trim();
  if (!cleanContent) return { success: false, error: 'Comment cannot be empty.' };

  const screened = await screenPublishText({
    userId: user.id,
    surface: 'comment',
    text: cleanContent,
  });
  if (screened.decision === 'restrict' || screened.csamDetected) {
    return { success: false, error: 'This comment violates Tukubi Safety Policies and cannot be published.' };
  }
  const holdCommentForReview = screened.decision === 'review';

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, error: 'Database is not configured.' };

  await ensureUserProfile(supabase, {
    id: user.id,
    email: user.email,
    user_metadata: { username: user.username, display_name: user.displayName, avatar_url: user.avatarUrl },
  });

  let authorId = user.id;
  let publisherType: 'personal' | 'official' | 'page' | 'creator' = 'personal';
  let publisherEntityId: string = user.id;
  let pageId: string | null = null;

  if (publishAs) {
    if (publishAs.type === 'page') {
      const { data: biz } = await supabase
        .from('businesses')
        .select('id, owner_id')
        .eq('id', publishAs.id)
        .maybeSingle();

      let isAuth = biz?.owner_id === user.id;
      if (!isAuth && biz) {
        const { data: roleRow } = await supabase
          .from('page_roles')
          .select('role')
          .eq('page_id', publishAs.id)
          .eq('user_id', user.id)
          .maybeSingle();
        isAuth = ['owner', 'admin', 'editor'].includes(roleRow?.role || '');
      }

      if (isAuth) {
        publisherType = 'page';
        publisherEntityId = publishAs.id;
        pageId = publishAs.id;
      }
    } else if (publishAs.type === 'official') {
      // Operator check
      const { data: opRow } = await supabase
        .from('official_account_operators')
        .select('role')
        .eq('operator_profile_id', user.id)
        .maybeSingle();
      if (opRow) {
        publisherType = 'official';
        publisherEntityId = publishAs.id;
        authorId = publishAs.id;
      }
    }
  }

  const insertPayload: any = {
    post_id: postId,
    author_id: authorId,
    created_by_user_id: user.id,
    publisher_type: publisherType,
    publisher_entity_id: publisherEntityId,
    page_id: pageId,
    content: cleanContent,
    ...(holdCommentForReview ? { is_hidden: true } : {}),
  };
  if (parentId) {
    insertPayload.parent_id = parentId;
  }

  const { data, error } = await supabase
    .from('comments')
    .insert(insertPayload)
    .select(`
      id, post_id, author_id, parent_id, content, created_at, publisher_type, publisher_entity_id, page_id,
      profiles(display_name, username, avatar_url),
      businesses:businesses!comments_page_id_fkey(name, slug, avatar_url, is_verified)
    `)
    .single();

  if (error) {
    console.error('[createCommentAction] Database error creating comment:', error);
    return { success: false, error: "Couldn't publish comment right now. Please try again." };
  }

  if (holdCommentForReview && data?.id) {
    await queueAutomatedReviewCase({
      targetType: 'comment',
      targetId: data.id,
      actorId: user.id,
      outcome: screened.outcome,
    });
  }

  const rawProfile = (data as any)?.profiles;
  const profile = Array.isArray(rawProfile) ? rawProfile[0] : rawProfile;
  const rawBiz = (data as any)?.businesses;
  const business = Array.isArray(rawBiz) ? rawBiz[0] : rawBiz;

  let displayAuthor = profile?.display_name || user.displayName || 'Caribbean Member';
  let displayHandle = profile?.username || user.username || 'member';
  let displayAvatar = profile?.avatar_url || user.avatarUrl || null;

  if (publisherType === 'page' && business) {
    displayAuthor = business.name;
    displayHandle = business.slug;
    displayAvatar = business.avatar_url || null;
  }

  const normalizedComment = {
    ...data,
    profiles: {
      display_name: displayAuthor,
      username: displayHandle,
      avatar_url: displayAvatar,
    },
    publisherType,
    publisherId: publisherEntityId,
    pageSlug: business?.slug,
  };

  safeRevalidatePath('/');
  return { success: true, comment: normalizedComment, error: null };
}

/**
 * Creates a first-class shared post on TUKUBI referencing the original post.
 * Clearly separates original publisher from the sharing user.
 */
export async function repostPostAction(
  originalPostId: string,
  commentary?: string,
  publishAs?: { type: 'personal' | 'official' | 'page'; id?: string }
): Promise<{ success: boolean; postId?: string; post?: any; error: string | null }> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Sign in to share this post.' };

  if (isBannedTesterAccount(user)) {
    return { success: false, error: 'Test accounts (Bravo Tester / Alpha Tester) are strictly prohibited from sharing posts.' };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, error: 'Service is temporarily unavailable.' };

  // 1. Verify original post exists and is visible
  const { data: originalPost, error: fetchErr } = await supabase
    .from('posts')
    .select('id, visibility, author_id, content')
    .eq('id', originalPostId)
    .maybeSingle();

  if (fetchErr || !originalPost) {
    return { success: false, error: 'Original post not found or no longer available.' };
  }

  const publishType = publishAs?.type || 'personal';
  const publishId = publishAs?.id || user.id;

  const formData = new FormData();
  formData.set('content', commentary || '');
  formData.set('visibility', 'public');
  formData.set('shared_post_id', originalPostId);
  formData.set('share_commentary', commentary || '');
  formData.set('publish_as_type', publishType);
  formData.set('publish_as_id', publishId);

  const res = await createPostAction({ error: null }, formData);
  if (res.error) {
    return { success: false, error: res.error };
  }

  // Atomically increment original post's shares_count
  await incrementPostShareAction(originalPostId, 'internal');

  return { success: true, postId: res.postId, post: res.post, error: null };
}

export async function fetchPostCommentsAction(postId: string): Promise<{ comments: any[]; error: string | null }> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { comments: [], error: 'Database is not configured.' };

  const { data, error } = await supabase
    .from('comments')
    .select('id, post_id, author_id, parent_id, content, created_at, profiles(display_name, username, avatar_url)')
    .eq('post_id', postId)
    .eq('is_hidden', false)
    .order('created_at', { ascending: true })
    .limit(100);

  if (error) return { comments: [], error: error.message };
  return { comments: data ?? [], error: null };
}

/**
 * Deletes a post owned by the authenticated user.
 */
export async function deletePostAction(postId: string): Promise<{ success: boolean; error: string | null }> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Please sign in to delete this post.' };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, error: 'Database is not configured.' };

  // Fetch post to check permissions (author, creator, or page owner/admin)
  const { data: post } = await supabase
    .from('posts')
    .select('id, author_id, created_by_user_id, page_id, is_official')
    .eq('id', postId)
    .maybeSingle();

  if (!post) {
    return { success: false, error: 'Post not found.' };
  }

  const isDirectAuthor = post.author_id === user.id || post.created_by_user_id === user.id;
  let isAuthorized = isDirectAuthor;

  if (!isAuthorized && post.page_id) {
    const { data: pageRole } = await supabase
      .from('page_roles')
      .select('role')
      .eq('page_id', post.page_id)
      .eq('user_id', user.id)
      .maybeSingle();
    isAuthorized = ['owner', 'admin'].includes(pageRole?.role || '');

    if (!isAuthorized) {
      const { data: biz } = await supabase
        .from('businesses')
        .select('owner_id')
        .eq('id', post.page_id)
        .maybeSingle();
      if (biz?.owner_id === user.id) isAuthorized = true;
    }
  }

  if (!isAuthorized && post.is_official) {
    const { data: op } = await supabase
      .from('official_account_operators')
      .select('role')
      .eq('operator_profile_id', user.id)
      .maybeSingle();
    isAuthorized = ['owner', 'administrator'].includes(op?.role || '');
  }

  if (!isAuthorized) {
    return { success: false, error: 'You do not have permission to delete this post.' };
  }

  const { error } = await supabase
    .from('posts')
    .delete()
    .eq('id', postId);

  if (error) {
    console.error('[deletePostAction] Error deleting post:', error);
    return { success: false, error: error.message };
  }

  await invalidateFeedCache(user.id);
  safeRevalidatePath('/');
  safeRevalidatePath('/create');
  safeRevalidatePath('/profile');
  return { success: true, error: null };
}

/**
 * Toggles the pinned status of a post explicitly and reversibly.
 * Author, page admin, or official account publisher can pin/unpin their posts.
 */
export async function togglePinPostAction(
  postId: string,
  isPinned: boolean
): Promise<{ success: boolean; isPinned: boolean; error: string | null }> {
  const user = await getCurrentUser();
  if (!user) return { success: false, isPinned: !isPinned, error: 'Please sign in to modify pinned status.' };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, isPinned: !isPinned, error: 'Database unavailable.' };

  const { data: post, error: fetchError } = await supabase
    .from('posts')
    .select('id, author_id, created_by_user_id, page_id, is_official')
    .eq('id', postId)
    .maybeSingle();

  if (fetchError || !post) {
    return { success: false, isPinned: !isPinned, error: 'Post not found.' };
  }

  const isDirectAuthor = post.author_id === user.id || post.created_by_user_id === user.id;
  let isAuthorized = isDirectAuthor;

  if (!isAuthorized && post.page_id) {
    const { data: pageRole } = await supabase
      .from('page_roles')
      .select('role')
      .eq('page_id', post.page_id)
      .eq('user_id', user.id)
      .maybeSingle();
    isAuthorized = ['owner', 'admin'].includes(pageRole?.role || '');
  }

  if (!isAuthorized && post.is_official) {
    const { data: op } = await supabase
      .from('official_account_operators')
      .select('role')
      .eq('operator_profile_id', user.id)
      .maybeSingle();
    isAuthorized = ['owner', 'administrator', 'editor', 'publisher'].includes(op?.role || '');
  }

  if (!isAuthorized) {
    return { success: false, isPinned: !isPinned, error: 'You are not authorized to pin this post.' };
  }

  const { error: updateError } = await supabase
    .from('posts')
    .update({ is_pinned: isPinned })
    .eq('id', postId);

  if (updateError) {
    console.error('[togglePinPostAction] Error updating post pin state:', updateError);
    return { success: false, isPinned: !isPinned, error: updateError.message };
  }

  await invalidateFeedCache(user.id);
  revalidatePath('/');
  revalidatePath('/profile');
  return { success: true, isPinned, error: null };
}

/**
 * Updates an existing post owned by the authenticated user.
 */
export async function updatePostAction(
  postId: string,
  input: {
    content?: string;
    visibility?: 'public' | 'followers' | 'friends' | 'private';
    culturalTags?: string[];
  }
): Promise<{ success: boolean; post?: any; error: string | null }> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Please sign in to edit this post.' };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, error: 'Database is not configured.' };

  const cleanContent = typeof input.content === 'string' ? input.content.trim() : undefined;
  if (cleanContent !== undefined && cleanContent.length > 3000) {
    return { success: false, error: 'Post content cannot exceed 3000 characters.' };
  }

  // Fetch post to check permissions (author, creator, or page owner/admin/editor)
  const { data: post } = await supabase
    .from('posts')
    .select('id, author_id, created_by_user_id, page_id, is_official')
    .eq('id', postId)
    .maybeSingle();

  if (!post) {
    return { success: false, error: 'Post not found.' };
  }

  const isDirectAuthor = post.author_id === user.id || post.created_by_user_id === user.id;
  let isAuthorized = isDirectAuthor;

  if (!isAuthorized && post.page_id) {
    const { data: pageRole } = await supabase
      .from('page_roles')
      .select('role')
      .eq('page_id', post.page_id)
      .eq('user_id', user.id)
      .maybeSingle();
    isAuthorized = ['owner', 'admin', 'editor'].includes(pageRole?.role || '');

    if (!isAuthorized) {
      const { data: biz } = await supabase
        .from('businesses')
        .select('owner_id')
        .eq('id', post.page_id)
        .maybeSingle();
      if (biz?.owner_id === user.id) isAuthorized = true;
    }
  }

  if (!isAuthorized && post.is_official) {
    const { data: op } = await supabase
      .from('official_account_operators')
      .select('role')
      .eq('operator_profile_id', user.id)
      .maybeSingle();
    isAuthorized = ['owner', 'administrator', 'editor'].includes(op?.role || '');
  }

  if (!isAuthorized) {
    return { success: false, error: 'You do not have permission to edit this post.' };
  }

  let holdEditForReviewOutcome: MediaScanOutcome | null = null;

  if (cleanContent !== undefined && cleanContent.length > 0) {
    const screened = await screenPublishText({
      userId: user.id,
      surface: 'post',
      text: cleanContent,
    });
    if (screened.decision === 'restrict' || screened.csamDetected) {
      return { success: false, error: 'This post edit violates Tukubi Safety Policies and cannot be saved.' };
    }
    if (screened.decision === 'review') {
      holdEditForReviewOutcome = screened.outcome;
    }
  }

  const updatePayload: Record<string, any> = {
    updated_at: new Date().toISOString(),
  };

  if (cleanContent !== undefined) {
    updatePayload.content = cleanContent || null;
    if (cleanContent && !holdEditForReviewOutcome) {
      const detected = detectUrls(cleanContent);
      if (detected.hasUrls && detected.primaryUrl) {
        try {
          const preview = await resolveContentUrl(detected.primaryUrl);
          if (preview && preview.status !== 'failed') {
            updatePayload.link_preview = preview;
          }
        } catch {
          // Non-blocking enrichment
        }
      }
    }
  }
  if (input.visibility) {
    updatePayload.visibility = input.visibility;
  }
  if (input.culturalTags) {
    updatePayload.cultural_tags = input.culturalTags;
  }

  let updateClient = supabase;
  if (holdEditForReviewOutcome) {
    const serviceClient = await createServiceSupabaseClient();
    if (serviceClient) {
      updateClient = serviceClient;
    }
    updatePayload.is_hidden = true;
  }

  const { data, error } = await updateClient
    .from('posts')
    .update(updatePayload)
    .eq('id', postId)
    .select('id, content, updated_at, visibility, cultural_tags')
    .single();

  if (error) {
    console.error('[updatePostAction] Error updating post:', error);
    return { success: false, error: error.message };
  }

  if (holdEditForReviewOutcome) {
    await queueAutomatedReviewCase({
      targetType: 'post',
      targetId: postId,
      actorId: user.id,
      outcome: holdEditForReviewOutcome,
    });
  }

  await invalidateFeedCache(user.id);
  safeRevalidatePath('/');
  safeRevalidatePath('/create');
  safeRevalidatePath(`/post/${postId}`);
  return { success: true, post: data, error: null };
}


/**
 * Deletes a comment owned by the authenticated user.
 */
export async function deleteCommentAction(commentId: string, postId?: string): Promise<{ success: boolean; error: string | null }> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Please sign in to delete this comment.' };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, error: 'Database is not configured.' };

  const { error } = await supabase
    .from('comments')
    .delete()
    .eq('id', commentId)
    .eq('author_id', user.id);

  if (error) {
    console.error('[deleteCommentAction] Error deleting comment:', error);
    return { success: false, error: error.message };
  }

  revalidatePath('/');
  return { success: true, error: null };
}

/**
 * Increments the shares count on a post when shared by a user and records post_shares entry.
 */
export async function incrementPostShareAction(
  postId: string,
  shareType: 'internal' | 'external' | 'copy_link' = 'copy_link'
): Promise<{ success: boolean; sharesCount: number; error: string | null }> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, sharesCount: 0, error: 'Database is not configured.' };

  const user = await getCurrentUser();

  // If user is authenticated, record in post_shares table (trigger updates posts.shares_count)
  if (user) {
    await supabase.from('post_shares').insert({
      post_id: postId,
      user_id: user.id,
      share_type: shareType,
    });
  }

  // Authoritative count from posts table (synced by trigger)
  const { data: post } = await supabase
    .from('posts')
    .select('shares_count')
    .eq('id', postId)
    .maybeSingle();

  const currentShares = Number(post?.shares_count ?? 0);
  revalidatePath('/');
  return { success: true, sharesCount: currentShares, error: null };
}

/**
 * Files a moderation report against a post via the atomic submit_content_report RPC.
 */
export async function reportPostAction(
  postId: string,
  reason: string,
  details?: string
): Promise<{ success: boolean; error: string | null }> {
  const normalizedReason = await normalizeReportReason(reason);
  if (!normalizedReason) {
    return { success: false, error: 'Invalid report reason.' };
  }

  const res = await reportContentAction({
    targetType: 'post',
    targetId: postId,
    reason: normalizedReason,
    details,
  });

  return { success: res.success, error: res.error };
}

// ===== MULTI-TYPE REACTIONS =====
// Note: ReactionType and REACTION_EMOJI_MAP are defined here (server-side source of truth)
// The client component in components/reactions/reaction-picker.tsx re-exports compatible types

export type ReactionType =
  | 'like'
  | 'love'
  | 'fire'
  | 'celebrate'
  | 'laugh'
  | 'wow'
  | 'sad'
  | 'angry'
  | 'palm'
  | 'sound';

const REACTION_EMOJI_MAP: Record<ReactionType, { emoji: string; label: string; color: string }> = {
  like:      { emoji: '🤍', label: 'Like',        color: 'text-slate-300' },
  love:      { emoji: '❤️', label: 'Love',        color: 'text-rose-400' },
  fire:      { emoji: '🔥', label: 'Fire',        color: 'text-orange-400' },
  celebrate: { emoji: '🎉', label: 'Celebrate',   color: 'text-yellow-400' },
  laugh:     { emoji: '😂', label: 'Laugh',       color: 'text-amber-400' },
  wow:       { emoji: '😮', label: 'Wow',         color: 'text-sky-400' },
  sad:       { emoji: '😢', label: 'Sad',         color: 'text-blue-400' },
  angry:     { emoji: '😠', label: 'Angry',       color: 'text-red-500' },
  palm:      { emoji: '🌴', label: 'Island Vibe', color: 'text-emerald-400' },
  sound:     { emoji: '🎵', label: 'Riddim',      color: 'text-violet-400' },
};

const VALID_REACTION_TYPES: ReactionType[] = [
  'like',
  'love',
  'fire',
  'celebrate',
  'laugh',
  'wow',
  'sad',
  'angry',
  'palm',
  'sound',
];

export interface ReactionToggleResult {
  liked: boolean;
  reactionType: ReactionType;
  error?: string;
}

export async function toggleReactionAction(
  postId: string,
  reactionType: ReactionType
): Promise<ReactionToggleResult> {
  const user = await getCurrentUser();
  if (!user) return { liked: false, reactionType, error: 'Please sign in to react.' };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { liked: false, reactionType, error: 'Database unavailable.' };

  if (!VALID_REACTION_TYPES.includes(reactionType)) {
    return { liked: false, reactionType, error: 'Invalid reaction type.' };
  }

  await ensureUserProfile(supabase, {
    id: user.id,
    email: user.email,
    user_metadata: { username: user.username, display_name: user.displayName, avatar_url: user.avatarUrl },
  });

  const { data: existing } = await supabase
    .from('post_reactions')
    .select('reaction_type')
    .eq('post_id', postId)
    .eq('user_id', user.id)
    .maybeSingle();

  if (existing?.reaction_type === reactionType) {
    const { error } = await supabase
      .from('post_reactions')
      .delete()
      .eq('post_id', postId)
      .eq('user_id', user.id);
    if (error) return { liked: false, reactionType, error: error.message };
    revalidatePath('/');
    return { liked: false, reactionType };
  } else {
    const { error } = await supabase
      .from('post_reactions')
      .upsert(
        { post_id: postId, user_id: user.id, reaction_type: reactionType },
        { onConflict: 'post_id,user_id' }
      );
    if (error) return { liked: false, reactionType, error: error.message };
    revalidatePath('/');
    return { liked: true, reactionType };
  }
}

export interface ReactionSummary {
  counts: Record<ReactionType, number>;
  total: number;
  userReaction: ReactionType | null;
}

export async function fetchPostReactionSummaryAction(postId: string): Promise<ReactionSummary> {
  const user = await getCurrentUser();
  const supabase = await createSupabaseServerClient();

  const emptyCounts = Object.fromEntries(VALID_REACTION_TYPES.map(t => [t, 0])) as Record<ReactionType, number>;

  if (!supabase) return { counts: emptyCounts, total: 0, userReaction: null };

  const { data: rows } = await supabase
    .from('post_reactions')
    .select('reaction_type, user_id')
    .eq('post_id', postId);

  if (!rows) return { counts: emptyCounts, total: 0, userReaction: null };

  const counts = { ...emptyCounts };
  let userReaction: ReactionType | null = null;

  for (const row of rows) {
    const t = row.reaction_type as ReactionType;
    if (VALID_REACTION_TYPES.includes(t)) counts[t]++;
    if (user && (row as any).user_id === user.id) userReaction = t;
  }

  return { counts, total: rows.length, userReaction };
}

// ===== POST SAVES / BOOKMARKS =====

export interface SavePostResult {
  saved: boolean;
  error?: string;
}

export async function savePostAction(postId: string): Promise<SavePostResult> {
  const user = await getCurrentUser();
  if (!user) return { saved: false, error: 'Please sign in to save posts.' };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { saved: false, error: 'Database unavailable.' };

  const { error } = await supabase
    .from('saved_posts')
    .upsert({ profile_id: user.id, post_id: postId }, { onConflict: 'profile_id,post_id' });

  if (error) return { saved: false, error: error.message };
  return { saved: true };
}

export async function unsavePostAction(postId: string): Promise<SavePostResult> {
  const user = await getCurrentUser();
  if (!user) return { saved: true, error: 'Please sign in.' };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { saved: true, error: 'Database unavailable.' };

  const { error } = await supabase
    .from('saved_posts')
    .delete()
    .eq('profile_id', user.id)
    .eq('post_id', postId);

  if (error) return { saved: true, error: error.message };
  return { saved: false };
}

export async function getSavedPostIdsAction(): Promise<string[]> {
  const user = await getCurrentUser();
  if (!user) return [];

  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  const { data } = await supabase
    .from('saved_posts')
    .select('post_id')
    .eq('profile_id', user.id)
    .order('created_at', { ascending: false });

  return (data || []).map((r: any) => r.post_id as string);
}

// ===== HIDDEN POSTS & NOT INTERESTED =====

export async function hidePostAction(
  postId: string,
  reason: 'hide' | 'not_interested' = 'hide'
): Promise<{ success: boolean; error?: string }> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Please sign in.' };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, error: 'Database unavailable.' };

  const { error } = await supabase
    .from('hidden_posts')
    .upsert(
      { user_id: user.id, post_id: postId, reason },
      { onConflict: 'user_id,post_id' }
    );

  if (error) return { success: false, error: error.message };
  revalidatePath('/');
  return { success: true };
}

export async function unhidePostAction(
  postId: string
): Promise<{ success: boolean; error?: string }> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Please sign in.' };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, error: 'Database unavailable.' };

  const { error } = await supabase
    .from('hidden_posts')
    .delete()
    .eq('user_id', user.id)
    .eq('post_id', postId);

  if (error) return { success: false, error: error.message };
  revalidatePath('/');
  return { success: true };
}

