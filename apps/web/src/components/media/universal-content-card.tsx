'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  ExternalLink,
  Play,
  Film,
  Music,
  Radio,
  FileText,
  ShoppingBag,
  Calendar,
  MapPin,
  Globe,
  X,
  Volume2,
  Clock,
  Sparkles,
} from 'lucide-react';
import { decodeHtmlEntities, type ResolvedContentMetadata, type ContentType } from '@caribbean/media';
import TukubiImage from '../ui/tukubi-image';
import TukubiAudioPlayer from './tukubi-audio-player';
import TukubiVideoPlayer from './tukubi-video-player';
import RichMediaPlayer, { isSafeEmbedUrl } from './rich-media-player';

export interface UniversalContentCardProps {
  metadata: ResolvedContentMetadata;
  compact?: boolean;
  onRemove?: () => void;
  className?: string;
}

const NON_AUTHOR_LABELS = new Set(['share', 'sharer', 'photo', 'photo.php', 'permalink.php', 'p', 'v', 'r']);

export default function UniversalContentCard({
  metadata,
  compact = false,
  onRemove,
  className = '',
}: UniversalContentCardProps) {
  const rawThumbnailUrl = metadata?.thumbnailUrl;
  const thumbnailUrl = rawThumbnailUrl ? decodeHtmlEntities(rawThumbnailUrl).trim() : undefined;

  const [heroImageFailed, setHeroImageFailed] = useState(false);

  useEffect(() => {
    setHeroImageFailed(false);
  }, [thumbnailUrl]);

  if (!metadata) return null;

  const {
    url,
    provider,
    providerDisplayName,
    contentType,
    title: rawTitle,
    description: rawDescription,
    authorName: rawAuthorName,
    durationFormatted,
    siteName,
    faviconUrl,
    embedUrl,
    embedHtml,
    aspectRatio = '16:9',
    isPlayable,
    extra,
  } = metadata;

  // Defense-in-depth: decode any HTML entities stored in previously cached/saved posts
  const title = decodeHtmlEntities(rawTitle);
  const description = rawDescription ? decodeHtmlEntities(rawDescription) : undefined;
  const authorName =
    rawAuthorName && !NON_AUTHOR_LABELS.has(rawAuthorName.trim().toLowerCase())
      ? decodeHtmlEntities(rawAuthorName)
      : undefined;

  const displayHost = (() => {
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch {
      return '';
    }
  })();

  // 1. TUKUBI NATIVE AUDIO / DIRECT AUDIO STREAM
  if (contentType === 'audio' && (provider === 'tukubi_sound' || provider === 'direct_media' || extra?.audioUrl || (embedUrl && (embedUrl.endsWith('.wav') || embedUrl.endsWith('.mp3'))))) {
    const audioSrc = (extra?.audioUrl as string) || embedUrl || url;
    return (
      <div className={`relative ${className}`}>
        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            aria-label="Remove preview"
            className="absolute top-2 right-2 z-20 p-1.5 rounded-full bg-black/60 text-white hover:bg-black/90 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        )}
        <TukubiAudioPlayer
          src={audioSrc}
          title={title}
          artist={authorName}
          genre={extra?.genre as string}
          flag={extra?.flag as string}
          bpm={extra?.bpm as number}
          durationSeconds={metadata.durationSeconds}
        />
      </div>
    );
  }

  // 2. TUKUBI NATIVE VIDEO / DIRECT MP4 STREAM
  if (contentType === 'video' && (provider === 'tukubi_video' || provider === 'direct_media' || extra?.videoUrl || (embedUrl && embedUrl.endsWith('.mp4')))) {
    const videoSrc = (extra?.videoUrl as string) || embedUrl || url;
    return (
      <div className={`relative rounded-2xl overflow-hidden ${className}`}>
        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            aria-label="Remove preview"
            className="absolute top-2 right-2 z-20 p-1.5 rounded-full bg-black/60 text-white hover:bg-black/90 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        )}
        <TukubiVideoPlayer
          src={videoSrc}
          posterUrl={thumbnailUrl}
          aspectRatio={aspectRatio}
          altText={title}
        />
      </div>
    );
  }

  // 3. COMPACT MODE (Comments, Chat Messages, or Secondary Attachment Cards)
  if (compact) {
    return (
      <div
        className={`group relative flex items-center gap-3 p-2.5 rounded-xl bg-[#0A1324]/95 border border-white/[0.08] hover:border-brand-caribbeanSea/35 transition-colors text-left max-w-full overflow-hidden ${className}`}
      >
        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            aria-label="Remove preview"
            className="absolute top-1 right-1 z-10 p-1 rounded-full bg-black/60 text-white hover:bg-black/90 transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}

        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-3 flex-1 min-w-0 focus:outline-none"
          aria-label={`Open ${title || providerDisplayName}`}
        >
          {thumbnailUrl && !heroImageFailed ? (
            <div className="w-14 h-14 rounded-lg overflow-hidden shrink-0 bg-slate-900 border border-white/10 relative">
              <TukubiImage
                src={thumbnailUrl}
                alt={title}
                width={56}
                height={56}
                objectFit="cover"
                useNextImage={false}
                referrerPolicy="no-referrer"
                onError={() => setHeroImageFailed(true)}
                className="w-full h-full"
              />
              {contentType === 'video' && (
                <div className="absolute inset-0 bg-black/30 flex items-center justify-center text-white">
                  <Play className="w-4 h-4 fill-current" />
                </div>
              )}
            </div>
          ) : (
            <div className="w-12 h-12 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center shrink-0 text-brand-caribbeanSea">
              {contentType === 'video' ? (
                <Film className="w-5 h-5" />
              ) : contentType === 'audio' ? (
                <Music className="w-5 h-5" />
              ) : contentType === 'podcast' ? (
                <Radio className="w-5 h-5" />
              ) : (
                <Globe className="w-5 h-5" />
              )}
            </div>
          )}

          <div className="flex-1 min-w-0 pr-2">
            <div className="flex items-center gap-1.5 text-[10px] font-bold text-white/50 truncate">
              {faviconUrl && (
                <img src={faviconUrl} alt="" className="w-3 h-3 rounded-full shrink-0" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
              )}
              <span className="truncate">{siteName || providerDisplayName}</span>
            </div>
            <h4 className="text-xs font-bold text-white group-hover:text-brand-caribbeanSea transition-colors truncate">
              {title}
            </h4>
            {description && (
              <p className="text-[11px] text-white/60 truncate">{description}</p>
            )}
          </div>

          <span className="p-2 rounded-lg text-white/40 group-hover:text-brand-caribbeanSea transition-colors shrink-0">
            <ExternalLink className="w-4 h-4" />
          </span>
        </a>
      </div>
    );
  }

  const hasInteractivePlayer =
    contentType === 'video' ||
    ((contentType === 'audio' || contentType === 'podcast') &&
      Boolean(embedUrl) &&
      isSafeEmbedUrl(embedUrl) &&
      metadata.canEmbed !== false);

  const renderDetailsContent = () => (
    <div className="p-4 space-y-2">
      {/* Source Badge */}
      <div className="flex items-center justify-between text-xs text-white/50">
        <div className="flex items-center gap-1.5 min-w-0">
          {faviconUrl && (
            <img
              src={faviconUrl}
              alt=""
              className="w-3.5 h-3.5 rounded-full shrink-0"
              onError={(e) => { e.currentTarget.style.display = 'none'; }}
            />
          )}
          <span className="font-bold text-white/75 truncate">{siteName || providerDisplayName}</span>
          {authorName && (
            <>
              <span className="text-white/30">•</span>
              <span className="truncate max-w-[150px]">{authorName}</span>
            </>
          )}
          {!authorName && displayHost && displayHost.toLowerCase() !== (siteName || providerDisplayName || '').toLowerCase() && (
            <>
              <span className="text-white/30">•</span>
              <span className="truncate max-w-[160px] text-white/45">{displayHost}</span>
            </>
          )}
        </div>

        <ExternalLink className="w-3.5 h-3.5 text-white/40 group-hover:text-brand-caribbeanSea group-hover:translate-x-0.5 transition-all shrink-0" />
      </div>

      {/* Title */}
      <h3 className="text-[15px] font-semibold text-white group-hover:text-sky-200 transition-colors line-clamp-2 leading-snug">
        {String(title)}
      </h3>

      {/* Description Snippet */}
      {description ? (
        <p className="text-[13px] text-brand-mist line-clamp-2 leading-relaxed">
          {description}
        </p>
      ) : null}

      {/* E. PRODUCT / COMMERCE SPECIFIC ATTRS */}
      {contentType === 'product' && Boolean(extra?.price) && (
        <div className="flex items-center justify-between pt-1 border-t border-white/10 text-xs">
          <span className="font-black text-brand-goldenHour text-sm">
            ${String(extra?.price)} {String(extra?.currency || 'USD')}
          </span>
          <span className="text-[11px] text-white/50">External Product</span>
        </div>
      )}

      {/* F. EVENT SPECIFIC ATTRS */}
      {contentType === 'event' && Boolean(extra?.startDate || extra?.location) && (
        <div className="flex items-center gap-3 pt-1 border-t border-white/10 text-xs text-brand-goldenHour">
          {Boolean(extra?.startDate) && (
            <span className="flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5" />
              <span>{new Date(extra?.startDate as string).toLocaleDateString()}</span>
            </span>
          )}
          {Boolean(extra?.location) && (
            <span className="flex items-center gap-1 truncate text-white/70">
              <MapPin className="w-3.5 h-3.5 text-brand-sunriseCoral" />
              <span className="truncate">{String(extra?.location)}</span>
            </span>
          )}
        </div>
      )}
    </div>
  );

  // 4. FULL RICH MEDIA CARDS
  return (
    <div
      className={`group relative rounded-xl bg-[#0A1324]/95 border border-white/[0.09] hover:border-brand-caribbeanSea/35 transition-colors shadow-panel overflow-hidden text-left ${className}`}
    >
      {/* Remove preview button (used in Composer) */}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label="Remove preview"
          className="absolute top-3 right-3 z-30 p-1.5 rounded-full bg-black/70 text-white hover:bg-black/95 transition-colors shadow-md"
        >
          <X className="w-4 h-4" />
        </button>
      )}

      {hasInteractivePlayer ? (
        <>
          {/* A. CONTROLLED VIDEO PLAYER WITH STATE MACHINE & GRACEFUL FALLBACK */}
          {contentType === 'video' && (
            <RichMediaPlayer
              metadata={{ ...metadata, title, description, thumbnailUrl }}
              aspectRatio={aspectRatio}
            />
          )}

          {/* B. AUDIO / PODCAST EMBED (Spotify, Apple, SoundCloud) */}
          {(contentType === 'audio' || contentType === 'podcast') && embedUrl && isSafeEmbedUrl(embedUrl) && metadata.canEmbed !== false && (
            <div className="w-full h-[152px] bg-black/40 border-b border-white/8 overflow-hidden">
              <iframe
                src={embedUrl}
                className="w-full h-full border-0"
                allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                loading="lazy"
                referrerPolicy="strict-origin-when-cross-origin"
                sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-forms"
                title={title}
              />
            </div>
          )}

          {/* Clickable details footer for interactive media cards */}
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="block focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-caribbeanSea"
          >
            {renderDetailsContent()}
          </a>
        </>
      ) : (
        /* C. STANDARD RICH LINK CARD — Entire card (image + text) is clickable like Facebook/Instagram/X */
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="block focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-caribbeanSea"
        >
          {thumbnailUrl && !heroImageFailed && (
            <div className={`relative w-full ${contentType === 'image' ? 'max-h-96 bg-black/80 flex items-center justify-center' : 'aspect-[1.91/1] max-h-72 bg-slate-900'} overflow-hidden`}>
              <TukubiImage
                src={thumbnailUrl}
                alt={title}
                width={600}
                height={contentType === 'image' ? 600 : 315}
                objectFit={contentType === 'image' ? 'contain' : 'cover'}
                useNextImage={false}
                referrerPolicy="no-referrer"
                onError={() => setHeroImageFailed(true)}
                className="w-full h-full group-hover:scale-101 transition-transform duration-300"
              />
              {contentType !== 'image' && (
                <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent pointer-events-none" />
              )}
            </div>
          )}

          {renderDetailsContent()}
        </a>
      )}
    </div>
  );
}
