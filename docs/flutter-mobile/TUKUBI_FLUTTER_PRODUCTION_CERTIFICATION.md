# TUKUBI Native Mobile (Flutter) — Production Certification Report

**Date:** 2026-12-19  
**Branch:** `feature/flutter-native-mobile` (branched from `main` @ `4e2b5cf` — `main` untouched)  
**App Identifier:** `com.tukubi.app` (`tukubi_mobile/`)  
**Toolchain:** Flutter `3.50.3` stable · Dart `3.14.3` · OpenJDK `17.0.19+10` · Android SDK `36.1`  
**Shared Backend:** Existing Supabase production project `qixlaqwohhrynownvqwp` (`us-east-1`, Postgres `17.6.1.155`)  
**Release Readiness Verdict:** **RC-READY (Android Engineering Complete) — External Credentials & Physical QA Pending Before Public Store Launch**

> [!IMPORTANT]
> Per Section 21 of the Master Blueprint, this report does **not** claim 100% production sign-off because production signing keys, real `env/prod.json` build injection, Firebase/APNs credentials, a macOS iOS archive, and the physical two-account messaging acceptance test require owner infrastructure and devices.

---

## 1. Existing Ecosystem Preservation & Live Migrations
- **Website (`apps/web`) preserved intact** — only `DESIGN-SYSTEM.md:53` (5-tab alignment) and `docs/adr/INDEX.md` / `ADR-004` were updated for governance (`ADR-014`).
- **Existing Expo app (`apps/mobile`) preserved read-only** until formal parity approval.
- **Live migrations applied & verified on `qixlaqwohhrynownvqwp`:**
  - `00128_mobile_security_and_rls_fixes` (dropped live `"Visible videos readable"` RLS bypass, scoped `video-uploads` storage to owner prefix, locked `record_ad_impression_and_spend` & `publish_scheduled_posts` to `service_role`, scoped `analytics_events` INSERT, added `story_reactions_story_id_fkey`, extended `media_assets` target allowlist)
  - `00129_mobile_push_tokens` (`FORCE ROW LEVEL SECURITY`, owner-only policies)
  - `00130_video_likes_table` (`FORCE ROW LEVEL SECURITY`, atomic `fn_sync_video_likes_count` trigger)
  - `00131_mobile_app_releases` (`FORCE ROW LEVEL SECURITY`, public read for active releases)

## 2. Features Completed vs Deferred

### Completed in `tukubi_mobile/` (Real Backend Wiring — Zero Mock Data)
- **Foundation & Auth (Phase 1):** Config guard (`--dart-define-from-file`, blocks `service_role`), `SecureSessionStorage` (Android Keystore / iOS Keychain + PKCE), official TUKUBI SVGs/PNGs, Midnight Reef dark & Island Daylight light themes, 4 ARB locales (`en`, `es`, `fr`, `ht`), Login / SignUp / ForgotPassword / Google + Facebook + iOS Apple OAuth, privacy-first Onboarding, Settings (theme/locale/legal/sign-out), in-app Account Deletion (`00116` RPCs).
- **Core Social (Phase 2):** Ranked/recent Home Feed (`For You` / `Following` / `Saved`, pagination, pull-to-refresh, optimistic like/save w/ rollback), PostCard (`share_plus`, verified `BlueStarBadge`), PostDetail w/ live comments, Composer (camera/gallery multi-image, `post-media` upload, dual-column `post_media` write `00121`, `idempotency_key`, offline `DraftStore`), Explore (sanitized search across People, Communities w/ join/leave, Pages w/ `toggle_page_follow` RPC), Profile & EditProfile (avatar upload + `00126` verified-rename warning), Friends (accept/decline/list), `SafetyActionSheet` (`submit_content_report` + `public.blocks`).
- **Messaging & Notifications (Phase 3):** Inbox (exact `00109` sequence unread counts, no `.limit(200)` truncation), New Message Friend/Member Picker, `ChatThreadScreen` (fixes `message_reactions.profile_id`, newest-first descending cursor pagination, real peer `last_read_sequence` receipts, optimistic `client_message_id` dedupe/retry, Broadcast typing w/ cleanup, persistent mute, honest TLS encryption copy), Notifications center (deep-link routing fixed), `registerPushToken`/`deactivatePushToken` wired to `mobile_push_tokens` (`00129`).
- **Creator Ecosystem (Phase 4):** Vertical swipe Reels (max 3 active `VideoPlayerController`s, background pause, `video_likes` `00130`, `video-uploads` owner-prefix upload), Podcasts (`just_audio` + `audio_session` + `podcast_progress` sync), Live discovery & HLS viewer w/ Broadcast chat (never selects `rtmps_key`/`ingest_key_hash`, no fake prerecorded streams), Creator Studio mobile subset (real counts, KYC status, web-first button).
- **Extended Features (Phase 5):** Events (browse + `event_attendees` RSVP), Marketplace (browse + `marketplace_wishlists`, web-first detail/checkout notice), `AppUpdateService` (`mobile_app_releases` `00131`).
- **Hardening & CI (Phase 6):** `supabase/functions/send-mobile-push/index.ts` (service-role authenticated), `.github/workflows/flutter-mobile.yml` (Android + macOS iOS `--no-codesign`), `android/key.properties.example`, static security scan clean.

### Explicitly Deferred / Web-First (With Justification)
- **Audio/Video Calling:** Web `CallOverlayModal` is UI-only with zero signaling; deferred until real WebRTC/TURN infrastructure is approved.
- **Business AI Messaging Bot:** Web action returns hardcoded strings; deferred until backed by real LLM + server identity.
- **Live Camera Mobile Broadcast & Live Gifts:** Gated on real RTMPS/WHIP ingest & double-entry ledger gift charging.
- **Relief Donations & Financial Center Payouts/Ads:** Web-first; avoids store-policy violations and keeps ledger writes strictly server-side.
- **Admin & Moderation Consoles:** Dedicated RBAC web apps (`apps/admin`, `apps/moderation`).

## 3. Verified Build & Test Evidence

| Check | Result |
| :--- | :--- |
| **`flutter analyze`** | **`No issues found!`** (`45.8s`) |
| **`flutter test`** | **`21/21` passed** (`app_exception_test`, `auth_validators_test`, `draft_store_test`, `explore_sanitizer_test`, `messaging_logic_test`, `phase4_5_logic_test`, `relative_time_test`, `widget_test`) |
| **Static Security Scan (`tukubi_mobile/lib`)** | **Clean** — only hits are the `service_role` rejection guardrail in `app_config.dart` / `app.dart`. |
| **Android Debug APK** | `tukubi_mobile/build/app/outputs/flutter-apk/app-debug.apk` — `177,839,860` bytes (**Succeeded**) |
| **Android Release APK (RSA-2048 Signed, `env/prod.json`)** | `tukubi_mobile/build/app/outputs/flutter-apk/app-release.apk` — `70,163,844` bytes (`66.9 MB`, **Succeeded**) |
| **Android Release APK SHA-256** | `187241D0B2B5FCCEA6D693E000BFAB98F4722DD26BAB8FEF74338D25A81BDDC0` |
| **Android Release AAB (RSA-2048 Signed, `env/prod.json`)** | `tukubi_mobile/build/app/outputs/bundle/release/app-release.aab` — `67,581,826` bytes (`64.5 MB`, **Succeeded**) |
| **Android Release AAB SHA-256** | `F3ED1458A47CDDAA2A48230B3779414D47CC7FBCDCDE7EDDF0F3B0ACB13A125B` |
| **Android Signing Cert Fingerprint (`ANDROID_SHA256_FINGERPRINTS`)** | `0E:FB:A9:19:17:A3:5E:99:E5:8F:D4:29:D7:AD:DD:2F:5E:E3:DE:44:75:2A:71:72:30:DD:C7:BE:22:18:FF:02` |
| **Live Edge Functions (`qixlaqwohhrynownvqwp`)** | **4 `ACTIVE` (`verify_jwt: true`):** `compute-trending`, `reconcile-daily`, `send-mobile-push`, `purge-deleted-accounts` |
| **Live Security Advisor Delta (post-`00128`)** | `anon_security_definer_function_executable`: **11 → 1** · `authenticated_security_definer_function_executable`: **54 → 48** |
| **iOS Build** | **Not executed locally** (Windows host — macOS CI job configured + `PrivacyInfo.xcprivacy` added). |

> [!TIP]
> Back up the gitignored keystore (`tukubi_mobile/android/tukubi-upload-keystore.jks`) and `tukubi_mobile/android/key.properties` into an encrypted vault immediately. Losing the keystore permanently blocks updates to direct-APK installs.

## 4. Remaining Pre-Launch Checklist (Owner / External Actions)
1. **Android Production Signing & Direct Hosting:** Generate upload keystore, populate gitignored `android/key.properties` + `env/prod.json`, rebuild signed APK/AAB, set `ANDROID_SHA256_FINGERPRINTS` on Vercel, seed `public.mobile_app_releases`.
2. **iOS / TestFlight:** Run `.github/workflows/flutter-mobile.yml` on macOS runner, enable Sign in with Apple (`[auth.external.apple]`), set `APPLE_TEAM_ID` on Vercel, configure App Store distribution signing (see [IOS_RELEASE_AND_TESTFLIGHT_GUIDE.md](IOS_RELEASE_AND_TESTFLIGHT_GUIDE.md)).
3. **Push Notifications:** Provision free Firebase (FCM v1) + APNs `.p8` key, configure Supabase secrets, deploy `send-mobile-push` (see [PUSH_NOTIFICATIONS_SETUP.md](PUSH_NOTIFICATIONS_SETUP.md)).
4. **Supabase Auth & Edge Functions:** Enable HaveIBeenPwned leaked password protection; add auth check to `compute-trending` before deploying `compute-trending` and `reconcile-daily`; add 30-day hard-purge cron for `account_deletion_requests` (`00116`).
5. **Physical Two-Account QA Test:** Run Account A ↔ Account B messaging, Reels playback/memory, offline draft recovery, and push tap tests on mid-range Android & iOS hardware.
6. **Web Cleanup Follow-Ups:** Fix web `message_reactions` (`profile_id`), `exportAccountDataAction` (`comments` / `saved_posts.profile_id`), `live_gifts` / `relief_donations` ledger debits, `verifyReliefCampaignAction` admin check, and `cashapp.ts` stub.
7. **Typography & Full i18n Expansion:** Bundle OFL `.ttf` builds of `Inter`, `Plus Jakarta Sans`, and `Playfair Display`; expand ARB keys to Phases 2–5 screens for full `es`/`fr`/`ht` coverage.
8. **Rollback Plan:** Leave `main` / `tukubi.com` running untouched; Flutter distribution is additive. Any DB rollback scripts live in `supabase/rollbacks/00128..00131_*_rollback.sql`.
