# TUKUBI Mobile Implementation Roadmap

**Date:** 2026-12-19  
**Branch:** `feature/flutter-native-mobile`  
**Execution Principle:** No phase closes until automated tests pass, security impact is reviewed, backend compatibility is verified, documentation is updated, and release-blocking defects are resolved.

---

## Phase Overview

```mermaid
flowchart LR
    P0["Phase 0: Audit (DONE)"] --> P1["Phase 1: Foundation"]
    P1 --> P2["Phase 2: Core Social"]
    P2 --> P3["Phase 3: Messaging & Push"]
    P3 --> P4["Phase 4: Creator Ecosystem"]
    P4 --> P5["Phase 5: Extended Features"]
    P5 --> P6["Phase 6: Hardening"]
    P6 --> P7["Phase 7: Release Certification"]
```

---

## Phase 0 — Complete Repository & Infrastructure Audit *(Completed 2026-12-19)*
- Audited monorepo (`apps/*`, `packages/*`), CI/CD, branding/fonts, `apps/mobile` Expo codebase, all 125 web pages + 47 API routes, all 127 Supabase migrations, live project `qixlaqwohhrynownvqwp` (migrations, storage buckets, realtime tables, Edge Functions, security advisors).
- Created branch `feature/flutter-native-mobile`.
- Produced all 7 audit documents under `docs/flutter-mobile/`.
- **Blocker discovered before Phase 1 build:** Install Flutter stable SDK + Dart SDK on Windows workstation (Java 17 and Android SDK `34–36` are already installed).

---

## Phase 1 — Foundation, Prerequisites & Auth
**Prerequisites (Approvals / Setup):**
1. Install Flutter stable SDK on workstation and confirm `flutter doctor` passes for Android toolchain.
2. Review/approve `ADR-014-flutter-native-mobile.md` (superseding `ADR-004`).
3. Review/approve security migration `00128_mobile_security_and_rls_fixes.sql` (fixes live `public.videos` RLS bypass, `video-uploads` storage policy, `record_ad_impression_and_spend`, `analytics_events`, `story_reactions` FK, `media_assets` CHECK, `publish_scheduled_posts()` grant).
4. Enable HaveIBeenPwned leaked password protection in Supabase Auth dashboard.

**Deliverables:**
- Scaffold `tukubi_mobile/` (`com.tukubi.app`, Android + iOS configs, flavors `dev`/`staging`/`prod`, gitignored `env/*.json` + `env/example.json`).
- Copy official TUKUBI brand assets (`apps/web/public/brand/`) and OFL `.ttf` fonts (`Inter`, `Plus Jakarta Sans`, `Playfair Display`).
- Implement `TukubiTheme` (Midnight Reef dark + Island Daylight light), typography, spacing, reusable primitives (`TukubiButton`, `TukubiAvatar`, `BlueStarBadge`, loading/empty/error states).
- Configure `GoRouter` with 5-tab `StatefulShellRoute` (`Home`, `Explore`, `Create`, `Messages`, `Profile`) and deep-link handler.
- Wire `supabase_flutter` with PKCE + `flutter_secure_storage`, Drift local SQLite database, Dio client, structured logging, Sentry hook.
- Build full Auth & Onboarding: Login, Registration, Password Recovery, Google/Facebook OAuth (+ Apple button gated on Supabase config), Legal Consent (`record_legal_consent`), Session Restoration, Logout, Account Deletion request/cancel (`00116`).
- Configure ARB localization (`en`, `es`, `fr`, `ht`) from day one.
- **Exit Gate:** `flutter analyze` zero errors, unit/widget tests for auth & router pass, real existing TUKUBI user can sign in, persist session across restart, and log out.

---

## Phase 2 — Core Social Experience
**Deliverables:**
- **Home Feed:** Personalized & multi-mode feed (`Following`, `Explore`, `Caribbean`), pagination, pull-to-refresh, offline feed cache, stories rail, ad slots (if active), visibility controls.
- **Posts & Composer (`Create`):** Text, photo, multi-image, video upload, camera/gallery picker, client-side compression, link preview via `/api/v1/media/resolve-url`, dual-column `post_media` writes (`00121`), quarantine upload flow (`00124`), Drift local drafts + retryable background upload queue.
- **Engagement:** Threaded comments, multi-reaction picker w/ optimistic rollback, sharing, saved posts (`profile_id`), report/block/hide controls (`submit_content_report`).
- **Explore:** People search, communities, pages, creator discovery, real trending (only when `compute-trending` is deployed & populated; never fabricated).
- **Profiles & Friends:** Own & member profiles, edit profile (with verified-rename warning per `00126`), avatar/cover upload, friends list, friend requests, mutual friends, follows, privacy settings.
- **Communities & Pages:** Discovery, detail view, join/leave/follow, community feed.
- **Exit Gate:** Posts created on mobile appear immediately on `tukubi.com` (and vice versa); offline draft survives restart; widget & integration tests pass.

---

## Phase 3 — Real-Time Messaging & Push Notifications
**Prerequisites (Approvals / Backend):**
1. Review/approve `00129_mobile_push_tokens.sql` (`public.mobile_push_tokens`).
2. Provision Firebase project (FCM v1 service account) for Android and APNs key (`.p8`) for iOS (stored strictly in Supabase Edge Function secrets — zero cost tier for FCM/APNs).
3. Fix deep-link mapping bug in `packages/notifications/src/push.ts:57`.

**Deliverables:**
- **Inbox:** Accurate unread counts from `conversations.last_message_sequence - conversation_members.last_read_sequence`, search, message requests tab, prominent **"New Message"** searchable friend picker (`get_user_messaging_friends()`).
- **Conversations:** 1:1 & group threads, newest-first descending cursor pagination, text, image/video/file attachments, link previews, message reactions (`profile_id`), edit/delete.
- **Realtime & Recovery:** Supabase Realtime `messages`/`conversations`/`conversation_members` subscriptions, Presence (online dots), Broadcast (typing indicators with proper timer cleanup), idempotent optimistic send (`client_temp_id`) with visible `sending` / `sent` / `delivered` / `read` / `failed` + full-metadata Retry.
- **Honest Security Copy & Safety:** Remove false E2EE claims; wire DB-persisted mute, block, and `submit_content_report()`.
- **Notifications & Push:** In-app notification center, preferences, FCM/APNs token registration/rotation/deactivation, Edge Function push dispatcher with lock-screen privacy controls, deep-link tap navigation.
- **Exit Gate (Two-Account Physical-Device Acceptance Test):** Account A ↔ Account B both directions — delivery, ordering, unread counts, restart persistence, reconnect deduplication, push notification tap deep-link, unauthorized RLS rejection.

---

## Phase 4 — Creator Ecosystem
**Prerequisites (Approvals / Backend):**
1. Review/approve `00130_video_likes_table.sql` (replaces `video_views.completed` overloading).
2. Confirm Cloudflare Stream creds (`CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_STREAM_API_TOKEN`) for live RTMPS/HLS status.

**Deliverables:**
- **Reels / Shorts:** Vertical swipe player (max 3 live controllers, strict background disposal), caption/creator overlays, comments, `video_likes` toggle, sharing, video upload + compression.
- **Podcasts:** Discovery, show profiles, episodes, chapters, transcripts, `just_audio` + `audio_service` background playback, lock-screen controls, headphone/interruption handling, `podcast_progress` sync.
- **Live Streaming (Phased):** Live discovery, HLS viewer (`video_player`), real-time chat (add `live_messages` to `supabase_realtime` or Broadcast channel), status & moderation. *Mobile camera broadcast and paid live gifts remain gated until real RTMPS/WHIP ingest and double-entry ledger gift charging are implemented.*
- **Creator Studio (Mobile Subset):** Content list, drafts manager, publishing, Reels/Podcast management, basic real analytics from `creator_accounts`/`videos`/`podcasts`. Advanced editing remains web-first.
- **Exit Gate:** Memory/scroll profiling on mid-range Android (no video controller leak), background podcast audio verified, RLS blocks rejected/blocked videos.

---

## Phase 5 — Extended Ecosystem Features
**Deliverables:**
- **Events:** Discovery, detail view, RSVP, tickets display (read-only if purchase web-first).
- **Marketplace:** Browse, search, product detail, wishlist, store view, seller contact. Checkout remains gated behind `MARKETPLACE_COMMERCE_ENABLED` and IAP/Play Billing compliance for digital goods.
- **Pages & Directory:** Enhanced discovery, member directory filters.
- **Help / Legal / Recognition:** Lightweight in-app reader or secure web links to `/help`, `/learn`, `/privacy`, `/terms`, `/safety`, `/recognition`.
- **Financial Center / Ads Entry Points:** Safe deep-links to web where payouts/ads/seller flows belong; zero client-side ledger writes.
- **Android Direct Update Check:** Wire `00131_mobile_app_releases.sql` + `/api/v1/mobile/version` + `/download` page on `tukubi.com`.
- **Exit Gate:** Every web route accounted for in mobile matrix (native, limited, web-first entry, or deferred).

---

## Phase 6 — Hardening, Security, Localization & Performance
**Deliverables:**
- **Security Audit:** Verify zero secrets in APK/AAB bundle (`strings`/decompile check), confirm certificate/TLS hygiene, strict deep-link validation, file upload type/size checks, `flutter_secure_storage` check, debug logs stripped in release builds, RLS penetration checks.
- **Localization QA:** Complete `en`, `es`, `fr`, `ht` translations; verify ±30% text expansion, date/number/currency formatting, screen-reader labels across all 4 locales.
- **Accessibility Audit:** WCAG 2.2 AA contrast checks (dark + light), TalkBack / VoiceOver traversal, ≥48×48 dp touch targets, dynamic text scaling (`textScaler` up to 2.0x), reduced-motion compliance.
- **Performance & Low-Connectivity Testing:** Profile cold start, frame timing, memory pressure on mid-range Android hardware under throttled 3G/offline toggle; verify zero draft loss.
- **Account Deletion Purge Worker:** Deploy scheduled Edge Function/cron fulfilling 30-day `account_deletion_requests` (`00116`) prior to store submission.
- **Exit Gate:** Zero critical/high security findings; no P0/P1 crashes or data-loss defects; all release-blocking unit/widget/integration tests green.

---

## Phase 7 — Release Certification & Distribution
**Deliverables:**
- **CI/CD Pipeline:** `.github/workflows/flutter-mobile.yml` (`analyze`, `test`, Android release APK + AAB, macOS iOS build job).
- **Android Release Artifacts:** Debug APK, signed release APK (for direct `tukubi.com/download` hosting w/ SHA-256 checksum), signed Play Store AAB, configured `assetlinks.json` via `ANDROID_SHA256_FINGERPRINTS`.
- **iOS Release Preparation:** Complete Xcode project, icons, launch screen, `PrivacyInfo.xcprivacy`, APNs entitlements, `APPLE_TEAM_ID` for `apple-app-site-association`, Sign in with Apple enabled, TestFlight archive on macOS runner, App Store submission checklist.
- **Final Report:** `docs/flutter-mobile/TUKUBI_FLUTTER_PRODUCTION_CERTIFICATION.md` with real command outputs, test evidence, security/performance metrics, known limitations, rollback procedures, and maintenance runbook.
