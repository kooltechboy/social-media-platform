import { supabase } from './supabase';

export interface UploadResult {
  url: string;
  path: string;
  error?: string | null;
  status?: 'ready' | 'quarantined_review' | 'rejected';
  assetId?: string;
}

export type MobileTargetBucket =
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

export type MobileUploadSurface =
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

export interface MediaUploadOptions {
  bucket?: MobileTargetBucket;
  surface?: MobileUploadSurface;
  mediaKind?: 'image' | 'video' | 'audio';
  folder?: string;
  contentType?: string;
  maxSizeMB?: number;
  apiBaseUrl?: string;
}

function inferSurfaceForBucket(bucket: MobileTargetBucket): MobileUploadSurface {
  switch (bucket) {
    case 'story-media':
      return 'story';
    case 'avatars':
      return 'avatar';
    case 'product-images':
      return 'product';
    case 'community-banners':
      return 'banner';
    case 'podcast-audio':
    case 'podcast-video':
    case 'caribbean-sounds':
      return 'podcast';
    case 'live-replays':
      return 'live_replay';
    default:
      return 'post';
  }
}

function resolveApiBaseUrl(explicitBaseUrl?: string): string {
  const raw =
    explicitBaseUrl ||
    process.env.EXPO_PUBLIC_API_URL ||
    process.env.EXPO_PUBLIC_WEB_URL ||
    process.env.EXPO_PUBLIC_APP_URL ||
    'https://tukubi.com';
  return raw.trim().replace(/\/+$/, '');
}

/**
 * Uploads a media file or blob into the private 'media-quarantine' storage bucket and
 * scans it via POST /api/v1/media/scan before returning a public URL.
 * Fails closed: never falls back to direct public bucket uploads if scanning rejects,
 * quarantines, or errors.
 */
export async function uploadMedia(
  fileOrBlob: Blob | File | ArrayBuffer,
  fileName: string,
  options: MediaUploadOptions = {}
): Promise<UploadResult> {
  const {
    bucket = 'post-media',
    folder = 'uploads',
    contentType = 'image/jpeg',
    maxSizeMB = 20,
  } = options;

  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const session = sessionData?.session;
    const userId = session?.user?.id;
    const accessToken = session?.access_token;

    if (!userId || !accessToken) {
      return { url: '', path: '', error: 'Sign in required before uploading media.' };
    }

    const byteSize =
      fileOrBlob instanceof ArrayBuffer
        ? fileOrBlob.byteLength
        : typeof (fileOrBlob as Blob)?.size === 'number'
          ? (fileOrBlob as Blob).size
          : 0;
    if (byteSize > maxSizeMB * 1024 * 1024) {
      return { url: '', path: '', error: `File exceeds the ${maxSizeMB}MB size limit.` };
    }

    const timestamp = Date.now();
    const defaultExt = contentType.startsWith('video/')
      ? 'mp4'
      : contentType.startsWith('audio/')
        ? 'mp3'
        : 'jpg';
    const extMatch = fileName.match(/\.([a-zA-Z0-9]{1,8})$/);
    const fileExt = (extMatch?.[1] || defaultExt).toLowerCase();
    const rawBase = fileName.replace(/\.[^/.]+$/, '');
    const cleanBase =
      rawBase
        .replace(/\.+/g, '_')
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 80) || 'upload';
    const cleanFileName = `${cleanBase}.${fileExt}`;
    const cleanFolder = folder
      .split('/')
      .map((seg) => seg.trim())
      .filter((seg) => seg && seg !== '.' && seg !== '..')
      .join('/');
    const quarantinePath = cleanFolder
      ? `${userId}/${cleanFolder}/${timestamp}_${cleanFileName}`
      : `${userId}/${timestamp}_${cleanFileName}`;

    const { error: uploadError } = await supabase.storage
      .from('media-quarantine')
      .upload(quarantinePath, fileOrBlob, {
        contentType,
        upsert: false,
      });

    if (uploadError) {
      console.warn('[uploadMedia] Quarantine storage error:', uploadError.message);
      return { url: '', path: '', error: uploadError.message };
    }

    const normalizedMime = contentType.toLowerCase().split(';')[0].trim();
    const mediaKind =
      options.mediaKind ||
      (normalizedMime.startsWith('video/')
        ? 'video'
        : normalizedMime.startsWith('audio/')
          ? 'audio'
          : 'image');
    const surface = options.surface || inferSurfaceForBucket(bucket);
    const apiBaseUrl = resolveApiBaseUrl(options.apiBaseUrl);

    const scanRes = await fetch(`${apiBaseUrl}/api/v1/media/scan`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        quarantinePath,
        targetBucket: bucket,
        surface,
        mediaKind,
        mimeType: normalizedMime || 'image/jpeg',
        originalFileName: fileName,
      }),
    });

    let payload: any = null;
    try {
      payload = await scanRes.json();
    } catch {
      payload = null;
    }

    if (payload?.status === 'quarantined_review') {
      return {
        url: '',
        path: '',
        error: payload.message || 'Your upload is held for safety review before publishing.',
        status: 'quarantined_review',
        assetId: payload.assetId,
      };
    }

    if (!scanRes.ok || payload?.status !== 'ready' || !payload?.url) {
      return {
        url: '',
        path: '',
        error:
          payload?.error ||
          payload?.message ||
          (scanRes.status === 422
            ? 'Upload violates Tukubi Safety Policies.'
            : `Media safety scan failed (${scanRes.status}).`),
        status: 'rejected',
        assetId: payload?.assetId,
      };
    }

    return {
      url: payload.url,
      path: payload.path || quarantinePath,
      error: null,
      status: 'ready',
      assetId: payload.assetId,
    };
  } catch (err: any) {
    console.warn('[uploadMedia] Exception:', err);
    return { url: '', path: '', error: err?.message || 'Upload failed' };
  }
}

/**
 * Converts a base64 string to an ArrayBuffer for binary upload
 */
export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binaryString =
    typeof atob !== 'undefined' ? atob(base64) : Buffer.from(base64, 'base64').toString('binary');
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes.buffer;
}

/**
 * Resolves a storage path or external URL to a full playable CDN/public URL.
 * Handles both absolute URLs (e.g. Cloudflare Stream / external) and relative Supabase Storage paths.
 */
export function resolveReelMediaUrl(pathOrUrl?: string | null, bucket: string = 'videos'): string | null {
  if (!pathOrUrl) return null;
  const trimmed = pathOrUrl.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  return supabase.storage.from(bucket).getPublicUrl(trimmed).data.publicUrl;
}
