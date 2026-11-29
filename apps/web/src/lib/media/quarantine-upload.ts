import type { SupabaseClient } from '@supabase/supabase-js';

export type QuarantineSurface =
  | 'post'
  | 'story'
  | 'reel'
  | 'long_form'
  | 'podcast'
  | 'live_replay'
  | 'message'
  | 'product'
  | 'avatar'
  | 'banner';

export type AllowedTargetBucket =
  | 'post-media'
  | 'story-media'
  | 'avatars'
  | 'product-images'
  | 'community-banners'
  | 'podcast-audio'
  | 'podcast-video'
  | 'caribbean-sounds'
  | 'live-replays'
  | 'page-media';

export type QuarantineMediaKind = 'image' | 'video' | 'audio';

export interface QuarantineUploadOptions {
  targetBucket: AllowedTargetBucket;
  surface: QuarantineSurface;
  mediaKind?: QuarantineMediaKind;
  userId?: string;
  folder?: string;
  posterBlob?: Blob | File;
  originalFileName?: string;
  contentType?: string;
  apiEndpoint?: string;
  onStatusChange?: (statusText: string) => void;
}

export interface QuarantineUploadResult {
  status: 'ready';
  assetId?: string;
  url: string;
  path: string;
  posterUrl?: string;
}

export class QuarantineUploadError extends Error {
  public readonly status: 'quarantined_review' | 'rejected' | 'upload_error';
  public readonly assetId?: string;

  constructor(
    message: string,
    status: 'quarantined_review' | 'rejected' | 'upload_error',
    assetId?: string
  ) {
    super(message);
    this.name = 'QuarantineUploadError';
    this.status = status;
    this.assetId = assetId;
  }
}

function inferMediaKind(mimeType: string, explicitKind?: QuarantineMediaKind): QuarantineMediaKind {
  if (explicitKind) return explicitKind;
  if (mimeType.startsWith('video/')) return 'video';
  if (mimeType.startsWith('audio/')) return 'audio';
  return 'image';
}

function defaultExtensionForKind(kind: QuarantineMediaKind): string {
  if (kind === 'video') return 'mp4';
  if (kind === 'audio') return 'mp3';
  return 'jpg';
}

function defaultMimeForKind(kind: QuarantineMediaKind): string {
  if (kind === 'video') return 'video/mp4';
  if (kind === 'audio') return 'audio/mpeg';
  return 'image/jpeg';
}

function buildQuarantineObjectPath(
  userId: string,
  rawFileName: string,
  defaultExt: string,
  folder?: string,
  suffixTag = ''
): string {
  const extMatch = rawFileName.match(/\.([a-zA-Z0-9]{1,8})$/);
  const fileExt = (extMatch?.[1] || defaultExt).toLowerCase();
  const cleanBase =
    rawFileName
      .replace(/\.[^/.]+$/, '')
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 80) || 'upload';
  const cleanFolder = folder
    ? folder
        .split('/')
        .map((seg) => seg.trim())
        .filter((seg) => seg && seg !== '.' && seg !== '..')
        .join('/')
    : '';
  const prefix = cleanFolder ? `${userId}/${cleanFolder}` : userId;
  const nonce = `${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
  return `${prefix}/${nonce}_${cleanBase}${suffixTag}.${fileExt}`;
}

/**
 * Uploads a media file into the private 'media-quarantine' storage bucket and calls
 * POST /api/v1/media/scan before any public URL is issued. Never falls back to public buckets.
 */
export async function uploadViaQuarantine(
  supabase: SupabaseClient,
  file: Blob | File,
  opts: QuarantineUploadOptions
): Promise<QuarantineUploadResult> {
  const { data: authData } = await supabase.auth.getUser();
  const effectiveUserId = authData?.user?.id || opts.userId;
  if (!effectiveUserId) {
    throw new QuarantineUploadError('Please sign in to upload media.', 'upload_error');
  }

  const rawMime = (opts.contentType || (file as File).type || '').trim().toLowerCase();
  const mediaKind = inferMediaKind(rawMime, opts.mediaKind);
  const resolvedMime = rawMime || defaultMimeForKind(mediaKind);
  const defaultExt = defaultExtensionForKind(mediaKind);
  const rawName =
    opts.originalFileName ||
    (typeof File !== 'undefined' && file instanceof File ? file.name : '') ||
    `media_${Date.now()}.${defaultExt}`;

  const quarantinePath = buildQuarantineObjectPath(effectiveUserId, rawName, defaultExt, opts.folder);

  opts.onStatusChange?.('Uploading media to private safety quarantine...');
  const { error: uploadError } = await supabase.storage
    .from('media-quarantine')
    .upload(quarantinePath, file, {
      cacheControl: '3600',
      contentType: resolvedMime,
      upsert: false,
    });

  if (uploadError) {
    throw new QuarantineUploadError(`Media upload failed: ${uploadError.message}`, 'upload_error');
  }

  let uploadedPosterPath: string | undefined;
  if (opts.posterBlob && mediaKind === 'video') {
    const posterPath = buildQuarantineObjectPath(
      effectiveUserId,
      rawName,
      'jpg',
      opts.folder,
      '_poster'
    );
    const { error: posterErr } = await supabase.storage
      .from('media-quarantine')
      .upload(posterPath, opts.posterBlob, {
        cacheControl: '3600',
        contentType: opts.posterBlob.type || 'image/jpeg',
        upsert: false,
      });

    if (!posterErr) {
      uploadedPosterPath = posterPath;
    }
  }

  opts.onStatusChange?.('Verifying media safety...');
  const scanRes = await fetch(opts.apiEndpoint || '/api/v1/media/scan', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    credentials: 'same-origin',
    body: JSON.stringify({
      quarantinePath,
      targetBucket: opts.targetBucket,
      surface: opts.surface,
      mediaKind,
      mimeType: resolvedMime,
      originalFileName: rawName,
      ...(uploadedPosterPath
        ? {
            posterQuarantinePath: uploadedPosterPath,
            posterMimeType: opts.posterBlob?.type || 'image/jpeg',
          }
        : {}),
    }),
  });

  let payload: any = null;
  try {
    payload = await scanRes.json();
  } catch {
    payload = null;
  }

  if (payload?.status === 'quarantined_review') {
    throw new QuarantineUploadError(
      payload.message || 'Your upload has been held for safety review before it can be published.',
      'quarantined_review',
      payload.assetId
    );
  }

  if (!scanRes.ok || payload?.status !== 'ready' || !payload?.url) {
    const rejectionMessage =
      payload?.error ||
      payload?.message ||
      (scanRes.status === 422
        ? 'Upload violates Tukubi Safety Policies.'
        : `Media safety verification failed (${scanRes.status}).`);
    throw new QuarantineUploadError(
      rejectionMessage,
      payload?.status === 'rejected' || scanRes.status === 422 ? 'rejected' : 'upload_error',
      payload?.assetId
    );
  }

  return {
    status: 'ready',
    assetId: payload.assetId,
    url: payload.url,
    path: payload.path || quarantinePath,
    posterUrl: payload.posterUrl,
  };
}

export const uploadAndScanQuarantinedMedia = uploadViaQuarantine;
