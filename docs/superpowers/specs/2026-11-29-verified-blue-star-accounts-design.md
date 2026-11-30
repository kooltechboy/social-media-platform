# Sub-Project 4: Verified / Blue Star Accounts System — Design Specification

**Date:** 2026-11-29  
**Branch Strategy:** Direct phased implementation on `main`  
**Owner:** TUKUBI Platform Engineering  
**Status:** Approved for Planning & Implementation  

---

## 1. Objective & Scope

Deliver TUKUBI's unified **Verified / Blue Star Accounts System** across database, server actions, payment subscription lifecycles, self-serve settings, admin review console, Web feeds/profiles, and React Native mobile screens.

### Approved Product Decisions
1. **Hybrid Eligibility (Subscription Fast-Track + Merit Application Review):**
   - Active paid TUKUBI subscribers (`user_premium`, `creator_plus`, `creator_pro`, `seller_pro`, `business_plus`, `enterprise`) in good standing receive automatic Blue Star activation while subscribed, synced directly on PayPal activation, renewal, cancellation, expiration, and past-due events.
   - Notable creators, public figures, journalists, community leaders, and businesses can apply for free verification through a structured `verification_requests` admin review workflow.
2. **Visual Hierarchy (Blue Star vs Official Gold):**
   - Verified individuals, creators, patrons, and businesses display a signature **Caribbean-Blue 5-point Star (`BlueStarBadge`)** consistently across Web (`FeedPost`, `Profile`, `ProfileEditModal`, `PersonCard`, pages/stores, Admin) and Mobile (`ProfileScreen`, `HomeScreen`, `FeedsScreen`, `ExploreScreen`, `FriendsScreen`, `MessagesScreen`, `ReelsScreen`).
   - **Golden Hour Gold (`OfficialBadge`)** is reserved exclusively for official `@tukubi` platform and verified government/civic entities.
3. **Full Security, Bug Fixes & Anti-Impersonation:**
   - Lock down `profiles.is_verified`, `profiles.is_official`, `businesses.is_verified`, and verification metadata columns with `BEFORE INSERT OR UPDATE` DB triggers so client REST calls can never self-verify.
   - Fix all pre-existing `?? true` null-profile / null-business verification fallbacks (`feed-stream.tsx`, `social/actions.ts`, `hydrate-posts.ts`) to fail closed (`false`).
   - Enforce anti-impersonation handle/display-name change protection: modifying `@username` or non-trivial `display_name` on a non-official verified account revokes `is_verified` and queues an automatic `handle_change_rereview` / `display_name_rereview` entry in `verification_requests`.

---

## 2. Database & Security Architecture (`00126_verified_blue_star_accounts.sql`)

1. **Extend `public.profiles` & `public.businesses`:**
   - `profiles`: `verification_source VARCHAR(30) CHECK (verification_source IN ('none', 'subscription', 'application', 'admin', 'official')) NOT NULL DEFAULT 'none'`, `verified_at TIMESTAMPTZ`, `verified_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL`, `verification_category VARCHAR(40)`. Backfill existing `is_verified = true` / `is_official = true` profiles safely.
   - `businesses`: `verification_source VARCHAR(30) CHECK (verification_source IN ('none', 'subscription', 'application', 'admin')) NOT NULL DEFAULT 'none'`, `verified_at TIMESTAMPTZ`, `verified_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL`.
2. **Column-Protection Triggers (`BEFORE INSERT OR UPDATE`):**
   - `protect_profile_verification_columns()` on `public.profiles` & `protect_business_verification_columns()` on `public.businesses`: bypass only for `service_role`, `postgres`, `supabase_admin`, or authorized admins in `public.accounts` (`admin`, `super_admin`, `superadmin`, `management`); reject any client `INSERT` with non-default verification flags or `UPDATE` modifying `is_verified`, `is_official` (profiles), `verification_source`, `verified_at`, `verified_by`, or `verification_category`.
3. **`public.verification_requests` Table + RLS:**
   - Tracks `requester_id`, `target_type` (`'profile' | 'business'`), `target_id`, `category`, `full_legal_name`, `evidence_links JSONB`, `statement`, `status` (`'pending' | 'approved' | 'rejected' | 'revoked' | 'resubmission_required'`), `trigger_reason` (`'applicant_request' | 'handle_change_rereview' | 'display_name_rereview'`), `reviewed_by`, `reviewed_at`, `decision_note`.
   - Unique partial index enforcing at most one open `'pending'` request per `(target_type, target_id)`.
   - RLS: Requesters can `SELECT` their own rows and `INSERT` `'pending'` requests (`requester_id = auth.uid()` and `reviewed_by IS NULL`); Admins review/update via service role cleanly.

---

## 3. Application Components

1. **Core Domain Service (`apps/web/src/lib/verification/blue-star-service.ts`):**
   - Pure constants & helpers: `QUALIFYING_BLUE_STAR_TIERS` (`user_premium`, `creator_plus`, `creator_pro`, `seller_pro`, `business_plus`, `enterprise`), `syncSubscriberBlueStar(...)`, `evaluateAndRevokeIfIdentityChanged(...)`, `adminGrantBlueStar(...)`, `adminRevokeBlueStar(...)`.
   - Hooks cleanly into `subscription-sync.ts`, `webhooks/[provider]/route.ts`, `subscriptions/route.ts` (`DELETE`), `business/actions.ts`, `profile-actions.ts`, and `settings-actions.ts`.
2. **Self-Serve & Admin Workflows (`apps/web/src/lib/verification/actions.ts`, Web Routes):**
   - `/settings/verification`: Live verification status card, subscription fast-track link (`/financial-center/subscriptions`), free application form (Category, Target Profile vs Business, Legal Name, Evidence URLs, Bio/Statement), and request status history. Accessible entry point in `SettingsView` (`settings-view.tsx`).
   - `/admin/verification`: Admin review queue with pending filter, Approve / Reject / Request Resubmission / Revoke controls, search & direct grant/revoke with mandatory audit notes, linked cleanly from `/admin` & `/admin/users`.
3. **Web & Mobile UI (`BlueStarBadge` & Gold `OfficialBadge`):**
   - `apps/web/src/components/blue-star-badge.tsx`: SVG 5-point Caribbean-Blue Star badge with aria-label and optional category tooltip/pill.
   - `apps/web/src/components/official/official-badge.tsx`: Updated exclusively to Golden Hour Gold (`#F59E0B` / `brand-goldenHour`) for Official `@tukubi` / Government accounts.
   - `apps/web/src/components/verification-badge.tsx`: Maps `business_verified`, `creator_verified`, `identity_verified`, `institution_verified` to `BlueStarBadge` and `government_verified` to Gold styling.
   - `apps/mobile/src/components/BlueStarBadge.tsx`: React Native SVG / Ionicons 5-point Caribbean-Blue Star (`TOKENS.ocean` `#0EA5E9` / Gold `TOKENS.gold` for Official) deployed across all 7 mobile screens (`ProfileScreen`, `HomeScreen`, `FeedsScreen`, `ExploreScreen`, `FriendsScreen`, `MessagesScreen`, `ReelsScreen`).

---

## 4. Verification & Acceptance Criteria

- Comprehensive TDD suite in `tests/unit/verified-blue-star-accounts.test.ts` validating:
  - Null-profile defaults (`?? false`) across `feed-stream.tsx`, `social/actions.ts`, and `hydrate-posts.ts`.
  - Migration `00126` triggers blocking client `is_verified` mutation & RLS enforcement on `verification_requests`.
  - Hybrid subscription sync granting Blue Star on active tiers and revoking cleanly ONLY when no qualifying paid sub or admin approval remains.
  - Handle/display-name change revoking `is_verified` and opening `handle_change_rereview` request safely.
  - User application validation, admin approve/reject/revoke RBAC & state transitions, Web `BlueStarBadge`/Gold `OfficialBadge` rendering, and Mobile `BlueStarBadge` parity.
- `pnpm.cmd run typecheck` (`31/31`), `node scripts/audit-zero-mock.js`, prohibited-term scan (`0` hits), and full affected Vitest suites passing cleanly.
