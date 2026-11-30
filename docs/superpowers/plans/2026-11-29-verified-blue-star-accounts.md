# Sub-Project 4: Verified / Blue Star Accounts System Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the complete Verified / Blue Star Accounts System: hardened DB triggers & `verification_requests` schema, null-profile `verified` bug fixes, PayPal subscription Blue Star sync, handle/name change anti-impersonation re-review, self-serve verification application UI, Admin Verification Console, and consistent Web & Mobile `BlueStarBadge` + Gold `OfficialBadge` rendering.

**Architecture:** Three clean sequential tasks: (1) Migration `00126`, core domain service `blue-star-service.ts`, subscription activation/cancel/expiry hooks, `?? false` null-default fixes, and handle/display-name anti-impersonation re-review; (2) Self-serve application server actions + `/settings/verification` page + Settings link + `/admin/verification` Admin Console; (3) Shared `BlueStarBadge` (Web & Mobile), Gold `OfficialBadge` update, and rollout across Feed/Profile/Explore/Chat/Reels screens.

**Tech Stack:** TypeScript, Next.js 15 App Router, Supabase PostgreSQL + RLS/Triggers, React Native / Expo, Vitest, `@caribbean/design-system`.

**Spec:** `docs/superpowers/specs/2026-11-29-verified-blue-star-accounts-design.md`

---

### Task 1: Migration `00126`, Blue Star Domain Service, Subscription Sync, `?? false` Fixes & Anti-Impersonation

**Files:**
- Create: `supabase/migrations/00126_verified_blue_star_accounts.sql`
- Create: `apps/web/src/lib/verification/blue-star-service.ts`
- Modify: `packages/database/src/index.ts` (add `verification_requests` table union if typed)
- Modify: `apps/web/src/lib/payments/subscription-sync.ts`
- Modify: `apps/web/src/app/api/payments/webhooks/[provider]/route.ts`
- Modify: `apps/web/src/app/api/payments/subscriptions/route.ts`
- Modify: `apps/web/src/lib/business/actions.ts`
- Modify: `apps/web/src/lib/profile/profile-actions.ts`
- Modify: `apps/web/src/lib/settings/settings-actions.ts`
- Modify: `apps/web/src/components/feed-stream.tsx`
- Modify: `apps/web/src/lib/social/actions.ts`
- Modify: `apps/web/src/lib/feed/hydrate-posts.ts`
- Create: `tests/unit/verified-blue-star-accounts.test.ts`

- [ ] **Step 1: Write failing RED tests in `tests/unit/verified-blue-star-accounts.test.ts`**
  Cover:
  - Migration `00126` SQL: triggers `protect_profile_verification_columns` and `protect_business_verification_columns` on `BEFORE INSERT OR UPDATE`, `verification_requests` table + RLS policies + unique pending index.
  - `feed-stream.tsx`, `social/actions.ts`, `hydrate-posts.ts`: null/undefined `is_verified` defaults to `false` (zero `?? true` leaks).
  - `syncSubscriberBlueStar`: grants `is_verified = true` (`verification_source = 'subscription'`) when qualifying paid tier activates; preserves `'application'`/`'admin'`/`'official'` source on cancel/expire; revokes `'subscription'` source cleanly ONLY when no other active qualifying subscription remains.
  - `handleIdentityChangeVerificationCheck` (called from `updateProfileBasicAction` / `updateAccountAction`): changing `@username` on a verified non-official profile revokes `is_verified` (`false`, `'none'`) and inserts a `handle_change_rereview` pending row in `verification_requests`.

- [ ] **Step 2: Run Vitest on `tests/unit/verified-blue-star-accounts.test.ts` to verify RED**
  Run: `pnpm.cmd exec vitest run tests/unit/verified-blue-star-accounts.test.ts`

- [ ] **Step 3: Implement Migration `00126`, Service, Hooks, Anti-Impersonation & `?? false` Fixes**
  - Create `supabase/migrations/00126_verified_blue_star_accounts.sql` cleanly with additive columns on `profiles` & `businesses`, backfill existing `is_verified`/`is_official`, `BEFORE INSERT OR UPDATE` triggers, and `public.verification_requests` table + RLS.
  - Create `apps/web/src/lib/verification/blue-star-service.ts` with `QUALIFYING_BLUE_STAR_TIERS`, `syncSubscriberBlueStar`, `revokeSubscriptionBlueStarIfUnqualified`, `handleIdentityChangeVerificationCheck`, and clean audit logging helpers.
  - Wire `syncSubscriberBlueStar` / revoke helper into `subscription-sync.ts`, `webhooks/[provider]/route.ts` (activation/cancel/suspend/expired/past_due), `subscriptions/route.ts` (DELETE), and `business/actions.ts` (`business_free` downgrade).
  - Wire `handleIdentityChangeVerificationCheck` into `updateProfileBasicAction` (`profile-actions.ts`) and `updateAccountAction` (`settings-actions.ts`) using `createServiceSupabaseClient()`, returning informative message if Blue Star verification entered re-review.
  - Fix every `?? true` null-profile / null-business verification fallback in `feed-stream.tsx:501`, `social/actions.ts:450,456,838,844`, and `hydrate-posts.ts:264,430` cleanly to `?? false`.

- [ ] **Step 4: Run Vitest + Typecheck + Zero-Mock Audit**
  Run: `pnpm.cmd exec vitest run tests/unit/verified-blue-star-accounts.test.ts tests/unit/paypal-monetization-tier-audit.test.ts tests/unit/feed-stream-dedup.test.ts tests/unit/composer-posting-reliability.test.ts; pnpm.cmd run typecheck; node scripts/audit-zero-mock.js`

- [ ] **Step 5: Commit Task 1**
  Commit message: `feat(verification): add migration 00126, Blue Star sync service, anti-impersonation guard, and null-default fixes`

---

### Task 2: Self-Serve Verification Actions/Page & Admin Verification Console

**Files:**
- Create: `apps/web/src/lib/verification/actions.ts`
- Create: `apps/web/src/app/settings/verification/page.tsx`
- Create: `apps/web/src/components/verification/verification-center-client.tsx`
- Modify: `apps/web/src/components/settings-view.tsx`
- Create: `apps/web/src/app/admin/verification/page.tsx`
- Create: `apps/web/src/components/admin/verification-queue-client.tsx`
- Modify: `apps/web/src/app/admin/page.tsx`
- Modify: `apps/web/src/app/admin/users/page.tsx`
- Modify: `tests/unit/verified-blue-star-accounts.test.ts`

- [ ] **Step 1: Write failing RED tests in `tests/unit/verified-blue-star-accounts.test.ts`**
  Cover:
  - `submitVerificationRequestAction`: requires authenticated user, validates HTTPS evidence URLs, statement min length, complete profile (`username`, `display_name`), verifies business ownership when `targetType === 'business'`, blocks duplicate pending request cleanly, inserts `'pending'` request.
  - `reviewVerificationRequestAction` & `adminSetBlueStarStatusAction`: fail closed (`Unauthorized` / `Forbidden`) for non-admin users; allow `admin`/`management`/`superadmin` to approve (setting `is_verified = true`, `verification_source = 'application' | 'admin'`, `verified_at`, `verified_by`), reject/require resubmission with mandatory note, or revoke cleanly (syncing `profiles` / `creator_accounts` / `businesses`).

- [ ] **Step 2: Run Vitest on `tests/unit/verified-blue-star-accounts.test.ts` to verify RED**

- [ ] **Step 3: Implement Server Actions, `/settings/verification`, & `/admin/verification`**
  - Implement `apps/web/src/lib/verification/actions.ts` (`submitVerificationRequestAction`, `reviewVerificationRequestAction`, `adminSetBlueStarStatusAction`) strictly using `getCurrentUser()` / `getAuthorizedUser(['admin', 'management', 'superadmin'])` and `createServiceSupabaseClient()`.
  - Create `/settings/verification` SSR page + Island Vibes client hub showing active Blue Star status & source (`Subscription`, `Verified Criteria`, or `Official`), fast-track link to PayPal Memberships (`/financial-center/subscriptions`), free criteria application form, and live status/history table.
  - Add accessible `Verification / Blue Star` link card in `apps/web/src/components/settings-view.tsx`.
  - Create `/admin/verification` SSR console + interactive review queue (Approve, Request Resubmission, Reject, Revoke, and Direct Lookup Grant/Revoke), plus link `/admin/verification` in `apps/web/src/app/admin/page.tsx` & badge/link cleanly in `apps/web/src/app/admin/users/page.tsx`.

- [ ] **Step 4: Run Vitest + Typecheck + Zero-Mock Audit**

- [ ] **Step 5: Commit Task 2**
  Commit message: `feat(verification): add self-serve Blue Star application hub and admin review console`

---

### Task 3: Web & Mobile `BlueStarBadge` & Gold `OfficialBadge` Rollout

**Files:**
- Create: `apps/web/src/components/blue-star-badge.tsx`
- Modify: `apps/web/src/components/official/official-badge.tsx`
- Modify: `apps/web/src/components/verification-badge.tsx`
- Modify: `apps/web/src/components/feed/feed-post.tsx`
- Modify: `apps/web/src/app/profile/[username]/page.tsx`
- Modify: `apps/web/src/components/profile-edit-modal.tsx`
- Modify: `apps/web/src/components/people/person-card.tsx`
- Modify: `apps/web/src/components/explore-discovery-client.tsx`
- Create: `apps/mobile/src/components/BlueStarBadge.tsx`
- Modify: `apps/mobile/src/screens/ProfileScreen.tsx`
- Modify: `apps/mobile/src/screens/HomeScreen.tsx`
- Modify: `apps/mobile/src/screens/FeedsScreen.tsx`
- Modify: `apps/mobile/src/screens/ExploreScreen.tsx`
- Modify: `apps/mobile/src/screens/FriendsScreen.tsx`
- Modify: `apps/mobile/src/screens/MessagesScreen.tsx`
- Modify: `apps/mobile/src/screens/ReelsScreen.tsx`
- Modify: `tests/unit/verified-blue-star-accounts.test.ts`

- [ ] **Step 1: Write failing RED tests in `tests/unit/verified-blue-star-accounts.test.ts`**
  Cover:
  - Web `BlueStarBadge` renders 5-point Caribbean-Blue Star SVG (`#0EA5E9` / `#38BDF8`) with accessible aria-label/title (`Verified Member` / category label).
  - Web `OfficialBadge` renders exclusively in Golden Hour Gold (`#F59E0B` / `#FBBF24` / `brand-goldenHour`) for Official accounts.
  - Web `FeedPost`, `Profile`, `ProfileEditModal`, `PersonCard`, and `VerificationBadge` use `BlueStarBadge` cleanly (including verified Business Pages in `FeedPost`).
  - Mobile `BlueStarBadge` renders Caribbean-Blue Star vs Gold Official icon cleanly and is wired across all 7 mobile social/profile screens while preserving `mobile-hardening.test.ts` & `mobile-screen-parity.test.ts`.

- [ ] **Step 2: Run Vitest on `tests/unit/verified-blue-star-accounts.test.ts` to verify RED**

- [ ] **Step 3: Implement Web & Mobile Badge Components & Rollout**
  - Build crisp 5-point star SVG `BlueStarBadge` (`apps/web/src/components/blue-star-badge.tsx`) and update `OfficialBadge` (`apps/web/src/components/official/official-badge.tsx`) exclusively to Golden Hour Gold.
  - Update `VerificationBadge`, `FeedPost` (render `BlueStarBadge` next to verified members AND verified Business Pages!), `profile/[username]/page.tsx`, `profile-edit-modal.tsx`, `person-card.tsx`, and `explore-discovery-client.tsx`.
  - Build `apps/mobile/src/components/BlueStarBadge.tsx` (`star` icon in Caribbean Blue `#0EA5E9` for verified vs Golden Hour Gold `#F59E0B` when `isOfficial`) and wire it cleanly into `ProfileScreen`, `HomeScreen`, `FeedsScreen`, `ExploreScreen`, `FriendsScreen`, `MessagesScreen`, and `ReelsScreen`.

- [ ] **Step 4: Run Full Targeted Vitest Suite + Typecheck + Zero-Mock Audit**
  Run: `pnpm.cmd exec vitest run tests/unit/verified-blue-star-accounts.test.ts tests/unit/paypal-monetization-tier-audit.test.ts tests/unit/feed-stream-dedup.test.ts tests/unit/composer-posting-reliability.test.ts tests/unit/mobile-hardening.test.ts tests/unit/mobile-screen-parity.test.ts tests/unit/production-readiness.test.ts; pnpm.cmd run typecheck; node scripts/audit-zero-mock.js`

- [ ] **Step 5: Commit Task 3**
  Commit message: `feat(ui): roll out BlueStarBadge and Gold OfficialBadge across web and mobile`
