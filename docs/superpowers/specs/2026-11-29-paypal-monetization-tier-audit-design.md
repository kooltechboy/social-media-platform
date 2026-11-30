# Sub-Project 3: PayPal Monetization & Tier Audit — Design Specification

**Date:** 2026-11-29  
**Branch Strategy:** Direct phased implementation on `main`  
**Owner:** TUKUBI Platform Engineering  
**Status:** Approved for Planning & Implementation  

---

## 1. Objective & Scope

Audit and harden TUKUBI's end-to-end monetization architecture so **PayPal** is the primary, production-ready web checkout, subscription, renewal, and payout rail, backed by a single canonical tier catalog, closed RLS/server-action security boundaries, fixed ledger column queries, and self-serve PayPal plan upgrade UI.

### Approved Product Decisions
1. **PayPal-Primary on Web, Flag-Gated Secondary Rails:** Reorder capability routing so `'paypal'` is default-first (`permittedProviders[0] === 'paypal'`) across physical goods, event tickets, creator tips, digital subscriptions, and advertising; gate Stripe execution cleanly behind `ENABLE_STRIPE=true` (plus `STRIPE_SECRET_KEY`), keep mobile `'ios'` -> `apple_pay` and `'android'` -> `google_pay` store boundaries intact in `PaymentPolicyEngine`, and default mobile Financial Center selector from `'stripe'` to `'paypal'`.
2. **Canonical Tier Catalog Aligned with Seeded PayPal Plan IDs:** Lock all TypeScript definitions, database rows (`monetization_tier_configs` / `seller_plans`), and UI around the 5 live PayPal Plan IDs already seeded in `00084_paypal_billing_plans.sql` plus free/enterprise tiers, retiring the unseeded `creator_vip` mismatch cleanly:
   - User: `user_free` (`$0`), `user_premium` ("TUKUBI Patron", `$4.99/mo`, `$49.90/yr`, `P-24422210GR093024NNKUOD7I`)
   - Creator: `creator_free` (`$0`, alias `free_starter`, `10%` tip fee), `creator_plus` (`$9.99/mo`, `$99.90/yr`, `5%` tip fee, `P-5V708726CT8509016NKUOD7Q`), `creator_pro` (`$24.99/mo`, `$249.90/yr`, `0%` tip fee, `P-66G91342833329842NKUOD7Q`)
   - Merchant / Business: `merchant_free` (alias `business_free`, `$0`, 5 listings, `8% + $0.30` physical commission rule in `CommissionEngine`), `seller_pro` (`$14.99/mo`, `$149.90/yr`, `0%` commission, unlimited listings, `P-8HW87778RJ695940XNKUOD7Y`), `business_plus` (`$39.99/mo`, `$399.90/yr`, `0%` commission, unlimited listings + CRM + 5 staff seats, `P-21X48782YF5114038NKUOD7Y`), `enterprise` (`$0` custom contract)
3. **Full Security & Lifecycle Hardening + Self-Serve Web Upgrade UI:** Close every discovered RLS/server-action payment bypass, add PayPal renewal webhooks (`PAYMENT.SALE.COMPLETED`) and subscription/capture return handlers, repair mismatched `payment_transactions` & `payouts` schema queries, unify `commercial_subscriptions` and `business_subscriptions`, and ship Island Vibes self-serve PayPal plan upgrade controls.

---

## 2. Verified Audit Findings Addressed

1. **Critical Security Bypasses:**
   - `public.commercial_subscriptions`, `public.subscriptions`, and `public.business_subscriptions` currently have client `INSERT`/`UPDATE`/`FOR ALL` RLS policies allowing any authenticated user to self-grant `status = 'active'` without payment.
   - `public.creator_accounts` allows owners to `UPDATE` their own row without protecting privileged verification/KYC/threshold columns (`is_verified`, `kyc_status`, `payout_threshold_minor`).
   - `tipCreatorAction` and `subscribeToCreatorPlanAction` (`apps/web/src/lib/creator/monetization-actions.ts`) fabricate `'COMPLETED'` transactions, `'active'` subscriptions, and `ledger_entries` credits without verifying a completed payment intent or PayPal capture, and hardcode a flat `5%` fee instead of creator-tier-driven `CommissionEngine` rates.
2. **Broken Tier Flows & Schema Mismatches:**
   - `payment_intents` stores `tierId` strings (`'creator_plus'`, `'seller_pro'`) into UUID column `reference_id` in `/api/payments/checkout` and lacks a `metadata JSONB` / `tier_id VARCHAR(60)` column (`paypal/capture/route.ts` reads `intent.metadata`).
   - `apps/web/src/app/financial-center/transactions/page.tsx` and `apps/admin/src/app/revenue/page.tsx` query non-existent `payment_transactions` columns (`amount_minor`, `fee_amount_minor`, `state`, `model_type`) instead of `00083` schema columns (`gross_amount_minor`, `platform_fee_minor`, `processing_fee_minor`, `status`, derived model via `transaction_type`).
   - `/api/payments/payouts` inserts into non-existent `payouts` columns (`creator_id`, `payout_method`, `status`, `transaction_id`) instead of `00011` (`creator_account_id`, `provider`, `state`, `idempotency_key`) and skips `ensure_ledger_account` UUID resolution.
   - Creator webhook handler (`webhooks/[provider]/route.ts`) writes `creator_id` and unconstrained `plan.name` into `subscriptions` (`creator_account_id`, `tier VARCHAR(10) CHECK`), omits `PAYMENT.SALE.COMPLETED` recurring renewal handling and `BILLING.SUBSCRIPTION.EXPIRED`, and uses ambiguous underscore splitting in `custom_id`.
   - Zero client callers exist for `POST /api/payments/paypal/capture` or PayPal subscription return confirmation when users redirect back to `/financial-center/transactions`, `/ads`, or `/financial-center/subscriptions`.
   - `BusinessTierModal` fails on paid tiers (omits checkout/subscription initiation), and Web lacks self-serve PayPal checkout UI for `user_premium`, `creator_plus`, and `creator_pro`.
3. **Configuration & Tier Drift:**
   - `PayPalAdapter` lacks `PAYPAL_ENVIRONMENT` override and `PAYPAL_PLAN_*` env overrides; `.env.example` omits `PAYPAL_WEBHOOK_ID`, `PAYPAL_ENVIRONMENT`, and `ENABLE_STRIPE`.
   - `packages/creator/src/index.ts` carries an unseeded `creator_vip` ($49.99) tier absent from `monetization_tier_configs` and `CANONICAL_PAYPAL_PLANS`.

---

## 3. Architecture & File Design

### Component 1: Canonical Packages & Environment (`packages/payments`, `packages/creator`, `.env.example`)
- `packages/payments/src/adapters/paypal.ts`:
  - Export `CANONICAL_PAYPAL_PLANS` + `resolvePayPalPlanId(tierOrPlanId)` checking `PAYPAL_PLAN_USER_PREMIUM`, `PAYPAL_PLAN_CREATOR_PLUS`, `PAYPAL_PLAN_CREATOR_PRO`, `PAYPAL_PLAN_SELLER_PRO`, `PAYPAL_PLAN_BUSINESS_PLUS` before `CANONICAL_PAYPAL_PLANS`.
  - Support `PAYPAL_ENVIRONMENT` (`'sandbox' | 'live'`) in constructor before `NODE_ENV` fallback.
  - Reuse optional `PAYPAL_CREATOR_PRODUCT_ID` in `createBillingPlan` when set; return explicit `errorMessage` on failed `refund()`.
- `packages/payments/src/capability-registry.ts` & `packages/payments/src/adapters/stripe.ts`:
  - Reorder `DEFAULT_CAPABILITY_RULES` on `web` so `'paypal'` precedes `'stripe'` for `physical_goods`, `event_ticket`, `creator_tip`, `digital_subscription`, and `business_ad` (keeping `'stripe'`, `'cxpay'`, `'wipay'` in rules and keeping `ios` / `android` rules unchanged).
  - Add `isStripeFeatureEnabled(): boolean` (`process.env.ENABLE_STRIPE === 'true'`) and expose runtime configuration metadata so `/api/payments/checkout` and `/api/payments/providers` never pick unenabled Stripe over PayPal.
- `packages/creator/src/index.ts`:
  - Remove sellable `creator_vip` ($49.99) from `CREATOR_PLATFORM_TIERS` and keep `free_starter` ($0), `creator_plus` ($9.99), and `creator_pro` ($24.99) synchronized with canonical tier IDs and entitlements (move verified creator badge governance cleanly to Sub-Project 4).
- `.env.example`:
  - Add `PAYPAL_ENVIRONMENT=sandbox`, `PAYPAL_WEBHOOK_ID=`, `ENABLE_STRIPE=false`, and optional `PAYPAL_PLAN_*` overrides cleanly.

### Component 2: Database Migration & RLS Lockdown (`supabase/migrations/00125_paypal_monetization_and_tier_hardening.sql`)
- Drop client write policies on `commercial_subscriptions` (`"Subscriber manage subscription"`), `subscriptions` (`"Subscribers create own subscription"`, `"Subscribers cancel own subscription"`), and `business_subscriptions` (`"Business owners insert subscription"`, `"Business owners update subscription"`). Replace with read-only participant/owner + admin `SELECT` policies so only service-role webhooks/server endpoints mutate subscription states.
- Add `BEFORE UPDATE` trigger on `public.creator_accounts` blocking non-service-role/non-admin authenticated users from changing `is_verified`, `kyc_status`, or `payout_threshold_minor` directly via Supabase client queries.
- Alter `public.payment_intents`: `ADD COLUMN IF NOT EXISTS tier_id VARCHAR(60)`, `ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb`.
- Alter `public.creator_subscription_plans`: `ADD COLUMN IF NOT EXISTS paypal_product_id TEXT`.
- Alter `public.subscriptions`: widen `tier` to `VARCHAR(80)` cleanly, relax rigid `('basic','plus','pro')` constraint to allow `'free' | 'plus' | 'pro'` or plan slugs while enforcing uniqueness on `paypal_subscription_id` (`CREATE UNIQUE INDEX IF NOT EXISTS idx_subscriptions_paypal_sub_id`).
- Ensure `monetization_tier_configs` has up-to-date live `paypal_plan_id` values and ensure `payment_providers` marks `'paypal'` `active`/`sandbox` with Stripe flag-noted cleanly.

### Component 3: API, Webhooks & Server Action Hardening (`apps/web`, `apps/admin`)
- `apps/web/src/app/api/payments/checkout/route.ts`:
  - Write `tier_id`, safe UUID `reference_id` (only when valid UUID), and `metadata: { tierId, businessSlug, campaignId, productType }` to `payment_intents`.
  - Resolve `selectedProvider` preferring PayPal and gating Stripe on `isStripeFeatureEnabled()`.
- `apps/web/src/app/api/payments/subscriptions/route.ts` & `apps/web/src/app/api/payments/subscriptions/confirm/route.ts`:
  - Accept optional `businessSlug`, resolve target `business_id` for owner on commercial tiers, pass unambiguous `custom_id` (`tukubi|<tierId>|<userId>|<businessId|none>`), support annual vs monthly billing interval cleanly, sync `business_subscriptions` alongside `commercial_subscriptions`, and add `POST /api/payments/subscriptions/confirm` (authoritative `PayPalAdapter.getSubscription()` verification + ledger activation on return URL).
  - Return URLs include `&subscription_id` (PayPal appends `subscription_id` automatically) so confirmation runs smoothly on return.
- `apps/web/src/app/api/payments/webhooks/[provider]/route.ts`:
  - Parse both `tukubi|<tierId>|<userId>|<businessId>` and legacy `tukubi_<tierId>_<userId>` / `creator_<planId>_<userId>` formats safely.
  - Fix creator subscription inserts into `public.subscriptions` (`creator_account_id`, bounded `tier`, `creator_subscription_plan_id`, `paypal_subscription_id`) + settle ledger using creator's active tier (`CommissionEngine`).
  - Handle `PAYMENT.SALE.COMPLETED` for recurring subscription renewals (extend `current_period_end` by 30d / 365d, sync `business_subscriptions`, record idempotent ledger transaction `sub_sale_${saleId}`).
  - Handle `BILLING.SUBSCRIPTION.EXPIRED` alongside `CANCELLED`/`SUSPENDED`/`PAYMENT.FAILED`.
- `apps/web/src/lib/creator/monetization-actions.ts`:
  - `tipCreatorAction` & `subscribeToCreatorPlanAction`: require verified `paymentIntentId` (query `payment_intents` checking `payer_id === user.id`, `status === 'succeeded'`, matching amount/payee, and idempotent settlement check) — OR reject unverified synthetic settlement (`"Payment verification required"`). Use `CommissionEngine` with creator's active tier commission instead of hardcoded `5%`.
  - `cancelCreatorSubscriptionAction`: verify owner (`subscriber_id === user.id`), cancel with `PayPalAdapter.cancelSubscription()` if `paypal_subscription_id` exists, and update status via service role client.
- `apps/web/src/lib/business/actions.ts`:
  - `upgradeSellerPlanAction`: for `business_free`, cancel/downgrade cleanly via service role; for paid plans, verify `paymentIntentId` OR active paid `commercial_subscriptions` row before syncing `business_subscriptions`.
- `apps/web/src/app/api/payments/payouts/route.ts`:
  - Use `00011` `payouts` columns (`creator_account_id`, `amount_minor`, `currency`, `provider`, `state`, `idempotency_key`), default `provider` to `'paypal'`, verify creator KYC & ledger balance via `sumLedgerMinorUnits`, execute optional `PayPalAdapter.createPayout` when configured, and post double-entry ledger entries using resolved `ledger_accounts` UUIDs from `ensure_ledger_account`.
- `apps/web/src/app/financial-center/transactions/page.tsx` & `apps/admin/src/app/revenue/page.tsx`:
  - Query real `00083` `payment_transactions` columns (`gross_amount_minor`, `platform_fee_minor`, `processing_fee_minor`, `net_amount_minor`, `status`, `transaction_type`) and derive `modelType` from `transaction_type` (`TUKUBI_SUBSCRIPTION`, `AD_PAYMENT`, `BOOST_PAYMENT` -> `MODEL_A`; marketplace/creator -> `MODEL_B`). Also query `commercial_subscriptions` + `business_subscriptions` cleanly on Admin Revenue Center.

### Component 4: Return Capture Handlers & Self-Serve Web Upgrade UI (`apps/web`, `apps/mobile`)
- `apps/web/src/components/financial-center/paypal-return-sync.tsx`:
  - Client helper mounted on `/financial-center/transactions`, `/ads`, and `/financial-center/subscriptions`:
    - When `intentId` + (`token` or PayPal return `status=success`) are present: invokes `POST /api/payments/paypal/capture` once, shows verified status feedback, and calls `router.refresh()`.
    - When `subscription_id` (or `ba_token` + `status=active`) is present on `/financial-center/subscriptions`: invokes `POST /api/payments/subscriptions/confirm`, shows subscription activation confirmation, and refreshes RSC state.
- `apps/web/src/components/financial-center/subscriptions-manager.tsx` & `apps/web/src/components/business-tier-modal.tsx`:
  - Add clean Island Vibes **Explore & Upgrade TUKUBI Plans** cards (`TUKUBI Patron` `$4.99/mo`, `Creator Plus` `$9.99/mo`, `Creator Pro` `$24.99/mo`, `Seller Pro` `$14.99/mo`, `Business+` `$39.99/mo`) wired to `POST /api/payments/subscriptions` with loading/error/empty states and accessible `>=44px` controls.
  - Update `BusinessTierModal` paid buttons (`Seller Pro`, `Business+`) to invoke `POST /api/payments/subscriptions` with `{ tierId, businessSlug }` and redirect cleanly to PayPal approval URL.
- `apps/mobile/src/screens/FinancialCenterScreen.tsx`:
  - Default `selectedProvider` to `'paypal'` (ordered `'paypal', 'wipay', 'cxpay', 'stripe'`) while preserving Play Billing / IAP compliance boundaries for digital subscriptions & gifts.

---

## 4. Verification Strategy & Acceptance Criteria

1. **Automated Unit & Security Suite (`vitest`):**
   - Existing payment/commission/entitlement/creator tests updated cleanly where `creator_vip` was retired (`tests/unit/creator-media.test.ts`, `tests/unit/phase10-creator-studio-monetization-certification.test.ts`) + all existing suites green.
   - New `tests/unit/paypal-monetization-tier-audit.test.ts` verifying:
     - `PayPalAdapter` `PAYPAL_ENVIRONMENT`, `resolvePayPalPlanId` overrides, and `refund` error handling.
     - PayPal-first `DEFAULT_CAPABILITY_RULES` routing on web (`permittedProviders[0] === 'paypal'`) and preserved iOS/Android store compliance.
     - Unified `CREATOR_PLATFORM_TIERS` <-> `CREATOR_TIERS` <-> `CANONICAL_PAYPAL_PLANS` alignment (no `creator_vip` drift).
     - Security containment: `tipCreatorAction` and `subscribeToCreatorPlanAction` reject unverified calls without succeeded `payment_intents`; `/api/payments/subscriptions` & `confirm` route behavior; webhook handler `PAYMENT.SALE.COMPLETED` renewal & `creator_` / `tukubi|` parsing.
     - `00125_paypal_monetization_and_tier_hardening.sql` drops unsafe client mutation policies and adds `payment_intents.metadata`/`tier_id` and `creator_accounts` protection trigger.
2. **Static & Monorepo Gates:**
   - `pnpm.cmd run typecheck` -> `31/31` packages pass.
   - `node scripts/audit-zero-mock.js` -> `0` violations.
   - `git grep` on modified files confirming `0` prohibited references.
3. **Rollback Plan:**
   - Reversible git commits per task on `main`; migration `00125` changes are purely additive columns + policy hardening (can be rolled back cleanly by restoring prior policies if ever needed, without data loss).
