import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { HiveModerationAdapter } from '../../packages/trust-safety/src/adapters/hive-moderation';
import { AuthManager } from '../../packages/auth/src/index';
import { buildFeedQuery } from '../../packages/social/src/index';
import { isPrivateIpv6, isSafePublicUrl } from '../../packages/media/src/content-resolver/ssrf-guard';
import { CaribAIEngine, AskCaribbeanPlanner } from '../../packages/ai/src/index';
import { PayPalAdapter } from '../../packages/payments/src/adapters/paypal';

describe('QA Deep-Dive Security & Bugfix Regression Suite', () => {
  it('HiveModerationAdapter ignores negative classes (no_gore, no_violence, no_self_harm) on safe media', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        id: 'hive_safe_1',
        status: [
          {
            response: {
              output: [
                {
                  classes: [
                    { class: 'no_gore', score: 0.999 },
                    { class: 'no_violence', score: 0.998 },
                    { class: 'no_self_harm', score: 0.999 },
                    { class: 'yes_gore', score: 0.001 },
                  ],
                },
              ],
            },
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', mockFetch);

    try {
      const adapter = new HiveModerationAdapter({ apiKey: 'test-hive-key' });
      const res = await adapter.scanMedia({
        mediaKind: 'image',
        mimeType: 'image/jpeg',
        bytes: new Uint8Array([0xff, 0xd8, 0xff]),
      });

      expect(res).not.toBeNull();
      expect(res?.signals.imageSafety).toBeLessThan(0.05);
      expect(res?.csamDetected).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('AuthManager.createPasskeyChallenge generates cryptographically random unique base64url challenges', () => {
    const c1 = AuthManager.createPasskeyChallenge('user-123');
    const c2 = AuthManager.createPasskeyChallenge('user-123');
    expect(c1.challenge).not.toContain('chk_');
    expect(c1.challenge).not.toContain('user-123');
    expect(c1.challenge.length).toBeGreaterThanOrEqual(32);
    expect(c1.challenge).not.toBe(c2.challenge);
  });

  it('buildFeedQuery parenthesizes visibility OR clause so mode & cursor filters cannot be bypassed', () => {
    const { statement } = buildFeedQuery({
      viewerId: '11111111-1111-4111-8111-111111111111',
      mode: 'following',
      limit: 20,
    });
    expect(statement.text).toContain("(visibility = 'public' OR author_id = $1 OR created_by_user_id = $2) AND");
  });

  it('ssrf-guard blocks hex-normalized IPv4-mapped IPv6 loopback, cloud metadata, and NAT64 addresses', () => {
    expect(isPrivateIpv6('::ffff:7f00:1')).toBe(true);
    expect(isPrivateIpv6('::ffff:a9fe:a9fe')).toBe(true);
    expect(isPrivateIpv6('::ffff:a00:1')).toBe(true);
    expect(isPrivateIpv6('64:ff9b::127.0.0.1')).toBe(true);
    expect(isSafePublicUrl('http://[::ffff:127.0.0.1]/admin')).toBe(false);
    expect(isSafePublicUrl('http://[::ffff:169.254.169.254]/latest/meta-data/')).toBe(false);
    expect(isSafePublicUrl('https://tukubi.com/feed')).toBe(true);
  });

  it('CaribAIEngine.classifyContentRisk parses markdown-fenced JSON without failing open', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: '```json\n{"score": 0.92, "flagReason": "scam_phishing"}\n```',
            },
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', mockFetch);

    try {
      const ai = new CaribAIEngine({ apiKey: 'test-openrouter-key' });
      const result = await ai.classifyContentRisk('Send your bank PIN now');
      expect(result.degraded).toBeUndefined();
      expect(result.score).toBeCloseTo(0.92, 2);
      expect(result.flagReason).toBe('scam_phishing');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('AskCaribbeanPlanner detects Papiamento locale marker cleanly at string start', () => {
    const planner = new AskCaribbeanPlanner();
    const plan = planner.plan('na papiamento eventos');
    expect(plan.locale).toBe('pap');
  });

  it('PayPalAdapter rejects path-traversal subscription IDs before issuing API calls', async () => {
    const adapter = new PayPalAdapter({ clientId: 'cid', clientSecret: 'csec' });
    await expect(adapter.getSubscription('../../v1/identity/oauth2/userinfo')).rejects.toThrow(
      /Invalid PayPal subscription identifier/i
    );
    const cancelRes = await adapter.cancelSubscription('../evil');
    expect(cancelRes.success).toBe(false);
  });

  it('Migration 00127 hardens place_order_with_escrow, is_staff_or_ad_moderator, events trigger, and video indexes', () => {
    const sqlPath = path.resolve(
      __dirname,
      '../../supabase/migrations/00127_qa_security_and_integrity_hardening.sql'
    );
    const sql = fs.readFileSync(sqlPath, 'utf-8');
    expect(sql).toContain('place_order_with_escrow');
    expect(sql).toContain("status = 'active'");
    expect(sql).toContain('trg_guard_event_verification_columns');
    expect(sql).toContain('idx_video_saves_video_id');
  });
});
