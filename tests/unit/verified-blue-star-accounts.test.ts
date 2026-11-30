import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}));

describe('Sub-Project 4 Task 1 — Migration 00126, Blue Star Domain Service, Subscription Sync, Null-Default Fixes & Anti-Impersonation', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
    vi.resetModules();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  describe('1. Migration 00126 Schema, Triggers, RLS & Database Table Union', () => {
    it('defines profiles & businesses verification metadata, protection triggers, and verification_requests RLS in 00126', () => {
      const migrationPath = path.resolve(
        process.cwd(),
        'supabase/migrations/00126_verified_blue_star_accounts.sql'
      );
      expect(fs.existsSync(migrationPath)).toBe(true);

      const sql = fs.readFileSync(migrationPath, 'utf8');

      // Profiles extensions & backfill
      expect(sql).toContain('ALTER TABLE public.profiles');
      expect(sql).toContain('verification_source');
      expect(sql).toContain("CHECK (verification_source IN ('none', 'subscription', 'application', 'admin', 'official'))");
      expect(sql).toContain('verified_at');
      expect(sql).toContain('verified_by');
      expect(sql).toContain('verification_category');
      expect(sql).toContain("CASE WHEN is_official = true THEN 'official' ELSE 'admin' END");

      // Businesses extensions & backfill
      expect(sql).toContain('ALTER TABLE public.businesses');
      expect(sql).toContain("CHECK (verification_source IN ('none', 'subscription', 'application', 'admin'))");

      // BEFORE INSERT OR UPDATE triggers protecting privileged columns
      expect(sql).toContain('protect_profile_verification_columns');
      expect(sql).toContain('BEFORE INSERT OR UPDATE ON public.profiles');
      expect(sql).toContain('protect_business_verification_columns');
      expect(sql).toContain('BEFORE INSERT OR UPDATE ON public.businesses');
      expect(sql).toContain("current_user IN ('postgres', 'supabase_admin', 'service_role')");
      expect(sql).toContain("role IN ('admin', 'super_admin', 'superadmin', 'management')");
      expect(sql).toContain('NEW.is_official IS TRUE');

      // verification_requests table, partial unique index & RLS
      expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.verification_requests');
      expect(sql).toContain("CHECK (target_type IN ('profile', 'business'))");
      expect(sql).toContain("CHECK (status IN ('pending', 'approved', 'rejected', 'revoked', 'resubmission_required'))");
      expect(sql).toContain("CHECK (trigger_reason IN ('applicant_request', 'handle_change_rereview', 'display_name_rereview'))");
      expect(sql).toContain('idx_verification_requests_open_pending');
      expect(sql).toContain("WHERE status = 'pending'");
      expect(sql).toContain('ALTER TABLE public.verification_requests ENABLE ROW LEVEL SECURITY');
      expect(sql).toContain("trigger_reason = 'applicant_request'");
      expect(sql).toContain('reviewed_by IS NULL');
      expect(sql).toContain('reviewed_at IS NULL');
      expect(sql).not.toMatch(/CREATE\s+POLICY[\s\S]*ON\s+public\.verification_requests\s+FOR\s+(UPDATE|DELETE)/i);
    });

    it('registers verification_requests in @caribbean/database Table union', () => {
      const dbIndex = fs.readFileSync(
        path.resolve(process.cwd(), 'packages/database/src/index.ts'),
        'utf8'
      );
      expect(dbIndex).toContain("'verification_requests'");
    });
  });

  describe('2. Null-Default Verification Bug Fixes (?? false instead of ?? true)', () => {
    it('eliminates all is_verified ?? true fallbacks across feed-stream, social/actions, and hydrate-posts', () => {
      const files = [
        'apps/web/src/components/feed-stream.tsx',
        'apps/web/src/lib/social/actions.ts',
        'apps/web/src/lib/feed/hydrate-posts.ts',
      ];
      for (const rel of files) {
        const src = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
        expect(src).not.toMatch(/is_verified\s*\?\?\s*true/);
      }
    });

    it('hydrates null/undefined profile and business is_verified as false while preserving official true', async () => {
      const { hydratePostsEngagement } = await import('../../apps/web/src/lib/feed/hydrate-posts');

      const rawPosts = [
        {
          id: 'post-null-biz',
          author_id: 'user-1',
          content: 'Business post with null is_verified',
          created_at: new Date().toISOString(),
          publisher_type: 'page',
          page_id: 'biz-1',
          profiles: { id: 'user-1', display_name: 'Owner', username: 'owner', is_verified: null, is_official: false },
          businesses: { id: 'biz-1', name: 'Unverified Biz', slug: 'unverified-biz', is_verified: null },
        },
        {
          id: 'post-with-quoted-biz',
          author_id: 'user-2',
          content: 'Sharing a page post',
          created_at: new Date().toISOString(),
          shared_post_id: 'quoted-biz-post',
          profiles: { id: 'user-2', display_name: 'Member', username: 'member2', is_verified: undefined, is_official: false },
        },
        {
          id: 'post-official',
          author_id: 'tukubi-id',
          content: 'Official platform update',
          created_at: new Date().toISOString(),
          publisher_type: 'official',
          is_official: true,
          profiles: { id: 'tukubi-id', display_name: 'TUKUBI', username: 'tukubi', is_verified: true, is_official: true },
        },
      ];

      const mockSupabase = {
        from: (table: string) => {
          if (table === 'posts') {
            return {
              select: () => ({
                eq: () => ({
                  in: async () => ({
                    data: [
                      {
                        id: 'quoted-biz-post',
                        author_id: 'user-1',
                        content: 'Quoted business',
                        created_at: new Date().toISOString(),
                        publisher_type: 'page',
                        page_id: 'biz-1',
                        profiles: { id: 'user-1', display_name: 'Owner', username: 'owner', is_verified: false, is_official: false },
                        businesses: { id: 'biz-1', name: 'Unverified Biz', slug: 'unverified-biz', is_verified: undefined },
                      },
                    ],
                    error: null,
                  }),
                }),
              }),
            };
          }
          return {
            select: () => ({
              eq: () => ({
                in: async () => ({ data: [], error: null }),
              }),
              in: async () => ({ data: [], error: null }),
            }),
          };
        },
      };

      const hydrated = await hydratePostsEngagement(rawPosts, mockSupabase as any);
      const bizPost = hydrated.find((p) => p.id === 'post-null-biz');
      const memberPost = hydrated.find((p) => p.id === 'post-with-quoted-biz');
      const officialPost = hydrated.find((p) => p.id === 'post-official');

      expect(bizPost?.verified).toBe(false);
      expect(memberPost?.verified).toBe(false);
      expect(memberPost?.sharedPost?.verified).toBe(false);
      expect(officialPost?.verified).toBe(true);
      expect(officialPost?.isOfficial).toBe(true);
    });
  });

  describe('3. Blue Star Domain Service (blue-star-service.ts)', () => {
    it('exports canonical QUALIFYING_BLUE_STAR_TIERS and isQualifyingBlueStarTier()', async () => {
      const { QUALIFYING_BLUE_STAR_TIERS, isQualifyingBlueStarTier } = await import(
        '../../apps/web/src/lib/verification/blue-star-service'
      );

      expect(Array.from(QUALIFYING_BLUE_STAR_TIERS).sort()).toEqual([
        'business_plus',
        'creator_plus',
        'creator_pro',
        'enterprise',
        'seller_pro',
        'user_premium',
      ]);

      expect(isQualifyingBlueStarTier('user_premium')).toBe(true);
      expect(isQualifyingBlueStarTier('creator_plus')).toBe(true);
      expect(isQualifyingBlueStarTier('creator_pro')).toBe(true);
      expect(isQualifyingBlueStarTier('seller_pro')).toBe(true);
      expect(isQualifyingBlueStarTier('business_plus')).toBe(true);
      expect(isQualifyingBlueStarTier('enterprise')).toBe(true);
      expect(isQualifyingBlueStarTier('free_starter')).toBe(false);
      expect(isQualifyingBlueStarTier('business_free')).toBe(false);
      expect(isQualifyingBlueStarTier(null)).toBe(false);
    });

    it('grants subscription Blue Star on active qualifying tier, syncs creator_accounts & businesses, and skips suspended profiles', async () => {
      const { syncSubscriberBlueStar } = await import(
        '../../apps/web/src/lib/verification/blue-star-service'
      );

      const updates: Array<{ table: string; payload: any; filter: string }> = [];
      let profileRow: any = {
        id: 'u-1',
        status: 'active',
        is_verified: false,
        is_official: false,
        verification_source: 'none',
      };
      let businessRow: any = {
        id: 'biz-1',
        owner_id: 'u-1',
        is_verified: false,
        verification_source: 'none',
      };

      const makeMock = () => ({
        from: (table: string) => {
          if (table === 'profiles') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: profileRow, error: null }),
                }),
              }),
              update: (payload: any) => ({
                eq: async (_col: string, val: string) => {
                  updates.push({ table, payload, filter: val });
                  profileRow = { ...profileRow, ...payload };
                  return { error: null };
                },
              }),
            };
          }
          if (table === 'businesses') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: businessRow, error: null }),
                }),
              }),
              update: (payload: any) => ({
                eq: async (_col: string, val: string) => {
                  updates.push({ table, payload, filter: val });
                  businessRow = { ...businessRow, ...payload };
                  return { error: null };
                },
              }),
            };
          }
          if (table === 'creator_accounts') {
            return {
              update: (payload: any) => ({
                eq: async (_col: string, val: string) => {
                  updates.push({ table, payload, filter: val });
                  return { error: null };
                },
              }),
            };
          }
          return {
            select: () => ({
              or: () => ({
                maybeSingle: async () => ({ data: null, error: null }),
              }),
              eq: () => ({
                eq: async () => ({ data: [], error: null }),
                maybeSingle: async () => ({ data: null, error: null }),
              }),
            }),
          };
        },
      });

      await syncSubscriberBlueStar(makeMock() as any, {
        userId: 'u-1',
        businessId: 'biz-1',
        tierId: 'seller_pro',
        status: 'active',
      });

      expect(profileRow.is_verified).toBe(true);
      expect(profileRow.verification_source).toBe('subscription');
      expect(businessRow.is_verified).toBe(true);
      expect(businessRow.verification_source).toBe('subscription');
      expect(updates.some((u) => u.table === 'creator_accounts' && u.payload.is_verified === true)).toBe(true);

      // Suspended profile must NOT be granted Blue Star
      updates.length = 0;
      profileRow = {
        id: 'u-susp',
        status: 'suspended',
        is_verified: false,
        is_official: false,
        verification_source: 'none',
      };
      await syncSubscriberBlueStar(makeMock() as any, {
        userId: 'u-susp',
        tierId: 'user_premium',
        status: 'active',
      });
      expect(profileRow.is_verified).toBe(false);
      expect(updates).toHaveLength(0);
    });

    it('preserves application/admin/official verification on both activation and cancellation, and only revokes subscription when no active sub remains', async () => {
      const { syncSubscriberBlueStar } = await import(
        '../../apps/web/src/lib/verification/blue-star-service'
      );

      let profileRow: any = {
        id: 'u-merit',
        status: 'active',
        is_verified: true,
        is_official: false,
        verification_source: 'application',
      };
      let activeCommSubs: any[] = [];
      const updates: Array<{ table: string; payload: any }> = [];

      const mockSupabase = {
        from: (table: string) => {
          if (table === 'profiles') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: profileRow, error: null }),
                }),
              }),
              update: (payload: any) => ({
                eq: async () => {
                  updates.push({ table, payload });
                  profileRow = { ...profileRow, ...payload };
                  return { error: null };
                },
              }),
            };
          }
          if (table === 'commercial_subscriptions') {
            return {
              select: () => ({
                eq: () => ({
                  eq: async () => ({ data: activeCommSubs, error: null }),
                }),
              }),
            };
          }
          if (table === 'creator_accounts') {
            return {
              update: (payload: any) => ({
                eq: async () => {
                  updates.push({ table, payload });
                  return { error: null };
                },
              }),
            };
          }
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: null, error: null }),
              }),
            }),
          };
        },
      };

      // 1. Must NOT downgrade 'application' to 'subscription'
      await syncSubscriberBlueStar(mockSupabase as any, {
        userId: 'u-merit',
        tierId: 'creator_pro',
        status: 'active',
      });
      expect(profileRow.verification_source).toBe('application');

      // 2. Must NOT revoke 'application' on subscription cancellation
      await syncSubscriberBlueStar(mockSupabase as any, {
        userId: 'u-merit',
        tierId: 'creator_pro',
        status: 'canceled',
      });
      expect(profileRow.is_verified).toBe(true);
      expect(profileRow.verification_source).toBe('application');

      // 3. Subscription source stays active if another qualifying sub remains
      profileRow = {
        id: 'u-sub',
        status: 'active',
        is_verified: true,
        is_official: false,
        verification_source: 'subscription',
      };
      activeCommSubs = [{ tier_id: 'creator_plus', status: 'active' }];
      await syncSubscriberBlueStar(mockSupabase as any, {
        userId: 'u-sub',
        tierId: 'user_premium',
        status: 'canceled',
      });
      expect(profileRow.is_verified).toBe(true);

      // 4. Subscription source revokes cleanly once NO qualifying active sub remains
      activeCommSubs = [];
      await syncSubscriberBlueStar(mockSupabase as any, {
        userId: 'u-sub',
        tierId: 'creator_plus',
        status: 'expired',
      });
      expect(profileRow.is_verified).toBe(false);
      expect(profileRow.verification_source).toBe('none');
      expect(updates.some((u) => u.table === 'creator_accounts' && u.payload.is_verified === false)).toBe(true);
    });

    it('fails safely on minimal Sub-Project 3 mockSupabase objects without throwing', async () => {
      const { syncSubscriberBlueStar } = await import(
        '../../apps/web/src/lib/verification/blue-star-service'
      );

      const minimalMock = {
        from: () => ({ insert: async () => ({ error: null }) }),
      };

      await expect(
        syncSubscriberBlueStar(minimalMock as any, {
          userId: 'u-1',
          tierId: 'creator_pro',
          status: 'active',
        })
      ).resolves.not.toThrow();

      await expect(
        syncSubscriberBlueStar(undefined as any, {
          userId: 'u-1',
          tierId: 'creator_pro',
          status: 'canceled',
        })
      ).resolves.not.toThrow();
    });
  });

  describe('4. Payment & Subscription Sync Wiring', () => {
    it('syncs Blue Star on activatePlatformSubscription, DELETE /api/payments/subscriptions, and business_free downgrade', async () => {
      const profileUpdates: any[] = [];
      const bizUpdates: any[] = [];

      let activeCommSubs: any[] = [];
      let activeBizSubs: any[] = [];
      let profileState = {
        id: 'user-sync-1',
        status: 'active',
        is_verified: false,
        is_official: false,
        verification_source: 'none',
      };
      let bizState = {
        id: 'biz-sync-1',
        owner_id: 'user-sync-1',
        is_verified: false,
        verification_source: 'none',
      };

      const mockSupabase = {
        from: (table: string) => {
          if (table === 'monetization_tier_configs') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: 'seller_pro',
                      account_category: 'merchant',
                      price_minor_monthly: 0,
                      currency: 'USD',
                    },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === 'businesses') {
            return {
              select: () => ({
                eq: (col: string, val: string) => {
                  if (col === 'slug' || col === 'id') {
                    return {
                      maybeSingle: async () => ({ data: bizState, error: null }),
                    };
                  }
                  return {
                    eq: () => ({
                      maybeSingle: async () => ({ data: bizState, error: null }),
                    }),
                    order: () => ({
                      limit: () => ({
                        maybeSingle: async () => ({ data: { id: val === 'user-sync-1' ? 'biz-sync-1' : val }, error: null }),
                      }),
                    }),
                  };
                },
              }),
              update: (payload: any) => ({
                eq: async () => {
                  bizUpdates.push(payload);
                  bizState = { ...bizState, ...payload };
                  return { error: null };
                },
              }),
            };
          }
          if (table === 'profiles') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: profileState, error: null }),
                }),
              }),
              update: (payload: any) => ({
                eq: async () => {
                  profileUpdates.push(payload);
                  profileState = { ...profileState, ...payload };
                  return { error: null };
                },
              }),
            };
          }
          if (table === 'creator_accounts') {
            return {
              update: () => ({
                eq: async () => ({ error: null }),
              }),
            };
          }
          if (table === 'commercial_subscriptions') {
            return {
              upsert: async () => ({ error: null }),
              select: () => ({
                eq: () => ({
                  eq: (col2: string, val2: string) => {
                    if (col2 === 'subscriber_id') {
                      return {
                        maybeSingle: async () => ({
                          data: {
                            id: 'comm-1',
                            subscriber_id: val2,
                            tier_id: 'seller_pro',
                            target_type: 'business',
                            target_id: 'biz-sync-1',
                            payment_provider: 'paypal',
                          },
                          error: null,
                        }),
                      };
                    }
                    return Promise.resolve({ data: activeCommSubs, error: null });
                  },
                  in: () => ({
                    in: async () => ({ data: [], error: null }),
                  }),
                }),
              }),
              update: () => ({
                eq: async () => ({ error: null }),
              }),
            };
          }
          if (table === 'business_subscriptions') {
            return {
              upsert: async () => ({ error: null }),
              select: () => ({
                eq: () => ({
                  eq: async () => ({ data: activeBizSubs, error: null }),
                }),
              }),
              update: () => ({
                eq: async () => ({ error: null }),
              }),
            };
          }
          return {
            insert: async () => ({ error: null }),
            select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
          };
        },
      };

      const { activatePlatformSubscription } = await import(
        '../../apps/web/src/lib/payments/subscription-sync'
      );
      const actRes = await activatePlatformSubscription(mockSupabase as any, {
        tierId: 'seller_pro',
        userId: 'user-sync-1',
        providerSubscriptionId: 'I-ACT-BLUE-1',
        skipLedger: true,
      });
      expect(actRes.activated).toBe(true);
      expect(profileState.is_verified).toBe(true);
      expect(profileState.verification_source).toBe('subscription');
      expect(bizState.is_verified).toBe(true);
      expect(bizState.verification_source).toBe('subscription');

      // Downgrade business to business_free -> revokes business subscription Blue Star cleanly
      activeBizSubs = [];
      activeCommSubs = [];
      vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
        getCurrentUser: async () => ({ id: 'user-sync-1', username: 'owner', displayName: 'Owner', email: 'o@t.com' }),
        createSupabaseServerClient: async () => mockSupabase,
        createServiceSupabaseClient: async () => mockSupabase,
      }));
      const { upgradeSellerPlanAction } = await import('../../apps/web/src/lib/business/actions');
      const downRes = await upgradeSellerPlanAction('biz-slug', 'business_free');
      expect(downRes.success).toBe(true);
      expect(bizState.is_verified).toBe(false);
      expect(bizState.verification_source).toBe('none');
      expect(bizUpdates.length).toBeGreaterThanOrEqual(2);
      expect(profileUpdates.length).toBeGreaterThanOrEqual(1);
    });

    it('executes PayPal webhook RE-ACTIVATED & CANCELLED and DELETE /api/payments/subscriptions Blue Star sync end-to-end', async () => {
      process.env.PAYPAL_CLIENT_ID = 'pp_id';
      process.env.PAYPAL_CLIENT_SECRET = 'pp_sec';
      process.env.PAYPAL_WEBHOOK_ID = 'WH_ID_BS';

      let profileState: any = {
        id: 'u-hook-1',
        status: 'active',
        is_verified: true,
        is_official: false,
        verification_source: 'subscription',
      };
      let activeCommSubs: any[] = [];

      const mockSupabase = {
        from: (table: string) => {
          if (table === 'payment_webhooks') {
            return {
              insert: async () => ({ error: null }),
              update: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }),
            };
          }
          if (table === 'commercial_subscriptions') {
            return {
              select: () => ({
                eq: (col1: string, _val1: string) => {
                  if (col1 === 'subscriber_id') {
                    return {
                      eq: async () => ({ data: activeCommSubs, error: null }),
                    };
                  }
                  return {
                    eq: () => ({
                      maybeSingle: async () => ({
                        data: {
                          id: 'comm-del-1',
                          subscriber_id: 'u-hook-1',
                          tier_id: 'creator_plus',
                          target_type: 'creator',
                          target_id: 'u-hook-1',
                          payment_provider: 'paypal',
                        },
                        error: null,
                      }),
                    }),
                    maybeSingle: async () => ({
                      data: {
                        subscriber_id: 'u-hook-1',
                        tier_id: 'creator_plus',
                        target_type: 'creator',
                        target_id: 'u-hook-1',
                      },
                      error: null,
                    }),
                  };
                },
              }),
              update: () => ({
                eq: async () => ({ error: null }),
              }),
            };
          }
          if (table === 'subscriptions') {
            return {
              update: () => ({
                eq: async () => ({ error: null }),
              }),
            };
          }
          if (table === 'profiles') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: profileState, error: null }),
                }),
              }),
              update: (payload: any) => ({
                eq: async () => {
                  profileState = { ...profileState, ...payload };
                  return { error: null };
                },
              }),
            };
          }
          if (table === 'creator_accounts') {
            return {
              update: () => ({
                eq: async () => ({ error: null }),
              }),
            };
          }
          return {
            insert: async () => ({ error: null }),
            select: () => ({
              or: () => ({
                maybeSingle: async () => ({ data: null, error: null }),
              }),
              eq: () => ({
                maybeSingle: async () => ({ data: null, error: null }),
              }),
            }),
          };
        },
      };

      vi.doMock('next/server', () => ({
        NextRequest: Request,
        NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) },
      }));
      vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
        getCurrentUser: async () => ({
          id: 'u-hook-1',
          username: 'hook_user',
          displayName: 'Hook User',
          email: 'hook@tukubi.com',
        }),
        createServiceSupabaseClient: async () => mockSupabase,
      }));

      // 1. DELETE /api/payments/subscriptions revokes subscription Blue Star when no active sub remains
      const { DELETE } = await import('../../apps/web/src/app/api/payments/subscriptions/route');
      const delRes = await DELETE(
        new Request('http://localhost/api/payments/subscriptions', {
          method: 'DELETE',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ subscriptionId: 'comm-del-1' }),
        }) as never
      );
      expect(delRes.status).toBe(200);
      expect(profileState.is_verified).toBe(false);
      expect(profileState.verification_source).toBe('none');

      // 2. Webhook BILLING.SUBSCRIPTION.RE-ACTIVATED restores subscription Blue Star
      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: 'tok' }) } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ verification_status: 'SUCCESS' }),
        } as Response)
        .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: 'tok' }) } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ verification_status: 'SUCCESS' }),
        } as Response);

      const { POST } = await import('../../apps/web/src/app/api/payments/webhooks/[provider]/route');
      const makeWebhookReq = (id: string, eventType: string) =>
        new Request('http://localhost/api/payments/webhooks/paypal', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'paypal-auth-algo': 'SHA256withRSA',
            'paypal-cert-url': 'https://api.sandbox.paypal.com/cert.pem',
            'paypal-transmission-id': `trans_${id}`,
            'paypal-transmission-sig': 'valid_sig',
            'paypal-transmission-time': '2026-11-29T20:00:00Z',
          },
          body: JSON.stringify({
            id,
            event_type: eventType,
            resource: { id: 'I-SUB-REACT-1' },
          }),
        });

      const reactRes = await POST(makeWebhookReq('WH-REACT-1', 'BILLING.SUBSCRIPTION.RE-ACTIVATED') as never, {
        params: Promise.resolve({ provider: 'paypal' }),
      });
      expect(reactRes.status).toBe(200);
      expect(profileState.is_verified).toBe(true);
      expect(profileState.verification_source).toBe('subscription');

      // 3. Webhook BILLING.SUBSCRIPTION.CANCELLED revokes subscription Blue Star
      const cancelRes = await POST(makeWebhookReq('WH-CANC-1', 'BILLING.SUBSCRIPTION.CANCELLED') as never, {
        params: Promise.resolve({ provider: 'paypal' }),
      });
      expect(cancelRes.status).toBe(200);
      expect(profileState.is_verified).toBe(false);
      expect(profileState.verification_source).toBe('none');
    });
  });

  describe('5. Anti-Impersonation Handle & Display Name Change Protection', () => {
    it('revokes is_verified and opens handle_change_rereview on verified non-official username change via updateProfileBasicAction', async () => {
      let profileRow: any = {
        id: 'u-verified-1',
        username: 'carib_star',
        display_name: 'Carib Star',
        is_verified: true,
        is_official: false,
        verification_source: 'application',
        verification_category: 'creator',
      };
      const insertedRequests: any[] = [];
      const creatorUpdates: any[] = [];

      const mockClient = {
        from: (table: string) => {
          if (table === 'profiles') {
            return {
              select: () => ({
                ilike: () => ({
                  neq: () => ({
                    maybeSingle: async () => ({ data: null, error: null }),
                  }),
                }),
                eq: () => ({
                  maybeSingle: async () => ({ data: profileRow, error: null }),
                }),
              }),
              update: (payload: any) => ({
                eq: async () => {
                  profileRow = { ...profileRow, ...payload };
                  return { error: null };
                },
              }),
            };
          }
          if (table === 'creator_accounts') {
            return {
              update: (payload: any) => ({
                eq: async () => {
                  creatorUpdates.push(payload);
                  return { error: null };
                },
              }),
            };
          }
          if (table === 'verification_requests') {
            return {
              insert: async (payload: any) => {
                insertedRequests.push(payload);
                return { error: null };
              },
            };
          }
          return {
            select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
          };
        },
        auth: {
          updateUser: async () => ({ error: null }),
        },
      };

      vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
        getCurrentUser: async () => ({
          id: 'u-verified-1',
          email: 'star@tukubi.com',
          username: 'carib_star',
          displayName: 'Carib Star',
          isVerified: true,
          isOfficial: false,
        }),
        createSupabaseServerClient: async () => mockClient,
        createServiceSupabaseClient: async () => mockClient,
      }));

      const { updateProfileBasicAction } = await import('../../apps/web/src/lib/profile/profile-actions');
      const formData = new FormData();
      formData.set('displayName', 'Carib Star');
      formData.set('username', 'new_impersonator_handle');
      formData.set('bio', 'Updated bio');

      const res = await updateProfileBasicAction({ success: false }, formData);

      expect(res.success).toBe(true);
      expect(res.message).toMatch(/re-review|paused/i);
      expect(profileRow.is_verified).toBe(false);
      expect(profileRow.verification_source).toBe('none');
      expect(creatorUpdates.some((u) => u.is_verified === false)).toBe(true);
      expect(insertedRequests).toHaveLength(1);
      expect(insertedRequests[0]).toMatchObject({
        requester_id: 'u-verified-1',
        target_type: 'profile',
        target_id: 'u-verified-1',
        status: 'pending',
        trigger_reason: 'handle_change_rereview',
      });
    });

    it('revokes is_verified and opens display_name_rereview on verified non-official display name change via updateAccountAction, while preserving Official accounts & handling duplicate 23505', async () => {
      let profileRow: any = {
        id: 'u-verified-2',
        username: 'island_voice',
        display_name: 'Island Voice',
        is_verified: true,
        is_official: false,
        verification_source: 'subscription',
        verification_category: 'member',
      };
      const insertedRequests: any[] = [];
      let simulateDuplicate = false;

      const mockClient = {
        from: (table: string) => {
          if (table === 'profiles') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: profileRow, error: null }),
                }),
              }),
              update: (payload: any) => ({
                eq: async () => {
                  profileRow = { ...profileRow, ...payload };
                  return { error: null };
                },
              }),
            };
          }
          if (table === 'creator_accounts') {
            return {
              update: () => ({
                eq: async () => ({ error: null }),
              }),
            };
          }
          if (table === 'verification_requests') {
            return {
              insert: async (payload: any) => {
                if (simulateDuplicate) {
                  return { error: { code: '23505', message: 'duplicate pending request' } };
                }
                insertedRequests.push(payload);
                return { error: null };
              },
              update: () => ({
                eq: () => ({
                  eq: () => ({
                    eq: async () => ({ error: null }),
                  }),
                }),
              }),
            };
          }
          return {
            select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
          };
        },
        auth: {
          updateUser: async () => ({ error: null }),
        },
      };

      vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
        getCurrentUser: async () => ({
          id: 'u-verified-2',
          email: 'voice@tukubi.com',
          username: 'island_voice',
          displayName: 'Island Voice',
          isVerified: true,
          isOfficial: false,
        }),
        createSupabaseServerClient: async () => mockClient,
        createServiceSupabaseClient: async () => mockClient,
      }));

      const { updateAccountAction } = await import('../../apps/web/src/lib/settings/settings-actions');
      const formData = new FormData();
      formData.set('displayName', 'Someone Famous');

      const res = await updateAccountAction({ success: false }, formData);
      expect(res.success).toBe(true);
      expect(res.message).toMatch(/re-review|paused/i);
      expect(profileRow.is_verified).toBe(false);
      expect(insertedRequests[0]?.trigger_reason).toBe('display_name_rereview');

      // Official accounts MUST NOT be revoked
      const { handleIdentityChangeVerificationCheck } = await import(
        '../../apps/web/src/lib/verification/blue-star-service'
      );
      profileRow = {
        id: 'u-official',
        username: 'tukubi',
        display_name: 'TUKUBI',
        is_verified: true,
        is_official: true,
        verification_source: 'official',
      };
      const officialCheck = await handleIdentityChangeVerificationCheck(mockClient as any, {
        userId: 'u-official',
        previousDisplayName: 'TUKUBI',
        nextDisplayName: 'TUKUBI Caribbean',
      });
      expect(officialCheck.rereviewTriggered).toBe(false);
      expect(profileRow.is_verified).toBe(true);

      // Duplicate pending constraint (23505) handled gracefully without throwing
      profileRow = {
        id: 'u-verified-3',
        username: 'creator_x',
        display_name: 'Creator X',
        is_verified: true,
        is_official: false,
        verification_source: 'application',
      };
      simulateDuplicate = true;
      const dupCheck = await handleIdentityChangeVerificationCheck(mockClient as any, {
        userId: 'u-verified-3',
        previousUsername: 'creator_x',
        nextUsername: 'creator_y',
      });
      expect(dupCheck.rereviewTriggered).toBe(true);
      expect(profileRow.is_verified).toBe(false);
    });
  });

  describe('6. Reviewer Audit Fixes — SECURITY INVOKER Triggers, Target Ownership RLS, SALE Recovery & Standing Checks', () => {
    it('uses SECURITY INVOKER on all three protection trigger functions and SECURITY DEFINER only on is_verification_admin helper', () => {
      const sql = fs.readFileSync(
        path.resolve(process.cwd(), 'supabase/migrations/00126_verified_blue_star_accounts.sql'),
        'utf8'
      );

      expect(sql).toContain('CREATE OR REPLACE FUNCTION public.is_verification_admin');
      expect(sql).toContain('REVOKE ALL ON FUNCTION public.is_verification_admin(UUID, BOOLEAN) FROM PUBLIC');
      expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.is_verification_admin(UUID, BOOLEAN) TO authenticated, service_role');

      const extractFnBlock = (fnName: string) => {
        const start = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${fnName}`);
        expect(start).toBeGreaterThan(-1);
        const end = sql.indexOf('$$;', start);
        expect(end).toBeGreaterThan(start);
        return sql.slice(start, end);
      };

      const adminFn = extractFnBlock('is_verification_admin');
      expect(adminFn).toContain('SECURITY DEFINER');
      expect(adminFn).toContain("COALESCE(status, 'active') = 'active'");

      for (const triggerFn of [
        'protect_profile_verification_columns',
        'protect_business_verification_columns',
        'protect_creator_account_privileged_columns',
      ]) {
        const block = extractFnBlock(triggerFn);
        expect(block).toContain('SECURITY INVOKER');
        expect(block).not.toContain('SECURITY DEFINER');
        expect(block).toContain('public.is_verification_admin');
      }

      // verification_requests INSERT policy enforces target_type/target_id ownership
      expect(sql).toContain("target_type = 'profile' AND target_id = auth.uid()");
      expect(sql).toMatch(/target_type\s*=\s*'business'\s+AND\s+EXISTS/i);
      expect(sql).toContain('b.owner_id = auth.uid()');
      expect(sql).toContain('b.deleted_at IS NULL');
    });

    it('restores Blue Star on PAYMENT.SALE.COMPLETED after past_due recovery (both recurring and initial-window)', async () => {
      process.env.PAYPAL_CLIENT_ID = 'pp_id';
      process.env.PAYPAL_CLIENT_SECRET = 'pp_sec';
      process.env.PAYPAL_WEBHOOK_ID = 'WH_ID_RECOVERY';

      const buildRecoveryMock = (actCreatedAt: string, currentSubStatus: string) => {
        const state = {
          profile: {
            id: 'u-rec-1',
            status: 'active',
            deleted_at: null,
            is_verified: false,
            is_official: false,
            verification_source: 'none',
          },
          biz: {
            id: 'biz-rec-1',
            owner_id: 'u-rec-1',
            is_verified: false,
            verification_source: 'none',
            deleted_at: null,
          },
        };

        const mockSupabase = {
          from: (table: string) => {
            if (table === 'payment_webhooks') {
              return {
                insert: async () => ({ error: null }),
                update: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }),
              };
            }
            if (table === 'commercial_subscriptions') {
              return {
                select: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({
                      data: {
                        id: 'comm-rec-1',
                        subscriber_id: 'u-rec-1',
                        target_type: 'business',
                        target_id: 'biz-rec-1',
                        tier_id: 'seller_pro',
                        billing_interval: 'monthly',
                        price_minor: 0,
                        currency: 'USD',
                        status: currentSubStatus,
                        current_period_start: actCreatedAt,
                        current_period_end: new Date(Date.now() + 86400000).toISOString(),
                      },
                      error: null,
                    }),
                  }),
                }),
                update: () => ({
                  eq: async () => ({ error: null }),
                }),
              };
            }
            if (table === 'business_subscriptions') {
              return {
                upsert: async () => ({ error: null }),
                update: () => ({ eq: async () => ({ error: null }) }),
              };
            }
            if (table === 'subscriptions') {
              return {
                select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
              };
            }
            if (table === 'payment_transactions') {
              return {
                select: () => ({
                  eq: (_col: string, key: string) => ({
                    maybeSingle: async () =>
                      key === 'sub_act_I-PP-REC-1'
                        ? { data: { id: 'tx-act-rec', created_at: actCreatedAt }, error: null }
                        : { data: null, error: null },
                  }),
                }),
              };
            }
            if (table === 'profiles') {
              return {
                select: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({ data: state.profile, error: null }),
                  }),
                }),
                update: (payload: any) => ({
                  eq: async () => {
                    state.profile = { ...state.profile, ...payload };
                    return { error: null };
                  },
                }),
              };
            }
            if (table === 'businesses') {
              return {
                select: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({ data: state.biz, error: null }),
                  }),
                }),
                update: (payload: any) => ({
                  eq: async () => {
                    state.biz = { ...state.biz, ...payload };
                    return { error: null };
                  },
                }),
              };
            }
            if (table === 'creator_accounts') {
              return { update: () => ({ eq: async () => ({ error: null }) }) };
            }
            return {
              insert: async () => ({ error: null }),
              select: () => ({
                or: () => ({
                  maybeSingle: async () => ({ data: null, error: null }),
                }),
                eq: () => ({
                  maybeSingle: async () => ({ data: null, error: null }),
                }),
              }),
            };
          },
        };

        return { state, mockSupabase };
      };

      const runSaleEvent = async (
        eventId: string,
        actCreatedAt: string,
        currentSubStatus: string
      ) => {
        vi.resetModules();
        const { state, mockSupabase } = buildRecoveryMock(actCreatedAt, currentSubStatus);
        vi.doMock('next/server', () => ({
          NextRequest: Request,
          NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) },
        }));
        vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
          createServiceSupabaseClient: async () => mockSupabase,
        }));
        vi.spyOn(globalThis, 'fetch')
          .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: 'tok' }) } as Response)
          .mockResolvedValueOnce({ ok: true, json: async () => ({ verification_status: 'SUCCESS' }) } as Response);

        const { POST } = await import('../../apps/web/src/app/api/payments/webhooks/[provider]/route');
        const res = await POST(
          new Request('http://localhost/api/payments/webhooks/paypal', {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'paypal-auth-algo': 'SHA256withRSA',
              'paypal-cert-url': 'https://api.sandbox.paypal.com/cert.pem',
              'paypal-transmission-id': `trans_${eventId}`,
              'paypal-transmission-sig': 'valid_sig',
              'paypal-transmission-time': '2026-11-29T20:00:00Z',
            },
            body: JSON.stringify({
              id: eventId,
              event_type: 'PAYMENT.SALE.COMPLETED',
              resource: {
                id: `SALE_${eventId}`,
                billing_agreement_id: 'I-PP-REC-1',
                create_time: new Date().toISOString(),
                amount: { total: '0.00', currency: 'USD' },
              },
            }),
          }) as never,
          { params: Promise.resolve({ provider: 'paypal' }) }
        );
        expect(res.status).toBe(200);
        return state;
      };

      // 1. Recurring cycle recovery (30d after activation)
      const recurringState = await runSaleEvent(
        'WH-SALE-REC-1',
        new Date(Date.now() - 30 * 86400000).toISOString(),
        'past_due'
      );
      expect(recurringState.profile.is_verified).toBe(true);
      expect(recurringState.profile.verification_source).toBe('subscription');
      expect(recurringState.biz.is_verified).toBe(true);
      expect(recurringState.biz.verification_source).toBe('subscription');

      // 2. Initial-window recovery (5m after activation while past_due)
      const initialState = await runSaleEvent(
        'WH-SALE-REC-2',
        new Date(Date.now() - 5 * 60 * 1000).toISOString(),
        'past_due'
      );
      expect(initialState.profile.is_verified).toBe(true);
      expect(initialState.profile.verification_source).toBe('subscription');
      expect(initialState.biz.is_verified).toBe(true);
    });

    it('blocks subscription Blue Star grant for pending_deletion, deactivated, and suspended/banned/disabled accounts without selecting non-existent profiles.deleted_at', async () => {
      const { syncSubscriberBlueStar } = await import(
        '../../apps/web/src/lib/verification/blue-star-service'
      );

      const scenarios = [
        {
          name: 'pending_deletion profile',
          profile: {
            id: 'u-del-1',
            status: 'pending_deletion',
            is_verified: false,
            is_official: false,
            verification_source: 'none',
          },
          account: { status: 'active' },
        },
        {
          name: 'deactivated profile',
          profile: {
            id: 'u-del-2',
            status: 'deactivated',
            is_verified: false,
            is_official: false,
            verification_source: 'none',
          },
          account: { status: 'active' },
        },
        {
          name: 'suspended account status in public.accounts',
          profile: {
            id: 'u-acc-susp',
            status: 'active',
            is_verified: false,
            is_official: false,
            verification_source: 'none',
          },
          account: { status: 'suspended' },
        },
      ];

      for (const s of scenarios) {
        const updates: any[] = [];
        const profileSelects: string[] = [];
        const mockSupabase = {
          from: (table: string) => {
            if (table === 'profiles') {
              return {
                select: (cols: string) => {
                  profileSelects.push(cols);
                  return {
                    eq: () => ({
                      maybeSingle: async () => ({ data: s.profile, error: null }),
                    }),
                  };
                },
                update: (payload: any) => ({
                  eq: async () => {
                    updates.push(payload);
                    return { error: null };
                  },
                }),
              };
            }
            if (table === 'accounts') {
              return {
                select: () => ({
                  or: () => ({
                    maybeSingle: async () => ({ data: s.account, error: null }),
                  }),
                  eq: () => ({
                    maybeSingle: async () => ({ data: s.account, error: null }),
                  }),
                }),
              };
            }
            return { update: () => ({ eq: async () => ({ error: null }) }) };
          },
        };

        await syncSubscriberBlueStar(mockSupabase as any, {
          userId: s.profile.id,
          tierId: 'user_premium',
          status: 'active',
        });

        expect(profileSelects.length).toBeGreaterThan(0);
        for (const cols of profileSelects) {
          expect(cols).not.toContain('deleted_at');
        }
        expect(updates, `Expected zero updates for ${s.name}`).toHaveLength(0);
      }
    });
  });
});

describe('Sub-Project 4 Task 2 — Self-Serve Verification Actions/Page & Admin Verification Console', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
    vi.resetModules();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  describe('1. submitVerificationRequestAction Validation, Ownership & Duplicate Handling', () => {
    it('rejects unauthenticated callers, invalid evidence URLs, short statements, and invalid categories', async () => {
      vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
        getCurrentUser: async () => null,
        getAuthorizedUser: async () => ({ user: null, isLoggedIn: false, isAuthorized: false, role: 'guest' }),
        createServiceSupabaseClient: async () => null,
      }));

      const { submitVerificationRequestAction } = await import(
        '../../apps/web/src/lib/verification/actions'
      );

      const unauth = await submitVerificationRequestAction({
        targetType: 'profile',
        category: 'creator',
        fullLegalName: 'Maya Caribbean',
        statement: 'Award-winning Caribbean filmmaker and festival organizer.',
        evidenceLinks: ['https://example.com/press'],
      });
      expect(unauth.success).toBe(false);
      expect(unauth.error).toMatch(/sign in/i);

      vi.resetModules();
      vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
        getCurrentUser: async () => ({
          id: 'u-app-1',
          email: 'maya@tukubi.com',
          username: 'maya_film',
          displayName: 'Maya Film',
        }),
        getAuthorizedUser: async () => ({ user: null, isLoggedIn: true, isAuthorized: false, role: 'user' }),
        createServiceSupabaseClient: async () => ({ from: () => ({}) }),
      }));

      const { submitVerificationRequestAction: authedSubmit } = await import(
        '../../apps/web/src/lib/verification/actions'
      );

      // Reject http:// evidence URL
      const httpRes = await authedSubmit({
        targetType: 'profile',
        category: 'creator',
        fullLegalName: 'Maya Caribbean',
        statement: 'Award-winning Caribbean filmmaker and festival organizer.',
        evidenceLinks: ['http://insecure.example.com/profile'],
      });
      expect(httpRes.success).toBe(false);
      expect(httpRes.error).toMatch(/https/i);

      // Reject javascript: URI
      const jsRes = await authedSubmit({
        targetType: 'profile',
        category: 'creator',
        fullLegalName: 'Maya Caribbean',
        statement: 'Award-winning Caribbean filmmaker and festival organizer.',
        evidenceLinks: ['javascript:alert(1)'],
      });
      expect(jsRes.success).toBe(false);
      expect(jsRes.error).toMatch(/https/i);

      // Reject > 5 evidence links
      const tooManyLinks = await authedSubmit({
        targetType: 'profile',
        category: 'creator',
        fullLegalName: 'Maya Caribbean',
        statement: 'Award-winning Caribbean filmmaker and festival organizer.',
        evidenceLinks: [
          'https://a.com',
          'https://b.com',
          'https://c.com',
          'https://d.com',
          'https://e.com',
          'https://f.com',
        ],
      });
      expect(tooManyLinks.success).toBe(false);
      expect(tooManyLinks.error).toMatch(/5/);

      // Reject short statement
      const shortStatement = await authedSubmit({
        targetType: 'profile',
        category: 'creator',
        fullLegalName: 'Maya Caribbean',
        statement: 'Too short',
        evidenceLinks: ['https://example.com'],
      });
      expect(shortStatement.success).toBe(false);
      expect(shortStatement.error).toMatch(/20/);

      // Reject invalid category
      const badCategory = await authedSubmit({
        targetType: 'profile',
        category: 'not_a_category' as any,
        fullLegalName: 'Maya Caribbean',
        statement: 'Award-winning Caribbean filmmaker and festival organizer.',
        evidenceLinks: ['https://example.com'],
      });
      expect(badCategory.success).toBe(false);
      expect(badCategory.error).toMatch(/category/i);
    });

    it('enforces profile standing, business ownership, duplicate 23505 handling, and inserts valid pending request', async () => {
      const insertedRows: any[] = [];
      let profileRow: any = {
        id: 'u-app-2',
        username: 'kingston_sounds',
        display_name: 'Kingston Sounds',
        status: 'active',
        is_verified: false,
        is_official: false,
      };
      let businessRow: any = {
        id: 'biz-owned-1',
        owner_id: 'u-app-2',
        deleted_at: null,
        is_verified: false,
      };
      let simulateDuplicate = false;

      const mockSupabase = {
        from: (table: string) => {
          if (table === 'profiles') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: profileRow, error: null }),
                }),
              }),
            };
          }
          if (table === 'businesses') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: businessRow, error: null }),
                }),
              }),
            };
          }
          if (table === 'verification_requests') {
            return {
              insert: (payload: any) => {
                if (simulateDuplicate) {
                  return Promise.resolve({
                    data: null,
                    error: { code: '23505', message: 'duplicate key value' },
                  });
                }
                insertedRows.push(payload);
                return Promise.resolve({ data: { id: 'req-1', ...payload }, error: null });
              },
            };
          }
          return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) };
        },
      };

      vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
        getCurrentUser: async () => ({
          id: 'u-app-2',
          email: 'sounds@tukubi.com',
          username: 'kingston_sounds',
          displayName: 'Kingston Sounds',
        }),
        getAuthorizedUser: async () => ({ user: null, isLoggedIn: true, isAuthorized: false, role: 'user' }),
        createServiceSupabaseClient: async () => mockSupabase,
      }));

      const { submitVerificationRequestAction } = await import(
        '../../apps/web/src/lib/verification/actions'
      );

      // 1. Valid profile submission succeeds
      const okProfile = await submitVerificationRequestAction({
        targetType: 'profile',
        category: 'creator',
        fullLegalName: 'Devon Campbell',
        statement: 'Caribbean music producer featured across Jamaica and Trinidad radio.',
        evidenceLinks: ['https://caribpress.com/devon', '  '],
      });
      expect(okProfile.success).toBe(true);
      expect(insertedRows).toHaveLength(1);
      expect(insertedRows[0]).toMatchObject({
        requester_id: 'u-app-2',
        target_type: 'profile',
        target_id: 'u-app-2',
        category: 'creator',
        full_legal_name: 'Devon Campbell',
        evidence_links: ['https://caribpress.com/devon'],
        status: 'pending',
        trigger_reason: 'applicant_request',
      });

      // 2. Duplicate 23505 handled gracefully
      simulateDuplicate = true;
      const dupRes = await submitVerificationRequestAction({
        targetType: 'profile',
        category: 'creator',
        fullLegalName: 'Devon Campbell',
        statement: 'Caribbean music producer featured across Jamaica and Trinidad radio.',
        evidenceLinks: ['https://caribpress.com/devon'],
      });
      expect(dupRes.success).toBe(false);
      expect(dupRes.error).toMatch(/already have a pending/i);
      simulateDuplicate = false;

      // 3. Business ownership enforced
      businessRow = { id: 'biz-other', owner_id: 'someone-else', deleted_at: null, is_verified: false };
      const notOwner = await submitVerificationRequestAction({
        targetType: 'business',
        businessId: 'biz-other',
        category: 'business',
        fullLegalName: 'Someone Else Ltd',
        statement: 'Registered business entity operating across the Caribbean region.',
        evidenceLinks: ['https://company.example.com'],
      });
      expect(notOwner.success).toBe(false);
      expect(notOwner.error).toMatch(/own|not found/i);

      // 4. Valid business submission succeeds
      businessRow = { id: 'biz-owned-1', owner_id: 'u-app-2', deleted_at: null, is_verified: false };
      const okBiz = await submitVerificationRequestAction({
        targetType: 'business',
        businessId: 'biz-owned-1',
        category: 'business',
        fullLegalName: 'Kingston Sounds Ltd.',
        statement: 'Registered Caribbean record label and live events studio in Kingston.',
        evidenceLinks: ['https://kingstonsounds.example.com'],
      });
      expect(okBiz.success).toBe(true);
      expect(insertedRows[1]).toMatchObject({
        target_type: 'business',
        target_id: 'biz-owned-1',
      });

      // 5. Suspended or already-verified profile rejected
      profileRow = { ...profileRow, status: 'suspended' };
      const suspRes = await submitVerificationRequestAction({
        targetType: 'profile',
        category: 'creator',
        fullLegalName: 'Devon Campbell',
        statement: 'Caribbean music producer featured across Jamaica and Trinidad radio.',
        evidenceLinks: [],
      });
      expect(suspRes.success).toBe(false);

      profileRow = { ...profileRow, status: 'active', is_verified: true };
      const alreadyVerified = await submitVerificationRequestAction({
        targetType: 'profile',
        category: 'creator',
        fullLegalName: 'Devon Campbell',
        statement: 'Caribbean music producer featured across Jamaica and Trinidad radio.',
        evidenceLinks: [],
      });
      expect(alreadyVerified.success).toBe(false);
      expect(alreadyVerified.error).toMatch(/already verified/i);
    });
  });

  describe('2. Admin RBAC, Request Review State Machine & Direct Grant/Revoke Actions', () => {
    it('fails closed on non-admin callers for reviewVerificationRequestAction and adminSetBlueStarStatusAction', async () => {
      vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
        getCurrentUser: async () => ({ id: 'u-regular', username: 'regular', displayName: 'Regular', email: 'r@t.com' }),
        getAuthorizedUser: async () => ({
          user: { id: 'u-regular', username: 'regular', displayName: 'Regular', email: 'r@t.com', role: 'user' },
          isLoggedIn: true,
          isAuthorized: false,
          role: 'user',
        }),
        createServiceSupabaseClient: async () => ({ from: () => ({}) }),
      }));

      const { reviewVerificationRequestAction, adminSetBlueStarStatusAction } = await import(
        '../../apps/web/src/lib/verification/actions'
      );

      const revForbidden = await reviewVerificationRequestAction({
        requestId: 'req-1',
        decision: 'approved',
        decisionNote: 'Looks good',
      });
      expect(revForbidden.success).toBe(false);
      expect(revForbidden.error).toMatch(/Forbidden/i);

      const directForbidden = await adminSetBlueStarStatusAction({
        targetType: 'profile',
        targetId: 'u-target',
        grant: true,
        reason: 'Manual verification',
      });
      expect(directForbidden.success).toBe(false);
      expect(directForbidden.error).toMatch(/Forbidden/i);
    });

    it('approves, rejects with mandatory note, enforces state transitions, and revokes cleanly via blue-star-service', async () => {
      let profileRow: any = {
        id: 'u-applicant',
        status: 'active',
        is_verified: false,
        is_official: false,
        verification_source: 'none',
        verification_category: null,
      };
      let reqRow: any = {
        id: 'req-100',
        requester_id: 'u-applicant',
        target_type: 'profile',
        target_id: 'u-applicant',
        category: 'journalist_media',
        status: 'pending',
        trigger_reason: 'applicant_request',
      };
      const auditLogs: any[] = [];

      const mockSupabase = {
        from: (table: string) => {
          if (table === 'verification_requests') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: reqRow, error: null }),
                }),
              }),
              update: (payload: any) => ({
                eq: (_col1: string, idVal: string) => ({
                  eq: (_col2: string, statusVal: string) => ({
                    select: () => ({
                      maybeSingle: async () => {
                        if (reqRow.id !== idVal || reqRow.status !== statusVal) {
                          return { data: null, error: null };
                        }
                        reqRow = { ...reqRow, ...payload };
                        return { data: { id: reqRow.id }, error: null };
                      },
                    }),
                  }),
                }),
              }),
            };
          }
          if (table === 'profiles') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: profileRow, error: null }),
                }),
              }),
              update: (payload: any) => ({
                eq: async () => {
                  profileRow = { ...profileRow, ...payload };
                  return { error: null };
                },
              }),
            };
          }
          if (table === 'creator_accounts') {
            return { update: () => ({ eq: async () => ({ error: null }) }) };
          }
          if (table === 'audit_logs') {
            return {
              insert: async (payload: any) => {
                auditLogs.push(payload);
                return { error: null };
              },
            };
          }
          return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) };
        },
      };

      vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
        getCurrentUser: async () => ({ id: 'admin-1', username: 'admin', displayName: 'Admin', email: 'a@t.com' }),
        getAuthorizedUser: async () => ({
          user: { id: 'admin-1', username: 'admin', displayName: 'Admin', email: 'a@t.com', role: 'admin' },
          isLoggedIn: true,
          isAuthorized: true,
          role: 'admin',
        }),
        createServiceSupabaseClient: async () => mockSupabase,
      }));

      const { reviewVerificationRequestAction, adminSetBlueStarStatusAction } = await import(
        '../../apps/web/src/lib/verification/actions'
      );

      // 1. Reject requires note >= 5 chars
      const missingNote = await reviewVerificationRequestAction({
        requestId: 'req-100',
        decision: 'rejected',
        decisionNote: 'no',
      });
      expect(missingNote.success).toBe(false);
      expect(missingNote.error).toMatch(/5/);

      // 2. Invalid transition: pending -> revoked blocked
      const invalidTrans = await reviewVerificationRequestAction({
        requestId: 'req-100',
        decision: 'revoked',
        decisionNote: 'Cannot revoke a pending request',
      });
      expect(invalidTrans.success).toBe(false);
      expect(invalidTrans.error).toMatch(/transition/i);

      // 3. Approve pending -> sets profile is_verified=true, source='application', category='journalist_media'
      const approved = await reviewVerificationRequestAction({
        requestId: 'req-100',
        decision: 'approved',
        decisionNote: 'Verified press credentials.',
      });
      expect(approved.success).toBe(true);
      expect(profileRow.is_verified).toBe(true);
      expect(profileRow.verification_source).toBe('application');
      expect(profileRow.verification_category).toBe('journalist_media');
      expect(profileRow.verified_by).toBe('admin-1');
      expect(reqRow.status).toBe('approved');
      expect(reqRow.reviewed_by).toBe('admin-1');

      // 4. Revoke approved -> sets profile is_verified=false, source='none'
      const revoked = await reviewVerificationRequestAction({
        requestId: 'req-100',
        decision: 'revoked',
        decisionNote: 'Policy violation confirmed.',
      });
      expect(revoked.success).toBe(true);
      expect(profileRow.is_verified).toBe(false);
      expect(profileRow.verification_source).toBe('none');
      expect(reqRow.status).toBe('revoked');

      // 5. Direct grant/revoke via adminSetBlueStarStatusAction requires reason >= 5 chars
      const shortReason = await adminSetBlueStarStatusAction({
        targetType: 'profile',
        targetId: 'u-applicant',
        grant: true,
        reason: 'ok',
      });
      expect(shortReason.success).toBe(false);

      const directGrant = await adminSetBlueStarStatusAction({
        targetType: 'profile',
        targetId: 'u-applicant',
        grant: true,
        category: 'public_figure',
        reason: 'Verified Caribbean cultural ambassador.',
      });
      expect(directGrant.success).toBe(true);
      expect(profileRow.is_verified).toBe(true);
      expect(profileRow.verification_source).toBe('admin');
      expect(profileRow.verification_category).toBe('public_figure');

      const directRevoke = await adminSetBlueStarStatusAction({
        targetType: 'profile',
        targetId: 'u-applicant',
        grant: false,
        reason: 'Manual administrative revocation test.',
      });
      expect(directRevoke.success).toBe(true);
      expect(profileRow.is_verified).toBe(false);
      expect(profileRow.verification_source).toBe('none');
      expect(auditLogs.length).toBeGreaterThanOrEqual(4);
    });
  });

  describe('3. Self-Serve Portal & Admin Console Route / Component Contracts', () => {
    it('enforces auth redirect on /settings/verification and links cleanly from settings-view.tsx', async () => {
      vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
        getCurrentUser: async () => null,
        createServiceSupabaseClient: async () => null,
      }));

      const { default: VerificationSettingsPage } = await import(
        '../../apps/web/src/app/settings/verification/page'
      );
      let caught: any = null;
      try {
        await VerificationSettingsPage();
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeTruthy();
      expect(String(caught?.message || '')).toContain('NEXT_REDIRECT');
      expect(String(caught?.digest || caught?.message || '')).toContain('/login?next=/settings/verification');

      const settingsViewSrc = fs.readFileSync(
        path.resolve(process.cwd(), 'apps/web/src/components/settings-view.tsx'),
        'utf8'
      );
      expect(settingsViewSrc).toContain('/settings/verification');
      expect(settingsViewSrc).toContain('Verified / Blue Star Account');

      const clientSrc = fs.readFileSync(
        path.resolve(process.cwd(), 'apps/web/src/components/verification/verification-center-client.tsx'),
        'utf8'
      );
      expect(clientSrc).toContain('/financial-center/subscriptions');
      expect(clientSrc).toContain('min-h-[44px]');
      expect(clientSrc).toContain('submitVerificationRequestAction');
    });

    it('enforces admin RBAC & AccessDenied on /admin/verification and wires navigation from /admin and /admin/users', async () => {
      vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
        getAuthorizedUser: async () => ({
          user: { id: 'u-nonadmin', username: 'user1', displayName: 'User One', email: 'u@t.com', role: 'user' },
          isLoggedIn: true,
          isAuthorized: false,
          role: 'user',
        }),
        createServiceSupabaseClient: async () => null,
      }));

      const { default: AdminVerificationPage } = await import(
        '../../apps/web/src/app/admin/verification/page'
      );
      const deniedElement: any = await AdminVerificationPage();
      expect(deniedElement?.props?.requiredRole).toBe('admin');
      expect(deniedElement?.props?.currentRole).toBe('user');

      const adminPageSrc = fs.readFileSync(
        path.resolve(process.cwd(), 'apps/web/src/app/admin/page.tsx'),
        'utf8'
      );
      expect(adminPageSrc).toContain('/admin/verification');
      expect(adminPageSrc).toContain('BadgeCheck');

      const adminUsersSrc = fs.readFileSync(
        path.resolve(process.cwd(), 'apps/web/src/app/admin/users/page.tsx'),
        'utf8'
      );
      expect(adminUsersSrc).toContain('/admin/verification');

      const queueClientSrc = fs.readFileSync(
        path.resolve(process.cwd(), 'apps/web/src/components/admin/verification-queue-client.tsx'),
        'utf8'
      );
      expect(queueClientSrc).toContain('reviewVerificationRequestAction');
      expect(queueClientSrc).toContain('adminSetBlueStarStatusAction');
      expect(queueClientSrc).toContain('Handle Re-Reviews');
      expect(queueClientSrc).toContain('min-h-[44px]');
      expect(queueClientSrc).toContain('useEffect');
      expect(queueClientSrc).toContain('../../lib/verification/formatters');
      expect(queueClientSrc).not.toMatch(/function\s+(parseSafeHttpsUrl|getSafeHttpsUrl|getStatusPillClass)/);

      const centerClientSrc = fs.readFileSync(
        path.resolve(process.cwd(), 'apps/web/src/components/verification/verification-center-client.tsx'),
        'utf8'
      );
      expect(centerClientSrc).toContain('../../lib/verification/formatters');
      expect(centerClientSrc).not.toMatch(/function\s+(getSafeHttpsUrl|formatTriggerReason|getStatusPillClass)/);
    });
  });

  describe('4. Reviewer Audit Fixes — Standing Enforcement, Shared Formatters & Concurrency Guard', () => {
    it('blocks suspended accounts.status in both submitVerificationRequestAction and application grantVerification (profile & business)', async () => {
      const { grantVerification, isAccountStandingGood } = await import(
        '../../apps/web/src/lib/verification/blue-star-service'
      );
      expect(typeof isAccountStandingGood).toBe('function');

      let accountStatus = 'suspended';
      let insertedRequests = 0;
      let profileUpdates = 0;
      let bizUpdates = 0;

      const mockSupabase = {
        from: (table: string) => {
          if (table === 'profiles') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: 'u-acct-susp',
                      username: 'restricted_user',
                      display_name: 'Restricted User',
                      status: 'active',
                      is_verified: false,
                      is_official: false,
                      verification_source: 'none',
                      verification_category: null,
                    },
                    error: null,
                  }),
                }),
              }),
              update: () => ({
                eq: async () => {
                  profileUpdates += 1;
                  return { error: null };
                },
              }),
            };
          }
          if (table === 'businesses') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: 'biz-susp-owner',
                      owner_id: 'u-acct-susp',
                      is_verified: false,
                      verification_source: 'none',
                      deleted_at: null,
                    },
                    error: null,
                  }),
                }),
              }),
              update: () => ({
                eq: async () => {
                  bizUpdates += 1;
                  return { error: null };
                },
              }),
            };
          }
          if (table === 'accounts') {
            return {
              select: () => ({
                or: () => ({
                  maybeSingle: async () => ({ data: { status: accountStatus }, error: null }),
                }),
                eq: () => ({
                  maybeSingle: async () => ({ data: { status: accountStatus }, error: null }),
                }),
              }),
            };
          }
          if (table === 'verification_requests') {
            return {
              insert: async () => {
                insertedRequests += 1;
                return { error: null };
              },
            };
          }
          return { update: () => ({ eq: async () => ({ error: null }) }) };
        },
      };

      expect(await isAccountStandingGood(mockSupabase as any, 'u-acct-susp')).toBe(false);

      // 1. Application grantVerification blocked for profile & business when account is suspended
      const profGrant = await grantVerification(mockSupabase as any, {
        targetType: 'profile',
        targetId: 'u-acct-susp',
        source: 'application',
        verifiedBy: 'admin-1',
        category: 'creator',
      });
      expect(profGrant.granted).toBe(false);
      expect(profGrant.reason).toMatch(/suspended|banned|disabled/i);

      const bizGrant = await grantVerification(mockSupabase as any, {
        targetType: 'business',
        targetId: 'biz-susp-owner',
        source: 'application',
        verifiedBy: 'admin-1',
      });
      expect(bizGrant.granted).toBe(false);
      expect(bizGrant.reason).toMatch(/standing/i);
      expect(profileUpdates).toBe(0);
      expect(bizUpdates).toBe(0);

      // 2. submitVerificationRequestAction blocked before insert
      vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
        getCurrentUser: async () => ({
          id: 'u-acct-susp',
          email: 'r@tukubi.com',
          username: 'restricted_user',
          displayName: 'Restricted User',
        }),
        getAuthorizedUser: async () => ({ user: null, isLoggedIn: true, isAuthorized: false, role: 'user' }),
        createServiceSupabaseClient: async () => mockSupabase,
      }));

      const { submitVerificationRequestAction } = await import(
        '../../apps/web/src/lib/verification/actions'
      );

      const submitRes = await submitVerificationRequestAction({
        targetType: 'profile',
        category: 'creator',
        fullLegalName: 'Restricted User',
        statement: 'Attempting to submit an application while accounts status is suspended.',
        evidenceLinks: ['https://example.com/press'],
      });
      expect(submitRes.success).toBe(false);
      expect(submitRes.error).toMatch(/restrictions or suspensions/i);
      expect(insertedRequests).toBe(0);
    });

    it('exports getSafeHttpsUrl, formatTriggerReason, and getVerificationStatusPillClass from formatters.ts cleanly', async () => {
      const {
        getSafeHttpsUrl,
        formatTriggerReason,
        getVerificationStatusPillClass,
        formatVerificationDate,
      } = await import('../../apps/web/src/lib/verification/formatters');

      expect(getSafeHttpsUrl('https://tukubi.com/news')).toBe('https://tukubi.com/news');
      expect(getSafeHttpsUrl('http://tukubi.com/news')).toBeNull();
      expect(getSafeHttpsUrl('javascript:alert(1)')).toBeNull();
      expect(getSafeHttpsUrl('not a url')).toBeNull();

      expect(formatTriggerReason('handle_change_rereview')).toBe('Handle Change Re-Review');
      expect(formatTriggerReason('display_name_rereview')).toBe('Display Name Re-Review');
      expect(formatTriggerReason('applicant_request')).toBe('Applicant Request');

      expect(getVerificationStatusPillClass('approved')).toContain('emerald');
      expect(getVerificationStatusPillClass('pending')).toContain('goldenHour');
      expect(getVerificationStatusPillClass('resubmission_required')).toContain('orange');
      expect(getVerificationStatusPillClass('rejected')).toContain('rose');
      expect(getVerificationStatusPillClass('revoked')).toContain('rose');

      expect(formatVerificationDate('2026-11-29T23:55:00.000Z')).toBe('Nov 29, 2026');
    });

    it('rejects concurrent reviewVerificationRequestAction cleanly via optimistic status guard without mutating profile', async () => {
      let profileUpdates = 0;

      const mockSupabase = {
        from: (table: string) => {
          if (table === 'verification_requests') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: 'req-race-1',
                      requester_id: 'u-race',
                      target_type: 'profile',
                      target_id: 'u-race',
                      category: 'creator',
                      status: 'pending',
                      trigger_reason: 'applicant_request',
                    },
                    error: null,
                  }),
                }),
              }),
              update: () => ({
                eq: () => ({
                  eq: () => ({
                    select: () => ({
                      maybeSingle: async () => ({
                        // Simulate concurrent reviewer already transitioned row
                        data: null,
                        error: null,
                      }),
                    }),
                  }),
                }),
              }),
            };
          }
          if (table === 'profiles') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: 'u-race',
                      status: 'active',
                      is_verified: false,
                      is_official: false,
                      verification_source: 'none',
                    },
                    error: null,
                  }),
                }),
              }),
              update: () => ({
                eq: async () => {
                  profileUpdates += 1;
                  return { error: null };
                },
              }),
            };
          }
          return { insert: async () => ({ error: null }) };
        },
      };

      vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
        getCurrentUser: async () => ({ id: 'admin-2', username: 'admin2', displayName: 'Admin 2', email: 'a2@t.com' }),
        getAuthorizedUser: async () => ({
          user: { id: 'admin-2', username: 'admin2', displayName: 'Admin 2', email: 'a2@t.com', role: 'admin' },
          isLoggedIn: true,
          isAuthorized: true,
          role: 'admin',
        }),
        createServiceSupabaseClient: async () => mockSupabase,
      }));

      const { reviewVerificationRequestAction } = await import(
        '../../apps/web/src/lib/verification/actions'
      );

      const raceRes = await reviewVerificationRequestAction({
        requestId: 'req-race-1',
        decision: 'approved',
        decisionNote: 'Approving request',
      });
      expect(raceRes.success).toBe(false);
      expect(raceRes.error).toMatch(/already processed|concurrent|updated/i);
      expect(profileUpdates).toBe(0);
    });
  });
});

describe('Sub-Project 4 Task 3 — Web & Mobile BlueStarBadge & Gold OfficialBadge Rollout', () => {
  it('renders Web BlueStarBadge as a crisp 5-point Caribbean-Blue Star SVG with accessible category labels', async () => {
    const React = await import('../../apps/web/node_modules/react');
    const { renderToStaticMarkup } = await import('../../apps/web/node_modules/react-dom/server.js');
    const { default: BlueStarBadge } = await import('../../apps/web/src/components/blue-star-badge');

    const defaultHtml = renderToStaticMarkup(React.createElement(BlueStarBadge, { size: 'sm' }));
    expect(defaultHtml).toContain('<svg');
    expect(defaultHtml).toContain('viewBox="0 0 24 24"');
    expect(defaultHtml).toContain('aria-hidden="true"');
    expect(defaultHtml).toContain('aria-label="Verified Account"');
    expect(defaultHtml).toContain('title="Verified Account"');
    expect(defaultHtml).toMatch(/#0EA5E9|#38BDF8/i);
    expect(defaultHtml).toMatch(/<(polygon|path)\b/i);

    const creatorHtml = renderToStaticMarkup(
      React.createElement(BlueStarBadge, { size: 'md', category: 'creator', showLabel: true })
    );
    expect(creatorHtml).toContain('aria-label="Verified Creator"');
    expect(creatorHtml).toContain('Verified Creator');

    const businessHtml = renderToStaticMarkup(
      React.createElement(BlueStarBadge, { size: 'xs', category: 'business' })
    );
    expect(businessHtml).toContain('aria-label="Verified Business"');

    const patronHtml = renderToStaticMarkup(
      React.createElement(BlueStarBadge, { size: 'lg', category: 'patron', showLabel: true })
    );
    expect(patronHtml).toContain('aria-label="Verified TUKUBI Patron"');
    expect(patronHtml).toContain('Verified TUKUBI Patron');

    // Verify multiple rendered badges produce unique SVG gradient IDs via React useId()
    const multiHtml = renderToStaticMarkup(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(BlueStarBadge, { size: 'xs' }),
        React.createElement(BlueStarBadge, { size: 'md' })
      )
    );
    const gradientIds = Array.from(multiHtml.matchAll(/linearGradient id="([^"]+)"/g)).map((m) => m[1]);
    expect(gradientIds).toHaveLength(2);
    expect(gradientIds[0]).not.toBe(gradientIds[1]);
    expect(multiHtml).toContain(`url(#${gradientIds[0]})`);
    expect(multiHtml).toContain(`url(#${gradientIds[1]})`);
  });

  it('renders Web OfficialBadge exclusively in Golden Hour Gold (#F59E0B / #FBBF24 / brand-goldenHour)', async () => {
    const React = await import('../../apps/web/node_modules/react');
    const { renderToStaticMarkup } = await import('../../apps/web/node_modules/react-dom/server.js');
    const { default: OfficialBadge } = await import('../../apps/web/src/components/official/official-badge');

    const iconOnlyHtml = renderToStaticMarkup(
      React.createElement(OfficialBadge, { size: 'sm', showLabel: false })
    );
    expect(iconOnlyHtml).toContain('aria-label="Official TUKUBI Platform Account"');
    expect(iconOnlyHtml).toContain('#F59E0B');
    expect(iconOnlyHtml).not.toContain('#0EA5E9');
    expect(iconOnlyHtml).not.toContain('#38BDF8');

    const pillHtml = renderToStaticMarkup(
      React.createElement(OfficialBadge, {
        size: 'md',
        showLabel: true,
        label: 'Official TUKUBI',
        className: 'custom-official',
      })
    );
    expect(pillHtml).toContain('Official TUKUBI');
    expect(pillHtml).toContain('custom-official');
    expect(pillHtml).toMatch(/#F59E0B|#FBBF24|brand-goldenHour/);
    expect(pillHtml).not.toContain('#0EA5E9');
    expect(pillHtml).not.toContain('#38BDF8');
  });

  it('maps VerificationBadge verified member levels to BlueStarBadge and government_verified to Golden Hour Gold', async () => {
    const React = await import('../../apps/web/node_modules/react');
    const { renderToStaticMarkup } = await import('../../apps/web/node_modules/react-dom/server.js');
    const { default: VerificationBadge } = await import('../../apps/web/src/components/verification-badge');

    for (const level of ['creator_verified', 'business_verified', 'identity_verified', 'institution_verified'] as const) {
      const html = renderToStaticMarkup(
        React.createElement(VerificationBadge, { level, showLabel: true })
      );
      expect(html, `Expected BlueStarBadge SVG for ${level}`).toContain('viewBox="0 0 24 24"');
      expect(html, `Expected Caribbean Blue fill for ${level}`).toMatch(/#0EA5E9|#38BDF8/i);
    }

    const govHtml = renderToStaticMarkup(
      React.createElement(VerificationBadge, { level: 'government_verified', showLabel: true })
    );
    expect(govHtml).toContain('GOVERNMENT');
    expect(govHtml).toMatch(/brand-goldenHour|#F59E0B|#FBBF24/);
  });

  it('rolls out BlueStarBadge across Web FeedPost (including Business Pages), Profile, ProfileEditModal, PersonCard, Explore, HomeRail, and Admin Users', () => {
    const feedPostSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/web/src/components/feed/feed-post.tsx'),
      'utf8'
    );
    expect(feedPostSrc).toContain("import BlueStarBadge from '../blue-star-badge'");
    expect(feedPostSrc).toContain('<BlueStarBadge size="xs" category="business" />');
    expect(feedPostSrc).toContain('<BlueStarBadge size="xs" />');
    expect(feedPostSrc).not.toContain('<CheckCircle');

    const profilePageSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/web/src/app/profile/[username]/page.tsx'),
      'utf8'
    );
    expect(profilePageSrc).toContain("import BlueStarBadge from '../../../components/blue-star-badge'");
    expect(profilePageSrc).toContain('<BlueStarBadge');
    expect(profilePageSrc).toContain('profileData.verification_category || profileData.account_type');
    expect(profilePageSrc).not.toContain('<BadgeCheck');

    const editModalSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/web/src/components/profile-edit-modal.tsx'),
      'utf8'
    );
    expect(editModalSrc).toContain("import BlueStarBadge from './blue-star-badge'");
    expect(editModalSrc).toContain('<BlueStarBadge size="sm"');
    expect(editModalSrc).not.toContain('<BadgeCheck');

    const personCardSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/web/src/components/people/person-card.tsx'),
      'utf8'
    );
    expect(personCardSrc).toContain("import BlueStarBadge from '../blue-star-badge'");
    expect(personCardSrc).toContain('<BlueStarBadge size="xs" />');
    expect(personCardSrc).not.toContain('aria-label="Verified"');

    const exploreSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/web/src/components/explore-discovery-client.tsx'),
      'utf8'
    );
    expect(exploreSrc).toContain("import BlueStarBadge from './blue-star-badge'");
    expect(exploreSrc).toContain("import OfficialBadge from './official/official-badge'");
    expect(exploreSrc).toContain('<BlueStarBadge');
    expect(exploreSrc).toContain('<OfficialBadge');
    expect(exploreSrc).not.toContain('<CheckCircle');

    const discoveryEngineSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/web/src/lib/explore/discovery-engine.ts'),
      'utf8'
    );
    expect(discoveryEngineSrc).toContain('is_verified, is_official');
    expect(discoveryEngineSrc).toContain('is_verified, is_official, account_type');

    const homeRailSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/web/src/components/rails/home-rail.tsx'),
      'utf8'
    );
    expect(homeRailSrc).toContain("import BlueStarBadge from '../blue-star-badge'");
    expect(homeRailSrc).toContain("import OfficialBadge from '../official/official-badge'");
    expect(homeRailSrc).toContain('<BlueStarBadge');
    expect(homeRailSrc).toContain('<OfficialBadge');
    expect(homeRailSrc).not.toContain('<CheckCircle');

    const homePageSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/web/src/app/page.tsx'),
      'utf8'
    );
    expect(homePageSrc).toContain('is_verified, is_official, origin_country_iso');

    const discoveryActionsSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/web/src/lib/discovery/actions.ts'),
      'utf8'
    );
    expect(discoveryActionsSrc).toContain('is_verified, is_official, account_type');

    const adminUsersSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/web/src/app/admin/users/page.tsx'),
      'utf8'
    );
    expect(adminUsersSrc).toContain("import BlueStarBadge from '../../../components/blue-star-badge'");
    expect(adminUsersSrc).toContain("import OfficialBadge from '../../../components/official/official-badge'");
    expect(adminUsersSrc).toContain('is_verified, is_official');
    expect(adminUsersSrc).toContain('<BlueStarBadge');
    expect(adminUsersSrc).toContain('<OfficialBadge');

    const messagesCenterSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/web/src/components/messages/messages-center-client.tsx'),
      'utf8'
    );
    expect(messagesCenterSrc).toContain("import BlueStarBadge from '../blue-star-badge'");
    expect(messagesCenterSrc).toContain("import OfficialBadge from '../official/official-badge'");
    expect(messagesCenterSrc).toContain('is_verified, is_official');
    expect(messagesCenterSrc).toContain('<BlueStarBadge');
    expect(messagesCenterSrc).toContain('<OfficialBadge');

    const newMsgModalSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/web/src/components/messages/new-message-modal.tsx'),
      'utf8'
    );
    expect(newMsgModalSrc).toContain("import BlueStarBadge from '../blue-star-badge'");
    expect(newMsgModalSrc).toContain("import OfficialBadge from '../official/official-badge'");
    expect(newMsgModalSrc).toContain('is_verified, is_official');
    expect(newMsgModalSrc).toContain('<BlueStarBadge');
    expect(newMsgModalSrc).toContain('<OfficialBadge');

    const messagesPageSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/web/src/app/messages/page.tsx'),
      'utf8'
    );
    expect(messagesPageSrc).toContain('is_verified, is_official');
    expect(messagesPageSrc).toContain('isOfficial: !!p.is_official');

    const onlineFriendsSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/web/src/components/online-friends-widget.tsx'),
      'utf8'
    );
    expect(onlineFriendsSrc).toContain("import BlueStarBadge from './blue-star-badge'");
    expect(onlineFriendsSrc).toContain("import OfficialBadge from './official/official-badge'");
    expect(onlineFriendsSrc).toContain('is_verified, is_official');
    expect(onlineFriendsSrc).toContain('<BlueStarBadge');
    expect(onlineFriendsSrc).toContain('<OfficialBadge');

    const mediaViewerSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/web/src/components/media/tukubi-media-viewer.tsx'),
      'utf8'
    );
    expect(mediaViewerSrc).toContain("import BlueStarBadge from '../blue-star-badge'");
    expect(mediaViewerSrc).toContain('<BlueStarBadge');

    const sessionWidgetSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/web/src/components/session-widget.tsx'),
      'utf8'
    );
    expect(sessionWidgetSrc).toContain("import BlueStarBadge from './blue-star-badge'");
    expect(sessionWidgetSrc).toContain("import OfficialBadge from './official/official-badge'");
    expect(sessionWidgetSrc).toContain('<OfficialBadge');
    expect(sessionWidgetSrc).toContain('<BlueStarBadge');
  });

  it('defines Mobile BlueStarBadge (TOKENS.ocean / TOKENS.gold) and rolls it out with isOfficial support across all 7 mobile screens', async () => {
    const { TOKENS } = await import('../../apps/mobile/src/theme/tokens');
    expect(TOKENS.ocean).toBe('#0EA5E9');
    expect(TOKENS.gold).toBe('#F59E0B');

    const mobileBadgePath = path.resolve(process.cwd(), 'apps/mobile/src/components/BlueStarBadge.tsx');
    expect(fs.existsSync(mobileBadgePath)).toBe(true);
    const mobileBadgeSrc = fs.readFileSync(mobileBadgePath, 'utf8');
    expect(mobileBadgeSrc).toContain('TOKENS.ocean');
    expect(mobileBadgeSrc).toContain('TOKENS.gold');
    expect(mobileBadgeSrc).toContain('name="star"');
    expect(mobileBadgeSrc).toContain('Official Account');
    expect(mobileBadgeSrc).toContain('Verified Blue Star');

    // Unit-test rendered Mobile BlueStarBadge output for verified vs official states
    const ts = await import('typescript');
    const vm = await import('node:vm');
    const React = await import('../../apps/web/node_modules/react');
    const { renderToStaticMarkup } = await import('../../apps/web/node_modules/react-dom/server.js');
    const transpiled = ts.transpileModule(mobileBadgeSrc, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.React,
        target: ts.ScriptTarget.ES2020,
        esModuleInterop: true,
      },
    });
    const mod = { exports: {} as Record<string, any> };
    const MockView = (props: any) =>
      React.createElement(
        'span',
        {
          'data-role': props.accessibilityRole,
          'data-label': props.accessibilityLabel,
        },
        props.children
      );
    const MockIonicons = (props: any) =>
      React.createElement('i', {
        'data-name': props.name,
        'data-size': String(props.size),
        'data-color': props.color,
      });
    const localRequire = (specifier: string) => {
      if (specifier === 'react') return React;
      if (specifier === 'react-native') return { View: MockView };
      if (specifier === './Icon') return { Ionicons: MockIonicons };
      if (specifier === '../theme/tokens') return { TOKENS };
      throw new Error(`Unexpected require in mobile BlueStarBadge test: ${specifier}`);
    };
    vm.runInNewContext(transpiled.outputText, {
      module: mod,
      exports: mod.exports,
      require: localRequire,
    });
    const MobileBlueStarBadge = mod.exports.BlueStarBadge;

    const verifiedMarkup = renderToStaticMarkup(
      React.createElement(MobileBlueStarBadge, { size: 16, isOfficial: false })
    );
    expect(verifiedMarkup).toContain('data-role="image"');
    expect(verifiedMarkup).toContain('data-label="Verified Blue Star"');
    expect(verifiedMarkup).toContain('data-name="star"');
    expect(verifiedMarkup).toContain('data-size="16"');
    expect(verifiedMarkup).toContain(`data-color="${TOKENS.ocean}"`);
    expect(verifiedMarkup).not.toContain(`data-color="${TOKENS.gold}"`);

    const officialMarkup = renderToStaticMarkup(
      React.createElement(MobileBlueStarBadge, { size: 18, isOfficial: true })
    );
    expect(officialMarkup).toContain('data-role="image"');
    expect(officialMarkup).toContain('data-label="Official Account"');
    expect(officialMarkup).toContain('data-name="star"');
    expect(officialMarkup).toContain('data-size="18"');
    expect(officialMarkup).toContain(`data-color="${TOKENS.gold}"`);
    expect(officialMarkup).not.toContain(`data-color="${TOKENS.ocean}"`);

    const mobilePostLibSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/mobile/src/lib/supabase.ts'),
      'utf8'
    );
    expect(mobilePostLibSrc).toContain('isOfficial?: boolean;');

    const mobileScreens = [
      'ProfileScreen.tsx',
      'HomeScreen.tsx',
      'FeedsScreen.tsx',
      'ExploreScreen.tsx',
      'FriendsScreen.tsx',
      'MessagesScreen.tsx',
      'ReelsScreen.tsx',
    ];
    for (const file of mobileScreens) {
      const screenSrc = fs.readFileSync(
        path.resolve(process.cwd(), 'apps/mobile/src/screens', file),
        'utf8'
      );
      expect(screenSrc, `Expected BlueStarBadge import in ${file}`).toContain("from '../components/BlueStarBadge'");
      expect(screenSrc, `Expected <BlueStarBadge usage in ${file}`).toContain('<BlueStarBadge');
      expect(screenSrc, `Expected is_official query select in ${file}`).toContain('is_official');
      expect(screenSrc, `Expected isOfficial prop wiring in ${file}`).toContain('isOfficial={');
    }
  });
});

describe('Sub-Project 4 Final Review Remediation (Important #1–#4 & Minor Cleanups)', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  it('Important #1: enforces atomic DB-level anti-impersonation revocation & queueing, fails closed without service client, and syncs mobile ProfileScreen re-review state', async () => {
    const sql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/00126_verified_blue_star_accounts.sql'),
      'utf8'
    );
    expect(sql).toContain('NEW.is_verified := false;');
    expect(sql).toContain("NEW.verification_source := 'none';");
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.queue_profile_identity_change_rereview()');
    expect(sql).toContain('REVOKE ALL ON FUNCTION public.queue_profile_identity_change_rereview() FROM PUBLIC');
    expect(sql).toContain('trg_queue_profile_identity_change_rereview');
    expect(sql).toContain("'[]'::jsonb");
    expect(sql).not.toContain("'{}'::TEXT[]");

    // Web server action fails closed when a verified non-official user edits identity without service client
    vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
      getCurrentUser: async () => ({
        id: 'u-verified-no-svc',
        username: 'verifieduser',
        displayName: 'Verified User',
        email: 'v@t.com',
      }),
      createSupabaseServerClient: async () => ({
        from: (table: string) => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () =>
                table === 'profiles'
                  ? {
                      data: {
                        username: 'verifieduser',
                        display_name: 'Verified User',
                        is_verified: true,
                        is_official: false,
                      },
                      error: null,
                    }
                  : { data: null, error: null },
            }),
          }),
          update: () => ({ eq: async () => ({ error: null }) }),
        }),
      }),
      createServiceSupabaseClient: async () => null,
    }));

    const { updateAccountAction } = await import('../../apps/web/src/lib/settings/settings-actions');
    const fd = new FormData();
    fd.set('displayName', 'Impersonated Name');
    fd.set('phone', '');
    const res = await updateAccountAction({ success: false }, fd);
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/service temporarily unavailable/i);

    const mobileProfileSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/mobile/src/screens/ProfileScreen.tsx'),
      'utf8'
    );
    expect(mobileProfileSrc).toContain('Profile Updated — Re-Review Required');
    expect(mobileProfileSrc).toContain(".select('is_verified, is_official')");
  });

  it('Important #2: fails closed in isAccountStandingGood on DB errors and thrown exceptions, while permitting null missing accounts rows', async () => {
    const { isAccountStandingGood } = await import('../../apps/web/src/lib/verification/blue-star-service');

    const errorClient = {
      from: () => ({
        select: () => ({
          or: () => ({
            maybeSingle: async () => ({ data: null, error: { message: 'connection timeout' } }),
          }),
        }),
      }),
    };
    expect(await isAccountStandingGood(errorClient, 'u-err')).toBe(false);

    const throwingClient = {
      from: () => {
        throw new Error('network failure');
      },
    };
    expect(await isAccountStandingGood(throwingClient, 'u-throw')).toBe(false);

    const missingRowClient = {
      from: () => ({
        select: () => ({
          or: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
          }),
        }),
      }),
    };
    expect(await isAccountStandingGood(missingRowClient, 'u-legacy')).toBe(true);
  });

  it('Important #3: blocks subscription Blue Star auto-grant while a pending handle/display_name re-review request exists', async () => {
    const { syncSubscriberBlueStar, grantVerification } = await import(
      '../../apps/web/src/lib/verification/blue-star-service'
    );

    let profileRow = {
      id: 'u-rereview',
      status: 'active',
      is_verified: false,
      is_official: false,
      verification_source: 'none',
      verification_category: null,
    };
    let bizRow = {
      id: 'biz-rereview',
      owner_id: 'u-rereview',
      is_verified: false,
      verification_source: 'none',
      deleted_at: null,
    };

    const mockSupabase = {
      from: (table: string) => {
        if (table === 'profiles') {
          return {
            select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: profileRow, error: null }) }) }),
            update: (payload: any) => ({
              eq: async () => {
                profileRow = { ...profileRow, ...payload };
                return { error: null };
              },
            }),
          };
        }
        if (table === 'businesses') {
          return {
            select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: bizRow, error: null }) }) }),
            update: (payload: any) => ({
              eq: async () => {
                bizRow = { ...bizRow, ...payload };
                return { error: null };
              },
            }),
          };
        }
        if (table === 'verification_requests') {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  eq: async () => ({
                    data: [{ id: 'vr-1', status: 'pending', trigger_reason: 'handle_change_rereview' }],
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        return {
          select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
        };
      },
    };

    const directGrant = await grantVerification(mockSupabase, {
      targetType: 'profile',
      targetId: 'u-rereview',
      source: 'subscription',
      category: 'business',
    });
    expect(directGrant.granted).toBe(false);
    expect(directGrant.rereviewBlocked).toBe(true);

    await syncSubscriberBlueStar(mockSupabase, {
      userId: 'u-rereview',
      businessId: 'biz-rereview',
      tierId: 'seller_pro',
      status: 'active',
    });
    expect(profileRow.is_verified).toBe(false);
    expect(bizRow.is_verified).toBe(false);
  });

  it('Important #4 & Minor Cleanups: verifies profile posts is_official join, dynamic Settings verification badge, MediaViewer OfficialBadge, QuotePostCard badges, and ProfileIdentityCard prop cleanup', () => {
    const profilePageSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/web/src/app/profile/[username]/page.tsx'),
      'utf8'
    );
    expect(profilePageSrc).toContain(
      'profiles:profiles!posts_author_id_fkey(display_name, username, avatar_url, is_verified, is_official)'
    );
    expect(profilePageSrc).not.toContain('isVerified={profileData.is_verified}');

    const identityCardSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/web/src/components/profile/profile-identity-card.tsx'),
      'utf8'
    );
    expect(identityCardSrc).not.toContain('isVerified?: boolean');

    const settingsViewSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/web/src/components/settings-view.tsx'),
      'utf8'
    );
    expect(settingsViewSrc).toContain('<OfficialBadge');
    expect(settingsViewSrc).toContain('<BlueStarBadge');
    expect(settingsViewSrc).toContain('Unverified · Verify →');

    const mediaViewerSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/web/src/components/media/tukubi-media-viewer.tsx'),
      'utf8'
    );
    expect(mediaViewerSrc).toContain('isOfficial?: boolean');
    expect(mediaViewerSrc).toContain('<OfficialBadge');

    const quoteCardSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/web/src/components/feed/quote-post-card.tsx'),
      'utf8'
    );
    expect(quoteCardSrc).toContain('<OfficialBadge');
    expect(quoteCardSrc).toContain('<BlueStarBadge');
  });
});
