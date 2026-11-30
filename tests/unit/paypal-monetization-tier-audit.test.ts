import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import * as paymentsPkg from '../../packages/payments/src/index';

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}));
import {
  CREATOR_PLATFORM_TIERS,
  hasCreatorEntitlement,
} from '../../packages/creator/src/index';

const {
  PayPalAdapter,
  CANONICAL_PAYPAL_PLANS,
  StripeAdapter,
  DEFAULT_CAPABILITY_RULES,
  PaymentPolicyEngine,
} = paymentsPkg;

describe('Sub-Project 3 Task 1 — Canonical Tiers, PayPal-Primary Routing, Env & Migration 00125', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  describe('1. PayPalAdapter plan resolution, environment override, product reuse & refund errors', () => {
    it('exports resolvePayPalPlanId from @caribbean/payments and resolves overrides before canonical defaults', () => {
      const resolvePayPalPlanId = (paymentsPkg as Record<string, unknown>).resolvePayPalPlanId as (
        tierOrPlanId: string
      ) => string;

      expect(typeof resolvePayPalPlanId).toBe('function');

      // Default canonical mappings
      expect(resolvePayPalPlanId('user_premium')).toBe(CANONICAL_PAYPAL_PLANS.user_premium);
      expect(resolvePayPalPlanId('creator_plus')).toBe(CANONICAL_PAYPAL_PLANS.creator_plus);
      expect(resolvePayPalPlanId('creator_pro')).toBe(CANONICAL_PAYPAL_PLANS.creator_pro);
      expect(resolvePayPalPlanId('seller_pro')).toBe(CANONICAL_PAYPAL_PLANS.seller_pro);
      expect(resolvePayPalPlanId('business_plus')).toBe(CANONICAL_PAYPAL_PLANS.business_plus);

      // Env overrides take precedence
      process.env.PAYPAL_PLAN_CREATOR_PLUS = 'P-OVERRIDE-CREATOR-PLUS';
      process.env.PAYPAL_PLAN_USER_PREMIUM = 'P-OVERRIDE-USER-PREMIUM';
      process.env.PAYPAL_PLAN_CREATOR_PRO = 'P-OVERRIDE-CREATOR-PRO';
      process.env.PAYPAL_PLAN_SELLER_PRO = 'P-OVERRIDE-SELLER-PRO';
      process.env.PAYPAL_PLAN_BUSINESS_PLUS = 'P-OVERRIDE-BUSINESS-PLUS';

      expect(resolvePayPalPlanId('creator_plus')).toBe('P-OVERRIDE-CREATOR-PLUS');
      expect(resolvePayPalPlanId('user_premium')).toBe('P-OVERRIDE-USER-PREMIUM');
      expect(resolvePayPalPlanId('creator_pro')).toBe('P-OVERRIDE-CREATOR-PRO');
      expect(resolvePayPalPlanId('seller_pro')).toBe('P-OVERRIDE-SELLER-PRO');
      expect(resolvePayPalPlanId('business_plus')).toBe('P-OVERRIDE-BUSINESS-PLUS');

      // Arbitrary custom PayPal plan ID passes through untouched
      expect(resolvePayPalPlanId('P-CUSTOM-CREATOR-999')).toBe('P-CUSTOM-CREATOR-999');
    });

    it('honors PAYPAL_ENVIRONMENT override ahead of NODE_ENV', async () => {
      (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
      process.env.PAYPAL_ENVIRONMENT = 'sandbox';

      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({ access_token: 'tok_123' }),
      } as Response).mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id: 'ORD_123',
          status: 'CREATED',
          links: [{ rel: 'approve', href: 'https://www.sandbox.paypal.com/checkoutnow?token=ORD_123' }],
        }),
      } as Response);

      const adapter = new PayPalAdapter({ clientId: 'cid', clientSecret: 'csec' });
      const res = await adapter.charge({
        amountMinor: 1000,
        currency: 'USD',
        idempotencyKey: 'idemp_env_1',
      });

      expect(res.success).toBe(true);
      expect(fetchSpy).toHaveBeenCalledWith(
        'https://api-m.sandbox.paypal.com/v1/oauth2/token',
        expect.anything()
      );
    });

    it('instantiates cleanly when global process is undefined (browser-safe guard)', () => {
      vi.stubGlobal('process', undefined);
      try {
        const adapter = new PayPalAdapter();
        expect(adapter.isConfigured).toBe(false);
        expect(adapter.providerName).toBe('paypal');
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('reuses PAYPAL_CREATOR_PRODUCT_ID in createBillingPlan when configured', async () => {
      process.env.PAYPAL_CREATOR_PRODUCT_ID = 'PROD_TUKUBI_CREATOR_SHARED';

      const fetchSpy = vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ access_token: 'tok_123' }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ id: 'P-NEW-CREATOR-PLAN' }),
        } as Response);

      const adapter = new PayPalAdapter({
        clientId: 'cid',
        clientSecret: 'csec',
        environment: 'sandbox',
      });

      const result = await adapter.createBillingPlan({
        name: 'Island Fan Club',
        priceMinor: 999,
        currency: 'USD',
        billingInterval: 'monthly',
      });

      expect(result.success).toBe(true);
      expect(result.providerPlanId).toBe('P-NEW-CREATOR-PLAN');
      expect(result.providerProductId).toBe('PROD_TUKUBI_CREATOR_SHARED');
      // Only token + billing plan POSTs; no /v1/catalogs/products call
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(fetchSpy).toHaveBeenNthCalledWith(
        2,
        'https://api-m.sandbox.paypal.com/v1/billing/plans',
        expect.objectContaining({
          body: expect.stringContaining('PROD_TUKUBI_CREATOR_SHARED'),
        })
      );
    });

    it('returns explicit failed status and errorMessage when refund() receives non-OK PayPal response', async () => {
      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ access_token: 'tok_123' }),
        } as Response)
        .mockResolvedValueOnce({
          ok: false,
          status: 422,
          json: async () => ({
            message: 'Capture has already been fully refunded',
            details: [{ description: 'The requested action could not be performed' }],
          }),
        } as Response);

      const adapter = new PayPalAdapter({
        clientId: 'cid',
        clientSecret: 'csec',
        environment: 'sandbox',
      });

      const res = await adapter.refund({
        providerTransactionId: 'CAP_123',
        amountMinor: 500,
        currency: 'USD',
        idempotencyKey: 'refund_1',
      });

      expect(res.success).toBe(false);
      expect(res.status).toBe('failed');
      expect(res.errorMessage).toContain('Capture has already been fully refunded');
    });
  });

  describe('2. PayPal-Primary Capability Routing & Stripe Feature Flag', () => {
    it('places paypal first ahead of stripe for all web product types while keeping store compliance', () => {
      const engine = new PaymentPolicyEngine(DEFAULT_CAPABILITY_RULES);

      const webProducts: Array<{
        productType: 'physical_goods' | 'event_ticket' | 'creator_tip' | 'digital_subscription' | 'business_ad';
        amountMinor: number;
      }> = [
        { productType: 'physical_goods', amountMinor: 2500 },
        { productType: 'event_ticket', amountMinor: 2500 },
        { productType: 'creator_tip', amountMinor: 500 },
        { productType: 'digital_subscription', amountMinor: 999 },
        { productType: 'business_ad', amountMinor: 1500 },
      ];

      for (const item of webProducts) {
        const decision = engine.decide({
          countryIso: 'JAM',
          platform: 'web',
          productType: item.productType,
          amountMinor: item.amountMinor,
          currency: 'USD',
        });
        expect(decision.compliant).toBe(true);
        expect(decision.permittedProviders[0]).toBe('paypal');
        expect(decision.permittedProviders).toContain('stripe');
      }

      // iOS and Android digital rules remain store-compliant
      const ios = engine.decide({
        countryIso: 'USA',
        platform: 'ios',
        productType: 'digital_subscription',
        amountMinor: 999,
      });
      expect(ios.permittedProviders).toEqual(['apple_pay']);

      const android = engine.decide({
        countryIso: 'JAM',
        platform: 'android',
        productType: 'digital_subscription',
        amountMinor: 999,
      });
      expect(android.permittedProviders).toEqual(['google_pay']);
    });

    it('exports isStripeFeatureEnabled() defaulting false unless ENABLE_STRIPE === "true"', () => {
      const isStripeFeatureEnabled = (paymentsPkg as Record<string, unknown>).isStripeFeatureEnabled as () => boolean;
      expect(typeof isStripeFeatureEnabled).toBe('function');

      delete process.env.ENABLE_STRIPE;
      expect(isStripeFeatureEnabled()).toBe(false);
      expect(StripeAdapter.isFeatureFlagEnabled()).toBe(false);

      process.env.ENABLE_STRIPE = 'false';
      expect(isStripeFeatureEnabled()).toBe(false);
      expect(StripeAdapter.isFeatureFlagEnabled()).toBe(false);

      process.env.ENABLE_STRIPE = 'true';
      expect(isStripeFeatureEnabled()).toBe(true);
      expect(StripeAdapter.isFeatureFlagEnabled()).toBe(true);

      // Direct StripeAdapter({ apiKey }) construction remains functional for unit tests
      const directAdapter = new StripeAdapter({ apiKey: 'sk_test_unit_check' });
      expect(directAdapter.isConfigured).toBe(true);
    });
  });

  describe('3. Canonical Creator Tiers Alignment (No unseeded creator_vip)', () => {
    it('aligns CREATOR_PLATFORM_TIERS strictly to free_starter, creator_plus, and creator_pro', () => {
      const tierKeys = Object.keys(CREATOR_PLATFORM_TIERS);
      expect(tierKeys).toEqual(['free_starter', 'creator_plus', 'creator_pro']);
      expect(CREATOR_PLATFORM_TIERS.free_starter.monthlyPriceMinor).toBe(0);
      expect(CREATOR_PLATFORM_TIERS.creator_plus.monthlyPriceMinor).toBe(999);
      expect(CREATOR_PLATFORM_TIERS.creator_pro.monthlyPriceMinor).toBe(2499);
      expect((CREATOR_PLATFORM_TIERS as Record<string, unknown>).creator_vip).toBeUndefined();
      expect(hasCreatorEntitlement('creator_pro', 'instant_settlement')).toBe(true);
    });
  });

  describe('4. Environment Example & Migration 00125 Hardening SQL', () => {
    it('documents PayPal environment, webhook ID, plan overrides, and ENABLE_STRIPE in .env.example', () => {
      const envExample = fs.readFileSync(path.resolve(process.cwd(), '.env.example'), 'utf8');
      expect(envExample).toContain('PAYPAL_ENVIRONMENT=sandbox');
      expect(envExample).toContain('PAYPAL_WEBHOOK_ID=');
      expect(envExample).toContain('ENABLE_STRIPE=false');
      expect(envExample).toContain('PAYPAL_PLAN_USER_PREMIUM=');
      expect(envExample).toContain('PAYPAL_PLAN_CREATOR_PLUS=');
      expect(envExample).toContain('PAYPAL_PLAN_CREATOR_PRO=');
      expect(envExample).toContain('PAYPAL_PLAN_SELLER_PRO=');
      expect(envExample).toContain('PAYPAL_PLAN_BUSINESS_PLUS=');
      expect(envExample).toContain('PAYPAL_CREATOR_PRODUCT_ID=');
    });

    it('contains migration 00125 locking down subscription RLS, creator_accounts columns, and payment_intents metadata', () => {
      const migrationPath = path.resolve(
        process.cwd(),
        'supabase/migrations/00125_paypal_monetization_and_tier_hardening.sql'
      );
      expect(fs.existsSync(migrationPath)).toBe(true);

      const sql = fs.readFileSync(migrationPath, 'utf8');

      // Drops client mutation policies
      expect(sql).toContain('DROP POLICY IF EXISTS "Subscriber manage subscription" ON public.commercial_subscriptions');
      expect(sql).toContain('DROP POLICY IF EXISTS "Subscribers create own subscription" ON public.subscriptions');
      expect(sql).toContain('DROP POLICY IF EXISTS "Subscribers cancel own subscription" ON public.subscriptions');
      expect(sql).toContain('DROP POLICY IF EXISTS "Business owners insert subscription" ON public.business_subscriptions');
      expect(sql).toContain('DROP POLICY IF EXISTS "Business owners update subscription" ON public.business_subscriptions');

      // Protects creator_accounts privileged columns via BEFORE INSERT OR UPDATE trigger
      expect(sql).toContain('protect_creator_account_privileged_columns');
      expect(sql).toContain('BEFORE INSERT OR UPDATE ON public.creator_accounts');
      expect(sql).toContain("TG_OP = 'INSERT'");
      expect(sql).toContain("current_user IN ('postgres', 'supabase_admin', 'service_role')");
      expect(sql).toContain("'management'");
      expect(sql).toContain('is_verified');
      expect(sql).toContain('kyc_status');
      expect(sql).toContain('payout_threshold_minor');

      // Extends payment_intents & creator_subscription_plans & subscriptions
      expect(sql).toContain('ALTER TABLE public.payment_intents');
      expect(sql).toContain('tier_id VARCHAR(60)');
      expect(sql).toContain('metadata JSONB NOT NULL DEFAULT');
      expect(sql).toContain('ALTER TABLE public.creator_subscription_plans');
      expect(sql).toContain('paypal_product_id TEXT');
      expect(sql).toContain('TYPE VARCHAR(80)');
      expect(sql).toContain('idx_subscriptions_paypal_sub_id');

      // Re-asserts canonical PayPal plan IDs in monetization_tier_configs
      expect(sql).toContain('P-24422210GR093024NNKUOD7I');
      expect(sql).toContain('P-5V708726CT8509016NKUOD7Q');
      expect(sql).toContain('P-66G91342833329842NKUOD7Q');
      expect(sql).toContain('P-8HW87778RJ695940XNKUOD7Y');
      expect(sql).toContain('P-21X48782YF5114038NKUOD7Y');
    });
  });
});

describe('Sub-Project 3 Task 2 — Hardened Checkout, Subscription Confirmation, Renewals, Payouts & Actions', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    vi.resetModules();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.doUnmock('next/server');
    vi.doUnmock('@/lib/supabase/server');
    vi.doUnmock('../../apps/web/src/lib/supabase/server');
    vi.doUnmock('@caribbean/payments');
    vi.restoreAllMocks();
  });

  describe('1. Shared Subscription Sync & Commission Helper', () => {
    it('parses pipe-delimited and legacy underscore-delimited custom_id formats', async () => {
      const { parseSubscriptionCustomId } = await import(
        '../../apps/web/src/lib/payments/subscription-sync'
      );

      expect(parseSubscriptionCustomId('tukubi|seller_pro|user-123|biz-456')).toEqual({
        kind: 'platform',
        tierId: 'seller_pro',
        userId: 'user-123',
        businessId: 'biz-456',
      });
      expect(parseSubscriptionCustomId('tukubi|creator_plus|user-123|none')).toEqual({
        kind: 'platform',
        tierId: 'creator_plus',
        userId: 'user-123',
        businessId: null,
      });
      expect(parseSubscriptionCustomId('creator|plan-abc|user-123')).toEqual({
        kind: 'creator',
        planId: 'plan-abc',
        userId: 'user-123',
      });
      // Legacy underscore formats
      expect(parseSubscriptionCustomId('tukubi_creator_pro_user-123')).toEqual({
        kind: 'platform',
        tierId: 'creator_pro',
        userId: 'user-123',
        businessId: null,
      });
      expect(parseSubscriptionCustomId('creator_plan-abc_user-123')).toEqual({
        kind: 'creator',
        planId: 'plan-abc',
        userId: 'user-123',
      });
      expect(parseSubscriptionCustomId('invalid')).toBeNull();
    });

    it('resolves creator tier code from active commercial_subscriptions', async () => {
      const { resolveCreatorTierCode } = await import(
        '../../apps/web/src/lib/payments/subscription-sync'
      );

      const mockDbFor = (tierId: string | null) => ({
        from: () => ({
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  order: () => ({
                    limit: () => ({
                      maybeSingle: async () => ({
                        data: tierId ? { tier_id: tierId } : null,
                        error: null,
                      }),
                    }),
                  }),
                  maybeSingle: async () => ({
                    data: tierId ? { tier_id: tierId } : null,
                    error: null,
                  }),
                }),
              }),
            }),
          }),
        }),
      });

      expect(await resolveCreatorTierCode(mockDbFor('creator_pro'), 'creator-1')).toBe('pro');
      expect(await resolveCreatorTierCode(mockDbFor('creator_plus'), 'creator-1')).toBe('plus');
      expect(await resolveCreatorTierCode(mockDbFor(null), 'creator-1')).toBe('free');
    });

    it('activates platform seller_pro subscription, syncs business_subscriptions, and settles ledger', async () => {
      const { activatePlatformSubscription } = await import(
        '../../apps/web/src/lib/payments/subscription-sync'
      );

      const upserts: Array<{ table: string; payload: any }> = [];
      const insertedTxs: any[] = [];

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
                      price_minor_monthly: 1499,
                      price_minor_annual: 14990,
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
                eq: () => ({
                  order: () => ({
                    limit: () => ({
                      maybeSingle: async () => ({ data: { id: 'biz-uuid-1' }, error: null }),
                    }),
                  }),
                }),
              }),
            };
          }
          if (table === 'commercial_subscriptions' || table === 'business_subscriptions') {
            return {
              upsert: async (payload: any) => {
                upserts.push({ table, payload });
                return { error: null };
              },
            };
          }
          if (table === 'payment_transactions') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: null, error: null }),
                  single: async () => ({ data: insertedTxs[0], error: null }),
                }),
              }),
              insert: (payload: any) => ({
                select: () => ({
                  single: async () => {
                    const row = { id: 'tx-plat-1', ...payload };
                    insertedTxs.push(row);
                    return { data: row, error: null };
                  },
                }),
              }),
              update: () => ({
                eq: () => ({
                  select: () => ({
                    single: async () => ({
                      data: { ...insertedTxs[0], status: 'COMPLETED' },
                      error: null,
                    }),
                  }),
                }),
              }),
            };
          }
          return {
            insert: async () => ({ error: null }),
            select: () => ({ eq: () => ({ single: async () => ({ data: insertedTxs[0], error: null }) }) }),
          };
        },
        rpc: async (_fn: string, args: any) => ({
          data: `ledger-${args?.p_account_type || 'acc'}`,
          error: null,
        }),
      };

      const res = await activatePlatformSubscription(mockSupabase, {
        tierId: 'seller_pro',
        userId: 'user-uuid-1',
        providerSubscriptionId: 'I-SUB-123',
      });

      expect(res.activated).toBe(true);
      const commUpsert = upserts.find((u) => u.table === 'commercial_subscriptions');
      const bizUpsert = upserts.find((u) => u.table === 'business_subscriptions');
      expect(commUpsert?.payload.status).toBe('active');
      expect(commUpsert?.payload.tier_id).toBe('seller_pro');
      expect(bizUpsert?.payload.business_id).toBe('biz-uuid-1');
      expect(bizUpsert?.payload.plan_id).toBe('seller_pro');
      expect(bizUpsert?.payload.status).toBe('active');
      expect(insertedTxs[0]?.idempotency_key).toBe('sub_act_I-SUB-123');
      expect(insertedTxs[0]?.gross_amount_minor).toBe(1499);
    });
  });

  describe('2. Checkout & Providers Route Hardening', () => {
    it('stores tier_id & metadata safely without passing non-UUID tierId into reference_id, and blocks disabled Stripe with 422', async () => {
      delete process.env.ENABLE_STRIPE;
      process.env.PAYPAL_CLIENT_ID = 'pp_cid';
      process.env.PAYPAL_CLIENT_SECRET = 'pp_sec';

      const insertedIntents: any[] = [];
      const mockSupabase = {
        from: (table: string) => {
          if (table === 'monetization_tier_configs') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: 'creator_plus',
                      name: 'Creator Plus',
                      price_minor_monthly: 999,
                      price_minor_annual: 9990,
                      currency: 'USD',
                      is_active: true,
                    },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === 'payment_intents') {
            return {
              insert: (payload: any) => {
                insertedIntents.push(payload);
                return {
                  select: () => ({
                    single: async () => ({ data: { id: '11111111-1111-4111-8111-111111111111', ...payload }, error: null }),
                  }),
                };
              },
              update: () => ({ eq: async () => ({ error: null }) }),
            };
          }
          return { select: () => ({}) };
        },
      };

      vi.doMock('next/server', () => ({
        NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) },
      }));
      vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
        getCurrentUser: async () => ({ id: 'user-uuid-1', email: 'fan@tukubi.com' }),
        createServiceSupabaseClient: async () => mockSupabase,
      }));

      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: 'tok_1' }) } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            id: 'ORD_999',
            status: 'CREATED',
            links: [{ rel: 'approve', href: 'https://www.sandbox.paypal.com/checkoutnow?token=ORD_999' }],
          }),
        } as Response);

      const { POST } = await import('../../apps/web/src/app/api/payments/checkout/route');

      // 1. Explicit disabled Stripe returns 422
      const stripeReq = {
        json: async () => ({ tierId: 'creator_plus', provider: 'stripe' }),
        nextUrl: new URL('https://tukubi.com/api/payments/checkout'),
      } as any;
      const stripeRes = await POST(stripeReq);
      expect(stripeRes.status).toBe(422);

      // 2. Default checkout picks PayPal, sets reference_id = null, tier_id = 'creator_plus', and metadata
      const ppReq = {
        json: async () => ({ tierId: 'creator_plus', businessSlug: 'island-shop' }),
        nextUrl: new URL('https://tukubi.com/api/payments/checkout'),
      } as any;
      const ppRes = await POST(ppReq);
      expect(ppRes.status).toBe(200);
      const body = await ppRes.json();
      expect(body.provider).toBe('paypal');
      expect(insertedIntents[0].reference_id).toBeNull();
      expect(insertedIntents[0].tier_id).toBe('creator_plus');
      expect(insertedIntents[0].metadata).toMatchObject({
        productType: 'digital_subscription',
        tierId: 'creator_plus',
        businessSlug: 'island-shop',
      });
    });

    it('annotates /api/payments/providers with live isConfigured and PayPal isPrimary', async () => {
      delete process.env.ENABLE_STRIPE;
      process.env.STRIPE_SECRET_KEY = 'sk_test_123';
      process.env.PAYPAL_CLIENT_ID = 'pp_id';
      process.env.PAYPAL_CLIENT_SECRET = 'pp_sec';

      vi.doMock('next/server', () => ({
        NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) },
      }));

      const { GET } = await import('../../apps/web/src/app/api/payments/providers/route');
      const res = await GET();
      const data = await res.json();
      const paypal = data.providers.find((p: any) => p.id === 'paypal');
      const stripe = data.providers.find((p: any) => p.id === 'stripe');
      expect(paypal.isPrimary).toBe(true);
      expect(paypal.isConfigured).toBe(true);
      expect(stripe.isPrimary).toBe(false);
      expect(stripe.isConfigured).toBe(false);
    });
  });

  describe('3. Subscriptions Initiate & Confirm Route Hardening', () => {
    it('creates PayPal subscription with delimited custom_id and confirms active subscription via /confirm', async () => {
      process.env.PAYPAL_CLIENT_ID = 'pp_id';
      process.env.PAYPAL_CLIENT_SECRET = 'pp_sec';

      const commUpserts: any[] = [];
      const bizUpserts: any[] = [];
      const intentInserts: any[] = [];
      let lastInsertedTx: any = null;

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
                      price_minor_monthly: 1499,
                      price_minor_annual: 14990,
                      currency: 'USD',
                      paypal_plan_id: 'P-8HW87778RJ695940XNKUOD7Y',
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
                eq: () => ({
                  maybeSingle: async () => ({
                    data: { id: 'biz-111', owner_id: 'user-111' },
                    error: null,
                  }),
                  eq: () => ({
                    maybeSingle: async () => ({
                      data: { id: 'biz-111', owner_id: 'user-111' },
                      error: null,
                    }),
                  }),
                }),
              }),
            };
          }
          if (table === 'payment_intents') {
            return {
              insert: async (payload: any) => {
                intentInserts.push(payload);
                return { error: null };
              },
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: null, error: null }),
                }),
              }),
              update: () => ({ eq: async () => ({ error: null }) }),
            };
          }
          if (table === 'commercial_subscriptions') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: null, error: null }),
                }),
              }),
              upsert: async (payload: any) => {
                commUpserts.push(payload);
                return { error: null };
              },
            };
          }
          if (table === 'business_subscriptions') {
            return {
              upsert: async (payload: any) => {
                bizUpserts.push(payload);
                return { error: null };
              },
            };
          }
          if (table === 'subscriptions') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: null, error: null }),
                }),
              }),
            };
          }
          if (table === 'payment_transactions') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: null, error: null }),
                  single: async () => ({ data: lastInsertedTx, error: null }),
                }),
              }),
              insert: (payload: any) => ({
                select: () => ({
                  single: async () => {
                    lastInsertedTx = { id: 'tx-sub-1', ...payload };
                    return { data: lastInsertedTx, error: null };
                  },
                }),
              }),
              update: () => ({
                eq: () => ({
                  select: () => ({
                    single: async () => ({ data: { ...lastInsertedTx, status: 'COMPLETED' }, error: null }),
                  }),
                }),
              }),
            };
          }
          return { insert: async () => ({ error: null }) };
        },
        rpc: async (_fn: string, args: any) => ({
          data: `ledger-${args?.p_account_type || 'acc'}`,
          error: null,
        }),
      };

      vi.doMock('next/server', () => ({
        NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) },
      }));
      vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
        getCurrentUser: async () => ({ id: 'user-111', email: 'seller@tukubi.com' }),
        createServiceSupabaseClient: async () => mockSupabase,
      }));

      const fetchSpy = vi.spyOn(globalThis, 'fetch')
        // Initiate: token + create subscription
        .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: 'tok' }) } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            id: 'I-PP-SUB-999',
            status: 'APPROVAL_PENDING',
            links: [{ rel: 'approve', href: 'https://www.sandbox.paypal.com/webapps/billing/subscriptions?ba_token=BA_999' }],
          }),
        } as Response)
        // Confirm: token + get subscription
        .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: 'tok' }) } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            id: 'I-PP-SUB-999',
            status: 'ACTIVE',
            custom_id: 'tukubi|seller_pro|user-111|biz-111',
            billing_info: { next_billing_time: '2027-01-01T00:00:00Z' },
          }),
        } as Response);

      const { POST: initiateSub } = await import('../../apps/web/src/app/api/payments/subscriptions/route');
      const initRes = await initiateSub({
        json: async () => ({ tierId: 'seller_pro', businessSlug: 'island-shop' }),
        nextUrl: new URL('https://tukubi.com/api/payments/subscriptions'),
      } as any);
      expect(initRes.status).toBe(200);
      const initBody = await initRes.json();
      expect(initBody.providerSubscriptionId).toBe('I-PP-SUB-999');
      expect(commUpserts).toHaveLength(0);
      expect(intentInserts[0].status).toBe('requires_action');
      expect(intentInserts[0].idempotency_key).toBe('sub_init_I-PP-SUB-999');
      expect(fetchSpy).toHaveBeenNthCalledWith(
        2,
        'https://api-m.sandbox.paypal.com/v1/billing/subscriptions',
        expect.objectContaining({
          body: expect.stringContaining('tukubi|seller_pro|user-111|biz-111'),
        })
      );

      const { POST: confirmSub } = await import('../../apps/web/src/app/api/payments/subscriptions/confirm/route');
      const confRes = await confirmSub({
        json: async () => ({ subscriptionId: 'I-PP-SUB-999' }),
      } as any);
      expect(confRes.status).toBe(200);
      const confBody = await confRes.json();
      expect(confBody.success).toBe(true);
      expect(confBody.status).toBe('active');
      expect(commUpserts[0].status).toBe('active');
      expect(commUpserts[0].target_type).toBe('business');
      expect(commUpserts[0].target_id).toBe('biz-111');
      expect(bizUpserts[0].plan_id).toBe('seller_pro');
      expect(bizUpserts[0].business_id).toBe('biz-111');
    });
  });

  describe('4. Webhook Renewal (PAYMENT.SALE.COMPLETED), Creator Subs & EXPIRED', () => {
    it('handles PAYMENT.SALE.COMPLETED renewal extending period and crediting idempotent sub_sale_<id>', async () => {
      process.env.PAYPAL_CLIENT_ID = 'pp_id';
      process.env.PAYPAL_CLIENT_SECRET = 'pp_sec';
      process.env.PAYPAL_WEBHOOK_ID = 'WH_ID_123';

      const commUpdates: any[] = [];
      const bizUpdates: any[] = [];
      const recordedTxs: any[] = [];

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
                      id: 'comm-1',
                      subscriber_id: 'user-111',
                      tier_id: 'seller_pro',
                      billing_interval: 'monthly',
                      price_minor: 1499,
                      currency: 'USD',
                      current_period_end: '2026-12-01T00:00:00Z',
                    },
                    error: null,
                  }),
                }),
              }),
              update: (payload: any) => {
                commUpdates.push(payload);
                return { eq: async () => ({ error: null }) };
              },
            };
          }
          if (table === 'businesses') {
            return {
              select: () => ({
                eq: () => ({
                  order: () => ({
                    limit: () => ({
                      maybeSingle: async () => ({ data: { id: 'biz-111' }, error: null }),
                    }),
                  }),
                }),
              }),
            };
          }
          if (table === 'business_subscriptions') {
            return {
              upsert: async (payload: any) => {
                bizUpdates.push(payload);
                return { error: null };
              },
              update: (payload: any) => {
                bizUpdates.push(payload);
                return { eq: async () => ({ error: null }) };
              },
            };
          }
          if (table === 'subscriptions') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: null, error: null }),
                }),
              }),
            };
          }
          if (table === 'payment_transactions') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: null, error: null }),
                  single: async () => ({ data: recordedTxs[0], error: null }),
                }),
              }),
              insert: (payload: any) => ({
                select: () => ({
                  single: async () => {
                    const row = { id: 'tx-ren-1', ...payload };
                    recordedTxs.push(row);
                    return { data: row, error: null };
                  },
                }),
              }),
              update: () => ({
                eq: () => ({
                  select: () => ({
                    single: async () => ({ data: { ...recordedTxs[0], status: 'COMPLETED' }, error: null }),
                  }),
                }),
              }),
            };
          }
          return { insert: async () => ({ error: null }) };
        },
        rpc: async (_fn: string, args: any) => ({
          data: `ledger-${args?.p_account_type || 'acc'}`,
          error: null,
        }),
      };

      vi.doMock('next/server', () => ({
        NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) },
      }));
      vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
        createServiceSupabaseClient: async () => mockSupabase,
      }));

      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: 'tok' }) } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ verification_status: 'SUCCESS' }),
        } as Response);

      const { POST } = await import('../../apps/web/src/app/api/payments/webhooks/[provider]/route');
      const req = new Request('http://localhost/api/payments/webhooks/paypal', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'paypal-auth-algo': 'SHA256withRSA',
          'paypal-cert-url': 'https://api.sandbox.paypal.com/cert.pem',
          'paypal-transmission-id': 'trans_1',
          'paypal-transmission-sig': 'valid_sig',
          'paypal-transmission-time': '2026-11-29T20:00:00Z',
        },
        body: JSON.stringify({
          id: 'WH-RENEW-1',
          event_type: 'PAYMENT.SALE.COMPLETED',
          resource: {
            id: 'SALE_777',
            billing_agreement_id: 'I-PP-SUB-999',
            amount: { total: '14.99', currency: 'USD' },
          },
        }),
      });

      const res = await POST(req as never, { params: Promise.resolve({ provider: 'paypal' }) });
      expect(res.status).toBe(200);
      expect(commUpdates[0]?.status).toBe('active');
      expect(bizUpdates[0]?.status).toBe('active');
      expect(recordedTxs[0]?.idempotency_key).toBe('sub_sale_SALE_777');
      expect(recordedTxs[0]?.gross_amount_minor).toBe(1499);
    });

    it('handles BILLING.SUBSCRIPTION.EXPIRED across commercial_subscriptions, subscriptions, and business_subscriptions', async () => {
      process.env.PAYPAL_CLIENT_ID = 'pp_id';
      process.env.PAYPAL_CLIENT_SECRET = 'pp_sec';
      process.env.PAYPAL_WEBHOOK_ID = 'WH_ID_123';

      const updates: Array<{ table: string; payload: any }> = [];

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
                    data: { subscriber_id: 'user-111', tier_id: 'business_plus' },
                    error: null,
                  }),
                }),
              }),
              update: (payload: any) => {
                updates.push({ table, payload });
                return { eq: async () => ({ error: null }) };
              },
            };
          }
          if (table === 'businesses') {
            return {
              select: () => ({
                eq: () => ({
                  order: () => ({
                    limit: () => ({
                      maybeSingle: async () => ({ data: { id: 'biz-111' }, error: null }),
                    }),
                  }),
                }),
              }),
            };
          }
          if (table === 'subscriptions' || table === 'business_subscriptions') {
            return {
              update: (payload: any) => {
                updates.push({ table, payload });
                return { eq: async () => ({ error: null }) };
              },
            };
          }
          return { insert: async () => ({ error: null }) };
        },
      };

      vi.doMock('next/server', () => ({
        NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) },
      }));
      vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
        createServiceSupabaseClient: async () => mockSupabase,
      }));

      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: 'tok' }) } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ verification_status: 'SUCCESS' }),
        } as Response);

      const { POST } = await import('../../apps/web/src/app/api/payments/webhooks/[provider]/route');
      const req = new Request('http://localhost/api/payments/webhooks/paypal', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'paypal-auth-algo': 'SHA256withRSA',
          'paypal-cert-url': 'https://api.sandbox.paypal.com/cert.pem',
          'paypal-transmission-id': 'trans_2',
          'paypal-transmission-sig': 'valid_sig',
          'paypal-transmission-time': '2026-11-29T20:00:00Z',
        },
        body: JSON.stringify({
          id: 'WH-EXP-1',
          event_type: 'BILLING.SUBSCRIPTION.EXPIRED',
          resource: { id: 'I-PP-EXP-1' },
        }),
      });

      const res = await POST(req as never, { params: Promise.resolve({ provider: 'paypal' }) });
      expect(res.status).toBe(200);
      expect(updates.find((u) => u.table === 'commercial_subscriptions')?.payload.status).toBe('expired');
      expect(updates.find((u) => u.table === 'subscriptions')?.payload.status).toBe('expired');
      expect(updates.find((u) => u.table === 'business_subscriptions')?.payload.status).toBe('cancelled');
    });
  });

  describe('5. Server Action Payment Verification & Payout Schema Alignment', () => {
    it('rejects authenticated tipCreatorAction and subscribeToCreatorPlanAction without verified succeeded paymentIntentId', async () => {
      const mockServiceDb = {
        from: (table: string) => {
          if (table === 'creator_subscription_plans') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: 'plan-1',
                      creator_id: 'creator-2',
                      name: 'VIP',
                      price_minor: 999,
                      currency: 'USD',
                      billing_interval: 'monthly',
                      is_active: true,
                    },
                    error: null,
                  }),
                }),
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

      vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
        getCurrentUser: async () => ({ id: 'fan-1', email: 'fan@tukubi.com' }),
        createSupabaseServerClient: async () => mockServiceDb,
        createServiceSupabaseClient: async () => mockServiceDb,
      }));

      const { tipCreatorAction, subscribeToCreatorPlanAction } = await import(
        '../../apps/web/src/lib/creator/monetization-actions'
      );

      const tipRes = await tipCreatorAction({
        creatorId: 'creator-2',
        amountMinor: 500,
        currency: 'USD',
      });
      expect(tipRes.success).toBe(false);
      expect(tipRes.error).toMatch(/Payment verification required/i);

      const subRes = await subscribeToCreatorPlanAction({
        planId: 'plan-1',
      });
      expect(subRes.success).toBe(false);
      expect(subRes.error).toMatch(/Payment verification required/i);
    });

    it('computes CommissionEngine creator-tier fee (0% for creator_pro) on verified tipCreatorAction', async () => {
      const recordedTxs: any[] = [];
      let insertedTx: any = null;

      const mockServiceDb = {
        from: (table: string) => {
          if (table === 'payment_intents') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: 'intent-tip-1',
                      payer_id: 'fan-1',
                      creator_id: 'creator-pro-1',
                      product_type: 'creator_tip',
                      amount_minor: 2000,
                      currency: 'USD',
                      status: 'succeeded',
                      selected_provider: 'paypal',
                      provider_transaction_id: 'CAP_TIP_1',
                    },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === 'commercial_subscriptions') {
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    eq: () => ({
                      maybeSingle: async () => ({ data: { tier_id: 'creator_pro' }, error: null }),
                    }),
                  }),
                }),
              }),
            };
          }
          if (table === 'payment_transactions') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: null, error: null }),
                  single: async () => ({ data: insertedTx, error: null }),
                }),
              }),
              insert: (payload: any) => ({
                select: () => ({
                  single: async () => {
                    insertedTx = { id: 'tx-tip-pro-1', ...payload };
                    recordedTxs.push(insertedTx);
                    return { data: insertedTx, error: null };
                  },
                }),
              }),
              update: () => ({
                eq: () => ({
                  select: () => ({
                    single: async () => ({ data: { ...insertedTx, status: 'COMPLETED' }, error: null }),
                  }),
                }),
              }),
            };
          }
          return { insert: async () => ({ error: null }) };
        },
        rpc: async (_fn: string, args: any) => ({
          data: `ledger-${args?.p_account_type || 'acc'}`,
          error: null,
        }),
      };

      vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
        getCurrentUser: async () => ({ id: 'fan-1', email: 'fan@tukubi.com' }),
        createSupabaseServerClient: async () => mockServiceDb,
        createServiceSupabaseClient: async () => mockServiceDb,
      }));

      const { tipCreatorAction } = await import(
        '../../apps/web/src/lib/creator/monetization-actions'
      );

      const res = await tipCreatorAction({
        creatorId: 'creator-pro-1',
        amountMinor: 2000,
        currency: 'USD',
        paymentIntentId: 'intent-tip-1',
      });

      expect(res.success).toBe(true);
      expect(recordedTxs[0]?.platform_fee_minor).toBe(0);
      expect(recordedTxs[0]?.net_amount_minor).toBe(2000);
    });

    it('uses 00011 payouts schema columns and ensure_ledger_account UUIDs in /api/payments/payouts', async () => {
      const payoutInserts: any[] = [];
      const ledgerInserts: any[] = [];
      const creatorUuid = '22222222-2222-4222-8222-222222222222';
      const creatorAccUuid = '33333333-3333-4333-8333-333333333333';

      const mockSupabase = {
        from: (table: string) => {
          if (table === 'creator_accounts') {
            return {
              select: () => ({
                or: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: creatorAccUuid,
                      profile_id: creatorUuid,
                      kyc_status: 'verified',
                      payout_threshold_minor: 5000,
                    },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === 'ledger_entries') {
            return {
              select: () => ({
                eq: async () => ({
                  data: [{ amount: 10000 }],
                  error: null,
                }),
              }),
              insert: async (rows: any[]) => {
                ledgerInserts.push(...rows);
                return { error: null };
              },
            };
          }
          if (table === 'payment_transactions') {
            return {
              insert: (payload: any) => ({
                select: () => ({
                  single: async () => ({
                    data: { id: '44444444-4444-4444-8444-444444444444', ...payload },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === 'payouts') {
            return {
              insert: (payload: any) => {
                payoutInserts.push(payload);
                return {
                  select: () => ({
                    single: async () => ({
                      data: { id: '55555555-5555-4555-8555-555555555555', ...payload },
                      error: null,
                    }),
                  }),
                };
              },
            };
          }
          return { select: () => ({}) };
        },
        rpc: async (_fn: string, args: any) => ({
          data: args.p_account_type === 'creator_pending'
            ? 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
            : 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          error: null,
        }),
      };

      vi.doMock('next/server', () => ({
        NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) },
      }));
      vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
        getStaffUser: async () => ({ id: 'admin-1', role: 'admin' }),
        createServiceSupabaseClient: async () => mockSupabase,
      }));

      const { POST } = await import('../../apps/web/src/app/api/payments/payouts/route');
      const res = await POST({
        json: async () => ({
          creatorId: creatorUuid,
          amount: 5000,
          currency: 'USD',
          payoutMethod: 'paypal',
        }),
      } as any);

      expect(res.status).toBe(200);
      expect(payoutInserts[0]).toMatchObject({
        creator_account_id: creatorAccUuid,
        amount_minor: 5000,
        currency: 'USD',
        provider: 'paypal',
        state: 'queued',
      });
      expect(payoutInserts[0].idempotency_key).toBeTruthy();
      expect(payoutInserts[0].creator_id).toBeUndefined();
      expect(ledgerInserts).toHaveLength(2);
      expect(ledgerInserts[0].amount + ledgerInserts[1].amount).toBe(0);
    });
  });

  describe('6. Financial Transactions & Admin Revenue 00083 Schema Queries', () => {
    it('selects valid 00083 payment_transactions columns without non-existent legacy columns', () => {
      const txPage = fs.readFileSync(
        path.resolve(process.cwd(), 'apps/web/src/app/financial-center/transactions/page.tsx'),
        'utf8'
      );
      expect(txPage).toContain('gross_amount_minor');
      expect(txPage).toContain('platform_fee_minor');
      expect(txPage).toContain('processing_fee_minor');
      expect(txPage).toContain('net_amount_minor');
      expect(txPage).not.toMatch(/select\([^)]*\bfee_amount_minor\b/);
      expect(txPage).not.toMatch(/select\([^)]*\bmodel_type\b/);

      const adminRev = fs.readFileSync(
        path.resolve(process.cwd(), 'apps/admin/src/app/revenue/page.tsx'),
        'utf8'
      );
      expect(adminRev).toContain('gross_amount_minor');
      expect(adminRev).toContain('platform_fee_minor');
      expect(adminRev).toContain('commercial_subscriptions');
      expect(adminRev).not.toMatch(/select\([^)]*\bfee_amount_minor\b/);
      expect(adminRev).not.toMatch(/select\([^)]*\bmodel_type\b/);
    });
  });

  describe('7. PayPal Capture Tier Resolution, Business Upgrade Gate & Connect Flag', () => {
    it('resolves non-UUID tier_id in /api/payments/paypal/capture and activates platform subscription', async () => {
      process.env.PAYPAL_CLIENT_ID = 'pp_id';
      process.env.PAYPAL_CLIENT_SECRET = 'pp_sec';

      const commUpserts: any[] = [];
      const intentUpdates: any[] = [];

      const mockSupabase = {
        from: (table: string) => {
          if (table === 'payment_intents') {
            return {
              select: () => ({
                eq: () => ({
                  single: async () => ({
                    data: {
                      id: '11111111-1111-4111-8111-111111111111',
                      payer_id: 'user-111',
                      product_type: 'digital_subscription',
                      reference_type: 'subscription',
                      reference_id: null,
                      tier_id: 'creator_plus',
                      metadata: { tierId: 'creator_plus', productType: 'digital_subscription' },
                      amount_minor: 999,
                      currency: 'USD',
                      status: 'requires_action',
                      provider_transaction_id: 'ORD_CAP_1',
                    },
                    error: null,
                  }),
                }),
              }),
              update: (payload: any) => {
                intentUpdates.push(payload);
                return { eq: async () => ({ error: null }) };
              },
            };
          }
          if (table === 'monetization_tier_configs') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: 'creator_plus',
                      account_category: 'creator',
                      price_minor_monthly: 999,
                      price_minor_annual: 9990,
                      currency: 'USD',
                    },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === 'commercial_subscriptions') {
            return {
              upsert: async (payload: any) => {
                commUpserts.push(payload);
                return { error: null };
              },
            };
          }
          if (table === 'payment_transactions') {
            return {
              select: () => ({
                eq: () => ({
                  single: async () => ({
                    data: {
                      id: 'tx-cap-1',
                      idempotency_key: 'settle_intent_11111111-1111-4111-8111-111111111111',
                      transaction_type: 'TUKUBI_SUBSCRIPTION',
                      status: 'PENDING',
                      payer_id: 'user-111',
                      gross_amount_minor: 999,
                      platform_fee_minor: 0,
                      processing_fee_minor: 0,
                      tax_minor: 0,
                      net_amount_minor: 999,
                      currency: 'USD',
                      provider: 'paypal',
                    },
                    error: null,
                  }),
                }),
              }),
              insert: (payload: any) => ({
                select: () => ({
                  single: async () => ({ data: { id: 'tx-cap-1', ...payload }, error: null }),
                }),
              }),
              update: () => ({
                eq: () => ({
                  select: () => ({
                    single: async () => ({ data: { id: 'tx-cap-1', status: 'COMPLETED' }, error: null }),
                  }),
                }),
              }),
            };
          }
          return { insert: async () => ({ error: null }) };
        },
        rpc: async (_fn: string, args: any) => ({
          data: `ledger-${args?.p_account_type || 'acc'}`,
          error: null,
        }),
      };

      vi.doMock('next/server', () => ({
        NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) },
      }));
      vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
        getCurrentUser: async () => ({ id: 'user-111' }),
        createServiceSupabaseClient: async () => mockSupabase,
      }));

      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: 'tok' }) } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            id: 'ORD_CAP_1',
            status: 'COMPLETED',
            purchase_units: [
              {
                payments: {
                  captures: [{ id: 'CAP_123', amount: { value: '9.99', currency_code: 'USD' } }],
                },
              },
            ],
          }),
        } as Response);

      const { POST } = await import('../../apps/web/src/app/api/payments/paypal/capture/route');
      const res = await POST({
        json: async () => ({ token: 'ORD_CAP_1', intentId: '11111111-1111-4111-8111-111111111111' }),
      } as any);

      expect(res.status).toBe(200);
      expect(intentUpdates[0]?.status).toBe('succeeded');
      expect(commUpserts[0]?.tier_id).toBe('creator_plus');
      expect(commUpserts[0]?.status).toBe('active');
    });

    it('gates Stripe Connect actions behind ENABLE_STRIPE and allows upgradeSellerPlanAction via active commercial_subscriptions', async () => {
      delete process.env.ENABLE_STRIPE;
      process.env.STRIPE_SECRET_KEY = 'sk_test_unused';

      const bizUpserts: any[] = [];
      const mockDb = {
        from: (table: string) => {
          if (table === 'businesses') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: { id: 'biz-1', owner_id: 'owner-1' }, error: null }),
                }),
              }),
            };
          }
          if (table === 'commercial_subscriptions') {
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    eq: () => ({
                      maybeSingle: async () => ({
                        data: { id: 'comm-1', status: 'active', tier_id: 'seller_pro', target_id: 'owner-1' },
                        error: null,
                      }),
                    }),
                  }),
                }),
              }),
            };
          }
          if (table === 'business_subscriptions') {
            return {
              upsert: async (payload: any) => {
                bizUpserts.push(payload);
                return { error: null };
              },
            };
          }
          return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) };
        },
      };

      vi.doMock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
      vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
        getCurrentUser: async () => ({ id: 'owner-1', email: 'owner@tukubi.com' }),
        createSupabaseServerClient: async () => mockDb,
        createServiceSupabaseClient: async () => mockDb,
      }));

      const { createStripeConnectOnboardingAction } = await import(
        '../../apps/web/src/lib/payments/connect-actions'
      );
      const connectRes = await createStripeConnectOnboardingAction();
      expect(connectRes.success).toBe(false);
      expect(connectRes.error).toMatch(/PayPal/i);

      const { upgradeSellerPlanAction } = await import('../../apps/web/src/lib/business/actions');
      const upgRes = await upgradeSellerPlanAction('island-shop', 'seller_pro');
      expect(upgRes.success).toBe(true);
      expect(bizUpserts[0]?.plan_id).toBe('seller_pro');
      expect(bizUpserts[0]?.status).toBe('active');
    });
  });

  describe('8. Reviewer Security Hardening Regression Suite (Criticals #1-#3 & Important #4-#5)', () => {
    it('Critical #1: blocks upgradeSellerPlanAction intent tier/price mismatch and replay across businesses', async () => {
      const mockDb = {
        from: (table: string) => {
          if (table === 'businesses') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: { id: 'biz-2', owner_id: 'owner-1' }, error: null }),
                }),
              }),
            };
          }
          if (table === 'monetization_tier_configs') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: { price_minor_monthly: 3999, price_minor_annual: 39990, currency: 'USD' },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === 'payment_intents') {
            return {
              select: () => ({
                eq: (_col: string, val: string) => ({
                  maybeSingle: async () => {
                    if (val === 'intent-wrong-tier') {
                      return {
                        data: {
                          id: 'intent-wrong-tier',
                          payer_id: 'owner-1',
                          product_type: 'digital_subscription',
                          tier_id: 'user_premium',
                          amount_minor: 499,
                          currency: 'USD',
                          status: 'succeeded',
                          metadata: { tierId: 'user_premium' },
                        },
                        error: null,
                      };
                    }
                    return {
                      data: {
                        id: 'intent-replayed',
                        payer_id: 'owner-1',
                        product_type: 'digital_subscription',
                        tier_id: 'business_plus',
                        amount_minor: 3999,
                        currency: 'USD',
                        status: 'succeeded',
                        metadata: { tierId: 'business_plus', businessSlug: 'island-shop-2' },
                      },
                      error: null,
                    };
                  },
                }),
              }),
            };
          }
          if (table === 'business_subscriptions') {
            return {
              select: () => ({
                eq: () => ({
                  neq: () => ({
                    maybeSingle: async () => ({ data: { business_id: 'biz-1' }, error: null }),
                  }),
                }),
              }),
            };
          }
          return {
            select: () => ({ eq: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) }) }),
          };
        },
      };

      vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
        getCurrentUser: async () => ({ id: 'owner-1', email: 'owner@tukubi.com' }),
        createSupabaseServerClient: async () => mockDb,
        createServiceSupabaseClient: async () => mockDb,
      }));

      const { upgradeSellerPlanAction } = await import('../../apps/web/src/lib/business/actions');

      const wrongTier = await upgradeSellerPlanAction('island-shop-2', 'business_plus', 'intent-wrong-tier');
      expect(wrongTier.success).toBe(false);
      expect(wrongTier.error).toMatch(/tier|plan|mismatch|verified/i);

      const replayed = await upgradeSellerPlanAction('island-shop-2', 'business_plus', 'intent-replayed');
      expect(replayed.success).toBe(false);
      expect(replayed.error).toMatch(/already|another business/i);
    });

    it('Critical #2: blocks cross-product/null-creator/currency intent reuse in tipCreatorAction & subscribeToCreatorPlanAction and requires creatorId in checkout tips', async () => {
      const mockDb = {
        from: (table: string) => {
          if (table === 'payment_intents') {
            return {
              select: () => ({
                eq: (_col: string, val: string) => ({
                  maybeSingle: async () => {
                    if (val === 'intent-null-creator') {
                      return {
                        data: {
                          id: 'intent-null-creator',
                          payer_id: 'fan-1',
                          creator_id: null,
                          product_type: 'creator_tip',
                          amount_minor: 500,
                          currency: 'USD',
                          status: 'succeeded',
                        },
                        error: null,
                      };
                    }
                    if (val === 'intent-wrong-product') {
                      return {
                        data: {
                          id: 'intent-wrong-product',
                          payer_id: 'fan-1',
                          creator_id: 'creator-2',
                          product_type: 'physical_goods',
                          amount_minor: 999,
                          currency: 'USD',
                          status: 'succeeded',
                        },
                        error: null,
                      };
                    }
                    return {
                      data: {
                        id: 'intent-wrong-currency',
                        payer_id: 'fan-1',
                        creator_id: 'creator-2',
                        product_type: 'creator_tip',
                        amount_minor: 500,
                        currency: 'JMD',
                        status: 'succeeded',
                      },
                      error: null,
                    };
                  },
                }),
              }),
            };
          }
          if (table === 'creator_subscription_plans') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: 'plan-1',
                      creator_id: 'creator-2',
                      name: 'VIP',
                      price_minor: 999,
                      currency: 'USD',
                      billing_interval: 'monthly',
                      is_active: true,
                    },
                    error: null,
                  }),
                }),
              }),
            };
          }
          return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) };
        },
      };

      vi.doMock('next/server', () => ({
        NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) },
      }));
      vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
        getCurrentUser: async () => ({ id: 'fan-1', email: 'fan@tukubi.com' }),
        createSupabaseServerClient: async () => mockDb,
        createServiceSupabaseClient: async () => mockDb,
      }));

      const { tipCreatorAction, subscribeToCreatorPlanAction } = await import(
        '../../apps/web/src/lib/creator/monetization-actions'
      );

      const nullCreatorTip = await tipCreatorAction({
        creatorId: 'creator-2',
        amountMinor: 500,
        currency: 'USD',
        paymentIntentId: 'intent-null-creator',
      });
      expect(nullCreatorTip.success).toBe(false);

      const wrongCurrencyTip = await tipCreatorAction({
        creatorId: 'creator-2',
        amountMinor: 500,
        currency: 'USD',
        paymentIntentId: 'intent-wrong-currency',
      });
      expect(wrongCurrencyTip.success).toBe(false);

      const wrongProductSub = await subscribeToCreatorPlanAction({
        planId: 'plan-1',
        paymentIntentId: 'intent-wrong-product',
      });
      expect(wrongProductSub.success).toBe(false);

      const { POST: checkoutPost } = await import('../../apps/web/src/app/api/payments/checkout/route');
      const tipCheckoutRes = await checkoutPost({
        json: async () => ({ productType: 'creator_tip', tipAmountMinor: 500 }),
        nextUrl: new URL('https://tukubi.com/api/payments/checkout'),
      } as any);
      expect(tipCheckoutRes.status).toBe(400);
    });

    it('Critical #3: verifies PayPal plan_id match and businessId ownership in subscription-sync & /confirm', async () => {
      process.env.PAYPAL_CLIENT_ID = 'pp_id';
      process.env.PAYPAL_CLIENT_SECRET = 'pp_sec';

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
                      price_minor_monthly: 1499,
                      price_minor_annual: 14990,
                      currency: 'USD',
                      paypal_plan_id: 'P-8HW87778RJ695940XNKUOD7Y',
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
                eq: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({ data: null, error: null }),
                  }),
                }),
              }),
            };
          }
          if (table === 'commercial_subscriptions' || table === 'subscriptions') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: null, error: null }),
                }),
              }),
              upsert: async () => {
                throw new Error('Should not upsert on plan_id mismatch');
              },
            };
          }
          return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) };
        },
      };

      const { resolveOwnedBusinessId, activatePlatformSubscription } = await import(
        '../../apps/web/src/lib/payments/subscription-sync'
      );

      // Foreign preferredBusinessId must NOT be returned
      const owned = await resolveOwnedBusinessId(mockSupabase, 'user-1', 'foreign-biz-999');
      expect(owned).toBeNull();

      // Mismatched providerPlanId must be rejected before any upsert
      const mismatchRes = await activatePlatformSubscription(mockSupabase, {
        tierId: 'seller_pro',
        userId: 'user-1',
        providerSubscriptionId: 'I-SUB-BAD',
        providerPlanId: 'P-CHEAP-OTHER-PLAN',
      });
      expect(mismatchRes.activated).toBe(false);
      expect(mismatchRes.error).toMatch(/plan_id mismatch/i);

      vi.doMock('next/server', () => ({
        NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) },
      }));
      vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
        getCurrentUser: async () => ({ id: 'user-1' }),
        createServiceSupabaseClient: async () => mockSupabase,
      }));
      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: 'tok' }) } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            id: 'I-SUB-BAD',
            status: 'ACTIVE',
            plan_id: 'P-CHEAP-OTHER-PLAN',
            custom_id: 'tukubi|seller_pro|user-1|none',
          }),
        } as Response);

      const { POST: confirmPost } = await import(
        '../../apps/web/src/app/api/payments/subscriptions/confirm/route'
      );
      const confRes = await confirmPost({
        json: async () => ({ subscriptionId: 'I-SUB-BAD' }),
      } as any);
      expect(confRes.status).toBe(400);
    });

    it('Important #4: handles 23505 race in recordTransaction and fulfills subscriptions on PAYMENT.CAPTURE.COMPLETED webhook', async () => {
      const { TransactionLedgerService } = await import('../../packages/payments/src/transaction-service');
      const existingRow = {
        id: 'tx-existing-23505',
        idempotency_key: 'settle_intent_race',
        transaction_type: 'TUKUBI_SUBSCRIPTION',
        status: 'COMPLETED',
        provider: 'paypal',
        gross_amount_minor: 999,
        platform_fee_minor: 0,
        processing_fee_minor: 0,
        tax_minor: 0,
        net_amount_minor: 999,
        currency: 'USD',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      const raceSupabase = {
        from: () => ({
          insert: () => ({
            select: () => ({
              single: async () => ({ data: null, error: { code: '23505', message: 'duplicate key' } }),
            }),
          }),
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: existingRow, error: null }),
            }),
          }),
        }),
      };

      const ledgerService = new TransactionLedgerService();
      const tx = await ledgerService.recordTransaction(raceSupabase, {
        idempotencyKey: 'settle_intent_race',
        transactionType: 'TUKUBI_SUBSCRIPTION',
        provider: 'paypal',
        grossAmountMinor: 999,
      });
      expect(tx.id).toBe('tx-existing-23505');

      // Also verify webhook PAYMENT.CAPTURE.COMPLETED calls fulfillCapturedSubscriptionIntent
      process.env.PAYPAL_CLIENT_ID = 'pp_id';
      process.env.PAYPAL_CLIENT_SECRET = 'pp_sec';
      process.env.PAYPAL_WEBHOOK_ID = 'WH_ID_123';

      const commUpserts: any[] = [];
      let txRow: any = null;
      const whSupabase = {
        from: (table: string) => {
          if (table === 'payment_webhooks') {
            return {
              insert: async () => ({ error: null }),
              update: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }),
            };
          }
          if (table === 'payment_intents') {
            return {
              select: () => ({
                or: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: '11111111-1111-4111-8111-111111111111',
                      payer_id: 'user-cap-wh',
                      product_type: 'digital_subscription',
                      reference_type: 'subscription',
                      reference_id: null,
                      tier_id: 'user_premium',
                      metadata: { tierId: 'user_premium' },
                      amount_minor: 499,
                      currency: 'USD',
                      status: 'requires_action',
                    },
                    error: null,
                  }),
                }),
              }),
              update: () => ({ eq: async () => ({ error: null }) }),
            };
          }
          if (table === 'monetization_tier_configs') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: { id: 'user_premium', account_category: 'user', price_minor_monthly: 499, currency: 'USD' },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === 'commercial_subscriptions') {
            return {
              upsert: async (payload: any) => {
                commUpserts.push(payload);
                return { error: null };
              },
            };
          }
          if (table === 'payment_transactions') {
            return {
              select: () => ({
                eq: () => ({
                  single: async () => ({ data: txRow, error: null }),
                }),
              }),
              insert: (payload: any) => ({
                select: () => ({
                  single: async () => {
                    txRow = { id: 'tx-wh-cap-1', ...payload };
                    return { data: txRow, error: null };
                  },
                }),
              }),
              update: () => ({
                eq: () => ({
                  select: () => ({
                    single: async () => ({ data: { ...txRow, status: 'COMPLETED' }, error: null }),
                  }),
                }),
              }),
            };
          }
          return { insert: async () => ({ error: null }) };
        },
        rpc: async (_fn: string, args: any) => ({
          data: `ledger-${args?.p_account_type || 'acc'}`,
          error: null,
        }),
      };

      vi.doMock('next/server', () => ({
        NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) },
      }));
      vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
        createServiceSupabaseClient: async () => whSupabase,
      }));
      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: 'tok' }) } as Response)
        .mockResolvedValueOnce({ ok: true, json: async () => ({ verification_status: 'SUCCESS' }) } as Response);

      const { POST: webhookPost } = await import(
        '../../apps/web/src/app/api/payments/webhooks/[provider]/route'
      );
      const res = await webhookPost(
        new Request('http://localhost/api/payments/webhooks/paypal', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'paypal-auth-algo': 'SHA256withRSA',
            'paypal-cert-url': 'https://api.sandbox.paypal.com/cert.pem',
            'paypal-transmission-id': 'trans_cap_1',
            'paypal-transmission-sig': 'valid_sig',
            'paypal-transmission-time': '2026-11-29T20:00:00Z',
          },
          body: JSON.stringify({
            id: 'WH-CAP-SUB-1',
            event_type: 'PAYMENT.CAPTURE.COMPLETED',
            resource: {
              id: 'CAP_WH_1',
              custom_id: '11111111-1111-4111-8111-111111111111',
              amount: { value: '4.99', currency_code: 'USD' },
            },
          }),
        }) as never,
        { params: Promise.resolve({ provider: 'paypal' }) }
      );
      expect(res.status).toBe(200);
      expect(commUpserts[0]?.tier_id).toBe('user_premium');
      expect(commUpserts[0]?.status).toBe('active');
    });

    it('Important #5: enforces idempotency check first and reverses ledger debit if PayPal payout fails in /api/payments/payouts', async () => {
      process.env.PAYPAL_CLIENT_ID = 'pp_id';
      process.env.PAYPAL_CLIENT_SECRET = 'pp_sec';

      const creatorUuid = '22222222-2222-4222-8222-222222222222';
      const creatorAccUuid = '33333333-3333-4333-8333-333333333333';
      const ledgerInserts: any[] = [];
      const payoutUpdates: any[] = [];
      const orderEvents: string[] = [];

      // Case A: duplicate idempotencyKey returns existing payout without external call
      const dupSupabase = {
        from: (table: string) => {
          if (table === 'payouts') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: { id: 'existing-payout-1', state: 'paid', idempotency_key: 'dup_key_1' },
                    error: null,
                  }),
                }),
              }),
            };
          }
          return {};
        },
      };

      vi.doMock('next/server', () => ({
        NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) },
      }));
      vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
        getStaffUser: async () => ({ id: 'admin-1', role: 'admin' }),
        createServiceSupabaseClient: async () => dupSupabase,
      }));

      const { POST: payoutPost } = await import('../../apps/web/src/app/api/payments/payouts/route');
      const dupRes = await payoutPost({
        json: async () => ({
          creatorId: creatorUuid,
          amount: 5000,
          currency: 'USD',
          idempotencyKey: 'dup_key_1',
        }),
      } as any);
      expect(dupRes.status).toBe(200);
      const dupBody = await dupRes.json();
      expect(dupBody.duplicate).toBe(true);
      expect(dupBody.payout.id).toBe('existing-payout-1');

      // Case B: reserves ledger & payout BEFORE PayPal API call, and posts compensating reversal on failure
      vi.resetModules();
      const failSupabase = {
        from: (table: string) => {
          if (table === 'payouts') {
            return {
              select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
              insert: (payload: any) => {
                orderEvents.push('payout_insert');
                return {
                  select: () => ({
                    single: async () => ({
                      data: { id: 'payout-fail-1', ...payload },
                      error: null,
                    }),
                  }),
                };
              },
              update: (payload: any) => {
                payoutUpdates.push(payload);
                return { eq: async () => ({ error: null }) };
              },
            };
          }
          if (table === 'creator_accounts') {
            return {
              select: () => ({
                or: () => ({
                  maybeSingle: async () => ({
                    data: { id: creatorAccUuid, profile_id: creatorUuid, kyc_status: 'verified' },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === 'ledger_entries') {
            return {
              select: () => ({ eq: async () => ({ data: [{ amount: 10000 }], error: null }) }),
              insert: async (rows: any[]) => {
                orderEvents.push(`ledger_insert_${rows.length}`);
                ledgerInserts.push(...rows);
                return { error: null };
              },
            };
          }
          if (table === 'payment_transactions') {
            return {
              insert: () => ({
                select: () => ({
                  single: async () => ({ data: { id: '44444444-4444-4444-8444-444444444444' }, error: null }),
                }),
              }),
              update: () => ({ eq: async () => ({ error: null }) }),
            };
          }
          return {};
        },
        rpc: async (_fn: string, args: any) => ({
          data: args.p_account_type === 'creator_pending'
            ? 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
            : 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          error: null,
        }),
      };

      vi.doMock('next/server', () => ({
        NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) },
      }));
      vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
        getStaffUser: async () => ({ id: 'admin-1', role: 'admin' }),
        createServiceSupabaseClient: async () => failSupabase,
      }));
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
        orderEvents.push('paypal_fetch');
        return {
          ok: false,
          status: 500,
          json: async () => ({ message: 'PayPal batch outage' }),
        } as Response;
      });

      const { POST: payoutFailPost } = await import('../../apps/web/src/app/api/payments/payouts/route');
      const failRes = await payoutFailPost({
        json: async () => ({
          creatorId: creatorUuid,
          amount: 5000,
          currency: 'USD',
          recipientEmail: 'creator@island.com',
          idempotencyKey: 'payout_fail_key_1',
        }),
      } as any);
      expect(failRes.status).toBe(502);
      expect(orderEvents.indexOf('ledger_insert_2')).toBeLessThan(orderEvents.indexOf('paypal_fetch'));
      expect(ledgerInserts).toHaveLength(4); // 2 reserve + 2 reversal
      expect(ledgerInserts.reduce((s, r) => s + Number(r.amount), 0)).toBe(0);
      expect(payoutUpdates.some((u) => u.state === 'failed')).toBe(true);
    });
  });
});

describe('Sub-Project 3 Task 3 — PayPal Return Sync UI, Self-Serve Upgrade Drawer & Mobile Alignment', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.doUnmock('next/navigation');
    vi.doUnmock('next/link');
    vi.restoreAllMocks();
  });

  describe('1. PaypalReturnSync helper & component', () => {
    it('resolves capture, subscription, cancelled, and none actions accurately', async () => {
      const { resolvePayPalReturnAction } = await import(
        '../../apps/web/src/components/financial-center/paypal-return-sync'
      );

      expect(
        resolvePayPalReturnAction({
          mode: 'capture',
          intentId: 'intent_123',
          token: 'ORDER_ABC',
        })
      ).toEqual({
        type: 'capture',
        endpoint: '/api/payments/paypal/capture',
        payload: { token: 'ORDER_ABC', intentId: 'intent_123' },
      });

      expect(
        resolvePayPalReturnAction({
          mode: 'subscription',
          subscriptionId: 'I-SUB-XYZ',
          returnStatus: 'active',
        })
      ).toEqual({
        type: 'subscription',
        endpoint: '/api/payments/subscriptions/confirm',
        payload: { subscriptionId: 'I-SUB-XYZ' },
      });

      expect(
        resolvePayPalReturnAction({
          mode: 'capture',
          intentId: 'intent_123',
          token: 'ORDER_ABC',
          returnStatus: 'cancelled',
        })
      ).toEqual({
        type: 'cancelled',
        message: 'PayPal checkout was canceled. No charges were applied.',
      });

      expect(
        resolvePayPalReturnAction({
          mode: 'subscription',
          returnStatus: 'cancel',
        })
      ).toEqual({
        type: 'cancelled',
        message: 'PayPal checkout was canceled. No charges were applied.',
      });

      expect(resolvePayPalReturnAction({ mode: 'capture', intentId: 'intent_123' })).toEqual({
        type: 'none',
      });
      expect(resolvePayPalReturnAction({ mode: 'subscription' })).toEqual({ type: 'none' });
    });

    it('executes PayPal capture and subscription confirmation requests once with clear success/error feedback', async () => {
      const { resolvePayPalReturnAction, executePayPalReturnSync } = await import(
        '../../apps/web/src/components/financial-center/paypal-return-sync'
      );

      const captureFetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        json: async () => ({ success: true, captureId: 'CAP_1', status: 'succeeded' }),
      } as Response);

      const captureAction = resolvePayPalReturnAction({
        mode: 'capture',
        intentId: 'intent_1',
        token: 'ORD_1',
      });
      const captureRes = await executePayPalReturnSync(captureAction, captureFetch);
      expect(captureRes.status).toBe('success');
      expect(captureFetch).toHaveBeenCalledTimes(1);
      expect(captureFetch).toHaveBeenCalledWith(
        '/api/payments/paypal/capture',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ token: 'ORD_1', intentId: 'intent_1' }),
        })
      );

      const subFetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        json: async () => ({ success: true, status: 'active', tierId: 'creator_plus' }),
      } as Response);

      const subAction = resolvePayPalReturnAction({
        mode: 'subscription',
        subscriptionId: 'I-SUB-1',
      });
      const subRes = await executePayPalReturnSync(subAction, subFetch);
      expect(subRes.status).toBe('success');
      expect(subFetch).toHaveBeenCalledTimes(1);
      expect(subFetch).toHaveBeenCalledWith(
        '/api/payments/subscriptions/confirm',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ subscriptionId: 'I-SUB-1' }),
        })
      );

      const failFetch = vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 400,
        json: async () => ({ error: 'PayPal order capture was not completed' }),
      } as Response);
      const errRes = await executePayPalReturnSync(captureAction, failFetch);
      expect(errRes.status).toBe('error');
      expect(errRes.message).toContain('PayPal order capture was not completed');
    });

    it('renders accessible cancelled state and uses single-fire useRef guard with router.refresh()', async () => {
      const React = await import('../../apps/web/node_modules/react');
      const { renderToStaticMarkup } = await import('../../apps/web/node_modules/react-dom/server.js');
      const { AppRouterContext } = await import(
        '../../apps/web/node_modules/next/dist/shared/lib/app-router-context.shared-runtime.js'
      );
      const { default: PaypalReturnSync } = await import(
        '../../apps/web/src/components/financial-center/paypal-return-sync'
      );

      const routerMock = {
        back: vi.fn(),
        forward: vi.fn(),
        refresh: vi.fn(),
        push: vi.fn(),
        replace: vi.fn(),
        prefetch: vi.fn(),
      };

      const html = renderToStaticMarkup(
        React.createElement(
          AppRouterContext.Provider,
          { value: routerMock },
          React.createElement(PaypalReturnSync, {
            mode: 'capture',
            returnStatus: 'cancelled',
          })
        )
      );
      expect(html).toContain('role="status"');
      expect(html).toContain('PayPal checkout was canceled. No charges were applied.');
      expect(html).toContain('min-h-[44px]');

      const source = fs.readFileSync(
        path.resolve(process.cwd(), 'apps/web/src/components/financial-center/paypal-return-sync.tsx'),
        'utf8'
      );
      expect(source).toContain('lastTriggeredKeyRef');
      expect(source).toContain('router.refresh()');
      expect(source).toContain('role="alert"');
      expect(source).toContain('[mode, intentId, token, subscriptionId, returnStatus, router]');
    });
  });

  describe('2. SSR Return Pages Mounting <PaypalReturnSync />', () => {
    it('mounts PaypalReturnSync in transactions, ads, and subscriptions pages with Promise searchParams', () => {
      const txPage = fs.readFileSync(
        path.resolve(process.cwd(), 'apps/web/src/app/financial-center/transactions/page.tsx'),
        'utf8'
      );
      expect(txPage).toContain('PaypalReturnSync');
      expect(txPage).toContain('mode="capture"');
      expect(txPage).toContain('await searchParams');
      expect(txPage).toContain('params.intentId');
      expect(txPage).toContain('params.token');
      expect(txPage).toContain('params.status');

      const adsPage = fs.readFileSync(
        path.resolve(process.cwd(), 'apps/web/src/app/ads/page.tsx'),
        'utf8'
      );
      expect(adsPage).toContain('PaypalReturnSync');
      expect(adsPage).toContain('mode="capture"');
      expect(adsPage).toContain('await searchParams');
      expect(adsPage).toContain('params.checkout');

      const subsPage = fs.readFileSync(
        path.resolve(process.cwd(), 'apps/web/src/app/financial-center/subscriptions/page.tsx'),
        'utf8'
      );
      expect(subsPage).toContain('PaypalReturnSync');
      expect(subsPage).toContain('mode="subscription"');
      expect(subsPage).toContain('await searchParams');
      expect(subsPage).toContain('params.subscription_id');
      expect(subsPage).toContain('monetization_tier_configs');
      expect(subsPage).toContain(
        ".select('id, account_category, name, description, price_minor_monthly, price_minor_annual, currency, is_active')"
      );
      expect(subsPage).toContain('availableTiers');
      expect(subsPage).toContain('defaultBusinessSlug');
    });
  });

  describe('3. Self-Serve Upgrade UI (BusinessTierModal & SubscriptionsManager)', () => {
    it('initiates PayPal subscription checkout cleanly and surfaces server errors', async () => {
      const { startPayPalSubscriptionCheckout } = await import(
        '../../apps/web/src/lib/payments/client-subscription-checkout'
      );

      const okFetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: true,
          approvalUrl: 'https://www.sandbox.paypal.com/webapps/billing/subscriptions?ba_token=BA-123',
        }),
      } as Response);

      const okResult = await startPayPalSubscriptionCheckout(
        {
          tierId: 'seller_pro',
          businessSlug: 'island-spice',
          origin: 'https://tukubi.app',
        },
        okFetch
      );
      expect(okResult).toEqual({
        ok: true,
        approvalUrl: 'https://www.sandbox.paypal.com/webapps/billing/subscriptions?ba_token=BA-123',
      });
      expect(okFetch).toHaveBeenCalledWith(
        '/api/payments/subscriptions',
        expect.objectContaining({
          method: 'POST',
        })
      );
      expect(JSON.parse((okFetch.mock.calls[0][1] as RequestInit).body as string)).toEqual({
        tierId: 'seller_pro',
        businessSlug: 'island-spice',
        returnUrl: 'https://tukubi.app/financial-center/subscriptions?status=active',
        cancelUrl: 'https://tukubi.app/financial-center/subscriptions?status=cancelled',
      });

      const errFetch = vi.fn().mockResolvedValueOnce({
        ok: false,
        json: async () => ({ error: 'Tier configuration not found' }),
      } as Response);
      const errResult = await startPayPalSubscriptionCheckout(
        { tierId: 'creator_plus', origin: 'https://tukubi.app' },
        errFetch
      );
      expect(errResult).toEqual({
        ok: false,
        error: 'Tier configuration not found',
      });
    });

    it('rejects non-HTTPS and non-PayPal approvalUrl values while allowing official PayPal origins', async () => {
      const { startPayPalSubscriptionCheckout } = await import(
        '../../apps/web/src/lib/payments/client-subscription-checkout'
      );

      const invalidUrls = [
        'javascript:alert(1)',
        'http://www.paypal.com/webapps/billing/subscriptions?ba_token=BA-123',
        'https://evil.example/checkout',
        'https://notpaypal.com/checkout',
      ];

      for (const badUrl of invalidUrls) {
        const badFetch = vi.fn().mockResolvedValueOnce({
          ok: true,
          json: async () => ({ success: true, approvalUrl: badUrl }),
        } as Response);

        const res = await startPayPalSubscriptionCheckout(
          { tierId: 'seller_pro', origin: 'https://tukubi.app' },
          badFetch
        );
        expect(res).toEqual({
          ok: false,
          error: 'Invalid PayPal approval URL.',
        });
      }

      const validUrls = [
        'https://www.paypal.com/webapps/billing/subscriptions?ba_token=BA-LIVE',
        'https://www.sandbox.paypal.com/webapps/billing/subscriptions?ba_token=BA-SBX',
        'https://paypal.com/checkoutnow?token=ORD-1',
      ];

      for (const goodUrl of validUrls) {
        const goodFetch = vi.fn().mockResolvedValueOnce({
          ok: true,
          json: async () => ({ success: true, approvalUrl: goodUrl }),
        } as Response);

        const res = await startPayPalSubscriptionCheckout(
          { tierId: 'creator_pro', origin: 'https://tukubi.app' },
          goodFetch
        );
        expect(res).toEqual({
          ok: true,
          approvalUrl: goodUrl,
        });
      }
    });

    it('wires BusinessTierModal paid plans to PayPal checkout while keeping business_free on upgradeSellerPlanAction', () => {
      const modalSrc = fs.readFileSync(
        path.resolve(process.cwd(), 'apps/web/src/components/business-tier-modal.tsx'),
        'utf8'
      );
      expect(modalSrc).toContain("planId === 'business_free'");
      expect(modalSrc).toContain("upgradeSellerPlanAction(businessSlug, 'business_free')");
      expect(modalSrc).toContain('setSelectedPlan(planId)');
      expect(modalSrc).toContain('startPayPalSubscriptionCheckout');
      expect(modalSrc).toContain('Billed securely via PayPal');
      expect(modalSrc).toContain('min-h-[44px]');
    });

    it('renders all 5 canonical paid plans in SubscriptionsManager with backward-compatible 2-prop API', async () => {
      vi.doMock('next/link', () => ({
        default: ({ children, href, ...props }: any) => {
          const React = require('../../apps/web/node_modules/react');
          return React.createElement('a', { href, ...props }, children);
        },
      }));

      const React = await import('../../apps/web/node_modules/react');
      const { renderToStaticMarkup } = await import('../../apps/web/node_modules/react-dom/server.js');
      const { default: SubscriptionsManager, CANONICAL_PAID_PLATFORM_TIERS } = await import(
        '../../apps/web/src/components/financial-center/subscriptions-manager'
      );

      expect(CANONICAL_PAID_PLATFORM_TIERS.map((t) => t.id)).toEqual([
        'user_premium',
        'creator_plus',
        'creator_pro',
        'seller_pro',
        'business_plus',
      ]);
      expect(CANONICAL_PAID_PLATFORM_TIERS.map((t) => t.priceMinorMonthly)).toEqual([
        499, 999, 2499, 1499, 3999,
      ]);

      const html = renderToStaticMarkup(
        React.createElement(SubscriptionsManager, {
          platformSubscriptions: [],
          creatorSubscriptions: [],
        })
      );

      expect(html).toContain('Explore &amp; Upgrade TUKUBI Memberships');
      expect(html).toContain('TUKUBI Patron');
      expect(html).toContain('Creator Plus');
      expect(html).toContain('Creator Pro');
      expect(html).toContain('Seller Pro');
      expect(html).toContain('Business+');
      expect(html).toContain('Upgrade via PayPal');
      expect(html).toContain('min-h-[44px]');
    });
  });

  describe('4. Payment Methods Copy & Mobile Financial Center Alignment', () => {
    it('lists PayPal first in payment-methods-list.tsx', () => {
      const methodsSrc = fs.readFileSync(
        path.resolve(process.cwd(), 'apps/web/src/components/financial-center/payment-methods-list.tsx'),
        'utf8'
      );
      expect(methodsSrc).toContain('(PayPal, CX Pay, WiPay, and authorized card processors)');
    });

    it('defaults mobile FinancialCenterScreen selectedProvider to paypal while preserving store compliance', () => {
      const mobileSrc = fs.readFileSync(
        path.resolve(process.cwd(), 'apps/mobile/src/screens/FinancialCenterScreen.tsx'),
        'utf8'
      );
      expect(mobileSrc).toContain(
        "useState<'paypal' | 'wipay' | 'cxpay' | 'stripe'>('paypal')"
      );
      expect(mobileSrc).toContain("(['paypal', 'wipay', 'cxpay', 'stripe'] as const)");
      expect(mobileSrc).toContain('PayPal, verified Caribbean processors (WiPay, CX Pay)');
      expect(mobileSrc).toContain('Apple In-App Purchase / Google Play Billing');
    });
  });
});

describe('Sub-Project 3 Task 4 — Final Whole-Branch Audit Regression Suite (Findings #1–#10)', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    vi.resetModules();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.doUnmock('next/server');
    vi.doUnmock('next/cache');
    vi.doUnmock('../../apps/web/src/lib/supabase/server');
    vi.restoreAllMocks();
  });

  it('Finding #1: skips double period extension & double ledger credit on initial PAYMENT.SALE.COMPLETED within 20h of sub_act_<id>, while allowing >=20h renewals', async () => {
    process.env.PAYPAL_CLIENT_ID = 'pp_id';
    process.env.PAYPAL_CLIENT_SECRET = 'pp_sec';
    process.env.PAYPAL_WEBHOOK_ID = 'WH_ID_123';

    const commUpdates: any[] = [];
    const recordedTxs: any[] = [];
    const recentActIso = new Date(Date.now() - 60 * 1000).toISOString(); // 1 min ago

    const buildMockDb = (actCreatedAt: string) => ({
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
                    id: 'comm-1',
                    subscriber_id: 'user-111',
                    target_type: 'creator',
                    target_id: 'user-111',
                    tier_id: 'creator_plus',
                    billing_interval: 'monthly',
                    price_minor: 999,
                    currency: 'USD',
                    current_period_start: actCreatedAt,
                    current_period_end: new Date(new Date(actCreatedAt).getTime() + 30 * 86400000).toISOString(),
                  },
                  error: null,
                }),
              }),
            }),
            update: (payload: any) => {
              commUpdates.push(payload);
              return { eq: async () => ({ error: null }) };
            },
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
                  key === 'sub_act_I-PP-INIT-1'
                    ? { data: { id: 'tx-act-1', created_at: actCreatedAt }, error: null }
                    : { data: null, error: null },
                single: async () => ({ data: recordedTxs[0], error: null }),
              }),
            }),
            insert: (payload: any) => ({
              select: () => ({
                single: async () => {
                  const row = { id: 'tx-ren-2', ...payload };
                  recordedTxs.push(row);
                  return { data: row, error: null };
                },
              }),
            }),
            update: () => ({
              eq: () => ({
                select: () => ({
                  single: async () => ({ data: { ...recordedTxs[0], status: 'COMPLETED' }, error: null }),
                }),
              }),
            }),
          };
        }
        return { insert: async () => ({ error: null }) };
      },
      rpc: async (_fn: string, args: any) => ({
        data: `ledger-${args?.p_account_type || 'acc'}`,
        error: null,
      }),
    });

    vi.doMock('next/server', () => ({
      NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) },
    }));
    vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
      createServiceSupabaseClient: async () => buildMockDb(recentActIso),
    }));
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: 'tok' }) } as Response)
      .mockResolvedValueOnce({ ok: true, json: async () => ({ verification_status: 'SUCCESS' }) } as Response);

    const { POST } = await import('../../apps/web/src/app/api/payments/webhooks/[provider]/route');
    const initialSaleRes = await POST(
      new Request('http://localhost/api/payments/webhooks/paypal', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'paypal-auth-algo': 'SHA256withRSA',
          'paypal-cert-url': 'https://api.sandbox.paypal.com/cert.pem',
          'paypal-transmission-id': 'trans_init',
          'paypal-transmission-sig': 'valid_sig',
          'paypal-transmission-time': '2026-11-29T20:00:00Z',
        },
        body: JSON.stringify({
          id: 'WH-SALE-INIT-1',
          event_type: 'PAYMENT.SALE.COMPLETED',
          resource: {
            id: 'SALE_INIT_1',
            billing_agreement_id: 'I-PP-INIT-1',
            create_time: new Date().toISOString(),
            amount: { total: '9.99', currency: 'USD' },
          },
        }),
      }) as never,
      { params: Promise.resolve({ provider: 'paypal' }) }
    );

    expect(initialSaleRes.status).toBe(200);
    expect(commUpdates).toHaveLength(0);
    expect(recordedTxs).toHaveLength(0);

    // Real recurring renewal >= 20h later SHOULD extend and record
    vi.resetModules();
    const oldActIso = new Date(Date.now() - 30 * 86400000).toISOString();
    vi.doMock('next/server', () => ({
      NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) },
    }));
    vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
      createServiceSupabaseClient: async () => buildMockDb(oldActIso),
    }));
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: 'tok' }) } as Response)
      .mockResolvedValueOnce({ ok: true, json: async () => ({ verification_status: 'SUCCESS' }) } as Response);

    const { POST: postRenewal } = await import('../../apps/web/src/app/api/payments/webhooks/[provider]/route');
    const renewalRes = await postRenewal(
      new Request('http://localhost/api/payments/webhooks/paypal', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'paypal-auth-algo': 'SHA256withRSA',
          'paypal-cert-url': 'https://api.sandbox.paypal.com/cert.pem',
          'paypal-transmission-id': 'trans_ren',
          'paypal-transmission-sig': 'valid_sig',
          'paypal-transmission-time': '2026-12-29T20:00:00Z',
        },
        body: JSON.stringify({
          id: 'WH-SALE-REN-2',
          event_type: 'PAYMENT.SALE.COMPLETED',
          resource: {
            id: 'SALE_REN_2',
            billing_agreement_id: 'I-PP-INIT-1',
            create_time: new Date().toISOString(),
            amount: { total: '9.99', currency: 'USD' },
          },
        }),
      }) as never,
      { params: Promise.resolve({ provider: 'paypal' }) }
    );

    expect(renewalRes.status).toBe(200);
    expect(commUpdates).toHaveLength(1);
    expect(recordedTxs).toHaveLength(1);
    expect(recordedTxs[0].idempotency_key).toBe('sub_sale_SALE_REN_2');
  });

  it('Findings #2 & #8: avoids pre-approval trialing clobber, keys multi-business commercial_subscriptions cleanly, and scopes merchant page query', async () => {
    process.env.PAYPAL_CLIENT_ID = 'pp_id';
    process.env.PAYPAL_CLIENT_SECRET = 'pp_sec';

    const commUpserts: any[] = [];
    const intentInserts: any[] = [];
    const bizUpdates: Array<{ businessId: string; payload: any }> = [];
    let lastTx: any = null;

    const mockDb = {
      from: (table: string) => {
        if (table === 'monetization_tier_configs') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: 'seller_pro',
                    account_category: 'merchant',
                    price_minor_monthly: 1499,
                    price_minor_annual: 14990,
                    currency: 'USD',
                    is_active: true,
                    paypal_plan_id: 'P-8HW87778RJ695940XNKUOD7Y',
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
              eq: (_col: string, val: string) => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: { id: val, owner_id: 'user-multi' }, error: null }),
                }),
                maybeSingle: async () => ({
                  data: { id: val === 'biz-two-slug' ? 'biz-222' : 'biz-111', owner_id: 'user-multi' },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === 'payment_intents') {
          return {
            insert: async (payload: any) => {
              intentInserts.push(payload);
              return { error: null };
            },
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: 'pi-sub-init-1',
                    payer_id: 'user-multi',
                    tier_id: 'seller_pro',
                    reference_id: 'biz-222',
                    metadata: {
                      subscriptionFlow: 'paypal_billing',
                      tierId: 'seller_pro',
                      businessId: 'biz-222',
                      billingInterval: 'monthly',
                      targetType: 'business',
                      targetId: 'biz-222',
                    },
                  },
                  error: null,
                }),
              }),
            }),
            update: () => ({ eq: async () => ({ error: null }) }),
          };
        }
        if (table === 'commercial_subscriptions') {
          return {
            select: () => ({
              eq: (_col: string, val: string) => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: val,
                      subscriber_id: 'user-multi',
                      target_type: 'business',
                      target_id: 'biz-222',
                      tier_id: 'seller_pro',
                      payment_provider: 'paypal',
                      provider_subscription_id: 'I-MULTI-BIZ-2',
                    },
                    error: null,
                  }),
                }),
                maybeSingle: async () => ({ data: null, error: null }),
              }),
            }),
            upsert: async (payload: any) => {
              commUpserts.push(payload);
              return { error: null };
            },
            update: () => ({ eq: async () => ({ error: null }) }),
          };
        }
        if (table === 'business_subscriptions') {
          return {
            upsert: async (payload: any) => {
              bizUpdates.push({ businessId: payload.business_id, payload });
              return { error: null };
            },
            update: (payload: any) => ({
              eq: async (_col: string, bizId: string) => {
                bizUpdates.push({ businessId: bizId, payload });
                return { error: null };
              },
            }),
          };
        }
        if (table === 'subscriptions') {
          return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) };
        }
        if (table === 'payment_transactions') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: null, error: null }),
                single: async () => ({ data: lastTx, error: null }),
              }),
            }),
            insert: (payload: any) => ({
              select: () => ({
                single: async () => {
                  lastTx = { id: 'tx-multi-1', ...payload };
                  return { data: lastTx, error: null };
                },
              }),
            }),
            update: () => ({
              eq: () => ({
                select: () => ({
                  single: async () => ({ data: { ...lastTx, status: 'COMPLETED' }, error: null }),
                }),
              }),
            }),
          };
        }
        return { insert: async () => ({ error: null }) };
      },
      rpc: async (_fn: string, args: any) => ({
        data: `ledger-${args?.p_account_type || 'acc'}`,
        error: null,
      }),
    };

    vi.doMock('next/server', () => ({
      NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) },
    }));
    vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
      getCurrentUser: async () => ({ id: 'user-multi', email: 'multi@tukubi.com' }),
      createServiceSupabaseClient: async () => mockDb,
    }));
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: 'tok' }) } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id: 'I-MULTI-BIZ-2',
          status: 'APPROVAL_PENDING',
          links: [{ rel: 'approve', href: 'https://www.sandbox.paypal.com/webapps/billing/subscriptions?ba_token=BA_2' }],
        }),
      } as Response)
      .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: 'tok' }) } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id: 'I-MULTI-BIZ-2',
          status: 'ACTIVE',
          plan_id: 'P-8HW87778RJ695940XNKUOD7Y',
          custom_id: '', // forces ownership check via payment_intents fallback
        }),
      } as Response)
      .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: 'tok' }) } as Response)
      .mockResolvedValueOnce({ ok: true, status: 204, json: async () => ({}) } as Response);

    const { POST: initSub, DELETE: cancelSub } = await import(
      '../../apps/web/src/app/api/payments/subscriptions/route'
    );
    const initRes = await initSub({
      json: async () => ({ tierId: 'seller_pro', businessSlug: 'biz-two-slug' }),
      nextUrl: new URL('https://tukubi.com/api/payments/subscriptions'),
    } as any);
    expect(initRes.status).toBe(200);
    // Must NOT upsert commercial_subscriptions before PayPal approval
    expect(commUpserts).toHaveLength(0);
    expect(intentInserts[0]).toMatchObject({
      status: 'requires_action',
      selected_provider: 'paypal',
      provider_transaction_id: 'I-MULTI-BIZ-2',
      idempotency_key: 'sub_init_I-MULTI-BIZ-2',
      metadata: expect.objectContaining({
        targetType: 'business',
        targetId: 'biz-222',
        businessId: 'biz-222',
      }),
    });

    // Confirm uses payment_intents fallback ownership & keys commercial_subscriptions to business
    const { POST: confirmSub } = await import(
      '../../apps/web/src/app/api/payments/subscriptions/confirm/route'
    );
    const confRes = await confirmSub({
      json: async () => ({ subscriptionId: 'I-MULTI-BIZ-2' }),
    } as any);
    expect(confRes.status).toBe(200);
    expect(commUpserts[0]).toMatchObject({
      target_type: 'business',
      target_id: 'biz-222',
      status: 'active',
    });
    expect(bizUpdates[0].businessId).toBe('biz-222');

    // DELETE resolves exact target_id (biz-222) rather than first-created business
    const delRes = await cancelSub({
      json: async () => ({ subscriptionId: 'comm-biz-2' }),
    } as any);
    expect(delRes.status).toBe(200);
    expect(bizUpdates[1].businessId).toBe('biz-222');
    expect(bizUpdates[1].payload.status).toBe('cancelled');

    const merchantPageSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/web/src/app/financial-center/merchant/page.tsx'),
      'utf8'
    );
    expect(merchantPageSrc).toContain(".eq('business_id', business.id)");
  });

  it('Finding #3: migration 00125 explicitly repairs subscriptions_billing_source_check outside DO exception swallowing', () => {
    const sql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/00125_paypal_monetization_and_tier_hardening.sql'),
      'utf8'
    );
    expect(sql).toContain('DROP CONSTRAINT IF EXISTS subscriptions_billing_source_check');
    expect(sql).toContain(
      "ADD CONSTRAINT subscriptions_billing_source_check"
    );
    expect(sql).toContain("CHECK (billing_source IN ('user_wallet', 'stripe', 'paypal', 'apple_iap', 'google_play', 'card'))");
  });

  it('Finding #4: creates real pending_payment orders for product checkout, merges intentId into returnUrl, supports creatorHandle tips, and wires tip/unified modals to PayPal', async () => {
    process.env.PAYPAL_CLIENT_ID = 'pp_cid';
    process.env.PAYPAL_CLIENT_SECRET = 'pp_sec';

    const { validatePayPalRedirectUrl } = await import(
      '../../apps/web/src/lib/payments/client-subscription-checkout'
    );
    expect(validatePayPalRedirectUrl('https://www.paypal.com/checkoutnow?token=ORD_1')).toBe(
      'https://www.paypal.com/checkoutnow?token=ORD_1'
    );
    expect(validatePayPalRedirectUrl('https://evil.example/phish')).toBeNull();

    const tipModalSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/web/src/components/creator-tip-modal.tsx'),
      'utf8'
    );
    expect(tipModalSrc).toContain('/api/payments/checkout');
    expect(tipModalSrc).toContain('validatePayPalRedirectUrl');
    expect(tipModalSrc).toContain('Settled securely via PayPal with transparent creator tier commissions.');
    expect(tipModalSrc).not.toContain('tipCreatorAction(');

    const unifiedModalSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/web/src/components/unified-checkout-modal.tsx'),
      'utf8'
    );
    expect(unifiedModalSrc).toContain('validatePayPalRedirectUrl');
    expect(unifiedModalSrc).not.toContain('processingFeeMinor');
    expect(unifiedModalSrc).not.toContain("setSelectedMethod('card')");

    const insertedOrders: any[] = [];
    const insertedItems: any[] = [];
    const insertedIntents: any[] = [];
    const mockDb = {
      from: (table: string) => {
        if (table === 'products') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: 'prod-uuid-1',
                    title: 'Island Spice Box',
                    price_minor: 2500,
                    currency: 'USD',
                    product_kind: 'physical',
                    seller_id: 'seller-uuid-1',
                    is_active: true,
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === 'profiles') {
          return {
            select: () => ({
              ilike: () => ({
                maybeSingle: async () => ({ data: { id: 'creator-by-handle' }, error: null }),
              }),
            }),
          };
        }
        if (table === 'orders') {
          return {
            insert: (payload: any) => {
              insertedOrders.push(payload);
              return {
                select: () => ({
                  single: async () => ({ data: { id: '99999999-9999-4999-8999-999999999999', ...payload }, error: null }),
                }),
              };
            },
            delete: () => ({ eq: async () => ({ error: null }) }),
          };
        }
        if (table === 'order_items') {
          return {
            insert: async (payload: any) => {
              insertedItems.push(payload);
              return { error: null };
            },
          };
        }
        if (table === 'payment_intents') {
          return {
            insert: (payload: any) => {
              insertedIntents.push(payload);
              return {
                select: () => ({
                  single: async () => ({ data: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', ...payload }, error: null }),
                }),
              };
            },
            update: () => ({ eq: async () => ({ error: null }) }),
          };
        }
        return {};
      },
    };

    vi.doMock('next/server', () => ({
      NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) },
    }));
    vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
      getCurrentUser: async () => ({ id: 'buyer-1', email: 'buyer@tukubi.com' }),
      createServiceSupabaseClient: async () => mockDb,
    }));

    const fetchSpy = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: 'tok' }) } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id: 'ORD_MKT_1',
          status: 'CREATED',
          links: [{ rel: 'approve', href: 'https://www.sandbox.paypal.com/checkoutnow?token=ORD_MKT_1' }],
        }),
      } as Response)
      .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: 'tok' }) } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id: 'ORD_TIP_1',
          status: 'CREATED',
          links: [{ rel: 'approve', href: 'https://www.sandbox.paypal.com/checkoutnow?token=ORD_TIP_1' }],
        }),
      } as Response);

    const { POST } = await import('../../apps/web/src/app/api/payments/checkout/route');
    const orderRes = await POST({
      json: async () => ({
        productId: 'prod-uuid-1',
        quantity: 2,
        returnUrl: 'https://tukubi.com/financial-center/transactions?status=success',
      }),
      nextUrl: new URL('https://tukubi.com/api/payments/checkout'),
    } as any);

    const orderJson = await orderRes.json();
    expect(orderRes.status).toBe(200);
    expect(insertedOrders[0]).toMatchObject({
      buyer_id: 'buyer-1',
      status: 'pending_payment',
      subtotal_minor: 5000,
      total_minor: 5000,
    });
    expect(insertedItems[0]).toMatchObject({
      order_id: '99999999-9999-4999-8999-999999999999',
      product_id: 'prod-uuid-1',
      quantity: 2,
      line_total_minor: 5000,
    });
    expect(insertedIntents[0]).toMatchObject({
      reference_type: 'order',
      reference_id: '99999999-9999-4999-8999-999999999999',
    });
    // Ensure intentId was merged into caller-provided returnUrl sent to PayPal
    expect(String((fetchSpy.mock.calls[1][1] as RequestInit).body)).toContain(
      `intentId=${orderJson.intentId}`
    );

    const tipHandleRes = await POST({
      json: async () => ({
        productType: 'creator_tip',
        creatorHandle: '@soca_queen',
        tipAmountMinor: 1000,
      }),
      nextUrl: new URL('https://tukubi.com/api/payments/checkout'),
    } as any);
    expect(tipHandleRes.status).toBe(200);
    expect(insertedIntents[1].creator_id).toBe('creator-by-handle');
  });

  it('Finding #5: fails closed 401 on unauthenticated paypal/capture, rejects cross-origin returnUrl, and mounts PaypalReturnSync on /financial-center', async () => {
    vi.doMock('next/server', () => ({
      NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) },
    }));
    vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
      getCurrentUser: async () => null,
      createServiceSupabaseClient: async () => ({}),
    }));

    const { POST: capturePost } = await import('../../apps/web/src/app/api/payments/paypal/capture/route');
    const unauthRes = await capturePost({
      json: async () => ({ token: 'ORD_1', intentId: 'intent_1' }),
    } as any);
    expect(unauthRes.status).toBe(401);

    const { sanitizeReturnUrl } = await import('../../apps/web/src/lib/payments/return-url');
    expect(
      sanitizeReturnUrl(
        'https://evil.example/steal',
        'https://tukubi.com/financial-center/transactions?status=success',
        'https://tukubi.com'
      )
    ).toBe('https://tukubi.com/financial-center/transactions?status=success');
    expect(
      sanitizeReturnUrl(
        'https://tukubi.com/financial-center/transactions?status=success',
        'https://tukubi.com/fallback',
        'https://tukubi.com'
      )
    ).toBe('https://tukubi.com/financial-center/transactions?status=success');

    const fcPageSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/web/src/app/financial-center/page.tsx'),
      'utf8'
    );
    expect(fcPageSrc).toContain('PaypalReturnSync');
    expect(fcPageSrc).toContain('searchParams');
  });

  it('Finding #6 & #7: rejects unconfigured annual interval, inactive tiers/plans, $0 tiers, and cancels PayPal on business_free downgrade', async () => {
    process.env.PAYPAL_CLIENT_ID = 'pp_cid';
    process.env.PAYPAL_CLIENT_SECRET = 'pp_sec';

    let activeState = true;
    let monthlyPrice = 1499;
    const commUpdates: any[] = [];
    const bizUpserts: any[] = [];

    const mockDb = {
      from: (table: string) => {
        if (table === 'monetization_tier_configs') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: 'seller_pro',
                    account_category: 'merchant',
                    price_minor_monthly: monthlyPrice,
                    price_minor_annual: 14990,
                    currency: 'USD',
                    is_active: activeState,
                    paypal_plan_id: 'P-8HW87778RJ695940XNKUOD7Y',
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === 'creator_subscription_plans') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: 'plan-inactive',
                    creator_id: 'creator-1',
                    name: 'Paused',
                    price_minor: 500,
                    currency: 'USD',
                    is_active: false,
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
              eq: () => ({
                maybeSingle: async () => ({ data: { id: 'biz-1', owner_id: 'user-1' }, error: null }),
              }),
            }),
          };
        }
        if (table === 'commercial_subscriptions') {
          return {
            select: () => ({
              eq: () => ({
                in: () => ({
                  in: async () => ({
                    data: [
                      {
                        id: 'comm-active-1',
                        target_type: 'business',
                        target_id: 'biz-1',
                        provider_subscription_id: 'I-CANCEL-FREE',
                        payment_provider: 'paypal',
                        status: 'active',
                      },
                    ],
                    error: null,
                  }),
                }),
              }),
            }),
            update: (payload: any) => {
              commUpdates.push(payload);
              return { eq: async () => ({ error: null }) };
            },
          };
        }
        if (table === 'business_subscriptions') {
          return {
            upsert: async (payload: any) => {
              bizUpserts.push(payload);
              return { error: null };
            },
          };
        }
        return {};
      },
    };

    vi.doMock('next/server', () => ({
      NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) },
    }));
    vi.doMock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
    vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
      getCurrentUser: async () => ({ id: 'user-1', email: 'u@tukubi.com' }),
      createSupabaseServerClient: async () => mockDb,
      createServiceSupabaseClient: async () => mockDb,
    }));

    const { POST: subPost } = await import('../../apps/web/src/app/api/payments/subscriptions/route');
    const { POST: chkPost } = await import('../../apps/web/src/app/api/payments/checkout/route');

    // Annual without configured annual plan ID -> 400
    const annualRes = await subPost({
      json: async () => ({ tierId: 'seller_pro', billingInterval: 'annual' }),
      nextUrl: new URL('https://tukubi.com/api/payments/subscriptions'),
    } as any);
    expect(annualRes.status).toBe(400);

    // $0 tier -> 400
    monthlyPrice = 0;
    const freeRes = await subPost({
      json: async () => ({ tierId: 'seller_pro', billingInterval: 'monthly' }),
      nextUrl: new URL('https://tukubi.com/api/payments/subscriptions'),
    } as any);
    expect(freeRes.status).toBe(400);
    monthlyPrice = 1499;

    // Inactive tier -> 400 in both subscriptions and checkout
    activeState = false;
    const inactiveSubRes = await subPost({
      json: async () => ({ tierId: 'seller_pro' }),
      nextUrl: new URL('https://tukubi.com/api/payments/subscriptions'),
    } as any);
    expect(inactiveSubRes.status).toBe(400);

    const inactiveChkTier = await chkPost({
      json: async () => ({ tierId: 'seller_pro' }),
      nextUrl: new URL('https://tukubi.com/api/payments/checkout'),
    } as any);
    expect(inactiveChkTier.status).toBe(400);

    // Inactive creator plan -> 400 in both
    const inactiveSubPlan = await subPost({
      json: async () => ({ planId: 'plan-inactive' }),
      nextUrl: new URL('https://tukubi.com/api/payments/subscriptions'),
    } as any);
    expect(inactiveSubPlan.status).toBe(400);

    const inactiveChkPlan = await chkPost({
      json: async () => ({ planId: 'plan-inactive' }),
      nextUrl: new URL('https://tukubi.com/api/payments/checkout'),
    } as any);
    expect(inactiveChkPlan.status).toBe(400);

    // Downgrade to business_free cancels active PayPal subscription
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: 'tok' }) } as Response)
      .mockResolvedValueOnce({ ok: true, status: 204, json: async () => ({}) } as Response);

    const { upgradeSellerPlanAction } = await import('../../apps/web/src/lib/business/actions');
    const downgradeRes = await upgradeSellerPlanAction('my-biz', 'business_free');
    expect(downgradeRes.success).toBe(true);
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining('/v1/billing/subscriptions/I-CANCEL-FREE/cancel'),
      expect.objectContaining({ method: 'POST' })
    );
    expect(commUpdates[0]).toMatchObject({ status: 'canceled', cancel_at_period_end: false });
    expect(bizUpserts[0]).toMatchObject({ business_id: 'biz-1', plan_id: 'business_free' });
  });

  it('Finding #9: reserves pending payouts in requestCreatorPayoutAction, marks failed payment_transactions on payouts error, and treats APPROVED sub as 202 pending', async () => {
    process.env.PAYPAL_CLIENT_ID = 'pp_cid';
    process.env.PAYPAL_CLIENT_SECRET = 'pp_sec';

    const payoutInserts: any[] = [];
    const txUpdates: any[] = [];
    const mockDb = {
      from: (table: string) => {
        if (table === 'creator_accounts') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { id: '33333333-3333-4333-8333-333333333333', profile_id: '22222222-2222-4222-8222-222222222222', kyc_status: 'verified', payout_threshold_minor: 5000 },
                  error: null,
                }),
              }),
              or: () => ({
                maybeSingle: async () => ({
                  data: { id: '33333333-3333-4333-8333-333333333333', profile_id: '22222222-2222-4222-8222-222222222222', kyc_status: 'verified', payout_threshold_minor: 5000 },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === 'ledger_accounts') {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: { id: 'la-1', currency: 'USD' }, error: null }),
                }),
              }),
            }),
          };
        }
        if (table === 'ledger_entries') {
          return {
            select: () => ({
              eq: async () => ({ data: [{ amount: 12000, entry_type: 'CREDIT' }], error: null }),
            }),
          };
        }
        if (table === 'payouts') {
          return {
            select: () => ({
              eq: () => ({
                in: async () => ({ data: [{ amount_minor: 8000 }], error: null }),
              }),
            }),
            insert: (payload: any) => {
              payoutInserts.push(payload);
              return {
                select: () => ({
                  single: async () => ({ data: null, error: { code: '23514', message: 'constraint fail' } }),
                }),
              };
            },
          };
        }
        if (table === 'payment_transactions') {
          return {
            insert: () => ({
              select: () => ({
                single: async () => ({ data: { id: 'tx-cleanup-1' }, error: null }),
              }),
            }),
            update: (payload: any) => {
              txUpdates.push(payload);
              return { eq: async () => ({ error: null }) };
            },
          };
        }
        return {};
      },
      rpc: async (_fn: string, args: any) => ({
        data: `ledger-${args?.p_account_type || 'acc'}`,
        error: null,
      }),
    };

    vi.doMock('next/server', () => ({
      NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) },
    }));
    vi.doMock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
    vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
      getCurrentUser: async () => ({ id: '22222222-2222-4222-8222-222222222222' }),
      getStaffUser: async () => ({ id: 'admin-1', role: 'admin' }),
      createSupabaseServerClient: async () => mockDb,
      createServiceSupabaseClient: async () => mockDb,
    }));

    // 12000 available - 8000 already queued = 4000 withdrawable < 5000 threshold -> blocked!
    const { requestCreatorPayoutAction } = await import(
      '../../apps/web/src/lib/creator/monetization-actions'
    );
    const payoutActionRes = await requestCreatorPayoutAction(new FormData());
    expect(payoutActionRes.success).toBe(false);
    expect(payoutActionRes.error).toMatch(/40\.00/);
    expect(payoutInserts).toHaveLength(0);

    // payouts.insert non-23505 failure marks payment_transactions FAILED
    const { POST: payoutsPost } = await import('../../apps/web/src/app/api/payments/payouts/route');
    const payoutsRes = await payoutsPost({
      json: async () => ({
        creatorId: '22222222-2222-4222-8222-222222222222',
        amount: 5000,
        currency: 'USD',
      }),
    } as any);
    expect(payoutsRes.status).toBe(500);
    expect(txUpdates.some((u) => u.status === 'FAILED')).toBe(true);

    // confirm/route returns 202 pending on APPROVED without activating
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: 'tok' }) } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: 'I-APPROVED-ONLY', status: 'APPROVED' }),
      } as Response);

    const { POST: confirmPost } = await import(
      '../../apps/web/src/app/api/payments/subscriptions/confirm/route'
    );
    const confRes = await confirmPost({
      json: async () => ({ subscriptionId: 'I-APPROVED-ONLY' }),
    } as any);
    expect(confRes.status).toBe(202);
    const confJson = await confRes.json();
    expect(confJson.pending).toBe(true);
  });

  it('Finding #10 & Minor: filters system ledger accounts, fixes creator-hub ledger query, and aligns creator cancel status casing', () => {
    const fcOverviewSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/web/src/app/financial-center/page.tsx'),
      'utf8'
    );
    expect(fcOverviewSrc).toContain(".in(\"account_type\", [\"Payments_wallet\", \"creator_pending\"])");

    const fcTxSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/web/src/app/financial-center/transactions/page.tsx'),
      'utf8'
    );
    expect(fcTxSrc).toContain(".in('account_type', ['Payments_wallet', 'creator_pending'])");

    const creatorHubSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/web/src/app/creator-hub/page.tsx'),
      'utf8'
    );
    expect(creatorHubSrc).not.toContain('balance_minor');
    expect(creatorHubSrc).toContain('sumLedgerMinorUnits');

    const subsMgrSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/web/src/components/financial-center/subscriptions-manager.tsx'),
      'utf8'
    );
    expect(subsMgrSrc).toContain("status: 'cancelled'");
  });
});

