import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import * as paymentsPkg from '../../packages/payments/src/index';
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
