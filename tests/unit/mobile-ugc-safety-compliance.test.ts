import { describe, it, expect, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { REPORT_REASONS } from '../../packages/trust-safety/src/index';
import {
  MOBILE_REPORT_REASONS,
  UGC_TERMS_VERSION,
  submitMobileReport,
  blockMobileUser,
  unblockMobileUser,
  fetchBlockedAndMutedIds,
  ensureUgcTermsAccepted,
  acceptMobileUgcTerms,
  screenMobilePublishText,
} from '../../apps/mobile/src/lib/safety';

function createMockSupabase(overrides?: {
  rpcResult?: { data: unknown; error: { message: string } | null };
  followsDeleteError?: { message: string } | null;
  friendshipsDeleteError?: { message: string } | null;
  blocksUpsertError?: { message: string } | null;
  blocksDeleteError?: { message: string } | null;
  blocksSelectResult?: { data: Array<{ blocker_id: string; blocked_id: string }> | null; error: { message: string } | null };
  mutesSelectResult?: { data: Array<{ muted_profile_id: string }> | null; error: { message: string } | null };
  profileSelectResult?: {
    data: { ugc_terms_accepted_at: string | null; ugc_terms_version: string | null } | null;
    error: { message: string } | null;
  };
  profileUpdateError?: { message: string } | null;
}) {
  const calls: Array<{ op: string; table?: string; fn?: string; payload?: unknown }> = [];

  const rpc = vi.fn(async (fn: string, payload?: Record<string, unknown>) => {
    calls.push({ op: 'rpc', fn, payload });
    return (
      overrides?.rpcResult ?? {
        data: {
          report_id: 'rep-1',
          case_id: 'case-1',
          priority: 'high',
          auto_hidden: false,
          duplicate: false,
        },
        error: null,
      }
    );
  });

  const from = vi.fn((table: string) => {
    if (table === 'follows') {
      return {
        delete: () => ({
          or: vi.fn(async (filter: string) => {
            calls.push({ op: 'delete', table, payload: filter });
            return { error: overrides?.followsDeleteError ?? null };
          }),
        }),
      };
    }

    if (table === 'friendships') {
      return {
        delete: () => ({
          or: vi.fn(async (filter: string) => {
            calls.push({ op: 'delete', table, payload: filter });
            return { error: overrides?.friendshipsDeleteError ?? null };
          }),
        }),
      };
    }

    if (table === 'blocks') {
      return {
        upsert: vi.fn(async (row: unknown) => {
          calls.push({ op: 'upsert', table, payload: row });
          return { error: overrides?.blocksUpsertError ?? null };
        }),
        delete: () => ({
          eq: vi.fn((col1: string, val1: string) => ({
            eq: vi.fn(async (col2: string, val2: string) => {
              calls.push({ op: 'delete', table, payload: { [col1]: val1, [col2]: val2 } });
              return { error: overrides?.blocksDeleteError ?? null };
            }),
          })),
        }),
        select: vi.fn((cols: string) => ({
          or: vi.fn(async (filter: string) => {
            calls.push({ op: 'select', table, payload: { cols, filter } });
            return (
              overrides?.blocksSelectResult ?? {
                data: [],
                error: null,
              }
            );
          }),
        })),
      };
    }

    if (table === 'mutes') {
      return {
        select: vi.fn((cols: string) => ({
          eq: vi.fn(async (col: string, val: string) => {
            calls.push({ op: 'select', table, payload: { cols, [col]: val } });
            return (
              overrides?.mutesSelectResult ?? {
                data: [],
                error: null,
              }
            );
          }),
        })),
      };
    }

    if (table === 'profiles') {
      return {
        select: vi.fn((cols: string) => ({
          eq: vi.fn((col: string, val: string) => ({
            maybeSingle: vi.fn(async () => {
              calls.push({ op: 'select', table, payload: { cols, [col]: val } });
              return (
                overrides?.profileSelectResult ?? {
                  data: { ugc_terms_accepted_at: null, ugc_terms_version: null },
                  error: null,
                }
              );
            }),
          })),
        })),
        update: vi.fn((payload: unknown) => ({
          eq: vi.fn(async (col: string, val: string) => {
            calls.push({ op: 'update', table, payload: { ...(payload as object), [col]: val } });
            return { error: overrides?.profileUpdateError ?? null };
          }),
        })),
      };
    }

    throw new Error(`Unexpected table access: ${table}`);
  });

  return { client: { rpc, from }, calls, rpc, from };
}

describe('Mobile App Store UGC Safety Compliance (Apple 1.2 & Google Play)', () => {
  const mobileRoot = path.resolve(process.cwd(), 'apps/mobile/src');

  describe('1. Report Reason Parity with @caribbean/trust-safety', () => {
    it('keeps MOBILE_REPORT_REASONS in exact 1:1 parity with REPORT_REASONS', () => {
      expect([...MOBILE_REPORT_REASONS]).toEqual([...REPORT_REASONS]);
    });
  });

  describe('2. Mobile Safety Helpers (apps/mobile/src/lib/safety.ts)', () => {
    it('submits content reports via atomic submit_content_report RPC', async () => {
      const mock = createMockSupabase();
      const result = await submitMobileReport(mock.client, {
        targetType: 'post',
        targetId: 'post-uuid-123',
        reason: 'harassment',
        details: '  Abusive reply  ',
      });

      expect(result.success).toBe(true);
      expect(result.reportId).toBe('rep-1');
      expect(result.caseId).toBe('case-1');
      expect(mock.rpc).toHaveBeenCalledWith('submit_content_report', {
        p_target_type: 'post',
        p_target_id: 'post-uuid-123',
        p_reason: 'harassment',
        p_details: 'Abusive reply',
      });
    });

    it('returns an explicit error when submit_content_report RPC fails or input is invalid', async () => {
      const emptyTarget = await submitMobileReport(createMockSupabase().client, {
        targetType: 'post',
        targetId: '   ',
        reason: 'spam',
      });
      expect(emptyTarget.success).toBe(false);
      expect(emptyTarget.error).toBeTruthy();

      const failing = createMockSupabase({
        rpcResult: { data: null, error: { message: 'Authentication required' } },
      });
      const rpcErrorResult = await submitMobileReport(failing.client, {
        targetType: 'video',
        targetId: 'vid-1',
        reason: 'child_safety',
      });
      expect(rpcErrorResult.success).toBe(false);
      expect(rpcErrorResult.error).toContain('Authentication required');
    });

    it('blockMobileUser deletes bilateral follows & friendships and upserts public.blocks', async () => {
      const mock = createMockSupabase();
      const result = await blockMobileUser(mock.client, 'user-a', 'user-b');

      expect(result.success).toBe(true);
      expect(result.error).toBeNull();
      expect(mock.calls.map((c) => `${c.op}:${c.table}`)).toEqual([
        'delete:follows',
        'delete:friendships',
        'upsert:blocks',
      ]);
      expect(mock.calls[0].payload).toContain('follower_id.eq.user-a,following_id.eq.user-b');
      expect(mock.calls[0].payload).toContain('follower_id.eq.user-b,following_id.eq.user-a');
      expect(mock.calls[1].payload).toContain('requester_id.eq.user-a,addressee_id.eq.user-b');
      expect(mock.calls[1].payload).toContain('requester_id.eq.user-b,addressee_id.eq.user-a');
      expect(mock.calls[2].payload).toEqual({ blocker_id: 'user-a', blocked_id: 'user-b' });
    });

    it('blockMobileUser rejects self-blocking and surfaces Supabase errors', async () => {
      const selfRes = await blockMobileUser(createMockSupabase().client, 'user-a', 'user-a');
      expect(selfRes.success).toBe(false);

      const errMock = createMockSupabase({
        blocksUpsertError: { message: 'RLS violation on blocks' },
      });
      const failRes = await blockMobileUser(errMock.client, 'user-a', 'user-b');
      expect(failRes.success).toBe(false);
      expect(failRes.error).toContain('RLS violation on blocks');
    });

    it('unblockMobileUser deletes matching (blocker_id, blocked_id) row and checks errors', async () => {
      const mock = createMockSupabase();
      const res = await unblockMobileUser(mock.client, 'user-a', 'user-b');
      expect(res.success).toBe(true);
      expect(mock.calls[0]).toEqual({
        op: 'delete',
        table: 'blocks',
        payload: { blocker_id: 'user-a', blocked_id: 'user-b' },
      });

      const failMock = createMockSupabase({
        blocksDeleteError: { message: 'Delete failed' },
      });
      const failRes = await unblockMobileUser(failMock.client, 'user-a', 'user-b');
      expect(failRes.success).toBe(false);
      expect(failRes.error).toContain('Delete failed');
    });

    it('fetchBlockedAndMutedIds collects bidirectional block counterparties and mutes.muted_profile_id', async () => {
      const mock = createMockSupabase({
        blocksSelectResult: {
          data: [
            { blocker_id: 'me', blocked_id: 'bad-actor-1' },
            { blocker_id: 'bad-actor-2', blocked_id: 'me' },
          ],
          error: null,
        },
        mutesSelectResult: {
          data: [{ muted_profile_id: 'noisy-user-1' }, { muted_profile_id: 'noisy-user-1' }],
          error: null,
        },
      });

      const result = await fetchBlockedAndMutedIds(mock.client, 'me');
      expect(result.error).toBeNull();
      expect(result.blockedIds).toEqual(['bad-actor-1', 'bad-actor-2']);
      expect(result.mutedIds).toEqual(['noisy-user-1']);
      expect(mock.calls[0].payload).toEqual({
        cols: 'blocker_id, blocked_id',
        filter: 'blocker_id.eq.me,blocked_id.eq.me',
      });
      expect(mock.calls[1].payload).toEqual({
        cols: 'muted_profile_id',
        profile_id: 'me',
      });
    });

    it('ensureUgcTermsAccepted and acceptMobileUgcTerms read and update profiles.ugc_terms_accepted_at', async () => {
      const pendingMock = createMockSupabase({
        profileSelectResult: {
          data: { ugc_terms_accepted_at: null, ugc_terms_version: null },
          error: null,
        },
      });
      const pending = await ensureUgcTermsAccepted(pendingMock.client, 'user-1');
      expect(pending.accepted).toBe(false);
      expect(pending.error).toBeNull();

      const acceptedMock = createMockSupabase({
        profileSelectResult: {
          data: { ugc_terms_accepted_at: '2026-11-28T10:00:00Z', ugc_terms_version: UGC_TERMS_VERSION },
          error: null,
        },
      });
      const accepted = await ensureUgcTermsAccepted(acceptedMock.client, 'user-1');
      expect(accepted.accepted).toBe(true);
      expect(accepted.version).toBe(UGC_TERMS_VERSION);

      const updateRes = await acceptMobileUgcTerms(acceptedMock.client, 'user-1');
      expect(updateRes.success).toBe(true);
      expect(updateRes.version).toBe(UGC_TERMS_VERSION);
      expect(acceptedMock.calls.some((c) => c.op === 'update' && c.table === 'profiles')).toBe(true);
    });
  });

  describe('3. Mobile Safety UI Components & WCAG 2.2 AA Compliance', () => {
    it('verifies UgcTermsModal.tsx uses TOKENS, Ionicons, and >= 44px touch targets', () => {
      const filePath = path.join(mobileRoot, 'components/UgcTermsModal.tsx');
      expect(fs.existsSync(filePath)).toBe(true);
      const content = fs.readFileSync(filePath, 'utf-8');

      expect(content).toContain("from '../theme/tokens'");
      expect(content).toContain("from './Icon'");
      expect(content).toContain('minHeight: 44');
      expect(content).toContain('accessibilityRole="button"');
      expect(content).toContain('accessibilityLabel=');
      expect(content).toContain('zero-tolerance');
    });

    it('verifies SafetyActionSheet.tsx uses TOKENS, Ionicons, >= 44px touch targets, and mobile safety helpers', () => {
      const filePath = path.join(mobileRoot, 'components/SafetyActionSheet.tsx');
      expect(fs.existsSync(filePath)).toBe(true);
      const content = fs.readFileSync(filePath, 'utf-8');

      expect(content).toContain("from '../theme/tokens'");
      expect(content).toContain("from './Icon'");
      expect(content).toContain("from '../lib/safety'");
      expect(content).toContain('submitMobileReport');
      expect(content).toContain('blockMobileUser');
      expect(content).toContain('minHeight: 44');
      expect(content).toContain('accessibilityRole="button"');
      expect(content).toContain('Report Content');
      expect(content).toContain('Block User');
    });
  });

  describe('4. Screen Integration Across Feeds, Reels, Profile, Messages, and Create', () => {
    it('wires SafetyActionSheet, block/mute filtering, and is_hidden suppression into HomeScreen.tsx', () => {
      const content = fs.readFileSync(path.join(mobileRoot, 'screens/HomeScreen.tsx'), 'utf-8');
      expect(content).toContain('SafetyActionSheet');
      expect(content).toContain('fetchBlockedAndMutedIds');
      expect(content).toContain(".eq('is_hidden', false)");
      expect(content).toContain(".eq('moderation_status', 'approved')");
      expect(content).toContain('minHeight: 44');
    });

    it('wires SafetyActionSheet, block/mute filtering, and is_hidden suppression into FeedsScreen.tsx', () => {
      const content = fs.readFileSync(path.join(mobileRoot, 'screens/FeedsScreen.tsx'), 'utf-8');
      expect(content).toContain('SafetyActionSheet');
      expect(content).toContain('fetchBlockedAndMutedIds');
      expect(content).toContain(".eq('is_hidden', false)");
      expect(content).toContain('minHeight: 44');
    });

    it('wires SafetyActionSheet, block/mute filtering, and moderation_status/is_hidden suppression into ReelsScreen.tsx', () => {
      const content = fs.readFileSync(path.join(mobileRoot, 'screens/ReelsScreen.tsx'), 'utf-8');
      expect(content).toContain('SafetyActionSheet');
      expect(content).toContain('fetchBlockedAndMutedIds');
      expect(content).toContain(".eq('moderation_status', 'approved')");
      expect(content).toContain(".eq('is_hidden', false)");
      expect(content).toContain('minHeight: 44');
    });

    it('wires SafetyActionSheet, block check, and is_hidden/moderation_status suppression into ProfileScreen.tsx', () => {
      const content = fs.readFileSync(path.join(mobileRoot, 'screens/ProfileScreen.tsx'), 'utf-8');
      expect(content).toContain('SafetyActionSheet');
      expect(content).toContain('fetchBlockedAndMutedIds');
      expect(content).toContain(".eq('is_hidden', false)");
      expect(content).toContain(".eq('moderation_status', 'approved')");
      expect(content).toContain('minHeight: 44');
    });

    it('wires SafetyActionSheet and block filtering into MessagesScreen.tsx', () => {
      const content = fs.readFileSync(path.join(mobileRoot, 'screens/MessagesScreen.tsx'), 'utf-8');
      expect(content).toContain('SafetyActionSheet');
      expect(content).toContain('fetchBlockedAndMutedIds');
      expect(content).toContain('minHeight: 44');
    });

    it('gates CreateScreen.tsx publishing on UgcTermsModal and ensureUgcTermsAccepted', () => {
      const content = fs.readFileSync(path.join(mobileRoot, 'screens/CreateScreen.tsx'), 'utf-8');
      expect(content).toContain('UgcTermsModal');
      expect(content).toContain('ensureUgcTermsAccepted');
      expect(content).toContain('acceptMobileUgcTerms');
    });

    it('enforces fail-closed safetyFilters.error checks, ref-synced Reels comment filtering, and Messages direct/group attribution', () => {
      const safetyScreens = [
        'screens/HomeScreen.tsx',
        'screens/FeedsScreen.tsx',
        'screens/ReelsScreen.tsx',
        'screens/ProfileScreen.tsx',
        'screens/MessagesScreen.tsx',
      ];
      for (const relPath of safetyScreens) {
        const content = fs.readFileSync(path.join(mobileRoot, relPath), 'utf-8');
        expect(content, `${relPath} must check safetyFilters.error`).toContain('safetyFilters.error');
      }

      const reelsContent = fs.readFileSync(path.join(mobileRoot, 'screens/ReelsScreen.tsx'), 'utf-8');
      expect(reelsContent).toContain('excludedAuthorIdsRef');
      expect(reelsContent).toContain('excludedAuthorIdsRef.current.has');

      const messagesContent = fs.readFileSync(path.join(mobileRoot, 'screens/MessagesScreen.tsx'), 'utf-8');
      expect(messagesContent).toContain("m.conversations?.kind === 'direct'");
      expect(messagesContent).toContain("conv.kind === 'direct'");
      expect(messagesContent).toContain('if (convRes.error || !convRes.data)');
      expect(messagesContent).toContain('if (peerError)');
      expect(messagesContent).toContain('No Reportable Content Yet');
    });

    it('wires ExploreScreen suppression + SafetyActionSheet, SafetyActionSheet iOS Alert defer, HomeScreen stories/products filtering, and mobile text screening + UGC terms parity across Create/Home/Feeds/Reels/Messages', async () => {
      const exploreContent = fs.readFileSync(path.join(mobileRoot, 'screens/ExploreScreen.tsx'), 'utf-8');
      expect(exploreContent).toContain(".eq('is_hidden', false)");
      expect(exploreContent).toContain('fetchBlockedAndMutedIds');
      expect(exploreContent).toContain('safetyFilters.error');
      expect(exploreContent).toContain('SafetyActionSheet');

      const sheetContent = fs.readFileSync(path.join(mobileRoot, 'components/SafetyActionSheet.tsx'), 'utf-8');
      expect(sheetContent).toContain('setTimeout(');

      const homeContent = fs.readFileSync(path.join(mobileRoot, 'screens/HomeScreen.tsx'), 'utf-8');
      expect(homeContent).toContain('s.author_id');
      expect(homeContent).toContain('prod.seller_id');

      for (const relPath of [
        'screens/CreateScreen.tsx',
        'screens/HomeScreen.tsx',
        'screens/FeedsScreen.tsx',
        'screens/ReelsScreen.tsx',
        'screens/MessagesScreen.tsx',
      ]) {
        const src = fs.readFileSync(path.join(mobileRoot, relPath), 'utf-8');
        expect(src, `${relPath} must check ensureUgcTermsAccepted`).toContain('ensureUgcTermsAccepted');
        expect(src, `${relPath} must render UgcTermsModal`).toContain('UgcTermsModal');
        expect(src, `${relPath} must call screenMobilePublishText`).toContain('screenMobilePublishText');
      }

      // screenMobilePublishText fails closed when unauthenticated or endpoint rejects
      const origFetch = globalThis.fetch;
      try {
        const unauthScreen = await screenMobilePublishText({
          surface: 'post',
          text: 'Hello island',
          apiBaseUrl: 'https://api.tukubi.test',
        });
        expect(unauthScreen.ok).toBe(false);
        expect(unauthScreen.decision).toBe('restrict');

        // Mock active session for fetch checks
        const { supabase: mobSb } = await import('../../apps/mobile/src/lib/supabase');
        vi.spyOn(mobSb.auth, 'getSession').mockResolvedValue({
          data: { session: { access_token: 'mob-jwt' } as any },
          error: null,
        });

        globalThis.fetch = vi.fn(async () =>
          Response.json({ status: 'allow', decision: 'allow' }, { status: 200 })
        ) as any;
        const allowRes = await screenMobilePublishText({
          surface: 'comment',
          text: 'Nice vibe!',
          apiBaseUrl: 'https://api.tukubi.test',
        });
        expect(allowRes.ok).toBe(true);
        expect(allowRes.decision).toBe('allow');

        globalThis.fetch = vi.fn(async () =>
          Response.json({ status: 'review', decision: 'review', message: 'Held' }, { status: 200 })
        ) as any;
        const reviewRes = await screenMobilePublishText({
          surface: 'post',
          text: 'Suspicious link',
          apiBaseUrl: 'https://api.tukubi.test',
        });
        expect(reviewRes.ok).toBe(true);
        expect(reviewRes.decision).toBe('review');

        globalThis.fetch = vi.fn(async () =>
          Response.json({ status: 'rejected', decision: 'restrict', csamDetected: true, error: 'Blocked' }, { status: 422 })
        ) as any;
        const blockRes = await screenMobilePublishText({
          surface: 'message',
          text: 'bad text',
          apiBaseUrl: 'https://api.tukubi.test',
        });
        expect(blockRes.ok).toBe(false);
        expect(blockRes.decision).toBe('restrict');
        expect(blockRes.csamDetected).toBe(true);

        globalThis.fetch = vi.fn(async () => {
          throw new Error('offline');
        }) as any;
        const errRes = await screenMobilePublishText({
          surface: 'post',
          text: 'Hello',
          apiBaseUrl: 'https://api.tukubi.test',
        });
        expect(errRes.ok).toBe(false);
        expect(errRes.decision).toBe('restrict');
      } finally {
        globalThis.fetch = origFetch;
        vi.restoreAllMocks();
      }
    });
  });
});
