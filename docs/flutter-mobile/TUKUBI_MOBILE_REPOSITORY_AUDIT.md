# TUKUBI Mobile Repository Audit

**Date:** 2026-12-19  
**Branch:** `feature/flutter-native-mobile` (branched from `main` @ `4e2b5cf`)  
**Repository:** `https://github.com/kooltechboy/social-media-platform`  
**Local Root:** `c:\Users\Owner\Desktop\social media platform`  
**Audit Type:** Phase 0 — Read-Only Repository, Toolchain & Infrastructure Inspection  

---

## 1. Executive Summary

TUKUBI operates as a **pnpm + Turborepo TypeScript monorepo** (`package.json`, `pnpm-workspace.yaml`, `turbo.json`) containing **6 applications** (`apps/*`), **25 workspace packages** (`packages/*`), **127 Supabase PostgreSQL migrations** (`supabase/migrations/00001`–`00127`), **2 local Edge Functions** (neither deployed to live production), and **251 unit/integration test files** plus **14 Playwright E2E specs**.

Critically, the repository **already contains an existing Expo / React Native mobile application** (`apps/mobile`, package name `caribbean-mobile`) governed by `docs/adr/ADR-004-mobile-architecture.md` (*Status: Accepted*). Migrating to **Flutter / Dart** (`tukubi_mobile/`) is therefore an explicit architectural transition that must supersede ADR-004, preserve the existing web platform and `apps/mobile` until formal cutover approval, and avoid disrupting live Supabase production project `qixlaqwohhrynownvqwp`.

---

## 2. Local Development Environment & Toolchain Check

| Tool / SDK | Status | Evidence / Version |
| :--- | :--- | :--- |
| **Flutter SDK** | **NOT INSTALLED** | Absent from `PATH` and standard paths (`C:\flutter`, `C:\src\flutter`, `C:\tools\flutter`, `%USERPROFILE%\flutter`). Must be installed before Phase 1 scaffolding and builds. |
| **Dart SDK** | **NOT INSTALLED** | Bundled with Flutter; absent from `PATH`. |
| **Java (JDK)** | Installed | Eclipse Temurin OpenJDK `17.0.19+10` (`C:\Program Files\Eclipse Adoptium\jdk-17.0.19.10-hotspot\bin\java.exe`). |
| **Android SDK** | Installed | `C:\Users\Owner\AppData\Local\Android\Sdk` — platforms: `android-34`, `android-35`, `android-36`, `android-36-2`, `android-36.1`; build-tools: `35.0.0`, `36.0.0`, `36.0.0-2`, `36.1.0`; includes `platform-tools`, `cmdline-tools`, `emulator`, `ndk`, `cmake`, `licenses`, `system-images`. *(Note: stale `platform-tools-broken` folder exists alongside `platform-tools`.)* |
| **Gradle (global)** | Not on `PATH` | Flutter projects ship their own Gradle wrapper (`android/gradlew.bat`). |
| **Node.js / pnpm** | Installed | `node.exe` + `pnpm@9.0.0` (`C:\Users\Owner\AppData\Roaming\npm\pnpm.cmd`). |
| **Package managers** | Installed | `winget`, `choco` available (`scoop` absent). |
| **Python** | Installed | `C:\Python314\python.exe`. |
| **macOS / Xcode / CocoaPods** | **UNAVAILABLE (Windows host)** | Cannot build, sign, archive, or run iOS simulators locally. Requires macOS CI runner (e.g., GitHub Actions `macos-latest` or Codemagic) for iOS validation, TestFlight, and App Store builds. |
| **graphify CLI** | Not on `PATH` | `graphify-out/` directory exists in workspace. |

---

## 3. Root Configuration & CI/CD

| File | Key Verified Facts |
| :--- | :--- |
| `package.json` | Name `tukubi` v`1.0.0`, `pnpm@9.0.0`, Node `>=20`. Scripts: `build` (`turbo run build --concurrency=2`), `dev`, `lint`, `typecheck`, `test`, `test:unit` (`vitest run`), `test:e2e` (`playwright test`), `check:prohibited`, `reconcile:financials`, `format`. |
| `pnpm-workspace.yaml` | Workspaces: `apps/*`, `packages/*`. `onlyBuiltDependencies: ["esbuild", "sharp"]`. |
| `turbo.json` | `globalDependencies: [".env", ".env.local"]`; 39 `globalEnv` variables across Supabase, PayPal, Stripe, Cloudflare Stream/Calls, TURN, VAPID, OpenRouter, Upstash Redis, Carrier webhooks, Forge API, Sentry, Thorn Safer, Hive, NCMEC. |
| `vercel.json` | Next.js framework; builds `caribbean-web`, outputs `apps/web/.next`. |
| `tsconfig.json` | `strict: true`, `target: ES2022`, `moduleResolution: bundler`. Maps 23 `@caribbean/*` path aliases (**omits** `@caribbean/jobs` and `@caribbean/sdk`). |
| `.env.example` | 94 lines of placeholder env vars (Supabase, OpenRouter, Cloudflare Stream, PayPal, Stripe `ENABLE_STRIPE=false`, `NEXT_PUBLIC_PAYMENTS_ENABLED=false`, Upstash Redis, Sentry, PostHog, VAPID, store URLs, moderation). *`.env.local` and `apps/mobile/.env` were intentionally not inspected or printed.* |
| `.github/workflows/ci.yml` | Single CI workflow (`pull_request` + `push` to `main`): install → `lint` → `typecheck` → `check:prohibited` → `test:unit` → `build` → Playwright Chromium E2E (**`continue-on-error: true`**) → `pnpm audit --audit-level high || true`. **No mobile/Flutter workflow exists.** |

---

## 4. Applications Inventory (`apps/`)

| Application | Package | Stack & Port | Size / Scope | Production Status |
| :--- | :--- | :--- | :--- | :--- |
| `apps/web` | `caribbean-web` | Next.js `^15.0.0`, React `^19.0.0`, Tailwind `^3.4.4`, Supabase SSR `^0.12.4` / JS `^2.112.3`, Sentry `^10.73.0`, PostHog `^1.427.2`, Zod `^4.4.3` | 125 `page.tsx`, 47 `route.ts`, `src/middleware.ts`, PWA (`manifest.ts`, `public/manifest.json`, `public/sw.js`) | Primary production web app. Note: `next.config.js` has `eslint: { ignoreDuringBuilds: true }`, CSP `'unsafe-inline' 'unsafe-eval'` in `script-src`, and `img-src https:`. |
| `apps/mobile` | `caribbean-mobile` | Expo `~52.0.0`, React Native `0.76.5`, React `18.3.1`, `@supabase/supabase-js ^2.112.3`, React Navigation `^7.x` | 17 screens, 7 components, 7 lib modules, `eas.json`, `app.json`, `app.config.ts` | Existing mobile codebase (ADR-004). Has real Supabase queries across all 17 screens, **but contains critical security/integrity flaws in `FinancialCenterScreen.tsx`, dead code (`FeedsScreen.tsx`, `BottomNav.tsx`), and dependency drift** (see §7). |
| `apps/admin` | `caribbean-admin` | Next.js `^15.0.0` (port `3001`), React `^19.0.0` | 14 pages, 1 API route (`/api/flags`), auth/role `middleware.ts` | Operational RBAC-gated admin console (`admin`, `management`, `superadmin`, `super_admin`). |
| `apps/moderation` | `caribbean-moderation` | Next.js `^15.0.0` (port `3004`), React `^19.0.0` | 5 pages, 2 API routes (`/api/moderation/action`, `/api/moderation/appeal`), auth/role `middleware.ts` | Operational Trust & Safety console (`moderator` + admin roles). |
| `apps/creator-studio` | `caribbean-creator-studio` | Next.js `^15.0.0` (port `3002`), React `^19.0.0` | 5 pages (`/`, `/analytics`, `/monetization`, `/schedule`, `/vault`) | **Static zero-state shell:** zero Supabase/fetch calls, no `middleware.ts`, hardcoded `"Verified Creator"` badge, no `eslint` devDep. *(Real Creator Studio lives inside `apps/web/src/app/creator-studio/**`.)* |
| `apps/business-studio` | `caribbean-business-studio` | Next.js `^15.0.0` (port `3003`), React `^19.0.0` | 4 pages (`/`, `/campaigns`, `/orders`, `/team`) | **Static zero-state shell:** zero Supabase/fetch calls, no `middleware.ts`, hardcoded `"Store Open • Escrow Active"`, broken link to `/marketplace/seller-center/onboarding`, no `eslint` devDep. |

---

## 5. Workspace Packages (`packages/` — 25 Packages)

All packages are v`1.0.0` with TypeScript entry `./src/index.ts` (except `@caribbean/ui` → `./src/index.tsx`). Only `@caribbean/ai` defines a `test` script; none define `build` or `lint` scripts.

- **Core / Platform:** `@caribbean/api`, `@caribbean/auth`, `@caribbean/database` (handwritten `Table` union of 199 tables — **no generated Supabase `Database` types**), `@caribbean/sdk`, `@caribbean/jobs`, `@caribbean/analytics`.
- **Design & Localization:** `@caribbean/design-system`, `@caribbean/ui` (491 lines; retains legacy `brand-sunriseCoral`/`brand-dusk` classes), `@caribbean/localization` (6 full locale dictionaries: `en`, `es`, `fr`, `ht`, `nl`, `pap`).
- **Social & Discovery:** `@caribbean/social`, `@caribbean/communities`, `@caribbean/messaging`, `@caribbean/notifications` (`push.ts` has formatters/deep-link helpers only — **no push transport sender**), `@caribbean/search`, `@caribbean/recommendations`.
- **Media, Creator & Live:** `@caribbean/media` (37 files incl. 20-provider `content-resolver/` + `ssrf-guard.ts`), `@caribbean/creator`, `@caribbean/live`, `@caribbean/podcasts`.
- **Commerce & Payments:** `@caribbean/business`, `@caribbean/marketplace`, `@caribbean/advertising`, `@caribbean/payments` (26 files incl. `ledger.ts`, `policy-engine.ts`, `launch-config.ts`, `store-iap.ts`, `stripe.ts`, `paypal.ts`, `cxpay.ts`, `wipay.ts`, and **stubbed `cashapp.ts`**).
- **AI & Safety:** `@caribbean/ai` (OpenRouter routing via Vercel AI SDK), `@caribbean/trust-safety` (14 files incl. Thorn Safer, Hive, OpenRouter safety adapters).

---

## 6. Brand Assets, Design Tokens & Typography

### Official Brand Identity (`docs/BRAND-IDENTITY-GUIDE.md` & `packages/design-system/src/index.ts`)
- **Primary Brand Name:** `TUKUBI`
- **Official Tagline:** `"The Caribbean Connected."`
- **Supporting Statement:** `"Born in the Caribbean. Built for the World."`
- **Official Brand Palette (`OFFICIAL_BRAND_PALETTE`):**
  - Caribbean Teal: `#00C2A8`
  - Ocean Blue: `#0EA5E9`
  - Violet: `#8B5CF6`
  - Sunset Orange: `#F59E0B`
  - Deep Navy: `#0B1B3B`
  - Sand: `#F8FAFC`

### Active Theme Token Discrepancy
- **Midnight Reef (primary dark experience across web Tailwind, manifest, and `apps/mobile`):** `canvas #070D1A`, `surface #0D1628`, `surfaceRaised #15213A`, `surfaceTrust #0B1B3B`, `primary #0EA5E9`, `secondary #00C2A8`, `accent #F4AE45` (`#F59E0B` in `apps/mobile`), `textPrimary #E8EDF5`, `textMuted #A7B3C5`, `textDim #94A3B8`, `success #10B981`, `danger #F43F5E`.
- **Island Daylight (light theme token set):** `canvas #FFFDF9`, `surface #FFFFFF`, `surfaceRaised #F4EFE6`, `primary #C2410C`, `secondary #0E7490`, `accent #B45309`, `textPrimary #18181B`, `textMuted #52525B`.
- **Legacy Island Vibes (`DEFAULT_THEME = 'island-vibes'` in `packages/design-system` & `apps/web/src/app/layout.tsx` cookie fallback):** `canvas #110D17`, `surface #1D1429`, `primary #FF7A59`, `secondary #00B4D8`, `accent #FFB347`. Flutter must **standardize on Official Brand Palette + Midnight Reef (dark) / clean Light mode**, not perpetuate the dual-theme split.

### Verified Brand Asset Locations
- **Web master brand set (`apps/web/public/brand/` — 38 files):**
  - Horizontal / stacked / monochrome SVGs & PNGs (`tukubi-logo.svg/.png`, `tukubi-logo-dark.svg/.png`, `tukubi-logo-compact.svg/.png`, `tukubi-logo-stacked*.svg/.png`, `tukubi-logo-white.svg`, `tukubi-logo-monochrome.svg`).
  - Symbols (`tukubi-symbol.svg`, `tukubi-symbol-white.svg`, `tukubi-symbol-monochrome.svg`, `tukubi-symbol-128/512/1024.png`, `tukubi-emblem.png`).
  - App icons & splash/adaptive (`tukubi-app-icon.svg`, `tukubi-app-icon-512/1024.png`, `tukubi-app-icon-adaptive-foreground/background.svg`, `tukubi-adaptive-foreground/background.png`, `icon-192/512.png`, `icon-maskable-192/512.png`, `apple-touch-icon.png`, `favicon.*`, `tukubi-og-card.png`).
- **Existing mobile assets (`apps/mobile/assets/` — 7 files):** `adaptive-icon.png`, `favicon.png`, `icon.png`, `splash.png`, `tukubi-emblem.png`, `tukubi-footer-dark.png`, `tukubi-logo.png`.
- **Vendored Fonts (`apps/web/src/app/fonts/` — OFL licensed, ready to bundle directly into Flutter `assets/fonts/`):**
  - `Inter-Latin-Variable.woff2` (`48,256 B`) + `Inter-OFL.txt`
  - `PlusJakartaSans-Latin-Variable.woff2` (`27,348 B`) + `PlusJakartaSans-OFL.txt`
  - `PlayfairDisplay-Latin-Variable.woff2` (`38,404 B`) + `PlayfairDisplay-OFL.txt`
  - *(Note: Flutter works most reliably with `.ttf` variable/static font files; convert or fetch matching OFL `.ttf` weights from the same families during Phase 1.)*

---

## 7. Existing `apps/mobile` (Expo / React Native) Technical Findings

- **Configuration:** `app.json` uses `bundleIdentifier: com.tukubi.app`, Android `package: com.tukubi.app`, scheme `tukubi`, `newArchEnabled: true`, associated domains `tukubi.com` / `www.tukubi.com`, `autoVerify` intent filters, and `eas.json` (`development`, `preview` APK, `production` AAB).
- **Primary Tabs (`App.tsx`):** `Home`, `Explore`, `CreateAction`, `Communities`, `Profile` (differs from Flutter Blueprint's `Home, Explore, Create, Messages, Profile`).
- **Real Backend Wiring:** All 17 screen files in `apps/mobile/src/screens/` import `supabase` directly (no `MOCK_`/`SEED_`/`DEMO_` placeholders found).
- **Critical Issues Found in `apps/mobile`:**
  1. `FinancialCenterScreen.tsx:174-191` — Client directly upserts `payment_connections` with `connection_state: 'CONNECTED'` and synthetic `provider_account_id` (`acct_${selectedProvider}_${Date.now()}`) / `'****8842'` without PSP/OAuth verification.
  2. `FinancialCenterScreen.tsx:207-233` — Uses floating-point `parseFloat`/`Math.round(amountVal * 100)`, `Math.random()` idempotency key, client-side balance check only, and direct `transfer_records` insert without server-side ledger debit.
  3. `FinancialCenterScreen.tsx:95-110` — Computes `balanceUSD` from only `.limit(20)` recent `ledger_entries` rows.
  4. **Version drift:** Expo `~52.0.0` paired with packages ahead of SDK 52 defaults (`expo-av ^16.0.8`, `expo-font ^14.0.4`, `@expo/vector-icons ^15.1.1`, `@react-native-async-storage/async-storage ^3.1.1`, `react-native-safe-area-context ^5.9.1`, `@react-navigation/* ^7.x`).
  5. **Unused dependencies:** Declares `@caribbean/ai`, `@caribbean/localization`, `@caribbean/payments` in `package.json`, but only imports `@caribbean/design-system`.
  6. **Dead code:** `FeedsScreen.tsx` (1,346 lines, redirected to `Home`) and `components/BottomNav.tsx` (136 lines, unused).
  7. **Zero automated tests** inside `apps/mobile/`.

**Disposition:** Preserve `apps/mobile/` read-only while building `tukubi_mobile/` (Flutter). Do **not** delete `apps/mobile/` until the Flutter app passes production parity certification and the project owner approves archival.

---

## 8. Existing Automated Tests & Technical Debt Summary

### Test Coverage Inventory
- `tests/`: **251** `*.test.*` files (`tests/unit/`: 200; root `tests/`: 51)
- `tests/e2e/`: **14** Playwright E2E spec files (Chromium only; `continue-on-error: true` in CI)
- `packages/`: **3** test files (`@caribbean/ai`, `@caribbean/media`, `@caribbean/trust-safety`)
- `apps/`: **0** test files inside any app directory
- `supabase/tests/`: **4** SQL test suites (`00041_recognition_system_test.sql`, `00124_moderation_rls_test.sql`, `database_integrity_tests.sql`, `rls_tests.sql` — note Test 8 conflict with `00076`)

### Key Monorepo Technical Debt Affecting Mobile
1. **No generated Supabase TypeScript types** (`packages/database/src/index.ts` misses 7 tables).
2. **Stubbed PSP adapter:** `packages/payments/src/adapters/cashapp.ts` returns hardcoded sandbox success without making HTTP calls.
3. **Static studio apps:** `apps/creator-studio` and `apps/business-studio` are unauthenticated UI shells.
4. **Heavy static web assets:** `apps/web/public/audio/` stores 12 uncompressed `.wav` files (~2.65 MB each, ~31.7 MB total).
5. **Doc-vs-schema drift:** `PAYMENT-ARCHITECTURE.md` says `ledger_entries` is service-role-only, whereas `00004_ledger_accounts.sql:58-65` allows authenticated users to SELECT their own accounts' entries.
6. **Deep-link `.well-known` env dependency:** `apps/web/src/app/.well-known/apple-app-site-association/route.ts` and `assetlinks.json/route.ts` return empty/unconfigured unless `APPLE_TEAM_ID` and `ANDROID_SHA256_FINGERPRINTS` are set in production env. Also `UNIVERSAL_LINK_PATHS` omits `/post*`, `/communities*`, `/events*`, `/podcasts*`, `/live*`, `/auth/callback*`, `/creator-studio*`, `/pages*`.
7. **No APK distribution / version-check endpoint** on `tukubi.com` (`apps/web/src` contains zero APK download link or mobile version-check route).
8. **CI blind spots:** `apps/web/next.config.js` ignores ESLint during build; E2E and `pnpm audit` are non-blocking in `.github/workflows/ci.yml`.
9. **Repo root clutter:** Root holds one-off scripts (`apply-colors.js`, `rename.js`, `loadTest.js`), `walkthrough.md`, and overlapping legacy folders (`AUDIT/`, `docs/audits/`).
10. **ADR-004 conflict:** `DESIGN-SYSTEM.md:53` specifies tabs `Home, Explore, Create (+), Communities, Messages`, ADR-004 specifies Expo React Native, while this Flutter Master Blueprint specifies **Flutter/Dart** and tabs `Home, Explore, Create, Messages, Profile`. Proposed resolution: draft `ADR-014-flutter-native-mobile.md` superseding ADR-004 once approved.
