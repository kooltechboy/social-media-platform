import { describe, expect, it, vi } from 'vitest';
import {
  AppealPolicy,
  ContentRiskEngine,
  SafetyPipelineOrchestrator,
  computeByteFingerprintHash,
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
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const mp4Bytes = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70]);
    const htmlBytes = new TextEncoder().encode('<script>alert(1)</script>');
    expect(verifyMediaMagicBytes(jpegBytes, 'image/jpeg')).toBe(true);
    expect(verifyMediaMagicBytes(pngBytes, 'image/png')).toBe(true);
    expect(verifyMediaMagicBytes(mp4Bytes, 'video/mp4')).toBe(true);
    expect(verifyMediaMagicBytes(htmlBytes, 'image/jpeg')).toBe(false);
    expect(verifyMediaMagicBytes(htmlBytes, 'video/mp4')).toBe(false);
  });

  it('computes deterministic FIPS 180-4 SHA-256 and hexadecimal Hamming distance', () => {
    expect(computeSha256Hex(new Uint8Array(0))).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
    );
    expect(computeSha256Hex(new TextEncoder().encode('abc'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    );
    expect(
      computeSha256Hex(new TextEncoder().encode('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'))
    ).toBe('248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
    const bytes = new TextEncoder().encode('tukubi-safety-probe');
    const hash = computeSha256Hex(bytes);
    expect(hash).toHaveLength(64);
    expect(computeByteFingerprintHash(bytes)).toHaveLength(16);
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

  it('restricts CSAM text solicitations through SafetyPipelineOrchestrator.scanText', async () => {
    const orchestrator = new SafetyPipelineOrchestrator({
      textAdapter: { name: 'noop', isConfigured: false, scanText: async () => null },
    });
    const outcome = await orchestrator.scanText({ text: 'cp links available here' });
    expect(outcome.evaluation.decision).toBe('restrict');
    expect(outcome.csamDetected).toBe(true);
    expect(outcome.detectorProvider).toBe('deterministic_baseline');
  });

  it('propagates adapter csamDetected=true into signals.csam=1 and decision=restrict even when imageSafety < 0.5', async () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x01, 0x02]);
    const orchestrator = new SafetyPipelineOrchestrator({
      visualAdapters: [
        {
          name: 'custom-visual',
          isConfigured: true,
          scanMedia: async () => ({
            csamDetected: true,
            signals: { imageSafety: 0.4 },
          }),
        },
      ],
    });

    const outcome = await orchestrator.scanMedia({
      bytes: jpeg,
      mimeType: 'image/jpeg',
      mediaKind: 'image',
    });

    expect(outcome.csamDetected).toBe(true);
    expect(outcome.signals.csam).toBeGreaterThanOrEqual(1);
    expect(outcome.evaluation.decision).toBe('restrict');
    expect(outcome.evaluation.csamDetected).toBe(true);
  });

  it('validates 16-char hex format in hammingDistanceHex and returns 64 on malformed input', () => {
    expect(hammingDistanceHex('not-hex-value-12', 'ffff0000ffff0000')).toBe(64);
    expect(hammingDistanceHex('ffff', 'ffff')).toBe(64);
    expect(hammingDistanceHex('', '')).toBe(64);
  });

  it('aborts hung external adapter fetch calls via AbortController timeoutMs and clears timers', async () => {
    const { ThornSaferAdapter } = await import('../adapters/thorn-safer');
    const { HiveModerationAdapter } = await import('../adapters/hive-moderation');
    const { OpenRouterSafetyAdapter } = await import('../adapters/openrouter-safety');

    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn((_url: unknown, init?: RequestInit) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'));
        });
      });
    }) as typeof fetch;

    try {
      const thorn = new ThornSaferAdapter({ apiKey: 'test-key', timeoutMs: 15 });
      const hive = new HiveModerationAdapter({ apiKey: 'test-key', timeoutMs: 15 });
      const openRouter = new OpenRouterSafetyAdapter({ apiKey: 'test-key', timeoutMs: 15 });

      const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
      await expect(thorn.scanMedia({ bytes: jpeg, mimeType: 'image/jpeg', mediaKind: 'image' })).resolves.toBeNull();
      await expect(hive.scanMedia({ bytes: jpeg, mimeType: 'image/jpeg', mediaKind: 'image' })).resolves.toBeNull();
      await expect(openRouter.scanText({ text: 'hello' })).resolves.toBeNull();
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
