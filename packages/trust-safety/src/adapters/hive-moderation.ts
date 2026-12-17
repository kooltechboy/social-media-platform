import { readEnv } from '../env';
import type { MediaScanRequest } from '../types';
import type { VisualAdapterResult, VisualSafetyAdapter } from './types';

interface HiveClassPrediction {
  class?: string;
  score?: number;
}

interface HiveSyncResponse {
  id?: string | number;
  status?: Array<{
    response?: {
      output?: Array<{
        classes?: HiveClassPrediction[];
      }>;
    };
  }>;
}

export class HiveModerationAdapter implements VisualSafetyAdapter {
  public readonly name = 'hive_moderation';
  private readonly apiKey: string;
  private readonly endpoint: string;
  private readonly timeoutMs: number;

  public constructor(config: { apiKey?: string; endpoint?: string; timeoutMs?: number } = {}) {
    this.apiKey = config.apiKey || readEnv('HIVE_API_KEY');
    this.endpoint = config.endpoint || 'https://api.thehive.ai/api/v2/task/sync';
    this.timeoutMs = config.timeoutMs ?? 10_000;
  }

  public get isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  public async scanMedia(req: MediaScanRequest): Promise<VisualAdapterResult | null> {
    if (!this.isConfigured || req.mediaKind === 'audio') return null;

    const form = new FormData();
    if (req.signedUrl) {
      form.append('url', req.signedUrl);
    } else {
      const targetBytes = req.mediaKind === 'video' && req.posterBytes ? req.posterBytes : req.bytes;
      const targetMime = req.mediaKind === 'video' && req.posterBytes ? 'image/jpeg' : req.mimeType;
      form.append('media', new Blob([new Uint8Array(targetBytes)], { type: targetMime }), 'upload.bin');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(this.endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Token ${this.apiKey}`,
          Accept: 'application/json',
        },
        body: form,
        signal: controller.signal,
      });
      if (!res.ok) return null;

      const data = (await res.json()) as HiveSyncResponse;
      const classes = data?.status?.[0]?.response?.output?.[0]?.classes ?? [];

      let unsafeScore = 0;
      let csamScore = 0;
      for (const c of classes) {
        const cls = String(c.class || '').toLowerCase();
        const score = Number(c.score || 0);
        // Ignore Hive negative classes (e.g. no_gore, no_violence, no_self_harm, no_nudity)
        if (cls.startsWith('no_')) {
          continue;
        }
        if (cls.includes('child') || cls.includes('csam') || cls.includes('minor_sexual')) {
          csamScore = Math.max(csamScore, score);
        }
        if (
          cls.includes('yes_sexual_activity') ||
          cls.includes('yes_nudity') ||
          cls.includes('general_nsfw') ||
          cls.includes('gore') ||
          cls.includes('self_harm') ||
          cls.includes('violence')
        ) {
          unsafeScore = Math.max(unsafeScore, score);
        }
      }

      const combined = Math.max(unsafeScore, csamScore);
      return {
        signals: {
          csam: csamScore > 0 ? csamScore : undefined,
          imageSafety: req.mediaKind === 'image' ? combined : undefined,
          videoSafety: req.mediaKind === 'video' ? combined : undefined,
        },
        csamDetected: csamScore >= 0.85,
        referenceId: data?.id !== undefined ? String(data.id) : undefined,
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}
