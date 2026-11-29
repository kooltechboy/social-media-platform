import { HiveModerationAdapter } from './adapters/hive-moderation';
import { OpenRouterSafetyAdapter } from './adapters/openrouter-safety';
import { ThornSaferAdapter } from './adapters/thorn-safer';
import type { TextSafetyAdapter, VisualSafetyAdapter } from './adapters/types';
import { readEnv } from './env';
import { computeByteFingerprintHash, computeSha256Hex, verifyMediaMagicBytes } from './hash-utils';
import { ContentRiskEngine } from './risk-engine';
import { scanTextAndUrls } from './text-scanner';
import type {
  ContentSignals,
  HashBlocklistLookup,
  MediaScanOutcome,
  MediaScanRequest,
  TextScanInput,
} from './types';

export interface SafetyOrchestratorConfig {
  strictMediaModeration?: boolean;
  hashBlocklistLookup?: HashBlocklistLookup;
  visualAdapters?: VisualSafetyAdapter[];
  textAdapter?: TextSafetyAdapter;
  riskEngine?: ContentRiskEngine;
}

export class SafetyPipelineOrchestrator {
  private readonly strictMediaModeration: boolean;
  private readonly hashBlocklistLookup?: HashBlocklistLookup;
  private readonly visualAdapters: VisualSafetyAdapter[];
  private readonly textAdapter: TextSafetyAdapter;
  private readonly riskEngine: ContentRiskEngine;

  public constructor(config: SafetyOrchestratorConfig = {}) {
    this.strictMediaModeration =
      config.strictMediaModeration ?? readEnv('STRICT_MEDIA_MODERATION') === 'true';
    this.hashBlocklistLookup = config.hashBlocklistLookup;
    this.visualAdapters = config.visualAdapters ?? [
      new ThornSaferAdapter(),
      new HiveModerationAdapter(),
    ];
    this.textAdapter = config.textAdapter ?? new OpenRouterSafetyAdapter();
    this.riskEngine = config.riskEngine ?? new ContentRiskEngine();
  }

  public async scanMedia(req: MediaScanRequest): Promise<MediaScanOutcome> {
    const sha256Hex = computeSha256Hex(req.bytes);
    const perceptualHash = req.mediaKind === 'image' ? computeByteFingerprintHash(req.bytes) : null;

    if (!verifyMediaMagicBytes(req.bytes, req.mimeType)) {
      const signals: ContentSignals = { maliciousUrl: 0.95 };
      return {
        sha256Hex,
        perceptualHash,
        signals,
        evaluation: {
          decision: 'restrict',
          priority: 'high',
          maxDimension: 'maliciousUrl',
          maxScore: 0.95,
          autoRestricted: true,
          csamDetected: false,
        },
        csamDetected: false,
        detectorProvider: 'magic_byte_guard',
      };
    }

    // 1. Local hash blocklist lookup before any network round-trip
    if (this.hashBlocklistLookup) {
      const match = await this.hashBlocklistLookup({ sha256Hex, perceptualHash });
      if (match.matched) {
        const isCsam = match.category === 'csam';
        const signals: ContentSignals = isCsam
          ? { csam: 1, imageSafety: 1 }
          : { imageSafety: 0.95, videoSafety: 0.95 };
        const evaluation = this.riskEngine.evaluate(signals);
        return {
          sha256Hex,
          perceptualHash,
          signals,
          evaluation,
          csamDetected: isCsam,
          detectorProvider: `hash_blocklist:${match.source || 'internal'}`,
          detectorReferenceId: match.referenceId,
        };
      }
    }

    // 2. External visual safety adapters (for image/video)
    const mergedSignals: ContentSignals = {};
    let csamDetected = false;
    let activeProvider = '';
    let referenceId: string | undefined;
    let anyVisualSucceeded = false;

    if (req.mediaKind === 'image' || req.mediaKind === 'video') {
      for (const adapter of this.visualAdapters) {
        if (adapter.isConfigured === false) continue;
        const res = await adapter.scanMedia(req).catch(() => null);
        if (res) {
          anyVisualSucceeded = true;
          activeProvider = activeProvider ? `${activeProvider}+${adapter.name}` : adapter.name;
          if (res.referenceId && !referenceId) referenceId = res.referenceId;
          if (res.csamDetected === true) {
            csamDetected = true;
            mergedSignals.csam = Math.max(mergedSignals.csam ?? 0, 1);
          }
          (Object.keys(res.signals) as Array<keyof ContentSignals>).forEach((k) => {
            const v = res.signals[k];
            if (typeof v === 'number') {
              mergedSignals[k] = Math.max(mergedSignals[k] ?? 0, v);
            }
          });
        }
      }

      if (!anyVisualSucceeded && this.strictMediaModeration) {
        mergedSignals.imageSafety = req.mediaKind === 'image' ? 0.6 : undefined;
        mergedSignals.videoSafety = req.mediaKind === 'video' ? 0.6 : undefined;
        const evaluation = this.riskEngine.evaluate(mergedSignals);
        return {
          sha256Hex,
          perceptualHash,
          signals: mergedSignals,
          evaluation,
          csamDetected: false,
          detectorProvider: 'strict_fallback_hold',
          degradedReason: 'degraded_unconfigured_visual_provider',
        };
      }
    }

    const evaluation = this.riskEngine.evaluate(mergedSignals);
    return {
      sha256Hex,
      perceptualHash,
      signals: mergedSignals,
      evaluation,
      csamDetected: csamDetected || evaluation.csamDetected,
      detectorProvider: activeProvider || 'deterministic_hash_and_mime',
      detectorReferenceId: referenceId,
      degradedReason:
        !anyVisualSucceeded && (req.mediaKind === 'image' || req.mediaKind === 'video')
          ? 'degraded_unconfigured_visual_provider'
          : undefined,
    };
  }

  public async scanText(req: TextScanInput): Promise<MediaScanOutcome> {
    const res = await scanTextAndUrls(req, this.textAdapter);
    const signals: ContentSignals = { ...res.signals };
    let csamDetected = res.csamDetected === true;
    if (csamDetected) {
      signals.csam = Math.max(signals.csam ?? 0, 1);
    }
    const evaluation = this.riskEngine.evaluate(signals);
    return {
      sha256Hex: computeSha256Hex(new TextEncoder().encode(req.text || '')),
      perceptualHash: null,
      signals,
      evaluation,
      csamDetected: csamDetected || evaluation.csamDetected,
      detectorProvider: res.provider,
    };
  }
}
