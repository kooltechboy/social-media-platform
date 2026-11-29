import { readEnv } from '../env';
import type { MediaScanRequest } from '../types';
import type { VisualAdapterResult, VisualSafetyAdapter } from './types';

interface ThornSaferResponse {
  id?: string;
  csam_match?: boolean;
  csam_classifier_score?: number;
}

export class ThornSaferAdapter implements VisualSafetyAdapter {
  public readonly name = 'thorn_safer';
  private readonly apiKey: string;
  private readonly endpoint: string;
  private readonly timeoutMs: number;

  public constructor(config: { apiKey?: string; endpoint?: string; timeoutMs?: number } = {}) {
    this.apiKey = config.apiKey || readEnv('THORN_SAFER_API_KEY');
    this.endpoint = config.endpoint || 'https://api.safer.io/v2/scan';
    this.timeoutMs = config.timeoutMs ?? 10_000;
  }

  public get isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  public async scanMedia(req: MediaScanRequest): Promise<VisualAdapterResult | null> {
    if (!this.isConfigured || req.mediaKind === 'audio') return null;

    const form = new FormData();
    const targetBytes = req.mediaKind === 'video' && req.posterBytes ? req.posterBytes : req.bytes;
    const targetMime = req.mediaKind === 'video' && req.posterBytes ? 'image/jpeg' : req.mimeType;
    form.append('media', new Blob([new Uint8Array(targetBytes)], { type: targetMime }), 'upload.bin');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(this.endpoint, {
        method: 'POST',
        headers: { 'x-api-key': this.apiKey },
        body: form,
        signal: controller.signal,
      });
      if (!res.ok) return null;

      const data = (await res.json()) as ThornSaferResponse;
      const csamScore = data.csam_match ? 1 : Number(data.csam_classifier_score || 0);
      return {
        signals: {
          csam: csamScore,
          imageSafety: req.mediaKind === 'image' ? csamScore : undefined,
          videoSafety: req.mediaKind === 'video' ? csamScore : undefined,
        },
        csamDetected: Boolean(data.csam_match || csamScore >= 0.85),
        referenceId: data.id,
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}
