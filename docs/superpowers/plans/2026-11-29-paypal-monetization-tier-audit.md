# Sub-Project 3: PayPal Monetization & Tier Audit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make PayPal the primary, verified end-to-end payment and subscription engine across web and platform tiers, close all client/server monetization security bypasses, fix broken schema queries and renewal webhooks, unify tier catalogs around the 5 canonical PayPal Plan IDs, and add PayPal return capture + self-serve web upgrade UI.

**Architecture:** Three clean sequential tasks: (1) Canonical packages (`@caribbean/payments`, `@caribbean/creator`), PayPal-first capability routing, `.env.example`, and Supabase migration `00125` locking down subscription RLS & privileged creator columns; (2) API route, capture, webhook renewal (`PAYMENT.SALE.COMPLETED`), payout, server-action verification, and revenue query repairs; (3) Client PayPal return sync handlers, self-serve upgrade UI in `SubscriptionsManager` & `BusinessTierModal`, and mobile Financial Center PayPal-first default alignment. Zero mock/synthetic settlements; all financial mutations flow through double-entry ledger helpers with idempotency keys.

**Tech Stack:** TypeScript, Next.js 15 App Router, Supabase PostgreSQL + RLS, React Native / Expo, Vitest, `@caribbean/payments`, `@caribbean/creator`, `@caribbean/design-system`.

**Spec:** `docs/superpowers/specs/2026-11-29-paypal-monetization-tier-audit-design.md`

---

### Task 1: Canonical Tiers, PayPal-Primary Routing, Environment & Database Migration `00125`

**Files:**
- Modify: `packages/payments/src/adapters/paypal.ts`
- Modify: `packages/payments/src/adapters/stripe.ts`
- Modify: `packages/payments/src/capability-registry.ts`
- Modify: `packages/payments/src/index.ts` (re-exports if needed)
- Modify: `packages/creator/src/index.ts`
- Modify: `.env.example`
- Modify: `tests/unit/creator-media.test.ts`
- Modify: `tests/unit/phase10-creator-studio-monetization-certification.test.ts`
- Create: `supabase/migrations/00125_paypal_monetization_and_tier_hardening.sql`
- Create: `tests/unit/paypal-monetization-tier-audit.test.ts`

- [ ] **Step 1: Write failing tests first in `tests/unit/paypal-monetization-tier-audit.test.ts`**
  Cover:
  - `resolvePayPalPlanId` resolves env overrides (`PAYPAL_PLAN_CREATOR_PLUS`, etc.) before `CANONICAL_PAYPAL_PLANS` defaults and arbitrary custom `P-...` plan IDs cleanly.
  - `PayPalAdapter` honors `PAYPAL_ENVIRONMENT` (`'sandbox'` / `'live'`) override and returns descriptive `errorMessage` on failed `refund()`.
  - `DEFAULT_CAPABILITY_RULES` returns `'paypal'` FIRST (`permittedProviders[0] === 'paypal'`) for web `physical_goods`, `event_ticket`, `creator_tip`, `digital_subscription`, and `business_ad`, while keeping `'stripe'` permitted when enabled and preserving `'ios'` -> `['apple_pay']` and `'android'` -> `['google_pay']`.
  - `isStripeFeatureEnabled()` defaults `false` when `ENABLE_STRIPE !== 'true'` and `true` when `ENABLE_STRIPE === 'true'`.
  - `CREATOR_PLATFORM_TIERS` aligns strictly with `free_starter`, `creator_plus` ($9.99), and `creator_pro` ($24.99) without unseeded `creator_vip`.
  - Migration `supabase/migrations/00125_paypal_monetization_and_tier_hardening.sql` drops client write RLS policies on `commercial_subscriptions`, `subscriptions`, and `business_subscriptions`, adds `creator_accounts` privileged-column guard trigger, adds `payment_intents.tier_id` & `metadata`, adds `creator_subscription_plans.paypal_product_id`, and widens `subscriptions.tier`.

- [ ] **Step 2: Run Vitest on `tests/unit/paypal-monetization-tier-audit.test.ts` to verify RED**
  Run: `pnpm.cmd exec vitest run tests/unit/paypal-monetization-tier-audit.test.ts`

- [ ] **Step 3: Implement package, env, test, and migration changes**
  - In `packages/payments/src/adapters/paypal.ts`:
    - Add `PAYPAL_PLAN_ENV_MAP` mapping `'user_premium' | 'creator_plus' | 'creator_pro' | 'seller_pro' | 'business_plus'` to `PAYPAL_PLAN_USER_PREMIUM`, etc. Export `resolvePayPalPlanId(tierOrPlanId: string): string`.
    - Support `PAYPAL_ENVIRONMENT` (`sandbox` / `live`) in constructor before `NODE_ENV`.
    - Support optional `PAYPAL_CREATOR_PRODUCT_ID` in `createBillingPlan` so creator custom plans can reuse a catalog product when configured.
    - Return `{ success: false, ..., status: 'failed', errorMessage: refundData.message || ... }` when `!refundRes.ok` in `refund()`.
  - In `packages/payments/src/capability-registry.ts`:
    - Place `'paypal'` first before `'stripe'` in `DEFAULT_CAPABILITY_RULES` for `physical_goods`, `event_ticket`, `creator_tip`, `digital_subscription`, and `business_ad`. Keep `'ios'` and `'android'` store rules unchanged.
    - Export `isStripeFeatureEnabled(): boolean` checking `(typeof process !== 'undefined' && process.env?.ENABLE_STRIPE === 'true')`.
  - In `packages/payments/src/adapters/stripe.ts`:
    - Add static `StripeAdapter.isFeatureFlagEnabled(): boolean` delegating to `process.env?.ENABLE_STRIPE === 'true'` without breaking `new StripeAdapter({ apiKey }).isConfigured` for existing tests.
  - In `packages/creator/src/index.ts`:
    - Remove `'creator_vip'` from `CreatorPlatformTierId` & `CREATOR_PLATFORM_TIERS` (preserving `'free_starter' | 'creator_plus' | 'creator_pro'`); remove unused `'verified_creator_badge'` entitlement or keep cleanly separate for Sub-Project 4. Update `tests/unit/creator-media.test.ts` and `tests/unit/phase10-creator-studio-monetization-certification.test.ts` to test the aligned 3 canonical creator platform tiers (`free_starter`, `creator_plus`, `creator_pro`).
  - Update `.env.example` with `PAYPAL_ENVIRONMENT=sandbox`, `PAYPAL_WEBHOOK_ID=`, `ENABLE_STRIPE=false`, and optional `PAYPAL_PLAN_*` overrides.
  - Create `supabase/migrations/00125_paypal_monetization_and_tier_hardening.sql`:
    - Drop client mutation RLS policies (`"Subscriber manage subscription"` on `commercial_subscriptions`, `"Subscribers create own subscription"` and `"Subscribers cancel own subscription"` on `subscriptions`, `"Business owners insert subscription"` and `"Business owners update subscription"` on `business_subscriptions`). Add clean `SELECT`-only owner/admin policies where missing.
    - Add `protect_creator_account_privileged_columns` `BEFORE UPDATE` trigger on `public.creator_accounts` preventing non-service/non-admin callers from mutating `is_verified`, `kyc_status`, or `payout_threshold_minor`.
    - `ALTER TABLE public.payment_intents ADD COLUMN IF NOT EXISTS tier_id VARCHAR(60), ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;`
    - `ALTER TABLE public.creator_subscription_plans ADD COLUMN IF NOT EXISTS paypal_product_id TEXT;`
    - Alter `public.subscriptions`: widen `tier` to `VARCHAR(80)`, replace rigid `'basic'/'plus'/'pro'` check with safe non-empty length check, and add unique partial index on `paypal_subscription_id` (`WHERE paypal_subscription_id IS NOT NULL`).
    - Re-seed `monetization_tier_configs` live `paypal_plan_id` mappings idempotently.

- [ ] **Step 4: Run Vitest + typecheck to verify GREEN**
  Run: `pnpm.cmd exec vitest run tests/unit/paypal-monetization-tier-audit.test.ts tests/unit/payments.test.ts tests/unit/entitlements.test.ts tests/unit/commission-engine.test.ts tests/unit/creator-media.test.ts tests/unit/phase10-creator-studio-monetization-certification.test.ts tests/unit/publishing-draft-lifecycle.test.ts tests/unit/tukubi-payments-architecture.test.ts tests/unit/stripe-connect-payouts.test.ts; pnpm.cmd run typecheck`

- [ ] **Step 5: Commit Task 1**
  Commit message: `feat(payments): align canonical tiers, PayPal-primary routing, env config, and migration 00125`

---

### Task 2: Hardened Checkout, Subscription Confirmation, Renewal Webhooks, Payouts & Server Actions

**Files:**
- Modify: `apps/web/src/app/api/payments/checkout/route.ts`
- Modify: `apps/web/src/app/api/payments/providers/route.ts`
- Modify: `apps/web/src/app/api/payments/subscriptions/route.ts`
- Create: `apps/web/src/app/api/payments/subscriptions/confirm/route.ts`
- Modify: `apps/web/src/app/api/payments/paypal/capture/route.ts`
- Modify: `apps/web/src/app/api/payments/webhooks/[provider]/route.ts`
- Modify: `apps/web/src/app/api/payments/payouts/route.ts`
- Modify: `apps/web/src/lib/creator/monetization-actions.ts`
- Modify: `apps/web/src/lib/business/actions.ts`
- Modify: `apps/web/src/lib/payments/connect-actions.ts`
- Modify: `apps/web/src/app/financial-center/transactions/page.tsx`
- Modify: `apps/admin/src/app/revenue/page.tsx`
- Modify: `packages/payments/src/transaction-service.ts` (export helper or accept optional `sellerTierCode` resolution safely)
- Modify: `tests/unit/paypal-monetization-tier-audit.test.ts`

- [ ] **Step 1: Add failing unit tests in `tests/unit/paypal-monetization-tier-audit.test.ts`**
  Cover:
  - `/api/payments/checkout`: stores `tier_id` + `metadata` safely without passing non-UUID `tierId` into UUID `reference_id`; selects `'paypal'` over unenabled `'stripe'`; blocks explicit `'stripe'` when `ENABLE_STRIPE !== 'true'` with clear 422 message.
  - `/api/payments/subscriptions` & `/api/payments/subscriptions/confirm`: initiates PayPal subscription using `resolvePayPalPlanId`, embeds delimited `custom_id` (`tukubi|<tierId>|<userId>|<businessId>`), confirms active subscription via `getSubscription`, upserts `commercial_subscriptions` AND syncs `business_subscriptions` for `seller_pro`/`business_plus`, and records idempotent `sub_act_<subId>` ledger transaction.
  - `/api/payments/webhooks/[provider]`: parses `tukubi|...`, legacy `tukubi_...`, and `creator_...`; inserts creator subscription into `subscriptions` with `creator_account_id` + valid `tier` + `paypal_subscription_id`; handles `PAYMENT.SALE.COMPLETED` renewal extending period and crediting idempotent ledger transaction `sub_sale_<saleId>`; handles `BILLING.SUBSCRIPTION.EXPIRED`.
  - `tipCreatorAction` & `subscribeToCreatorPlanAction`: reject authenticated callers without a verified `succeeded` `paymentIntentId` (zero free synthetic credits/subscriptions!), while keeping all unauthenticated validation expectations in `tests/unit/creator-monetization-ledger.test.ts` intact.
  - `/api/payments/payouts` uses `00011` columns (`creator_account_id`, `provider`, `state`, `idempotency_key`) and `ensure_ledger_account`.
  - `apps/web/src/app/financial-center/transactions/page.tsx` and `apps/admin/src/app/revenue/page.tsx` select valid `00083` `payment_transactions` columns (`gross_amount_minor`, `platform_fee_minor`, `net_amount_minor`, `status`, `transaction_type`).

- [ ] **Step 2: Run Vitest on `tests/unit/paypal-monetization-tier-audit.test.ts` to verify RED**

- [ ] **Step 3: Implement backend route, webhook, server-action, and query repairs**
  - Update `apps/web/src/app/api/payments/checkout/route.ts`:
    - Validate UUID format before populating `reference_id`; store `tier_id: tierId || null` and `metadata: { productType: resolvedProductType, tierId: tierId || null, planId: planId || null, campaignId: campaignId || body.referenceId || null, businessSlug: body.businessSlug || null }`.
    - Enforce `isStripeFeatureEnabled()` check before allowing `selectedProvider === 'stripe'`; prefer `'paypal'` by default.
  - Update `apps/web/src/app/api/payments/providers/route.ts`:
    - Instantiate `ProviderRegistry`, attach live `isConfigured` (`adapter.isConfigured && (id !== 'stripe' || isStripeFeatureEnabled())`) and `isPrimary: id === 'paypal'`.
  - Update `apps/web/src/app/api/payments/subscriptions/route.ts` and create `apps/web/src/app/api/payments/subscriptions/confirm/route.ts`:
    - Support optional `businessSlug` & `billingInterval` (`'monthly' | 'annual'`); look up owned business when `seller_pro` / `business_plus` is chosen; format `customId` cleanly as `tukubi|${tier.id}|${user.id}|${ownedBusinessId || 'none'}` (and `creator|${plan.id}|${user.id}`).
    - Use `resolvePayPalPlanId(tier.paypal_plan_id || tier.id)` cleanly.
    - Add helper shared module `apps/web/src/lib/payments/subscription-sync.ts` (avoiding duplicated logic between `subscriptions/route.ts`, `subscriptions/confirm/route.ts`, and `webhooks/[provider]/route.ts`) that parses `custom_id` (`|`, `tukubi_`, `creator_` formats), activates `commercial_subscriptions` / `subscriptions` / `business_subscriptions`, and settles the double-entry ledger transaction with the creator's tier commission rate!
    - Implement `POST /api/payments/subscriptions/confirm` requiring signed-in `getCurrentUser()`, fetching subscription status from `PayPalAdapter.getSubscription(subscriptionId)`, verifying subscriber ownership via `custom_id` or existing `commercial_subscriptions.provider_subscription_id`, and calling the shared activation/settlement helper cleanly.
  - Update `apps/web/src/app/api/payments/paypal/capture/route.ts`:
    - Resolve non-UUID `tierId` from `intent.tier_id || intent.metadata?.tierId` safely, use shared activation helper, and resolve creator tier code for `settleTransaction`.
  - Update `apps/web/src/app/api/payments/webhooks/[provider]/route.ts`:
    - Delegate activation to `apps/web/src/lib/payments/subscription-sync.ts`; add `PAYMENT.SALE.COMPLETED` (extend `current_period_end`, sync `business_subscriptions`, settle `sub_sale_${saleId}`) and `BILLING.SUBSCRIPTION.EXPIRED` (mark `expired` in `commercial_subscriptions`, `subscriptions`, and `business_subscriptions`).
  - Update `apps/web/src/app/api/payments/payouts/route.ts`:
    - Require admin auth; look up creator `creator_accounts` (`id`, `kyc_status`, `profile_id`), compute balance via `sumLedgerMinorUnits`, call optional `PayPalAdapter.createPayout` if email provided & adapter configured, insert `public.payouts` with `00011` columns (`creator_account_id`, `amount_minor`, `currency`, `provider`, `state`, `idempotency_key`), and post double-entry ledger rows using `ensure_ledger_account` UUIDs.
  - Update `apps/web/src/lib/creator/monetization-actions.ts`:
    - Require `paymentIntentId` in `tipCreatorAction` & `subscribeToCreatorPlanAction` inputs cleanly (optional property on TS interface so existing tests compile), verify authenticated user -> validate input bounds -> require verified `payment_intents` row (`status === 'succeeded'`, `payer_id === user.id`, matching amount & target), compute platform fee via `CommissionEngine` using creator's active tier (`creator_free`/`creator_plus`/`creator_pro`), and record idempotent ledger/subscription state via service client. Preserve unauthenticated `'Sign in...'` early checks.
    - In `cancelCreatorSubscriptionAction`: look up `subscriptions` with `paypal_subscription_id`, invoke `PayPalAdapter.cancelSubscription()` when present, and update status via `createServiceSupabaseClient()`.
  - Update `apps/web/src/lib/business/actions.ts` (`upgradeSellerPlanAction`):
    - Use `createServiceSupabaseClient()` for `business_subscriptions` mutations after checking business ownership (`business.owner_id === user.id`); for paid plans accept either a verified `payment_intents` (`status === 'succeeded'`) OR active matching `commercial_subscriptions` (`status === 'active'`, `subscriber_id === user.id`, `tier_id === planId`).
  - Update `apps/web/src/lib/payments/connect-actions.ts`:
    - Gate `createStripeConnectOnboardingAction` with `isStripeFeatureEnabled()` clear guidance toward PayPal primary settlement when disabled.
  - Update `apps/web/src/app/financial-center/transactions/page.tsx` and `apps/admin/src/app/revenue/page.tsx`:
    - Fix column selection to `gross_amount_minor`, `platform_fee_minor`, `processing_fee_minor`, `net_amount_minor`, `status`, `transaction_type`, deriving `modelType` from `transaction_type`. Cleanly map `commercial_subscriptions` + `business_subscriptions` on Admin Revenue Center.

- [ ] **Step 4: Run Vitest + typecheck to verify GREEN**
  Run: `pnpm.cmd exec vitest run tests/unit/paypal-monetization-tier-audit.test.ts tests/unit/payments.test.ts tests/unit/creator-monetization-ledger.test.ts tests/unit/payment-webhook-routes.test.ts tests/unit/commission-engine.test.ts tests/unit/entitlements.test.ts tests/unit/tukubi-ads-paypal-production.test.ts tests/unit/tukubi-payments-architecture.test.ts tests/unit/stripe-connect-payouts.test.ts tests/unit/notifications-push-and-payments.test.ts tests/unit/production-readiness.test.ts; pnpm.cmd run typecheck`

- [ ] **Step 5: Commit Task 2**
  Commit message: `fix(payments): harden PayPal subscriptions, renewals, capture, payouts, RLS actions, and ledger queries`

---

### Task 3: PayPal Return Sync UI, Self-Serve Upgrade Drawer, & Mobile Alignment

**Files:**
- Create: `apps/web/src/components/financial-center/paypal-return-sync.tsx`
- Modify: `apps/web/src/app/financial-center/transactions/page.tsx`
- Modify: `apps/web/src/app/financial-center/subscriptions/page.tsx`
- Modify: `apps/web/src/app/ads/page.tsx`
- Modify: `apps/web/src/components/financial-center/subscriptions-manager.tsx`
- Modify: `apps/web/src/components/business-tier-modal.tsx`
- Modify: `apps/web/src/components/financial-center/payment-methods-list.tsx` (highlight PayPal first accurately)
- Modify: `apps/mobile/src/screens/FinancialCenterScreen.tsx`
- Modify: `tests/unit/paypal-monetization-tier-audit.test.ts`

- [ ] **Step 1: Write failing UI & mobile parity assertions in `tests/unit/paypal-monetization-tier-audit.test.ts`**
  Cover:
  - `PaypalReturnSync` handles `?token=...&intentId=...` (`POST /api/payments/paypal/capture`) and `?subscription_id=...` (`POST /api/payments/subscriptions/confirm`), renders loading/success/error states, and does not re-fire in an infinite loop.
  - `BusinessTierModal` paid options (`seller_pro`, `business_plus`) initiate `/api/payments/subscriptions` with `tierId` and `businessSlug`, while `business_free` calls `upgradeSellerPlanAction`.
  - `SubscriptionsManager` renders self-serve TUKUBI platform plans (`user_premium`, `creator_plus`, `creator_pro`, `seller_pro`, `business_plus`) wired to `POST /api/payments/subscriptions` with accessible `min-h-[44px]` CTA controls.
  - `apps/mobile/src/screens/FinancialCenterScreen.tsx` defaults `selectedProvider` to `'paypal'`, lists `'paypal'` first in provider chips, and leaves digital IAP / Play Billing compliance messaging intact.

- [ ] **Step 2: Run Vitest on `tests/unit/paypal-monetization-tier-audit.test.ts` to verify RED**

- [ ] **Step 3: Implement client return sync, Web upgrade UI, and Mobile alignment**
  - Create `apps/web/src/components/financial-center/paypal-return-sync.tsx` (`'use client'`, uses Island Vibes tokens, handles `mode: 'capture' | 'subscription'`, reads URL searchParams cleanly via `useSearchParams` or server props, prevents duplicate requests via ref/session guard, triggers `router.refresh()` on success, exposes crisp error/loading/success alert).
  - Mount `<PaypalReturnSync mode="capture" />` cleanly in `apps/web/src/app/financial-center/transactions/page.tsx` and `apps/web/src/app/ads/page.tsx` (`Suspense`-wrapped if using `useSearchParams` or passing `searchParams` props from Server Component — passing resolved `searchParams` props from Server Component is Next 15 best practice with zero `Suspense` boundary warnings!).
  - Mount `<PaypalReturnSync mode="subscription" />` cleanly in `apps/web/src/app/financial-center/subscriptions/page.tsx` passing `subscriptionId={params?.subscription_id}` + pass `monetization_tier_configs` catalog into `SubscriptionsManager`.
  - Update `apps/web/src/components/financial-center/subscriptions-manager.tsx`: add Island Vibes **Explore & Upgrade TUKUBI Plans** grid displaying canonical platform tiers (`TUKUBI Patron` `$4.99/mo`, `Creator Plus` `$9.99/mo`, `Creator Pro` `$24.99/mo`, `Seller Pro` `$14.99/mo`, `Business+` `$39.99/mo`), disabled active state for already-subscribed tiers, `min-h-[44px]` Upgrade via PayPal button triggering `POST /api/payments/subscriptions`, inline error/loading states, and redirect to `data.approvalUrl`.
  - Update `apps/web/src/components/business-tier-modal.tsx`: paid buttons (`seller_pro`, `business_plus`) call `POST /api/payments/subscriptions` with `{ tierId: planId, businessSlug }`, validate `approvalUrl`, and navigate to PayPal cleanly; `business_free` keeps `upgradeSellerPlanAction(businessSlug, 'business_free')`; update footer badge copy (`Billed securely via PayPal`, accessible `min-h-[44px]` buttons).
  - Update `apps/web/src/components/financial-center/payment-methods-list.tsx`: list PayPal first accurately (`PayPal, CX Pay, WiPay, and authorized card rails`).
  - Update `apps/mobile/src/screens/FinancialCenterScreen.tsx`: set initial `selectedProvider` state to `'paypal'` and order provider selection array `['paypal', 'wipay', 'cxpay', 'stripe']` cleanly, updating merchant payout copy to mention PayPal, WiPay, CX Pay first.

- [ ] **Step 4: Run Full Targeted Vitest Suite + Typecheck + Zero-Mock Audit**
  Run:
  `pnpm.cmd exec vitest run tests/unit/paypal-monetization-tier-audit.test.ts tests/unit/payments.test.ts tests/unit/commission-engine.test.ts tests/unit/entitlements.test.ts tests/unit/creator-media.test.ts tests/unit/creator-monetization-ledger.test.ts tests/unit/creator-platform-production.test.ts tests/unit/phase10-creator-studio-monetization-certification.test.ts tests/unit/payment-webhook-routes.test.ts tests/unit/publishing-draft-lifecycle.test.ts tests/unit/stripe-connect-payouts.test.ts tests/unit/tukubi-ads-paypal-production.test.ts tests/unit/tukubi-payments-architecture.test.ts tests/unit/mobile-hardening.test.ts tests/unit/mobile-screen-parity.test.ts tests/unit/production-readiness.test.ts; pnpm.cmd run typecheck; node scripts/audit-zero-mock.js`

- [ ] **Step 5: Commit Task 3**
  Commit message: `feat(ui): add PayPal return capture sync, self-serve tier upgrade UI, and mobile PayPal default`
