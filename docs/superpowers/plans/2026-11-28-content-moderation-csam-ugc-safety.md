# Sub-Project 1: Content Moderation, CSAM Screening & UGC Safety Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build and enforce a production-grade, quarantine-first content moderation, CSAM perceptual-hash/legal-hold, and Apple/Google store-compliant UGC safety pipeline across `@caribbean/trust-safety`, Supabase (`00124`), `apps/web`, `apps/moderation`, and `apps/mobile`.

**Architecture:** User media uploads land in a private `media-quarantine` storage bucket and pass through `POST /api/v1/media/scan`, which executes `SafetyPipelineOrchestrator` (local `blocked_media_hashes` SHA-256/dHash lookup -> Thorn Safer / Hive visual adapters -> `ContentRiskEngine`) before promoting safe files to public buckets or quarantining/locking flagged assets (including 90-day 18 U.S.C. § 2258A CSAM legal hold, account suspension, moderator preview redaction, and NCMEC CyberTipline tracking). Text/URL publishing, atomic `submit_content_report` crowd-shield reporting, `is_hidden = false` + `blocks`/`mutes` filtering, two-person appeals, and native mobile Report/Block/UGC-Terms controls complete end-to-end UGC compliance.

**Tech Stack:** TypeScript 5.5, Turborepo, Next.js 15 App Router, Expo React Native, PostgreSQL / Supabase Storage & RLS (`SECURITY DEFINER` RPCs + immutability triggers), Node `node:crypto`, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-28-content-moderation-csam-ugc-safety-design.md`

## Global Constraints

- Direct DDL outside versioned SQL migrations in `supabase/migrations/` is forbidden; pair `00124_content_moderation_quarantine_and_ugc_safety.sql` with `supabase/rollbacks/00124_content_moderation_quarantine_and_ugc_safety_rollback.sql`.
- Row Level Security (RLS) is mandatory on every table; `blocked_media_hashes` is `service_role`-only and `csam_incident_reports` is `service_role` + `superadmin`-only (general `moderator` role never sees raw CSAM previews or dossiers).
- Rollback scripts must NEVER delete active statutory legal-hold rows in `csam_incident_reports` while `legal_hold_until > now()`.
- Never commit raw API keys, secrets, or tokens; declare all new server environment variables in both `.env.example` and `turbo.json` (`globalEnv`).
- Decision thresholds: `allow` (`maxScore < 0.50`), `review` (`0.50 <= maxScore < 0.85`), `restrict` (`imageSafety >= 0.85` or `videoSafety >= 0.85` or `csamDetected === true`).
- Crowd-safety auto-shield: $\ge 3$ distinct open reports for `'child_safety'` or `'self_harm'` (or $\ge 5$ distinct high-priority reports) automatically hides content and escalates `moderation_cases` to `'critical'`.
- Appeal two-person rule: `AppealPolicy.canAssignReviewer` requires `moderatorId !== originalModeratorId` and forbids appeals when `isCsamRedacted === true`.
- Monorepo Definition of Done: `pnpm.cmd run typecheck` (31/31 clean), `pnpm.cmd run check:prohibited` (0 violations), and Vitest suites green.

---

### Task 1: `@caribbean/trust-safety` Core Scanners, Adapters & Orchestrator

**Files:**
- Create: `packages/trust-safety/src/types.ts`
- Create: `packages/trust-safety/src/hash-utils.ts`
- Create: `packages/trust-safety/src/risk-engine.ts`
- Create: `packages/trust-safety/src/appeal-policy.ts`
- Create: `packages/trust-safety/src/text-scanner.ts`
- Create: `packages/trust-safety/src/adapters/types.ts`
- Create: `packages/trust-safety/src/adapters/thorn-safer.ts`
- Create: `packages/trust-safety/src/adapters/hive-moderation.ts`
- Create: `packages/trust-safety/src/adapters/openrouter-safety.ts`
- Create: `packages/trust-safety/src/orchestrator.ts`
- Modify: `packages/trust-safety/src/index.ts`
- Modify: `.env.example`
- Modify: `turbo.json`
- Test: `packages/trust-safety/src/__tests__/trust-safety.test.ts`

**Interfaces:**
- Consumes: Node `node:crypto` (server SHA-256), `fetch` (external HTTP adapters)
- Produces:
  - `ContentRiskEngine`, `AppealPolicy`, `REPORT_REASONS`, `priorityForReason`, `AUTO_RESTRICT_DIMENSIONS` (including `'imageSafety'` and `'videoSafety'`)
  - `computeSha256Hex(bytes: Uint8Array): string`, `computeByteFingerprintHash(bytes: Uint8Array): string`, `hammingDistanceHex(a: string, b: string): number`, `verifyMediaMagicBytes(bytes: Uint8Array, declaredMime: string): boolean`
  - `scanTextAndUrls(input: TextScanInput): Promise<TextScanResult>`
  - `SafetyPipelineOrchestrator` with `scanMedia(req: MediaScanRequest): Promise<MediaScanOutcome>` and `scanText(req: TextScanInput): Promise<MediaScanOutcome>`

- [ ] **Step 1: Write the failing unit test suite for `@caribbean/trust-safety`**

Create `packages/trust-safety/src/__tests__/trust-safety.test.ts`:

```typescript
import { describe, expect, it, vi } from 'vitest';
import {
  AppealPolicy,
  ContentRiskEngine,
  SafetyPipelineOrchestrator,
  computeSha256Hex,
  hammingDistanceHex,
  priorityForReason,
  scanTextAndUrls,
  verifyMediaMagicBytes,
} from '../index';

describe('@caribbean/trust-safety', () => {
  it('auto-restricts both imageSafety and videoSafety >= 0.85 and CSAM matches at any score', () => {
    const engine = new ContentRiskEngine();
    const videoHit = engine.evaluate({ videoSafety: 0.91 });
    expect(videoHit.decision).toBe('restrict');
    expect(videoHit.autoRestricted).toBe(true);
    expect(videoHit.priority).toBe('critical');

    const csamHit = engine.evaluate({ csam: 1 });
    expect(csamHit.decision).toBe('restrict');
    expect(csamHit.autoRestricted).toBe(true);
    expect(csamHit.csamDetected).toBe(true);
  });

  it('verifies PNG/JPEG/MP4 magic bytes and rejects disguised HTML/script payloads', () => {
    const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const htmlBytes = new TextEncoder().encode('<script>alert(1)</script>');
    expect(verifyMediaMagicBytes(jpegBytes, 'image/jpeg')).toBe(true);
    expect(verifyMediaMagicBytes(htmlBytes, 'image/jpeg')).toBe(false);
  });

  it('computes deterministic SHA-256 and hexadecimal Hamming distance', () => {
    const bytes = new TextEncoder().encode('tukubi-safety-probe');
    const hash = computeSha256Hex(bytes);
    expect(hash).toHaveLength(64);
    expect(hammingDistanceHex('ffff0000ffff0000', 'fffe0000ffff0000')).toBe(1);
  });

  it('flags phishing URLs and CSAM/self-harm terms while allowing Caribbean dialect phrases', async () => {
    const benign = await scanTextAndUrls({
      text: 'Wah gwaan Kingston fam! Pulling up to Crop Over fete tonight 🌴🔥',
    });
    expect(benign.signals.toxicity ?? 0).toBeLessThan(0.5);
    expect(benign.signals.maliciousUrl ?? 0).toBeLessThan(0.5);

    const phishing = await scanTextAndUrls({
      text: 'Claim free crypto airdrop now http://paypal-verify-login-security.tk/steal',
    });
    expect(phishing.signals.maliciousUrl).toBeGreaterThanOrEqual(0.8);
    expect(phishing.signals.fraud).toBeGreaterThanOrEqual(0.7);
  });

  it('blocks known CSAM hash immediately via HashBlocklistLookup without calling network adapters', async () => {
    const payload = new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 0x11, 0x22]);
    const sha = computeSha256Hex(payload);
    const visualSpy = vi.fn();

    const orchestrator = new SafetyPipelineOrchestrator({
      strictMediaModeration: true,
      hashBlocklistLookup: async ({ sha256Hex }) =>
        sha256Hex === sha ? { matched: true, category: 'csam', source: 'ncmec_hash' } : { matched: false },
      visualAdapters: [{ name: 'mock-visual', scanMedia: visualSpy }],
    });

    const res = await orchestrator.scanMedia({
      bytes: payload,
      mimeType: 'image/jpeg',
      mediaKind: 'image',
    });

    expect(res.evaluation.decision).toBe('restrict');
    expect(res.csamDetected).toBe(true);
    expect(res.detectorProvider).toBe('hash_blocklist:ncmec_hash');
    expect(visualSpy).not.toHaveBeenCalled();
  });

  it('fails safe to review when strictMediaModeration=true and no visual adapter is configured', async () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x01, 0x02]);
    const orchestrator = new SafetyPipelineOrchestrator({
      strictMediaModeration: true,
      visualAdapters: [],
    });

    const res = await orchestrator.scanMedia({
      bytes: jpeg,
      mimeType: 'image/jpeg',
      mediaKind: 'image',
    });

    expect(res.evaluation.decision).toBe('review');
    expect(res.degradedReason).toBe('degraded_unconfigured_visual_provider');
  });

  it('enforces two-person appeal rule and blocks appeals on CSAM-redacted cases', () => {
    const policy = new AppealPolicy();
    expect(
      policy.canSubmitAppeal({
        appealState: 'none',
        isCsamRedacted: true,
      })
    ).toBe(false);

    expect(
      policy.canAssignReviewer(
        {
          id: 'app-1',
          caseId: 'case-1',
          appellantId: 'user-1',
          originalModeratorId: 'mod-1',
          reviewModeratorId: null,
          state: 'submitted',
          isCsamRedacted: false,
        },
        'mod-1'
      )
    ).toBe(false);

    expect(
      policy.canAssignReviewer(
        {
          id: 'app-1',
          caseId: 'case-1',
          appellantId: 'user-1',
          originalModeratorId: 'mod-1',
          reviewModeratorId: null,
          state: 'submitted',
          isCsamRedacted: false,
        },
        'mod-2'
      )
    ).toBe(true);
  });

  it('maps child_safety and self_harm reasons to critical priority', () => {
    expect(priorityForReason('child_safety')).toBe('critical');
    expect(priorityForReason('self_harm')).toBe('critical');
  });
});
```

- [ ] **Step 2: Run Vitest to confirm failure**

Run: `pnpm.cmd exec vitest run packages/trust-safety/src/__tests__/trust-safety.test.ts`
Expected: FAIL (`computeSha256Hex` / `SafetyPipelineOrchestrator` / `verifyMediaMagicBytes` not exported).

- [ ] **Step 3: Implement modular `@caribbean/trust-safety` modules + update `.env.example` and `turbo.json`**

Create `packages/trust-safety/src/types.ts`:

```typescript
export type RiskDimension =
  | 'spam'
  | 'bot'
  | 'toxicity'
  | 'fraud'
  | 'maliciousUrl'
  | 'imageSafety'
  | 'videoSafety'
  | 'csam'
  | 'copyright'
  | 'accountRisk';

export interface ContentSignals {
  spam?: number;
  bot?: number;
  toxicity?: number;
  fraud?: number;
  maliciousUrl?: number;
  imageSafety?: number;
  videoSafety?: number;
  csam?: number;
  copyright?: number;
  accountRisk?: number;
}

export type ModerationDecision = 'allow' | 'review' | 'restrict';
export type ModerationPriority = 'critical' | 'high' | 'medium' | 'low';
export type ModeratorAction = 'remove' | 'restrict' | 'allow' | 'escalate';

export interface RiskEngineThresholds {
  reviewThreshold: number;
  restrictThreshold: number;
}

export interface RiskEvaluation {
  decision: ModerationDecision;
  priority: ModerationPriority;
  maxDimension: RiskDimension | null;
  maxScore: number;
  autoRestricted: boolean;
  csamDetected: boolean;
}

export type AppealState = 'none' | 'submitted' | 'under_review' | 'upheld' | 'overturned';

export interface AppealRecord {
  id: string;
  caseId: string;
  appellantId: string;
  originalModeratorId: string | null;
  reviewModeratorId: string | null;
  state: AppealState;
  isCsamRedacted?: boolean;
}

export type ReportReason =
  | 'spam'
  | 'harassment'
  | 'hate_speech'
  | 'scam_fraud'
  | 'misinformation'
  | 'impersonation'
  | 'self_harm'
  | 'child_safety'
  | 'copyright'
  | 'other';

export type ReportTargetType =
  | 'post'
  | 'comment'
  | 'profile'
  | 'message'
  | 'community'
  | 'livestream'
  | 'video'
  | 'story'
  | 'product'
  | 'sound'
  | 'podcast';

export type BlockedHashCategory = 'csam' | 'ncii' | 'terror_extremism' | 'malware';

export interface HashBlocklistMatch {
  matched: boolean;
  category?: BlockedHashCategory;
  source?: string;
  referenceId?: string;
}

export type HashBlocklistLookup = (query: {
  sha256Hex: string;
  perceptualHash?: string | null;
}) => Promise<HashBlocklistMatch>;

export interface MediaScanRequest {
  bytes: Uint8Array;
  mimeType: string;
  mediaKind: 'image' | 'video' | 'audio';
  signedUrl?: string;
  posterBytes?: Uint8Array;
}

export interface MediaScanOutcome {
  sha256Hex: string;
  perceptualHash: string | null;
  signals: ContentSignals;
  evaluation: RiskEvaluation;
  csamDetected: boolean;
  detectorProvider: string;
  detectorReferenceId?: string;
  degradedReason?: string;
}

export interface TextScanInput {
  text: string;
  urls?: string[];
  accountRiskScore?: number;
}

export interface TextScanResult {
  signals: ContentSignals;
  flaggedReasons: string[];
  provider: string;
}
```

Create `packages/trust-safety/src/hash-utils.ts`:

```typescript
import { createHash } from 'node:crypto';

export function computeSha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * Computes a deterministic 64-bit structural digest (16 hex chars) over sampled byte blocks
 * for lightweight similarity indexing when raw decoded pixel buffers are unavailable.
 */
export function computeByteFingerprintHash(bytes: Uint8Array): string {
  if (bytes.length === 0) return '0000000000000000';
  const buckets = new Float64Array(65);
  const step = Math.max(1, Math.floor(bytes.length / 65));
  for (let i = 0; i < 65; i++) {
    const start = Math.min(bytes.length - 1, i * step);
    const end = Math.min(bytes.length, start + step);
    let sum = 0;
    for (let j = start; j < end; j++) sum += bytes[j];
    buckets[i] = sum / Math.max(1, end - start);
  }
  let bits = 0n;
  for (let i = 0; i < 64; i++) {
    if (buckets[i] > buckets[i + 1]) {
      bits |= 1n << BigInt(63 - i);
    }
  }
  return bits.toString(16).padStart(16, '0');
}

export function hammingDistanceHex(a: string, b: string): number {
  if (a.length !== b.length || a.length === 0) return Number.POSITIVE_INFINITY;
  const x = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
  let v = x;
  let dist = 0;
  while (v > 0n) {
    v &= v - 1n;
    dist++;
  }
  return dist;
}

export function verifyMediaMagicBytes(bytes: Uint8Array, declaredMime: string): boolean {
  if (bytes.length < 4) return false;
  const mime = declaredMime.toLowerCase().split(';')[0].trim();

  // Block disguised HTML/SVG/XML/executable payloads in any media upload
  const headAscii = new TextDecoder('utf-8', { fatal: false })
    .decode(bytes.subarray(0, Math.min(bytes.length, 64)))
    .trimStart()
    .toLowerCase();
  if (
    headAscii.startsWith('<!doctype') ||
    headAscii.startsWith('<html') ||
    headAscii.startsWith('<script') ||
    headAscii.startsWith('<svg') ||
    (bytes[0] === 0x4d && bytes[1] === 0x5a) // Windows MZ PE executable
  ) {
    return false;
  }

  if (mime === 'image/jpeg' || mime === 'image/jpg') {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mime === 'image/png') {
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  }
  if (mime === 'image/gif') {
    return bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38;
  }
  if (mime === 'image/webp') {
    return (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  if (
    mime === 'image/heic' ||
    mime === 'image/heif' ||
    mime === 'image/avif' ||
    mime === 'video/mp4' ||
    mime === 'video/quicktime' ||
    mime === 'audio/mp4'
  ) {
    return (
      bytes.length >= 8 &&
      bytes[4] === 0x66 &&
      bytes[5] === 0x74 &&
      bytes[6] === 0x79 &&
      bytes[7] === 0x70
    );
  }
  if (mime === 'video/webm' || mime === 'audio/webm') {
    return bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
  }
  if (mime === 'audio/mpeg' || mime === 'audio/mp3') {
    return (
      (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) ||
      (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)
    );
  }
  if (mime === 'audio/ogg') {
    return bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53;
  }
  if (mime === 'audio/wav' || mime === 'audio/x-wav') {
    return bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46;
  }
  return false;
}
```

Create `packages/trust-safety/src/risk-engine.ts`:

```typescript
import type {
  ContentSignals,
  ModerationPriority,
  ReportReason,
  RiskDimension,
  RiskEngineThresholds,
  RiskEvaluation,
} from './types';

export const DEFAULT_THRESHOLDS: RiskEngineThresholds = {
  reviewThreshold: 0.5,
  restrictThreshold: 0.85,
};

export const AUTO_RESTRICT_DIMENSIONS: RiskDimension[] = ['imageSafety', 'videoSafety', 'csam'];

export const REPORT_REASONS: ReportReason[] = [
  'spam',
  'harassment',
  'hate_speech',
  'scam_fraud',
  'misinformation',
  'impersonation',
  'self_harm',
  'child_safety',
  'copyright',
  'other',
];

export function priorityForReason(reason: ReportReason | string): ModerationPriority {
  switch (reason) {
    case 'child_safety':
    case 'self_harm':
      return 'critical';
    case 'hate_speech':
    case 'harassment':
    case 'scam_fraud':
    case 'impersonation':
      return 'high';
    case 'spam':
    case 'copyright':
    case 'misinformation':
      return 'medium';
    default:
      return 'low';
  }
}

export class ContentRiskEngine {
  private readonly thresholds: RiskEngineThresholds;

  public constructor(thresholds: RiskEngineThresholds = DEFAULT_THRESHOLDS) {
    if (thresholds.reviewThreshold >= thresholds.restrictThreshold) {
      throw new Error('reviewThreshold must be lower than restrictThreshold');
    }
    this.thresholds = thresholds;
  }

  public evaluate(signals: ContentSignals): RiskEvaluation {
    // Zero-tolerance statutory CSAM override
    if (typeof signals.csam === 'number' && signals.csam >= 0.5) {
      return {
        decision: 'restrict',
        priority: 'critical',
        maxDimension: 'csam',
        maxScore: signals.csam,
        autoRestricted: true,
        csamDetected: true,
      };
    }

    let maxDimension: RiskDimension | null = null;
    let maxScore = 0;
    (Object.keys(signals) as Array<keyof ContentSignals>).forEach((key) => {
      const score = signals[key];
      if (typeof score === 'number' && score > maxScore) {
        maxScore = score;
        maxDimension = key as RiskDimension;
      }
    });

    if (
      maxDimension &&
      AUTO_RESTRICT_DIMENSIONS.includes(maxDimension) &&
      maxScore >= this.thresholds.restrictThreshold
    ) {
      return {
        decision: 'restrict',
        priority: 'critical',
        maxDimension,
        maxScore,
        autoRestricted: true,
        csamDetected: false,
      };
    }

    if (maxScore >= this.thresholds.restrictThreshold) {
      return {
        decision: 'review',
        priority: maxScore >= 0.95 ? 'critical' : 'high',
        maxDimension,
        maxScore,
        autoRestricted: false,
        csamDetected: false,
      };
    }

    if (maxScore >= this.thresholds.reviewThreshold) {
      return {
        decision: 'review',
        priority: 'medium',
        maxDimension,
        maxScore,
        autoRestricted: false,
        csamDetected: false,
      };
    }

    return {
      decision: 'allow',
      priority: 'low',
      maxDimension,
      maxScore,
      autoRestricted: false,
      csamDetected: false,
    };
  }
}
```

Create `packages/trust-safety/src/appeal-policy.ts`:

```typescript
import type { AppealRecord, AppealState } from './types';

export class AppealPolicy {
  public canSubmitAppeal(params: { appealState: AppealState | string | null; isCsamRedacted?: boolean }): boolean {
    if (params.isCsamRedacted) return false;
    return !params.appealState || params.appealState === 'none';
  }

  public canAssignReviewer(appeal: AppealRecord, moderatorId: string): boolean {
    if (appeal.isCsamRedacted) return false;
    if (appeal.state !== 'submitted' && appeal.state !== 'under_review') return false;
    if (!moderatorId) return false;
    if (appeal.originalModeratorId && moderatorId === appeal.originalModeratorId) return false;
    return true;
  }

  public resolve(appeal: AppealRecord, overturn: boolean, reviewerId?: string): AppealRecord {
    if (appeal.isCsamRedacted) {
      throw new Error('CSAM legal-hold cases cannot be overturned via user appeal');
    }
    if (reviewerId && appeal.originalModeratorId && reviewerId === appeal.originalModeratorId) {
      throw new Error('Appeal must be adjudicated by an independent moderator');
    }
    if (appeal.state !== 'under_review' && appeal.state !== 'submitted') {
      throw new Error('Appeal must be submitted or under_review to resolve');
    }
    return {
      ...appeal,
      reviewModeratorId: reviewerId ?? appeal.reviewModeratorId,
      state: overturn ? 'overturned' : 'upheld',
    };
  }
}
```

Create `packages/trust-safety/src/adapters/types.ts`:

```typescript
import type { ContentSignals, MediaScanRequest, TextScanInput, TextScanResult } from '../types';

export interface VisualAdapterResult {
  signals: ContentSignals;
  csamDetected?: boolean;
  referenceId?: string;
}

export interface VisualSafetyAdapter {
  readonly name: string;
  readonly isConfigured?: boolean;
  scanMedia(req: MediaScanRequest): Promise<VisualAdapterResult | null>;
}

export interface TextSafetyAdapter {
  readonly name: string;
  readonly isConfigured?: boolean;
  scanText(req: TextScanInput): Promise<TextScanResult | null>;
}
```

Create `packages/trust-safety/src/adapters/thorn-safer.ts`:

```typescript
import type { MediaScanRequest } from '../types';
import type { VisualAdapterResult, VisualSafetyAdapter } from './types';

export class ThornSaferAdapter implements VisualSafetyAdapter {
  public readonly name = 'thorn_safer';
  private readonly apiKey: string;
  private readonly endpoint: string;

  public constructor(config: { apiKey?: string; endpoint?: string } = {}) {
    this.apiKey = config.apiKey || process.env.THORN_SAFER_API_KEY || '';
    this.endpoint = config.endpoint || 'https://api.safer.io/v2/scan';
  }

  public get isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  public async scanMedia(req: MediaScanRequest): Promise<VisualAdapterResult | null> {
    if (!this.isConfigured || req.mediaKind === 'audio') return null;

    const form = new FormData();
    const targetBytes = req.mediaKind === 'video' && req.posterBytes ? req.posterBytes : req.bytes;
    const targetMime = req.mediaKind === 'video' && req.posterBytes ? 'image/jpeg' : req.mimeType;
    form.append('media', new Blob([Buffer.from(targetBytes)], { type: targetMime }), 'upload.bin');

    const res = await fetch(this.endpoint, {
      method: 'POST',
      headers: { 'x-api-key': this.apiKey },
      body: form,
    });
    if (!res.ok) return null;

    const data = (await res.json()) as {
      id?: string;
      csam_match?: boolean;
      csam_classifier_score?: number;
    };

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
  }
}
```

Create `packages/trust-safety/src/adapters/hive-moderation.ts`:

```typescript
import type { MediaScanRequest } from '../types';
import type { VisualAdapterResult, VisualSafetyAdapter } from './types';

export class HiveModerationAdapter implements VisualSafetyAdapter {
  public readonly name = 'hive_moderation';
  private readonly apiKey: string;
  private readonly endpoint: string;

  public constructor(config: { apiKey?: string; endpoint?: string } = {}) {
    this.apiKey = config.apiKey || process.env.HIVE_API_KEY || '';
    this.endpoint = config.endpoint || 'https://api.thehive.ai/api/v2/task/sync';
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
      form.append('media', new Blob([Buffer.from(targetBytes)], { type: req.mimeType }), 'upload.bin');
    }

    const res = await fetch(this.endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Token ${this.apiKey}`,
        Accept: 'application/json',
      },
      body: form,
    });
    if (!res.ok) return null;

    const data = (await res.json()) as any;
    const classes: Array<{ class: string; score: number }> =
      data?.status?.[0]?.response?.output?.[0]?.classes ?? [];

    let unsafeScore = 0;
    let csamScore = 0;
    for (const c of classes) {
      const cls = String(c.class || '').toLowerCase();
      const score = Number(c.score || 0);
      if (cls.includes('child') || cls.includes('csam') || cls.includes('minor_sexual')) {
        csamScore = Math.max(csamScore, score);
      }
      if (
        cls.includes('yes_sexual_activity') ||
        cls.includes('yes_nudity') ||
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
      referenceId: data?.id ? String(data.id) : undefined,
    };
  }
}
```

Create `packages/trust-safety/src/adapters/openrouter-safety.ts`:

```typescript
import type { TextScanInput, TextScanResult } from '../types';
import type { TextSafetyAdapter } from './types';

export class OpenRouterSafetyAdapter implements TextSafetyAdapter {
  public readonly name = 'openrouter_safety';
  private readonly apiKey: string;
  private readonly model: string;

  public constructor(config: { apiKey?: string; model?: string } = {}) {
    this.apiKey = config.apiKey || process.env.OPENROUTER_API_KEY || '';
    this.model = config.model || process.env.OPENROUTER_DEFAULT_MODEL || 'meta-llama/llama-3.3-70b-instruct:free';
  }

  public get isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  public async scanText(req: TextScanInput): Promise<TextScanResult | null> {
    if (!this.isConfigured || !req.text.trim()) return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'HTTP-Referer': 'https://tukubi.com',
          'X-Title': 'TUKUBI Trust & Safety',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: this.model,
          messages: [
            {
              role: 'system',
              content:
                'You are a Caribbean-aware Trust & Safety classifier (EN/ES/FR/HT/NL/PAP). Distinguish benign Caribbean slang/Patois/Creole from real harm. Return ONLY JSON: {"toxicity":0..1,"spam":0..1,"fraud":0..1,"csam":0..1,"reasons":[]}',
            },
            { role: 'user', content: req.text.slice(0, 2000) },
          ],
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) return null;
      const payload = (await res.json()) as any;
      const raw = String(payload?.choices?.[0]?.message?.content || '').trim();
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (!jsonMatch) return null;
      const parsed = JSON.parse(jsonMatch[0]);
      const clamp = (v: unknown) => Math.min(1, Math.max(0, Number(v) || 0));
      return {
        signals: {
          toxicity: clamp(parsed.toxicity),
          spam: clamp(parsed.spam),
          fraud: clamp(parsed.fraud),
          csam: clamp(parsed.csam),
        },
        flaggedReasons: Array.isArray(parsed.reasons) ? parsed.reasons.map(String) : [],
        provider: this.name,
      };
    } catch {
      clearTimeout(timer);
      return null;
    }
  }
}
```

Create `packages/trust-safety/src/text-scanner.ts`:

```typescript
import { OpenRouterSafetyAdapter } from './adapters/openrouter-safety';
import type { TextSafetyAdapter } from './adapters/types';
import type { ContentSignals, TextScanInput, TextScanResult } from './types';

const SUSPICIOUS_TLD_REGEX =
  /https?:\/\/[^\s/]*\.(?:tk|ml|ga|cf|gq|top|xyz|zip|mov)(?:[/?#]|$)/i;
const BRAND_SPOOF_URL_REGEX =
  /https?:\/\/(?!(?:[a-z0-9-]+\.)*(?:paypal\.com|tukubi\.com|apple\.com|google\.com)(?:[/?#]|$))[^\s/]*(?:paypal|tukubi|login-verify|wallet-claim|airdrop-claim)[^\s]*/i;
const SCAM_PHRASE_REGEX =
  /\b(?:send\s+\d+\s*(?:usdt|btc|sol)\s+and\s+receive|free\s+crypto\s+airdrop|guaranteed\s+double\s+your\s+money|whatsapp\s+investment\s+flip)\b/i;
const CSAM_TEXT_REGEX =
  /\b(?:csam|child\s*porn|cp\s+links|preteen\s+nude|underage\s+sex\s+tape)\b/i;
const SEVERE_SELF_HARM_REGEX =
  /\b(?:kill\s+yourself|go\s+commit\s+suicide|how\s+to\s+hang\s+myself)\b/i;

export async function scanTextAndUrls(
  input: TextScanInput,
  adapter: TextSafetyAdapter = new OpenRouterSafetyAdapter()
): Promise<TextScanResult> {
  const text = input.text || '';
  const urls = input.urls ?? (text.match(/https?:\/\/[^\s)]+/gi) || []);
  const reasons: string[] = [];
  const signals: ContentSignals = {};

  if (typeof input.accountRiskScore === 'number' && input.accountRiskScore > 0) {
    signals.accountRisk = Math.min(1, Math.max(0, input.accountRiskScore));
  }

  for (const url of urls) {
    if (BRAND_SPOOF_URL_REGEX.test(url) || SUSPICIOUS_TLD_REGEX.test(url)) {
      signals.maliciousUrl = Math.max(signals.maliciousUrl ?? 0, 0.9);
      signals.fraud = Math.max(signals.fraud ?? 0, 0.75);
      reasons.push('suspicious_or_phishing_url');
    }
  }

  if (SCAM_PHRASE_REGEX.test(text)) {
    signals.fraud = Math.max(signals.fraud ?? 0, 0.8);
    signals.spam = Math.max(signals.spam ?? 0, 0.7);
    reasons.push('scam_solicitation_pattern');
  }

  if (CSAM_TEXT_REGEX.test(text)) {
    signals.csam = 1;
    reasons.push('csam_solicitation_keyword');
  }

  if (SEVERE_SELF_HARM_REGEX.test(text)) {
    signals.toxicity = Math.max(signals.toxicity ?? 0, 0.9);
    reasons.push('self_harm_encouragement');
  }

  if (urls.length >= 6 || /(.)\1{18,}/.test(text)) {
    signals.spam = Math.max(signals.spam ?? 0, 0.65);
    reasons.push('excessive_links_or_flood');
  }

  if (adapter.isConfigured !== false) {
    const aiRes = await adapter.scanText(input);
    if (aiRes) {
      (Object.keys(aiRes.signals) as Array<keyof ContentSignals>).forEach((k) => {
        const val = aiRes.signals[k];
        if (typeof val === 'number') {
          signals[k] = Math.max(signals[k] ?? 0, val);
        }
      });
      reasons.push(...aiRes.flaggedReasons);
      return { signals, flaggedReasons: Array.from(new Set(reasons)), provider: aiRes.provider };
    }
  }

  return {
    signals,
    flaggedReasons: Array.from(new Set(reasons)),
    provider: 'deterministic_baseline',
  };
}
```

Create `packages/trust-safety/src/orchestrator.ts`:

```typescript
import { HiveModerationAdapter } from './adapters/hive-moderation';
import { OpenRouterSafetyAdapter } from './adapters/openrouter-safety';
import { ThornSaferAdapter } from './adapters/thorn-safer';
import type { TextSafetyAdapter, VisualSafetyAdapter } from './adapters/types';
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
      config.strictMediaModeration ?? process.env.STRICT_MEDIA_MODERATION === 'true';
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
          if (res.csamDetected) csamDetected = true;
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
    const evaluation = this.riskEngine.evaluate(res.signals);
    return {
      sha256Hex: computeSha256Hex(new TextEncoder().encode(req.text || '')),
      perceptualHash: null,
      signals: res.signals,
      evaluation,
      csamDetected: evaluation.csamDetected,
      detectorProvider: res.provider,
    };
  }
}
```

Update `packages/trust-safety/src/index.ts` to export everything cleanly:

```typescript
export * from './types';
export * from './hash-utils';
export * from './risk-engine';
export * from './appeal-policy';
export * from './text-scanner';
export * from './adapters/types';
export * from './adapters/thorn-safer';
export * from './adapters/hive-moderation';
export * from './adapters/openrouter-safety';
export * from './orchestrator';
```

Append Trust & Safety env vars to `.env.example` and add `"STRICT_MEDIA_MODERATION"`, `"THORN_SAFER_API_KEY"`, `"HIVE_API_KEY"`, `"NCMEC_ESP_ID"`, `"NCMEC_API_USERNAME"`, `"NCMEC_API_PASSWORD"` to `turbo.json` `globalEnv`.

- [ ] **Step 4: Run tests & typecheck for `@caribbean/trust-safety`**

Run: `pnpm.cmd exec vitest run packages/trust-safety/src/__tests__/trust-safety.test.ts`
Expected: PASS (7/7 tests passing).
Run: `pnpm.cmd --filter @caribbean/trust-safety run typecheck`
Expected: Exit code 0.

- [ ] **Step 5: Commit Task 1**

```powershell
git add packages/trust-safety .env.example turbo.json
git commit -m "feat(trust-safety): add CSAM/visual adapters, text scanner, magic-byte guard, and orchestrator"
```

---

### Task 2: Database Migration `00124` & Rollback (Quarantine Bucket, CSAM Legal Hold, Suppression RLS & Atomic Report RPC)

**Files:**
- Create: `supabase/migrations/00124_content_moderation_quarantine_and_ugc_safety.sql`
- Create: `supabase/rollbacks/00124_content_moderation_quarantine_and_ugc_safety_rollback.sql`
- Modify: `packages/database/src/index.ts`
- Test: `tests/unit/moderation-db-schema-and-rls.test.ts`

**Interfaces:**
- Consumes: Existing tables `public.media_assets`, `public.reports`, `public.moderation_cases`, `public.posts`, `public.comments`, `public.profiles`, `public.blocks`, `public.is_moderator()`
- Produces:
  - Private storage bucket `media-quarantine` + `storage.objects` owner-insert / legal-hold-safe policies
  - Tables `public.blocked_media_hashes` (`service_role` only) and `public.csam_incident_reports` (`service_role` + `superadmin` only)
  - Extended columns on `public.media_assets`, `public.moderation_cases`, `public.profiles` (`ugc_terms_accepted_at`, `ugc_terms_version`), expanded `public.reports` `target_type` `CHECK`
  - Hardened `posts` & `comments` `SELECT` RLS (`is_hidden = false` + `blocks`) and `BEFORE UPDATE` immutability triggers (`is_hidden` & `media_assets` safety fields)
  - RPC `public.submit_content_report(p_target_type TEXT, p_target_id UUID, p_reason TEXT, p_details TEXT DEFAULT NULL)` returning `JSONB`

- [ ] **Step 1: Write the failing migration & RLS verification test**

Create `tests/unit/moderation-db-schema-and-rls.test.ts`:

```typescript
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const MIGRATION_PATH = resolve(
  process.cwd(),
  'supabase/migrations/00124_content_moderation_quarantine_and_ugc_safety.sql'
);
const ROLLBACK_PATH = resolve(
  process.cwd(),
  'supabase/rollbacks/00124_content_moderation_quarantine_and_ugc_safety_rollback.sql'
);

describe('Migration 00124: Content Moderation, Quarantine & UGC Safety', () => {
  it('defines migration 00124 and paired non-destructive legal-hold rollback', () => {
    expect(existsSync(MIGRATION_PATH)).toBe(true);
    expect(existsSync(ROLLBACK_PATH)).toBe(true);

    const sql = readFileSync(MIGRATION_PATH, 'utf8');
    const rollback = readFileSync(ROLLBACK_PATH, 'utf8');

    // 1. Private quarantine bucket
    expect(sql).toContain("'media-quarantine'");
    expect(sql).toMatch(/INSERT INTO storage\.buckets[\s\S]*'media-quarantine',\s*'media-quarantine',\s*false/);

    // 2. Statutory tables with RLS + FORCE ROW LEVEL SECURITY
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.blocked_media_hashes');
    expect(sql).toContain('ALTER TABLE public.blocked_media_hashes ENABLE ROW LEVEL SECURITY');
    expect(sql).toContain('ALTER TABLE public.blocked_media_hashes FORCE ROW LEVEL SECURITY');

    expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.csam_incident_reports');
    expect(sql).toContain('ALTER TABLE public.csam_incident_reports ENABLE ROW LEVEL SECURITY');
    expect(sql).toContain('ALTER TABLE public.csam_incident_reports FORCE ROW LEVEL SECURITY');

    // 3. Expanded reports target_type (supports video, story, product, sound, podcast)
    expect(sql).toContain("'video'");
    expect(sql).toContain("'story'");
    expect(sql).toContain("'product'");

    // 4. Suppression enforcement on posts & comments + immutability triggers
    expect(sql).toContain('is_hidden = false');
    expect(sql).toContain('enforce_post_moderation_immutability');
    expect(sql).toContain('enforce_comment_moderation_immutability');
    expect(sql).toContain('enforce_media_asset_immutable_safety_fields');

    // 5. Atomic server-side reporting RPC with 3-report crowd-safety auto-shield
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.submit_content_report');
    expect(sql).toContain('threshold_auto_hide');

    // 6. Rollback preserves active statutory legal-hold evidence
    expect(rollback).not.toMatch(/DROP TABLE\s+(?:IF EXISTS\s+)?public\.csam_incident_reports/i);
  });
});
```

- [ ] **Step 2: Run Vitest to confirm failure**

Run: `pnpm.cmd exec vitest run tests/unit/moderation-db-schema-and-rls.test.ts`
Expected: FAIL (`existsSync(MIGRATION_PATH)` is `false`).

- [ ] **Step 3: Author `00124_content_moderation_quarantine_and_ugc_safety.sql`, paired rollback, and `packages/database` table types**

Create `supabase/migrations/00124_content_moderation_quarantine_and_ugc_safety.sql` implementing Section 3 of `docs/superpowers/specs/2026-11-28-content-moderation-csam-ugc-safety-design.md`:
1. Provision `'media-quarantine'` (`public = false`, `104857600` bytes, image/video/audio MIME list) and `storage.objects` policies (`Quarantine owner upload`, `Quarantine owner read non-legal-hold`).
2. `ALTER TABLE public.media_assets` adding `target_bucket`, `promoted_storage_path`, `public_url`, `sha256_hex`, `perceptual_hash`, `safety_signals`, `scanned_at`, `legal_hold_until` + `BEFORE UPDATE OR DELETE` trigger `enforce_media_asset_immutable_safety_fields()` blocking client forgery of `stage = 'ready'` or deletion when `legal_hold_until > now()`.
3. Create `public.blocked_media_hashes` (`RLS` + `FORCE ROW LEVEL SECURITY`, zero client policies — `service_role` only) and `public.csam_incident_reports` (`RLS` + `FORCE ROW LEVEL SECURITY`, `SELECT`/`UPDATE` strictly restricted to `superadmin` / `super_admin` in `public.accounts`).
4. Expand `public.reports` `target_type` `CHECK` constraint to `('post', 'comment', 'profile', 'message', 'community', 'livestream', 'video', 'story', 'product', 'sound', 'podcast')` and add partial unique index `idx_reports_unique_open_per_user ON public.reports(reporter_id, target_type, target_id) WHERE status IN ('open', 'reviewing')`.
5. Expand `public.moderation_cases` with `source`, `is_csam_redacted`, `appellant_id`, `appeal_submitted_at`, and `status CHECK (status IN ('queued', 'assigned', 'decided', 'escalated', 'appealed'))`.
6. Add `ugc_terms_accepted_at TIMESTAMPTZ` and `ugc_terms_version VARCHAR(20)` to `public.profiles`.
7. Recreate `"View posts policy"` on `public.posts` (preserving `00096` block/schedule/community/visibility rules + requiring `is_hidden = false` for non-author, non-moderator viewers) and `"View comments policy"` on `public.comments` (requiring `(is_hidden = false OR author_id = auth.uid() OR public.is_moderator())` and bi-directional `public.blocks` exclusion), plus `BEFORE UPDATE` triggers `enforce_post_moderation_immutability()` and `enforce_comment_moderation_immutability()` preventing non-moderators from modifying `is_hidden`.
8. Create `SECURITY DEFINER` RPC `public.submit_content_report(p_target_type TEXT, p_target_id UUID, p_reason TEXT, p_details TEXT DEFAULT NULL) RETURNS JSONB` (`SET search_path = public, pg_temp`), granting `EXECUTE` to `authenticated` and `service_role`, implementing priority mapping, `moderation_cases` upsert/priority escalation, and crowd-safety auto-shield ($\ge 3$ distinct `'child_safety'`/`'self_harm'` reports or $\ge 5$ distinct high-priority reports -> auto-hide post/comment/video and escalate case to `'critical'`, `source = 'threshold_auto_hide'`).

Create `supabase/rollbacks/00124_content_moderation_quarantine_and_ugc_safety_rollback.sql` restoring prior policies/constraints/functions while explicitly preserving `public.csam_incident_reports` rows under statutory 90-day hold.
Add `'blocked_media_hashes' | 'csam_incident_reports'` to `TableName` in `packages/database/src/index.ts`.

- [ ] **Step 4: Run migration unit test & typecheck**

Run: `pnpm.cmd exec vitest run tests/unit/moderation-db-schema-and-rls.test.ts`
Expected: PASS.
Run: `pnpm.cmd --filter @caribbean/database run typecheck`
Expected: Exit code 0.

- [ ] **Step 5: Commit Task 2**

```powershell
git add supabase/migrations/00124_content_moderation_quarantine_and_ugc_safety.sql supabase/rollbacks/00124_content_moderation_quarantine_and_ugc_safety_rollback.sql packages/database/src/index.ts tests/unit/moderation-db-schema-and-rls.test.ts
git commit -m "feat(database): add migration 00124 media quarantine, CSAM legal hold, hidden RLS, and report RPC"
```

---

### Task 3: Quarantine Upload Helper & `/api/v1/media/scan` Endpoint (Web + Mobile)

**Files:**
- Create: `apps/web/src/app/api/v1/media/scan/route.ts`
- Create: `apps/web/src/lib/media/quarantine-upload.ts`
- Modify: `apps/web/src/components/universal-composer.tsx`
- Modify: `apps/web/src/components/moments/story-creator-modal.tsx`
- Modify: `apps/web/src/components/shorts/create-short-modal.tsx`
- Modify: `apps/web/src/components/reels/create-reel-modal.tsx`
- Modify: `apps/web/src/components/message-thread.tsx`
- Modify: `apps/mobile/src/lib/mediaUpload.ts`
- Test: `tests/unit/media-quarantine-scan-route.test.ts`

**Interfaces:**
- Consumes: `SafetyPipelineOrchestrator` from `@caribbean/trust-safety`, `media-quarantine` bucket & `media_assets` / `blocked_media_hashes` / `csam_incident_reports` tables from Task 2
- Produces:
  - `POST /api/v1/media/scan` accepting `{ quarantinePath: string; targetBucket: string; surface: string; mediaKind: 'image' | 'video' | 'audio'; mimeType: string; originalFileName?: string; posterQuarantinePath?: string }` and returning `{ status: 'ready' | 'quarantined_review' | 'rejected'; assetId?: string; url?: string; path?: string; posterUrl?: string; error?: string }`
  - `uploadAndScanQuarantinedMedia(...)` client helper in `apps/web/src/lib/media/quarantine-upload.ts`
  - Updated `uploadMedia(...)` in `apps/mobile/src/lib/mediaUpload.ts` uploading to `media-quarantine` first and calling `/api/v1/media/scan` with Bearer token

- [ ] **Step 1: Write the failing route & quarantine upload tests**

Create `tests/unit/media-quarantine-scan-route.test.ts` testing:
1. Unauthenticated requests to `POST /api/v1/media/scan` return `401`.
2. Attempting to scan a `quarantinePath` outside `{callerUserId}/...` returns `403` (path-traversal / cross-tenant guard).
3. Clean JPEG bytes promote from `media-quarantine` to `post-media`, delete the quarantine object, set `media_assets.stage = 'ready'`, and return `{ status: 'ready', url }`.
4. Known CSAM hash match locks the file in `media-quarantine` (`legal_hold_until` 90 days), inserts `csam_incident_reports` + `moderation_cases` (`is_csam_redacted: true`), suspends the uploader in `accounts`, does NOT delete the quarantined evidence, and returns `422` `{ status: 'rejected' }`.

- [ ] **Step 2: Run Vitest to confirm failure**

Run: `pnpm.cmd exec vitest run tests/unit/media-quarantine-scan-route.test.ts`
Expected: FAIL (`@/app/api/v1/media/scan/route` module not found).

- [ ] **Step 3: Implement `/api/v1/media/scan/route.ts`, `quarantine-upload.ts`, and wire web + mobile uploaders**

1. Create `apps/web/src/app/api/v1/media/scan/route.ts`:
   - Authenticate via `getCurrentUser()` OR `Authorization: Bearer <token>` verified via `serviceClient.auth.getUser(token)` so Expo mobile (`apps/mobile`) works identically to web cookies.
   - Validate `quarantinePath` starts with `${userId}/` and contains no `..` traversal, and validate `targetBucket` against the allowlist `['post-media', 'story-media', 'avatars', 'product-images', 'community-banners', 'podcast-audio', 'podcast-video', 'caribbean-sounds', 'live-replays', 'page-media']`.
   - Download bytes from `media-quarantine` via `serviceClient.storage.from('media-quarantine').download(quarantinePath)` (and optional `posterQuarantinePath`), create short-lived 60s signed URL for Hive if configured, and run `SafetyPipelineOrchestrator` wired to a `hashBlocklistLookup` querying `public.blocked_media_hashes` (`sha256_hex` exact OR `perceptual_hash` exact / Hamming distance $\le 4$).
   - Execute `allow` (upload to `targetBucket`, remove quarantine copy, insert/update `media_assets` `stage = 'ready'`, return `publicUrl`), `review` (`stage = 'quarantined'`, insert `moderation_cases` with `target_type = 'media_asset'`, `source = 'automated_scan'`), or `restrict` (if `csamDetected`: set `legal_hold_until` +90 days, upsert `blocked_media_hashes`, insert `csam_incident_reports`, insert `moderation_cases` with `is_csam_redacted = true`, update `accounts.status = 'suspended'`, log `audit_logs`, return `422`).
2. Create `apps/web/src/lib/media/quarantine-upload.ts` exposing `uploadViaQuarantine(supabase, file, opts)` and update `universal-composer.tsx`, `story-creator-modal.tsx`, `create-short-modal.tsx`, `create-reel-modal.tsx`, `message-thread.tsx`, and `apps/mobile/src/lib/mediaUpload.ts` to upload through `media-quarantine` + `/api/v1/media/scan`, surfacing clear user feedback if an upload is held for safety review or rejected.

- [ ] **Step 4: Run tests**

Run: `pnpm.cmd exec vitest run tests/unit/media-quarantine-scan-route.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit Task 3**

```powershell
git add apps/web/src/app/api/v1/media/scan/route.ts apps/web/src/lib/media/quarantine-upload.ts apps/web/src/components/universal-composer.tsx apps/web/src/components/moments/story-creator-modal.tsx apps/web/src/components/shorts/create-short-modal.tsx apps/web/src/components/reels/create-reel-modal.tsx apps/web/src/components/message-thread.tsx apps/mobile/src/lib/mediaUpload.ts tests/unit/media-quarantine-scan-route.test.ts
git commit -m "feat(media-safety): route web and mobile uploads through private quarantine and /api/v1/media/scan"
```

---

### Task 4: Publish-Time Text Screening, Unified Reporting, Feed Suppression, Appeals & NCMEC Officer Console

**Files:**
- Create: `apps/web/src/lib/moderation/report-actions.ts`
- Create: `apps/web/src/app/api/v1/moderation/appeals/route.ts`
- Create: `apps/web/src/app/admin/trust-safety/ncmec/page.tsx`
- Create: `apps/web/src/components/moderation/report-content-modal.tsx`
- Create: `apps/web/src/components/moderation/ugc-terms-gate-modal.tsx`
- Modify: `apps/web/src/lib/social/actions.ts`
- Modify: `apps/web/src/lib/media/short-actions.ts`
- Modify: `apps/web/src/lib/messaging/actions.ts`
- Modify: `apps/web/src/lib/feed/ranking.ts`
- Modify: `apps/web/src/lib/feed/hydrate-posts.ts`
- Modify: `apps/web/src/lib/moderation/actions.ts`
- Modify: `apps/moderation/src/app/api/moderation/action/route.ts`
- Modify: `apps/moderation/src/app/api/moderation/appeal/route.ts`
- Modify: `apps/web/src/app/moderation/page.tsx`
- Modify: `apps/moderation/src/app/page.tsx`
- Test: `tests/unit/moderation-actions-and-appeals.test.ts`

**Interfaces:**
- Consumes: `SafetyPipelineOrchestrator`, `AppealPolicy`, `REPORT_REASONS` (`@caribbean/trust-safety`), `submit_content_report` RPC (Task 2)
- Produces:
  - `reportContentAction(params: { targetType: ReportTargetType; targetId: string; reason: ReportReason; details?: string })`
  - `acceptUgcTermsAction(version?: string)`
  - `POST /api/v1/moderation/appeals` (author appeal submission) + hardened two-person moderator appeal resolution
  - `/admin/trust-safety/ncmec` (`superadmin` CyberTipline incident tracker with zero raw imagery rendered)

- [ ] **Step 1: Write failing tests for reporting, text screening, two-person appeals, and `account === null` privilege check**

Create `tests/unit/moderation-actions-and-appeals.test.ts` verifying:
1. `apps/moderation/src/app/api/moderation/appeal/route.ts` returns `403` when `account` is `null` (closing the `if (account && ...)` privilege-escalation bug), returns `403` when `user.id === originalModeratorId`, and returns `403` when `is_csam_redacted === true`.
2. `reportPostAction` and `reportShortAction` delegate to `submit_content_report` RPC (never raw client inserts into `moderation_cases` or invalid `status: 'pending'`).
3. `buildRankedFeed` filters `.eq('is_hidden', false)` and excludes muted authors from `public.mutes`.
4. `POST /api/v1/moderation/appeals` rejects non-owners and `is_csam_redacted` cases, and transitions valid cases to `appeal_status = 'submitted'`, `status = 'appealed'`.

- [ ] **Step 2: Run Vitest to confirm failure**

Run: `pnpm.cmd exec vitest run tests/unit/moderation-actions-and-appeals.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement unified reporting, text screening, feed filtering, appeals & NCMEC console**

1. Create `apps/web/src/lib/moderation/report-actions.ts` with `reportContentAction`, `acceptUgcTermsAction`, and `recordNcmecSubmissionAction` (`superadmin`-only).
2. Update `reportPostAction` (`apps/web/src/lib/social/actions.ts`) and `reportShortAction` (`apps/web/src/lib/media/short-actions.ts`) to call `reportContentAction`, and invoke `SafetyPipelineOrchestrator.scanText(...)` inside post creation, comment creation, short creation, and DM sending (`apps/web/src/lib/messaging/actions.ts`) — rejecting `restrict` payloads (and executing CSAM lockdown if `csamDetected`) and marking `review` posts/comments `is_hidden = true` with a queued `moderation_cases` entry.
3. Update `apps/web/src/lib/feed/ranking.ts` and `hydrate-posts.ts` to filter `.eq('is_hidden', false)` and exclude `public.mutes` (`scope IN ('posts', 'everywhere')`).
4. Harden `apps/web/src/lib/moderation/actions.ts`, `apps/moderation/src/app/api/moderation/action/route.ts`, and `apps/moderation/src/app/api/moderation/appeal/route.ts`:
   - Fix `if (!account || !['moderator', 'admin', 'management', 'superadmin', 'super_admin'].includes(account.role))` in `appeal/route.ts`.
   - Enforce `AppealPolicy.canAssignReviewer` (`user.id !== originalModeratorId`) and reject `is_csam_redacted` cases unless caller is `superadmin` handling statutory escalation.
   - Support side-effects for `post`, `comment`, `video` (`moderation_status = 'rejected' | 'approved'`), `media_asset` (promote from `media-quarantine` on `allow`; remove non-legal-hold quarantine object on `remove`), and `profile` (`accounts.status = 'suspended'`).
5. Redact media previews when `is_csam_redacted === true` in `apps/web/src/app/moderation/page.tsx` and `apps/moderation/src/app/page.tsx`, create `POST /api/v1/moderation/appeals`, create `apps/web/src/app/admin/trust-safety/ncmec/page.tsx`, and create reusable `ReportContentModal` + `UgcTermsGateModal`.

- [ ] **Step 4: Run tests**

Run: `pnpm.cmd exec vitest run tests/unit/moderation-actions-and-appeals.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit Task 4**

```powershell
git add apps/web/src/lib/moderation apps/web/src/app/api/v1/moderation apps/web/src/app/admin/trust-safety/ncmec apps/web/src/components/moderation apps/web/src/lib/social/actions.ts apps/web/src/lib/media/short-actions.ts apps/web/src/lib/messaging/actions.ts apps/web/src/lib/feed/ranking.ts apps/web/src/lib/feed/hydrate-posts.ts apps/moderation/src/app/api/moderation apps/web/src/app/moderation/page.tsx apps/moderation/src/app/page.tsx tests/unit/moderation-actions-and-appeals.test.ts
git commit -m "feat(moderation): wire publish text screening, atomic reporting, feed suppression, two-person appeals, and NCMEC console"
```

---

### Task 5: Mobile App Store UGC Compliance (`apps/mobile`) & Full Monorepo Verification

**Files:**
- Create: `apps/mobile/src/components/UgcTermsModal.tsx`
- Create: `apps/mobile/src/components/SafetyActionSheet.tsx`
- Create: `apps/mobile/src/lib/safety.ts`
- Modify: `apps/mobile/src/screens/HomeScreen.tsx`
- Modify: `apps/mobile/src/screens/FeedsScreen.tsx`
- Modify: `apps/mobile/src/screens/ReelsScreen.tsx`
- Modify: `apps/mobile/src/screens/ProfileScreen.tsx`
- Modify: `apps/mobile/src/screens/MessagesScreen.tsx`
- Modify: `apps/mobile/src/screens/CreateScreen.tsx`
- Test: `tests/unit/mobile-ugc-safety-compliance.test.ts`

**Interfaces:**
- Consumes: `submit_content_report` RPC, `public.blocks`, `public.mutes`, `public.profiles` (`ugc_terms_accepted_at`, `ugc_terms_version`)
- Produces:
  - `submitMobileReport(...)`, `blockMobileUser(...)`, `fetchBlockedAndMutedIds(...)`, `ensureUgcTermsAccepted(...)` in `apps/mobile/src/lib/safety.ts`
  - `UgcTermsModal` + `SafetyActionSheet` (44px+ WCAG 2.2 AA touch targets, Midnight Reef tokens) wired across mobile feed, reels, profile, messages, and create surfaces

- [ ] **Step 1: Write failing mobile UGC compliance test**

Create `tests/unit/mobile-ugc-safety-compliance.test.ts` verifying:
1. `apps/mobile/src/lib/safety.ts` invokes `supabase.rpc('submit_content_report', ...)`, upserts `public.blocks` while deleting bilateral `follows`/`friendships`, and updates `ugc_terms_accepted_at`.
2. `UgcTermsModal.tsx` and `SafetyActionSheet.tsx` exist with minimum `44`px touch targets (`minHeight: 44`) and Midnight Reef `TOKENS`.
3. `HomeScreen.tsx`, `FeedsScreen.tsx`, `ReelsScreen.tsx`, `ProfileScreen.tsx`, and `MessagesScreen.tsx` integrate `SafetyActionSheet` and filter out blocked users / hidden posts (`is_hidden`).
4. `CreateScreen.tsx` gates publishing on UGC Community Guidelines acceptance (`UgcTermsModal`).

- [ ] **Step 2: Run Vitest to confirm failure**

Run: `pnpm.cmd exec vitest run tests/unit/mobile-ugc-safety-compliance.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement mobile UGC safety helpers, modals, action sheets, and feed filters**

1. Create `apps/mobile/src/lib/safety.ts`, `apps/mobile/src/components/UgcTermsModal.tsx`, and `apps/mobile/src/components/SafetyActionSheet.tsx` using `TOKENS` from `apps/mobile/src/theme/tokens.ts`.
2. Wire `SafetyActionSheet` (`•••` overflow trigger -> Report Content / Block User) and blocked/muted/`is_hidden` filtering into `HomeScreen.tsx`, `FeedsScreen.tsx`, `ReelsScreen.tsx`, `ProfileScreen.tsx`, and `MessagesScreen.tsx`.
3. Gate `CreateScreen.tsx` submission with `UgcTermsModal` when `ugc_terms_accepted_at` has not yet been recorded.

- [ ] **Step 4: Run full verification gates & update knowledge graph**

Run:
1. `pnpm.cmd exec vitest run packages/trust-safety/src/__tests__/trust-safety.test.ts tests/unit/moderation-db-schema-and-rls.test.ts tests/unit/media-quarantine-scan-route.test.ts tests/unit/moderation-actions-and-appeals.test.ts tests/unit/mobile-ugc-safety-compliance.test.ts`
2. `pnpm.cmd run typecheck` (verify 31/31 packages pass with 0 errors)
3. `pnpm.cmd run check:prohibited` (verify 0 violations)
4. `node scripts/audit-zero-mock.js` (verify 0 mock violations)
5. `graphify update .` (per `.agents/rules/graphify.md` after modifying code files)

- [ ] **Step 5: Commit Task 5**

```powershell
git add apps/mobile tests/unit/mobile-ugc-safety-compliance.test.ts graphify-out
git commit -m "feat(mobile-safety): add Apple/Google UGC terms gate, report/block action sheet, and feed suppression"
```
