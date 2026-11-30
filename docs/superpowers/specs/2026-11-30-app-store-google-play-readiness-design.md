# Sub-Project 5: Apple App Store & Google Play Store-Build Readiness — Design Specification

**Author:** Antigravity Engineering Agent  
**Date:** 2026-11-30  
**Branch:** `main`  
**Status:** Draft — Pending User Review  
**Governing Rules:** `AGENTS.md` (Mandates 1, 2, 4, 5, 6, 7, 8, 9, 10), `PAYMENT-ARCHITECTURE.md`, `TRUST-SAFETY.md`, Apple App Store Review Guidelines (§1.2 UGC, §2.5.2, §3.1.1 In-App Purchase, §5.1.1 Privacy & Account Deletion, §5.1.2, Privacy Manifest), Google Play Developer Program Policies (Account Deletion, Child Safety Standards / CSAE, Data Safety & Permissions Minimization, Billing)

---

## 1. Overview & Problem Statement

TUKUBI's universal mobile client (`apps/mobile`, Expo SDK 52 / React Native `0.76.5`) already ships 17+ screens, verified `1024×1024` RGB non-alpha iOS icon assets, UGC moderation/reporting/blocking (`SafetyActionSheet`), and a mandatory Community Guidelines acceptance modal (`UgcTermsModal`). However, an end-to-end store-readiness audit on `2026-11-30` identified critical submission and build blockers across native packaging, legal/deletion compliance, deep linking, and mobile digital-goods verification:

1. **Missing EAS Build & Native Store Packaging Configuration:**
   - No `apps/mobile/eas.json` exists for `development`, `preview` (Android APK / iOS simulator), and `production` (`app-bundle` AAB / App Store IPA) builds or `eas submit`.
   - `apps/mobile/app.json` lacks `ios.buildNumber`, `android.versionCode`, `ios.infoPlist.ITSAppUsesNonExemptEncryption`, `NSPhotoLibraryUsageDescription` / `NSPhotoLibraryAddOnlyUsageDescription`, `ios.privacyManifests` (required for `NSPrivacyAccessedAPICategoryUserDefaults` under Apple Privacy Manifest rules), `ios.associatedDomains`, Android `autoVerify` HTTPS App Links, and Expo SDK 52 config plugins (`expo-image-picker`, `expo-av`, `expo-font`).
   - `apps/mobile/app.json` declares `ACCESS_FINE_LOCATION` and `USE_BIOMETRIC` Android permissions that have zero runtime callers in `apps/mobile/src/`, risking Google Play permission-declaration rejection.
2. **Missing In-App & Web Account Deletion (Apple §5.1.1(v) & Google Play Data Deletion Policy):**
   - Migration `00116_legal_consent_and_account_lifecycle.sql` already provides `public.request_account_deletion(p_reason)` and `public.cancel_account_deletion(p_request_id, p_cancellation_reason)`, and Web Settings exposes account deletion, yet Mobile (`ProfileScreen.tsx`) provides no in-app Account Deletion flow.
   - No public web `/delete-account` URL exists for Google Play Console's mandatory "Delete account URL" field.
3. **Missing Public Child Safety Standards Page & Mobile Legal Surface Links:**
   - Google Play requires a public **Child Safety Standards (CSAE)** URL (`https://tukubi.com/safety`) declaring zero-tolerance policies, reporting mechanisms, and safety contact details.
   - Mobile `AuthScreen.tsx`, `ProfileScreen.tsx`, and `UgcTermsModal.tsx` lack interactive clickable links to `Privacy Policy`, `Terms of Service`, `Safety Standards`, and `Delete Account`.
4. **Missing Universal Links / App Links Server Descriptors & IAP Verification Endpoint:**
   - `apps/web` lacks `.well-known/apple-app-site-association` and `.well-known/assetlinks.json` route handlers matching `tukubi.com`.
   - `packages/payments` enforces Apple IAP / Google Play Billing routing rules for mobile digital goods (`policy-engine.ts`), yet lacks a canonical store SKU mapping (`user_premium`, `creator_plus`, `creator_pro`, `seller_pro`, `business_plus`) and a fail-closed server-side `POST /api/payments/iap/verify` route wired to `commercial_subscriptions` + `syncSubscriberBlueStar`.

---

## 2. Goals & Non-Goals

### Goals
- Produce complete, environment-driven `app.config.ts` and `eas.json` configurations ready for `expo prebuild`, `eas build`, and `eas submit` with **zero hardcoded secrets, dummy UUIDs, or fake signing keys**.
- Satisfy Apple App Store (§1.2, §3.1.1, §5.1.1(v), Privacy Manifest) and Google Play (Data Deletion URL, Child Safety CSAE URL, Minimal Permissions, Play App Bundle AAB) technical requirements across both `apps/mobile` and `apps/web`.
- Provide a fail-closed server-side IAP verification contract (`POST /api/payments/iap/verify` + `@caribbean/payments` store verifier & SKU map) aligned with `commercial_subscriptions`, `payment_transactions`, and Sub-Project 4 `syncSubscriberBlueStar`.
- Enforce store readiness via automated unit/config tests and Expo config/doctor checks.

### Non-Goals
- Generating or storing Apple Team signing certificates, `.p8` App Store Connect API keys, or Android release `.keystore` files inside the Git repository (these belong strictly in EAS Credentials / environment variables).
- Installing `react-native-iap` native modules without active App Store Connect / Google Play Console sandbox products; Sub-Project 5 establishes the server verification contract, SKU registry, and store-compliant mobile UI boundary cleanly.

---

## 3. Architecture & Subsystems

### 3.1 Expo App Configuration & EAS Build Profiles (`apps/mobile`)

1. **`apps/mobile/app.json` + `apps/mobile/app.config.ts` (static store baseline in `app.json` extended dynamically by `app.config.ts` via `{ ...config, ... }`):**
   - Preserve `apps/mobile/app.json` cleanly (keeping compatibility with `tests/unit/island-vibes-theme.test.ts`) with clean permissions, `buildNumber`, `versionCode`, `ITSAppUsesNonExemptEncryption`, `associatedDomains`, `privacyManifests`, and Expo SDK 52 config plugins.
   - `apps/mobile/app.config.ts` consumes `{ config }` from `app.json` and applies dynamic env-var overrides (`EXPO_PUBLIC_IOS_BUILD_NUMBER`, `EXPO_PUBLIC_ANDROID_VERSION_CODE`, `EXPO_PUBLIC_EAS_PROJECT_ID`).
   - Preserve core identity: `name: "TUKUBI"`, `slug: "tukubi"`, `version: "1.0.0"`, `scheme: "tukubi"`, `orientation: "portrait"`, `userInterfaceStyle: "dark"`, `newArchEnabled: true`, `backgroundColor: "#070D1A"`, icons/splash (`./assets/icon.png`, `./assets/adaptive-icon.png`, `./assets/splash.png`, `./assets/favicon.png`).
   - **iOS (`ios`):**
     - `bundleIdentifier: "com.tukubi.app"`, `buildNumber: process.env.EXPO_PUBLIC_IOS_BUILD_NUMBER || "1"`, `supportsTablet: true`.
     - `associatedDomains: ["applinks:tukubi.com", "applinks:www.tukubi.com"]`.
     - `infoPlist`:
       - `ITSAppUsesNonExemptEncryption: false` (HTTPS/TLS standard exemption only — eliminates manual App Store Connect export compliance holds per build).
       - `NSCameraUsageDescription`: `"TUKUBI uses your camera to capture photos and videos for posts, stories, reels, and live streams."`
       - `NSMicrophoneUsageDescription`: `"TUKUBI uses your microphone for reels, live broadcasts, podcasts, and voice notes."`
       - `NSPhotoLibraryUsageDescription`: `"TUKUBI accesses your photo library so you can upload images and videos from your device."`
       - `NSPhotoLibraryAddOnlyUsageDescription`: `"TUKUBI saves captured media to your photo library when you choose to export or download."`
     - `privacyManifests.NSPrivacyAccessedAPITypes`: declare `NSPrivacyAccessedAPICategoryUserDefaults` (`CA92.1` — app-local session/preference storage via AsyncStorage) and `NSPrivacyAccessedAPICategoryFileTimestamp` (`C617.1` — Expo media/file cache timestamps).
   - **Android (`android`):**
     - `package: "com.tukubi.app"`, `versionCode: Number(process.env.EXPO_PUBLIC_ANDROID_VERSION_CODE || "1")`.
     - `adaptiveIcon`: `{ foregroundImage: "./assets/adaptive-icon.png", backgroundColor: "#070D1A" }`.
     - **Permission Hygiene:** Remove unused `ACCESS_FINE_LOCATION` and `USE_BIOMETRIC`; declare strictly `["CAMERA", "RECORD_AUDIO", "MODIFY_AUDIO_SETTINGS", "READ_MEDIA_IMAGES", "READ_MEDIA_VIDEO"]`.
     - `intentFilters`: retain `tukubi://` deep links AND add `autoVerify: true` `VIEW` intent filter for `https://tukubi.com` prefixes (`/home`, `/explore`, `/marketplace`, `/reels`, `/shorts`, `/profile`, `/messages`, `/notifications`, `/friends`, `/finance`).
   - **Expo SDK 52 Config Plugins (`plugins`):**
     - `["expo-image-picker", { photosPermission: "...", cameraPermission: "...", microphonePermission: "..." }]`
     - `["expo-av", { microphonePermission: "..." }]`
     - `"expo-font"`
   - **EAS Metadata (`extra.eas`):**
     - Include `extra.eas.projectId` conditionally only when `process.env.EXPO_PUBLIC_EAS_PROJECT_ID?.trim()` is set (zero hardcoded placeholder UUIDs).

2. **`apps/mobile/eas.json`:**
   - Configure `cli.version: ">= 12.0.0"`, `cli.appVersionSource: "local"`.
   - `build.development`: `developmentClient: true`, `distribution: "internal"`, `channel: "development"`.
   - `build.preview`: `distribution: "internal"`, `android.buildType: "apk"`, `ios.simulator: true`, `channel: "preview"`.
   - `build.production`: `autoIncrement: true`, `android.buildType: "app-bundle"`, `ios.resourceClass: "m-medium"`, `channel: "production"`.
   - `submit.production`: empty or env-populated config block (`ios: {}`, `android: {}`) ready for App Store Connect / Play Console service account credentials supplied via EAS Secrets / CI without storing secrets in Git.

3. **`apps/mobile/package.json`:**
   - Add convenience validation scripts: `"config:check": "expo config --type public"`, `"prebuild:check": "expo prebuild --clean --no-install"`, and keep `"typecheck": "tsc --noEmit"`.

---

### 3.2 Mobile In-App Account Deletion & Legal / Safety UX (`apps/mobile`)

1. **Reusable Account Lifecycle Utility (`apps/mobile/src/lib/account.ts`):**
   - `STORE_LEGAL_URLS`: canonical constants (`privacy: 'https://tukubi.com/privacy'`, `terms: 'https://tukubi.com/terms'`, `safety: 'https://tukubi.com/safety'`, `deleteAccount: 'https://tukubi.com/delete-account'`).
   - `fetchPendingAccountDeletion(supabase, userId)`: queries `public.account_deletion_requests` (`status = 'scheduled'`) returning `{ id, scheduled_deletion_at, reason } | null`.
   - `requestMobileAccountDeletion(supabase, reason?)`: calls `supabase.rpc('request_account_deletion', { p_reason })` (`00116`), validates non-error result, returns scheduled request metadata.
   - `cancelMobileAccountDeletion(supabase, requestId)`: calls `supabase.rpc('cancel_account_deletion', { p_request_id: requestId, p_cancellation_reason: 'Cancelled from TUKUBI Mobile' })`.
   - `openExternalStoreUrl(url)`: safely checks `Linking.canOpenURL(url)` / calls `Linking.openURL(url)` with user-friendly fallback `Alert` rather than silent catch.

2. **`apps/mobile/src/screens/ProfileScreen.tsx` & `apps/mobile/App.tsx`:**
   - Add an **Account, Legal & Safety** section visible on the signed-in user's own profile (`isOwnProfile`):
     - Clickable links to **Privacy Policy**, **Terms of Service**, and **Safety & Child Protection Standards**.
     - **Account Deletion** control:
       - If no scheduled deletion exists: taps **Delete Account** → opens clear confirmation modal/prompt noting the 30-day grace window (`00116`) and permanent erasure of personal profile/posts upon completion → invokes `requestMobileAccountDeletion` → immediately updates screen state, optionally lets user tap **Sign Out** cleanly, or displays scheduled date + **Cancel Scheduled Deletion** button.
       - If a scheduled deletion exists: shows exact scheduled date + **Cancel Account Deletion** button invoking `cancelMobileAccountDeletion`.
   - Wire `onProfileSignOut` or ensure `supabase.auth.signOut()` transitions cleanly back to `AuthScreen` via `App.tsx`'s `onAuthStateChange` listener.

3. **`apps/mobile/src/screens/AuthScreen.tsx` & `apps/mobile/src/components/UgcTermsModal.tsx`:**
   - In `AuthScreen.tsx`, add a clean legal agreement notice below the Sign In / Create Account submit CTA with tappable **Terms of Service**, **Privacy Policy**, and **Safety Standards** links (`openExternalStoreUrl`).
   - In `UgcTermsModal.tsx`, make **Privacy Policy**, **Terms of Service**, and **Safety Standards** tappable links inside the EULA/UGC card so users can inspect full policies before accepting.

---

### 3.3 Web Store-Compliance Routes & Universal/App Link Descriptors (`apps/web`)

1. **`/delete-account` (`apps/web/src/app/delete-account/page.tsx`):**
   - Public, indexable server page meeting Google Play Data Deletion URL policy:
     - Explains step-by-step **In-App Mobile Deletion** (`Profile → Account & Privacy → Delete Account`) and **Web Deletion** (`/settings` → Account Management).
     - Explicitly itemizes **Data Deleted** (profile, bio, avatar, media, posts, comments, likes, notification preferences, OAuth links upon 30-day grace completion), **Data Retained Temporarily** (30-day grace recovery window, statutory 90-day CSAM preservation logs where legally mandated under 18 U.S.C. § 2258A, and immutable financial double-entry ledger records where legally required for tax/anti-fraud), and privacy contact (`privacy@tukubi.com`).
     - Primary CTA button linking to `/settings` (with `min-h-[44px]` touch target and Island Vibes Midnight Reef styling).

2. **`/safety` (`apps/web/src/app/safety/page.tsx`):**
   - Public Google Play **Child Safety Standards (CSAE)** & Community Safety page:
     - Explicit zero-tolerance policy against CSAM / CSAE, non-consensual imagery, grooming, and exploitation.
     - Summarizes TUKUBI's quarantine-first upload pipeline (`media-quarantine`), perceptual-hash/visual scanning, in-app user reporting (`SafetyActionSheet` / web Report button) and instant user blocking, minimum age requirement (16+ per Terms §3), 18 U.S.C. § 2258A / NCMEC escalation compliance, and direct safety contact (`safety@tukubi.com`).
     - Cross-link `/safety`, `/privacy`, `/terms`, and `/delete-account` consistently in their page footers and from [privacy/page.tsx](file:///c:/Users/Owner/Desktop/social%20media%20platform/apps/web/src/app/privacy/page.tsx) / [terms/page.tsx](file:///c:/Users/Owner/Desktop/social%20media%20platform/apps/web/src/app/terms/page.tsx).

3. **Universal Links & Android App Links (`.well-known`):**
   - `apps/web/src/app/.well-known/apple-app-site-association/route.ts` (`GET`):
     - Serves `application/json` with `Cache-Control: public, max-age=300`.
     - If `process.env.APPLE_TEAM_ID?.trim()` is set, emits `applinks.details` with `appIDs: ["${APPLE_TEAM_ID}.com.tukubi.app"]` and canonical path components (`/home`, `/explore*`, `/marketplace*`, `/reels*`, `/shorts*`, `/profile*`, `/messages*`, `/notifications*`, `/friends*`, `/financial-center*`, `/finance*`).
     - When `APPLE_TEAM_ID` is unset, returns `{ applinks: { apps: [], details: [] }, status: 'unconfigured', message: 'Set APPLE_TEAM_ID environment variable to enable iOS Universal Links.' }` (zero dummy team IDs).
   - `apps/web/src/app/.well-known/assetlinks.json/route.ts` (`GET`):
     - Serves `application/json`.
     - Parses comma-separated `process.env.ANDROID_SHA256_FINGERPRINTS` and emits standard `delegate_permission/common.handle_all_urls` target entries for `package_name: "com.tukubi.app"`; when unset, returns `[]` cleanly (zero fake SHA-256 fingerprints).

---

### 3.4 Mobile IAP SKU Registry & Fail-Closed Server Verification Contract

1. **Canonical Store SKU Mapping & Verifier Contract (`packages/payments/src/store-iap.ts`, re-exported from `@caribbean/payments`):**
   - Map official App Store / Google Play product IDs exclusively to Sub-Project 3 canonical `TierId`s (`user_premium`, `creator_plus`, `creator_pro`, `seller_pro`, `business_plus`):
     - `com.tukubi.patron.monthly` -> `{ tierId: 'user_premium', targetType: 'profile', billingInterval: 'monthly' }`
     - `com.tukubi.creator.plus.monthly` -> `{ tierId: 'creator_plus', targetType: 'profile', billingInterval: 'monthly' }`
     - `com.tukubi.creator.pro.monthly` -> `{ tierId: 'creator_pro', targetType: 'profile', billingInterval: 'monthly' }`
     - `com.tukubi.seller.pro.monthly` -> `{ tierId: 'seller_pro', targetType: 'business', billingInterval: 'monthly' }`
     - `com.tukubi.business.plus.monthly` -> `{ tierId: 'business_plus', targetType: 'business', billingInterval: 'monthly' }`
   - Implement `resolveStoreSku(productId)`: strict lookup returning `null` for unknown SKUs.
   - Implement `verifyStorePurchase({ platform, productId, transactionId, receiptData, purchaseToken })`:
     - Validates SKU via `resolveStoreSku` and runs `PaymentPolicyEngine` (`digital_subscription`, `'ios' | 'android'`).
     - Checks required store credentials (`APPLE_IAP_SHARED_SECRET` / `APPLE_APP_STORE_ISSUER_ID` + `APPLE_APP_STORE_KEY_ID` for iOS; `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` for Android).
     - Fails closed with `{ verified: false, configured: false, reason: '...' }` whenever store credentials are absent — **never accepts unverified client receipts**.
     - When credentials exist, calls official Apple App Store Server API / verifyReceipt or Google Play Developer API `purchases.subscriptionsv2.get` via injected/native HTTPS fetch and validates `bundleId === 'com.tukubi.app'` / `packageName === 'com.tukubi.app'`, active/non-revoked state, and product match.

2. **Server Verification Route (`apps/web/src/app/api/payments/iap/verify/route.ts`):**
   - Authenticated `POST` handler (requires signed-in Supabase user; supports Bearer token from mobile `Authorization: Bearer <jwt>` OR web session cookie!).
   - Validates request payload (`platform: 'ios' | 'android'`, `productId`, `transactionId`, `receiptData` / `purchaseToken`, optional `businessId`).
   - Enforces business ownership when `targetType === 'business'` (`businesses.owner_id === user.id && deleted_at IS NULL`).
   - Checks idempotency / replay protection against `payment_transactions` (`idempotency_key = iap_${platform}_${transactionId}`) using `serviceSupabase`.
   - Calls `verifyStorePurchase(...)`: returns `503` if store verification credentials are not provisioned, `422` / `400` if receipt/SKU/ownership invalid, or activates `commercial_subscriptions` + records `payment_transactions` (`status: 'completed'`, `provider: platform === 'ios' ? 'apple_pay' : 'google_pay'`) + triggers `syncSubscriberBlueStar` (`status: 'active'`).

3. **Mobile Store-Policy Guard (`apps/mobile/src/screens/FinancialCenterScreen.tsx`):**
   - Preserve §3.1.1 Store Policy Notice (`Digital Goods & Creator Tips: Routed strictly through Apple In-App Purchase / Google Play Billing on mobile devices`).
   - Ensure zero external web checkout redirects (`stripe.com`, `paypal.com/checkout`, `/financial-center/subscriptions`) are rendered or opened for digital goods inside `apps/mobile`.

---

## 4. Verification Strategy (TDD & Store-Build Gates)

1. **Automated Unit & Readiness Certification (`tests/unit/store-build-readiness.test.ts`):**
   - Validate `app.config.ts` evaluated config (`ios`, `android`, `plugins`, `privacyManifests`, permissions hygiene excluding `ACCESS_FINE_LOCATION` and `USE_BIOMETRIC`, zero fake `eas.projectId`).
   - Validate `eas.json` JSON structure and build/submit profiles (`development`, `preview`, `production` with `app-bundle`).
   - Validate `apps/mobile/assets/icon.png` (`1024×1024`, RGB non-alpha `colorType === 2`), `adaptive-icon.png` (`1024×1024`), and `splash.png`.
   - Validate mobile `ProfileScreen.tsx`, `AuthScreen.tsx`, `UgcTermsModal.tsx`, and `lib/account.ts` call `request_account_deletion` / `cancel_account_deletion` and link `/privacy`, `/terms`, `/safety`, `/delete-account`.
   - Validate `/delete-account`, `/safety`, `.well-known/apple-app-site-association`, and `.well-known/assetlinks.json` route outputs (both configured & unconfigured env cases — zero placeholder IDs).
   - Validate `@caribbean/payments` `resolveStoreSku`, `verifyStorePurchase` (fail-closed when credentials missing, rejecting unknown SKUs), and `POST /api/payments/iap/verify` (auth, ownership, replay/idempotency, fail-closed `503`, verified activation + `syncSubscriberBlueStar`).
2. **CLI & Workspace Verification:**
   - `npx.cmd expo config --json` (inside `apps/mobile`) cleanly evaluates `app.config.ts` with exit code `0`.
   - `pnpm.cmd run typecheck` (`31/31` packages pass).
   - `pnpm.cmd exec vitest run` (all store-readiness + mobile + payment + verification suites pass).
   - `node scripts/audit-zero-mock.js` (`0` violations) & zero prohibited payment-brand hits.
   - *(Note on Rollback Plan: No destructive DB schema migration is needed because `00116` and `00126` already exist; reverting the Sub-Project 5 commits cleanly restores prior `app.json` and web routes.)*
