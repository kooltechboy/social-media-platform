/**
 * TUKUBI Universal Content & Media Architecture
 * Facebook Content Provider — Production Grade
 */

import { ContentProviderName, ContentResolutionOptions, ResolvedContentMetadata } from '../types';
import { BaseContentProvider } from './base-provider';
import { safeFetch } from '../ssrf-guard';

const NON_AUTHOR_SEGMENTS = new Set([
  'watch',
  'reel',
  'reels',
  'plugins',
  'story.php',
  'share',
  'sharer',
  'sharer.php',
  'photo',
  'photo.php',
  'photos',
  'permalink.php',
  'profile.php',
  'groups',
  'events',
  'marketplace',
  'pages',
  'hashtag',
  'login',
  'login.php',
  'p',
  'v',
  'r',
]);

const LOGIN_WALL_TITLES = new Set([
  'log in or sign up to view',
  'log into facebook',
  'log in to facebook',
  'facebook - log in or sign up',
]);

export class FacebookProvider extends BaseContentProvider {
  readonly name: ContentProviderName = 'facebook';
  readonly displayName = 'Facebook';

  canHandle(target: URL | string): boolean {
    const url = this.toURL(target);
    if (!url) return false;
    const host = url.hostname.toLowerCase();
    return (
      host === 'facebook.com' ||
      host === 'www.facebook.com' ||
      host === 'm.facebook.com' ||
      host === 'mobile.facebook.com' ||
      host === 'web.facebook.com' ||
      host === 'fb.watch' ||
      host === 'fb.com'
    );
  }

  private extractIdentifiers(url: URL): {
    isVideo: boolean;
    isWatch: boolean;
    isReel: boolean;
    videoId: string | null;
    postId: string | null;
    authorName: string | null;
  } {
    const host = url.hostname.toLowerCase();
    const pathname = url.pathname;
    const isWatch = host === 'fb.watch' || pathname.includes('/watch');
    const isReel =
      pathname.includes('/reel/') ||
      pathname.includes('/reels/') ||
      /^\/share\/r\//i.test(pathname);
    const isVideoPath =
      pathname.includes('/videos/') ||
      pathname.includes('/video.php') ||
      /^\/share\/v\//i.test(pathname);
    const isVideo = isWatch || isReel || isVideoPath;

    let videoId: string | null = null;
    let postId: string | null = null;
    let authorName: string | null = null;

    if (isWatch) {
      videoId = url.searchParams.get('v') || pathname.replace(/^\/+/, '').split('/')[0] || null;
    }

    const reelMatch = pathname.match(/\/(?:reel(?:s)?|share\/r)\/([a-zA-Z0-9_-]+)/i);
    if (reelMatch && reelMatch[1]) {
      videoId = reelMatch[1];
    }

    const videoMatch = pathname.match(/\/(?:videos|share\/v)\/([a-zA-Z0-9_-]+)/i);
    if (videoMatch && videoMatch[1]) {
      videoId = videoMatch[1];
    }

    const postMatch = pathname.match(/\/(?:posts|share\/p)\/([a-zA-Z0-9_-]+)/i);
    if (postMatch && postMatch[1]) {
      postId = postMatch[1];
    }

    // Extract page or user handle from path e.g. /TrinidadCarnival/posts/...
    const segments = pathname.split('/').filter(Boolean);
    if (segments.length >= 1 && !NON_AUTHOR_SEGMENTS.has(segments[0].toLowerCase())) {
      try {
        authorName = decodeURIComponent(segments[0]);
      } catch {
        authorName = segments[0];
      }
    }

    return { isVideo, isWatch, isReel, videoId, postId, authorName };
  }

  async resolve(
    url: URL,
    options?: ContentResolutionOptions
  ): Promise<ResolvedContentMetadata | null> {
    let resolvedUrl = url;
    let identifiers = this.extractIdentifiers(resolvedUrl);

    let title: string | undefined;
    let description: string | undefined;
    let thumbnailUrl: string | undefined;

    // 1. Fetch public OpenGraph metadata via safeFetch (reading <head> only for speed & size safety)
    try {
      const res = await safeFetch(url.toString(), {
        timeoutMs: options?.timeoutMs ?? 6000,
        maxRedirects: 5,
        allowPrivateIps: options?.allowPrivateIps,
      });

      if (res.url) {
        const finalUrl = this.toURL(res.url);
        if (finalUrl && this.canHandle(finalUrl) && !finalUrl.pathname.toLowerCase().startsWith('/login')) {
          resolvedUrl = finalUrl;
          identifiers = this.extractIdentifiers(resolvedUrl);
        }
      }

      if (res.ok) {
        const html = await res.textHead();
        const ogTitle = this.extractMetaTag(html, 'og:title') || this.extractMetaTag(html, 'twitter:title');
        const ogDesc = this.extractMetaTag(html, 'og:description') || this.extractMetaTag(html, 'twitter:description');
        const ogImage =
          this.extractMetaTag(html, 'og:image:secure_url') ||
          this.extractMetaTag(html, 'og:image') ||
          this.extractMetaTag(html, 'twitter:image');
        const ogType = this.extractMetaTag(html, 'og:type')?.toLowerCase();

        if (ogType && ogType.includes('video')) {
          identifiers = { ...identifiers, isVideo: true };
        }

        if (ogTitle && !LOGIN_WALL_TITLES.has(ogTitle.trim().toLowerCase())) {
          title = this.sanitizeText(ogTitle, 140);
        }
        if (ogDesc) {
          description = this.sanitizeText(ogDesc, 280);
        }
        const safeImg = this.sanitizeMediaUrl(ogImage, resolvedUrl);
        if (safeImg) {
          thumbnailUrl = safeImg;
        }
      }
    } catch {
      // Graceful fallback to deterministic metadata
    }

    const { isVideo, isWatch, isReel, videoId, postId, authorName } = identifiers;
    const canonicalUrl = resolvedUrl.toString();

    // 2. Determine official Facebook plugin embed URL
    const embedUrl = isVideo
      ? `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(canonicalUrl)}&show_text=false`
      : `https://www.facebook.com/plugins/post.php?href=${encodeURIComponent(canonicalUrl)}&show_text=true`;

    const contentType = isVideo ? 'video' : 'article';
    const aspectRatio = isReel ? '9:16' : '16:9';

    const finalTitle =
      title ||
      (isReel
        ? 'Facebook Reel'
        : isVideo
        ? 'Facebook Video'
        : authorName
        ? `Facebook Post by ${authorName}`
        : 'Facebook Post');

    const finalDescription =
      description ||
      (authorName
        ? `View content by ${authorName} on Facebook`
        : 'View content on Facebook');

    return this.buildBaseMetadata({
      url: resolvedUrl,
      contentType,
      title: finalTitle,
      description: finalDescription,
      thumbnailUrl,
      authorName: authorName || undefined,
      aspectRatio,
      isPlayable: isVideo,
      canEmbed: true,
      embedUrl,
      embedHtml: embedUrl
        ? `<iframe src="${embedUrl}" width="100%" height="100%" style="border:none;overflow:hidden" scrolling="no" frameborder="0" allowfullscreen="true" allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share"></iframe>`
        : undefined,
      status: 'resolved',
      extra: { isVideo, isWatch, isReel, videoId, postId },
    });
  }
}
