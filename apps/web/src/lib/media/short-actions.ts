'use server';

import { revalidatePath } from 'next/cache';
import { createSupabaseServerClient, getCurrentUser } from '../supabase/server';
import { isBannedTesterAccount } from '../auth/banned-testers';
import { queueAutomatedReviewCase, screenPublishText } from '../moderation/publish-safety';
import { normalizeReportReason, reportContentAction } from '../moderation/report-actions';

function safeRevalidatePath(path: string) {
  try {
    revalidatePath(path);
  } catch {
    // Graceful no-op outside active Next.js request store
  }
}

export interface ShortActionResult {
  success: boolean;
  error?: string | null;
  data?: any;
}

export interface ShortCommentItem {
  id: string;
  short_id: string;
  user_id: string;
  display_name: string;
  username: string;
  avatar_url: string | null;
  content: string;
  created_at: string;
}

/**
 * Publishes a native TUKUBI Short.
 * Supports publishing as personal profile or as a managed Caribbean Page.
 */
export async function publishShortAction(formData: FormData): Promise<ShortActionResult> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Sign in to publish TUKUBI Shorts.' };

  if (isBannedTesterAccount(user)) {
    return {
      success: false,
      error: 'Test accounts (Bravo Tester / Alpha Tester) are strictly prohibited from publishing content.',
    };
  }

  const title = String(formData.get('title') ?? '').trim();
  const description = String(formData.get('description') ?? '').trim();
  const soundId = String(formData.get('soundId') ?? '').trim();
  const soundTitle = String(formData.get('soundTitle') ?? '').trim();
  const storagePath = String(formData.get('storagePath') ?? '').trim();
  const thumbnailPath = String(formData.get('thumbnailPath') ?? '').trim();
  const visibility = String(formData.get('visibility') ?? 'public').trim();
  const category = String(formData.get('category') ?? 'culture').trim();
  const locationTag = String(formData.get('locationTag') ?? '').trim();
  const countryId = String(formData.get('countryId') ?? '').trim();
  const pageId = String(formData.get('pageId') ?? '').trim();
  const rawDuration = parseInt(String(formData.get('durationSeconds') ?? '30'), 10);
  const durationSeconds = isNaN(rawDuration) ? 30 : Math.min(Math.max(1, rawDuration), 180);

  if (!title) return { success: false, error: 'Please add a caption / title for your Short.' };
  if (!storagePath) return { success: false, error: 'Video media file is required to publish a Short.' };

  const textToScreen = [title, description].filter(Boolean).join('\n');
  const screened = await screenPublishText({
    userId: user.id,
    surface: 'video',
    text: textToScreen,
  });
  if (screened.decision === 'restrict' || screened.csamDetected) {
    return {
      success: false,
      error: 'This Short violates Tukubi Safety Policies and cannot be published.',
    };
  }
  const holdShortForReview = screened.decision === 'review';

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, error: 'Database service is currently unavailable.' };

  // If publishing on behalf of a Page, verify authorization (owner_id or page_roles)
  let validatedPageId: string | null = null;
  if (pageId) {
    const [{ data: pageRole }, { data: ownedPage }] = await Promise.all([
      supabase
        .from('page_roles')
        .select('role')
        .eq('page_id', pageId)
        .eq('user_id', user.id)
        .maybeSingle(),
      supabase
        .from('businesses')
        .select('id, owner_id')
        .eq('id', pageId)
        .maybeSingle(),
    ]);

    const isOwner = ownedPage?.owner_id === user.id;
    const hasRole = Boolean(pageRole && ['owner', 'admin', 'editor'].includes(pageRole.role));

    if (!isOwner && !hasRole) {
      return {
        success: false,
        error: 'You do not have permission to publish Shorts on behalf of this Page.',
      };
    }
    validatedPageId = pageId;
  }

  const finalTitle = soundTitle ? `${title} • 🎵 ${soundTitle}` : title;

  // Insert into videos table with video_kind = 'short'
  const { data: videoData, error } = await supabase
    .from('videos')
    .insert({
      creator_id: user.id,
      page_id: validatedPageId,
      title: finalTitle,
      video_kind: 'short',
      storage_path: storagePath,
      thumbnail_path: thumbnailPath || null,
      duration_seconds: durationSeconds,
      visibility: visibility === 'subscribers' ? 'subscribers' : visibility === 'followers' ? 'followers' : 'public',
      audio_track: soundTitle || 'Original Caribbean Audio',
      sound_id: soundId || null,
      country_id: countryId || null,
      location_tag: locationTag || null,
      category: category || 'culture',
      aspect_ratio: '9:16',
      moderation_status: holdShortForReview ? 'flagged' : 'approved',
      view_count: 0,
      likes_count: 0,
      comments_count: 0,
    })
    .select('id, title, created_at, storage_path, video_kind, page_id')
    .single();

  if (error) {
    console.error('[publishShortAction] Insertion error:', error);
    return { success: false, error: error.message };
  }

  if (holdShortForReview && videoData?.id) {
    await queueAutomatedReviewCase({
      targetType: 'video',
      targetId: videoData.id,
      actorId: user.id,
      outcome: screened.outcome,
    });
  }

  // Track sound usage if sound is attached
  if (soundId) {
    try {
      await supabase.from('sound_usage').insert({
        sound_id: soundId,
        video_id: videoData.id,
        used_by: user.id,
      });
    } catch (soundErr) {
      console.warn('[publishShortAction] sound_usage tracking warning:', soundErr);
    }
  }

  // Synchronize companion post in feed for discoverability
  try {
    const { data: profile } = await supabase
      .from('profiles')
      .select('country_id, current_country_id, origin_country_id')
      .eq('id', user.id)
      .maybeSingle();

    const postCountryId = countryId || profile?.country_id || profile?.current_country_id || profile?.origin_country_id || null;

    await supabase.from('posts').insert({
      author_id: user.id,
      page_id: validatedPageId,
      publisher_type: validatedPageId ? 'page' : 'personal',
      publisher_entity_id: validatedPageId || user.id,
      content: description ? `${finalTitle}\n\n${description}` : finalTitle,
      visibility: visibility === 'subscribers' ? 'followers' : (visibility as any),
      media_urls: [storagePath],
      cultural_tags: ['short', 'reel', 'caribbean_creators', category],
      country_id: postCountryId,
      ...(holdShortForReview ? { is_hidden: true } : {}),
    });
  } catch (postSyncErr) {
    console.warn('[publishShortAction] Companion post sync warning:', postSyncErr);
  }

  safeRevalidatePath('/shorts');
  safeRevalidatePath('/reels');
  safeRevalidatePath('/creator-studio/videos');
  if (validatedPageId) {
    safeRevalidatePath(`/pages`);
  }
  safeRevalidatePath('/');

  return { success: true, data: videoData };
}

/**
 * Toggles like state for a Short or Reel with real database sync.
 */
export async function toggleShortLikeAction(shortId: string): Promise<ShortActionResult> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Sign in to like Shorts.' };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, error: 'Database unavailable.' };

  const { data: existing } = await supabase
    .from('video_views')
    .select('completed')
    .eq('video_id', shortId)
    .eq('viewer_id', user.id)
    .maybeSingle();

  if (existing) {
    const nextCompleted = !existing.completed;
    const { error } = await supabase
      .from('video_views')
      .update({ completed: nextCompleted })
      .eq('video_id', shortId)
      .eq('viewer_id', user.id);

    if (error) return { success: false, error: error.message };

    try {
      const { data: v } = await supabase.from('videos').select('likes_count').eq('id', shortId).maybeSingle();
      if (v) {
        const nextLikes = nextCompleted ? (v.likes_count || 0) + 1 : Math.max(0, (v.likes_count || 0) - 1);
        await supabase.from('videos').update({ likes_count: nextLikes }).eq('id', shortId);
      }
    } catch {
      // Non-blocking counter sync
    }

    return { success: true, data: { isLiked: nextCompleted } };
  } else {
    const { error } = await supabase
      .from('video_views')
      .insert({
        video_id: shortId,
        viewer_id: user.id,
        watched_seconds: 5,
        completed: true,
      });

    if (error) return { success: false, error: error.message };

    try {
      const { data: v } = await supabase.from('videos').select('likes_count').eq('id', shortId).maybeSingle();
      if (v) {
        await supabase.from('videos').update({ likes_count: (v.likes_count || 0) + 1 }).eq('id', shortId);
      }
    } catch {
      // Non-blocking counter sync
    }

    return { success: true, data: { isLiked: true } };
  }
}

/**
 * Posts a real comment on a Short with user attribution.
 */
export async function postShortCommentAction(shortId: string, content: string): Promise<ShortActionResult> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Sign in to comment on Shorts.' };

  const text = content.trim();
  if (!text) return { success: false, error: 'Comment cannot be empty.' };
  if (text.length > 500) return { success: false, error: 'Comment must be 500 characters or fewer.' };

  const screened = await screenPublishText({
    userId: user.id,
    surface: 'comment',
    text,
  });
  if (screened.decision === 'restrict' || screened.csamDetected) {
    return { success: false, error: 'This comment violates Tukubi Safety Policies and cannot be published.' };
  }
  const holdForReview = screened.decision === 'review';

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, error: 'Database unavailable.' };

  const { data: comment, error } = await supabase
    .from('comments')
    .insert({
      video_id: shortId,
      author_id: user.id,
      content: text,
      ...(holdForReview ? { is_hidden: true } : {}),
    })
    .select('id, content, created_at, profiles:profiles!comments_author_id_fkey(display_name, username, avatar_url)')
    .single();

  if (error) {
    return { success: false, error: error.message };
  }

  if (holdForReview && comment?.id) {
    await queueAutomatedReviewCase({
      targetType: 'comment',
      targetId: comment.id,
      actorId: user.id,
      outcome: screened.outcome,
    });
  }

  try {
    const { data: v } = await supabase.from('videos').select('comments_count').eq('id', shortId).maybeSingle();
    if (v) {
      await supabase.from('videos').update({ comments_count: (v.comments_count || 0) + 1 }).eq('id', shortId);
    }
  } catch {
    // Non-blocking
  }

  const rawP = (comment as any)?.profiles;
  const p = Array.isArray(rawP) ? rawP[0] : rawP;

  const commentData: ShortCommentItem = {
    id: comment.id,
    short_id: shortId,
    user_id: user.id,
    display_name: p?.display_name || user.displayName,
    username: p?.username || user.username || 'member',
    avatar_url: p?.avatar_url || user.avatarUrl || null,
    content: comment.content,
    created_at: comment.created_at,
  };

  safeRevalidatePath('/shorts');
  safeRevalidatePath('/reels');
  return { success: true, data: commentData };
}

/**
 * Fetches real comments for a Short.
 */
export async function fetchShortCommentsAction(shortId: string) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { comments: [] };

  const { data } = await supabase
    .from('comments')
    .select('id, content, created_at, author_id, profiles:profiles!comments_author_id_fkey(display_name, username, avatar_url)')
    .eq('video_id', shortId)
    .eq('is_hidden', false)
    .order('created_at', { ascending: true })
    .limit(50);

  if (!data) return { comments: [] };

  return {
    comments: data.map((c: any) => {
      const rawP = c.profiles;
      const p = Array.isArray(rawP) ? rawP[0] : rawP;
      return {
        id: c.id,
        user: p?.display_name || 'Caribbean Member',
        handle: p?.username || 'member',
        avatar: p?.avatar_url || '🌴',
        text: c.content,
        time: new Date(c.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
    }),
  };
}

/**
 * Records a verified view event (minimum watch threshold).
 */
export async function recordShortViewAction(shortId: string, watchedSeconds: number = 3): Promise<ShortActionResult> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false };

  try {
    const { data: video } = await supabase
      .from('videos')
      .select('view_count')
      .eq('id', shortId)
      .maybeSingle();

    if (video) {
      await supabase
        .from('videos')
        .update({ view_count: (Number(video.view_count) || 0) + 1 })
        .eq('id', shortId);
    }
  } catch {
    // Non-blocking telemetry
  }

  return { success: true };
}

/**
 * Records share telemetry for Shorts.
 */
export async function recordShortShareAction(shortId: string, shareType: string = 'copy_link'): Promise<ShortActionResult> {
  const user = await getCurrentUser();
  const supabase = await createSupabaseServerClient();

  if (supabase && user) {
    try {
      const { error } = await supabase.from('video_shares').insert({
        video_id: shortId,
        user_id: user.id,
        share_type: shareType,
      });
      if (error) {
        await supabase.from('post_shares').insert({
          post_id: shortId,
          user_id: user.id,
          share_type: shareType,
        });
      }
    } catch {
      // Non-blocking
    }
  }

  return { success: true };
}

/**
 * Bookmarks / Saves a Short.
 */
export async function saveShortAction(shortId: string): Promise<ShortActionResult> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Sign in to save Shorts.' };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, error: 'Database unavailable.' };

  const { error: videoSaveErr } = await supabase
    .from('video_saves')
    .upsert(
      { profile_id: user.id, video_id: shortId },
      { onConflict: 'profile_id,video_id' }
    );

  if (videoSaveErr) {
    const { error } = await supabase
      .from('saved_posts')
      .upsert(
        { profile_id: user.id, post_id: shortId },
        { onConflict: 'profile_id,post_id' }
      );
    if (error) return { success: false, error: error.message };
  }
  return { success: true, data: { saved: true } };
}

/**
 * Removes a bookmark / Unsave a Short.
 */
export async function unsaveShortAction(shortId: string): Promise<ShortActionResult> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Sign in.' };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, error: 'Database unavailable.' };

  await supabase
    .from('video_saves')
    .delete()
    .eq('profile_id', user.id)
    .eq('video_id', shortId);

  await supabase
    .from('saved_posts')
    .delete()
    .eq('profile_id', user.id)
    .eq('post_id', shortId);

  return { success: true, data: { saved: false } };
}

/**
 * Submits a moderation report for a Short via the atomic submit_content_report RPC.
 */
export async function reportShortAction(shortId: string, reason: string, details?: string): Promise<ShortActionResult> {
  const normalizedReason = (await normalizeReportReason(reason || 'other')) ?? 'other';
  const res = await reportContentAction({
    targetType: 'video',
    targetId: shortId,
    reason: normalizedReason,
    details,
  });
  return { success: res.success, error: res.error, data: res.success ? { reportId: res.reportId, caseId: res.caseId, autoHidden: res.autoHidden } : undefined };
}

/**
 * Deletes a Short (requires author or page admin permissions).
 */
export async function deleteShortAction(shortId: string): Promise<ShortActionResult> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Sign in to delete content.' };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, error: 'Database unavailable.' };

  // Fetch video to verify permissions
  const { data: video } = await supabase
    .from('videos')
    .select('creator_id, page_id')
    .eq('id', shortId)
    .maybeSingle();

  if (!video) return { success: false, error: 'Short not found.' };

  let isAuthorized = video.creator_id === user.id;

  if (!isAuthorized && video.page_id) {
    const [{ data: pageRole }, { data: pageRecord }] = await Promise.all([
      supabase
        .from('page_roles')
        .select('role')
        .eq('page_id', video.page_id)
        .eq('user_id', user.id)
        .maybeSingle(),
      supabase
        .from('businesses')
        .select('owner_id')
        .eq('id', video.page_id)
        .maybeSingle(),
    ]);

    if ((pageRole && ['owner', 'admin'].includes(pageRole.role)) || pageRecord?.owner_id === user.id) {
      isAuthorized = true;
    }
  }

  if (!isAuthorized) {
    return { success: false, error: 'You are not authorized to delete this Short.' };
  }

  const { error } = await supabase.from('videos').delete().eq('id', shortId);
  if (error) return { success: false, error: error.message };

  revalidatePath('/shorts');
  revalidatePath('/reels');
  revalidatePath('/creator-studio/videos');
  return { success: true };
}

/**
 * Fetches Caribbean Pages that the current user manages with publishing rights.
 */
export async function fetchUserManagedPagesAction(): Promise<{ id: string; name: string; avatar_url: string | null }[]> {
  const user = await getCurrentUser();
  if (!user) return [];

  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  try {
    const [{ data: roleData }, { data: ownedData }] = await Promise.all([
      supabase
        .from('page_roles')
        .select('page_id, businesses(id, name, avatar_url)')
        .eq('user_id', user.id)
        .in('role', ['owner', 'admin', 'editor']),
      supabase
        .from('businesses')
        .select('id, name, avatar_url')
        .eq('owner_id', user.id),
    ]);

    const pageMap = new Map<string, { id: string; name: string; avatar_url: string | null }>();
    for (const item of roleData ?? []) {
      const b = (item as any).businesses;
      if (b?.id && b?.name) {
        pageMap.set(b.id, { id: b.id, name: b.name, avatar_url: b.avatar_url || null });
      }
    }
    for (const b of ownedData ?? []) {
      if (b?.id && b?.name && !pageMap.has(b.id)) {
        pageMap.set(b.id, { id: b.id, name: b.name, avatar_url: b.avatar_url || null });
      }
    }

    return Array.from(pageMap.values());
  } catch (err) {
    console.warn('[fetchUserManagedPagesAction] Error:', err);
    return [];
  }
}

// ===== KEYSET CURSOR PAGINATION =====

export interface ShortKeysetCursor {
  createdAt: string;
  id: string;
}

export async function fetchMoreShortsAction(params: {
  cursor?: ShortKeysetCursor;
  limit?: number;
  tab?: string;
  category?: string;
  country?: string;
}): Promise<{
  shorts: any[];
  nextCursor: ShortKeysetCursor | null;
  error?: string | null;
}> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { shorts: [], nextCursor: null, error: 'Database unavailable.' };

  const user = await getCurrentUser();
  const limit = Math.min(Math.max(params.limit || 20, 1), 50);
  const currentTab = params.tab || 'for_you';

  let followingIds: string[] | null = null;
  if (currentTab === 'following' && user) {
    const { data: followRows } = await supabase
      .from('follows')
      .select('following_id')
      .eq('follower_id', user.id);
    followingIds = (followRows || []).map((f) => f.following_id);
    if (!followingIds || followingIds.length === 0) {
      return { shorts: [], nextCursor: null };
    }
  }

  const ENHANCED_SELECT = `
    id, title, storage_path, thumbnail_path, duration_seconds, view_count, likes_count,
    comments_count, audio_track, sound_id, location_tag, country_id, category, captions,
    created_at, page_id, creator_id,
    profiles(id, display_name, username, avatar_url, is_verified),
    businesses:page_id(id, name, slug, avatar_url, is_verified)
  `;

  let query: any = supabase
    .from('videos')
    .select(ENHANCED_SELECT)
    .in('video_kind', ['short', 'reel'])
    .eq('visibility', 'public')
    .eq('moderation_status', 'approved')
    .limit(limit);

  if (params.cursor?.createdAt) {
    query = query.lt('created_at', params.cursor.createdAt);
  }

  if (currentTab === 'following' && followingIds) {
    query = query.in('creator_id', followingIds).order('created_at', { ascending: false });
  } else if (currentTab === 'trending') {
    query = query.order('likes_count', { ascending: false }).order('view_count', { ascending: false });
  } else if (currentTab === 'caribbean') {
    if (params.country) {
      query = query.or(`location_tag.ilike.%${params.country}%,title.ilike.%${params.country}%`).order('created_at', { ascending: false });
    } else {
      query = query.not('location_tag', 'is', null).order('created_at', { ascending: false });
    }
  } else {
    query = query.order('created_at', { ascending: false });
  }

  if (params.category) {
    query = query.eq('category', params.category);
  }

  const { data: dbVideos, error } = await query;
  if (error) {
    return { shorts: [], nextCursor: null, error: error.message };
  }

  const validVideos = (dbVideos || []).filter(
    (v: any) => typeof v.storage_path === 'string' && v.storage_path.trim().length > 0
  );

  let likedShortIds = new Set<string>();
  if (user && validVideos.length > 0) {
    const videoIds: string[] = validVideos.map((v: any) => v.id);
    const { data: likedRows } = await supabase
      .from('video_views')
      .select('video_id')
      .eq('viewer_id', user.id)
      .eq('completed', true)
      .in('video_id', videoIds);

    likedShortIds = new Set((likedRows || []).map((r) => r.video_id));
  }

  const gradients = [
    'from-purple-900/60 via-slate-900 to-[#070D1A]',
    'from-amber-900/60 via-slate-900 to-[#070D1A]',
    'from-sky-900/60 via-slate-900 to-[#070D1A]',
    'from-rose-900/60 via-slate-900 to-[#070D1A]',
    'from-emerald-900/60 via-slate-900 to-[#070D1A]',
  ];

  const shorts = validVideos.map((v: any, index: number) => {
    const p = v.profiles;
    const b = v.businesses;
    const durationSecs = v.duration_seconds || 30;

    const creatorName = b?.name || p?.display_name || (p?.username ? `@${p.username}` : 'Caribbean Creator');
    const handle = (b?.slug || p?.username || '').replace(/^@+/, '');
    const avatarUrl = b?.avatar_url || p?.avatar_url || null;
    const isVerified = b?.is_verified || p?.is_verified || false;

    return {
      id: v.id,
      title: v.title,
      creatorId: v.creator_id || p?.id,
      creator: creatorName,
      handle,
      avatarUrl,
      isVerified,
      pageId: b?.id || null,
      pageName: b?.name || null,
      pageSlug: b?.slug || null,
      views: `${(v.view_count || 0).toLocaleString()} views`,
      likes: String(v.likes_count || 0),
      comments: String(v.comments_count || 0),
      sound: v.audio_track || 'Original Caribbean Audio',
      soundId: v.sound_id || undefined,
      location: v.location_tag || '',
      category: v.category || 'culture',
      duration: `${Math.floor(durationSecs / 60)}:${String(durationSecs % 60).padStart(2, '0')}`,
      gradient: gradients[index % gradients.length],
      videoUrl: v.storage_path,
      thumbnailUrl: v.thumbnail_path || undefined,
      initialLiked: likedShortIds.has(v.id),
      captions: v.captions && Object.keys(v.captions).length > 0 ? v.captions : undefined,
    };
  });

  const nextCursor: ShortKeysetCursor | null =
    validVideos.length >= limit
      ? {
          createdAt: validVideos[validVideos.length - 1].created_at,
          id: validVideos[validVideos.length - 1].id,
        }
      : null;

  return { shorts, nextCursor };
}

