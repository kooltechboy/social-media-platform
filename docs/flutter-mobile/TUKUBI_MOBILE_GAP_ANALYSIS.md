# TUKUBI Mobile Gap Analysis (Web + Existing Expo App → Flutter Native)

**Date:** 2026-12-19  
**Purpose:** Identify every backend, security, platform, UX, and distribution gap separating the current TUKUBI ecosystem from a production-ready native Flutter Android & iOS launch.

---

## 1. Platform & Tooling Gaps

| Gap ID | Area | Current State | Required State for Production | Priority |
| :--- | :--- | :--- | :--- | :---: |
| **GAP-01** | **Flutter / Dart SDK** | Not installed on Windows workstation | Flutter stable + Dart stable installed & verified via `flutter doctor` | **P0 (Blocker)** |
| **GAP-02** | **macOS / iOS Build Host** | Windows-only workstation; zero macOS runner | macOS CI runner (GitHub Actions / Codemagic) for Xcode archive, TestFlight & App Store submission | **P1** |
| **GAP-03** | **ADR Governance** | `ADR-004` mandates Expo React Native; `DESIGN-SYSTEM.md:53` tabs differ from Blueprint | Draft & approve `ADR-014-flutter-native-mobile.md` superseding `ADR-004`; reconcile nav tabs (`Home, Explore, Create, Messages, Profile`) | **P1** |
| **GAP-04** | **Generated DB Types** | No Supabase generated types; handwritten `Table` union misses 7 tables | Generate TypeScript `Database` types for web + Dart typed DTOs/Freezed models aligned to live Postgres 17 schema | **P2** |
| **GAP-05** | **CI/CD for Mobile** | `.github/workflows/ci.yml` only tests web monorepo | Add Flutter CI workflow (`flutter analyze`, `dart test`, `flutter test`, Android release APK/AAB build, optional iOS macOS build) | **P1** |

---

## 2. Backend & Infrastructure Gaps (Shared Web + Mobile Impact)

| Gap ID | Area | Current Verified Defect | Remediation Required | Priority |
| :--- | :--- | :--- | :--- | :---: |
| **GAP-06** | **Push Notification Transport** | `user_push_subscriptions` (`00123`) is Web Push VAPID only; **zero push sender** exists anywhere | Add `mobile_push_tokens` migration (`00129`) + deploy Supabase Edge Function dispatcher for **FCM v1 (Android)** and **APNs (iOS)** + fix `packages/notifications/src/push.ts:57` deep-link routes | **P0 (Messaging/Retention)** |
| **GAP-07** | **Live Edge Functions Not Deployed** | `qixlaqwohhrynownvqwp` has **`[]`** Edge Functions deployed (`compute-trending` and `reconcile-daily` exist locally only) | Add auth check to `compute-trending`, then deploy both `compute-trending` and `reconcile-daily` | **P1** |
| **GAP-08** | **`public.videos` RLS Bypass** | Legacy `"Visible videos readable"` policy still live on prod, bypassing moderation & blocks | Drop legacy policy in `00128` before Reels/Shorts mobile rollout | **P0 (Trust & Safety)** |
| **GAP-09** | **Reels / Shorts Likes Model** | `toggleReelLikeAction` & `toggleShortLikeAction` overload `video_views.completed` boolean | Add `public.video_likes` table (`00130`) with owner RLS + atomic counter trigger | **P1** |
| **GAP-10** | **Messaging Bugs & False E2EE** | Web has `message_reactions` column/shape crash, oldest-100 truncation, fake double-check receipts, unpersisted mute/block/report, false `"256-Bit E2EE"` copy | Flutter implements correct schema (`profile_id`), descending cursor pagination, real `last_read_sequence` receipts, DB-backed mute/block/report, honest transport-encryption copy | **P0** |
| **GAP-11** | **Audio/Video Calling** | `CallOverlayModal` is UI-only (`setTimeout` + `Math.random()`) with zero signaling | Do NOT port fake calling to Flutter; defer until Cloudflare Calls / LiveKit / WebRTC signaling is funded and engineered | **P2 (Deferred)** |
| **GAP-12** | **Live Streaming Mobile Ingest & Gifts** | Web host uses local `MediaRecorder` only; co-host is DB-only; `live_gifts` inserts without charging | Flutter supports HLS viewer + real-time chat first; gate mobile camera broadcast on real RTMPS/WHIP ingest and gate gifts on double-entry ledger debit | **P1** |
| **GAP-13** | **Financial Security Defects** | `apps/mobile` `FinancialCenterScreen.tsx` writes `payment_connections`/`transfer_records` directly; `relief_donations` skips payment; `cashapp.ts` is stubbed; `record_ad_impression_and_spend` accepts arbitrary `p_viewer_id` | Never port client-side ledger writes; route IAP via `/api/payments/iap/verify`; fix `record_ad_impression_and_spend` (`00128`), `relief_donations`, and `verifyReliefCampaignAction` (`user.id.includes('admin')`) | **P0 (Financial/Security)** |
| **GAP-14** | **Account Deletion Hard Purge** | `00116` schedules 30-day `pending_deletion`, but no purge cron/worker exists | Build scheduled purge Edge Function/job before store submission while wiring in-app deletion request/cancel now | **P1 (Store Compliance)** |
| **GAP-15** | **Data Export Bug** | `settings-actions.ts:301-302` queries non-existent `post_comments` and wrong `saved_posts.user_id` | Fix web action to use `comments` and `saved_posts.profile_id` before exposing export in mobile | **P2** |
| **GAP-16** | **Apple Sign-In** | Disabled in `supabase/config.toml`; not rendered on web | Enable `[auth.external.apple]` + Apple Developer Services ID before iOS submission (Apple Guideline 4.8) | **P1 (iOS Blocker)** |
| **GAP-17** | **Auth Leaked Password Protection** | Disabled on live prod Auth (`qixlaqwohhrynownvqwp`) | Enable HaveIBeenPwned leaked password protection in Supabase Auth settings | **P1 (Security)** |
| **GAP-18** | **Deep Links (`.well-known`)** | `APPLE_TEAM_ID` / `ANDROID_SHA256_FINGERPRINTS` env vars drive live JSON; routes omit `/post*`, `/communities*`, `/events*`, `/podcasts*`, `/live*`, `/auth/callback*` | Configure env vars once signing keys exist and expand `UNIVERSAL_LINK_PATHS` | **P1** |
| **GAP-19** | **APK Hosting & Update Check** | Zero APK download page or app version-check endpoint on `tukubi.com` | Add `mobile_app_releases` table (`00131`) or JSON endpoint + `/download` page on `tukubi.com` with SHA-256 verification | **P1 (Android Direct Dist.)** |
| **GAP-20** | **Drafts Cross-Device Sync** | Web drafts stored in `localStorage` only | Flutter persists drafts locally via Drift/SQLite with optional sync to `creator_content_drafts` | **P2** |

---

## 3. UI/UX, Localization & Performance Gaps

| Gap ID | Area | Current State | Required State |
| :--- | :--- | :--- | :--- |
| **GAP-21** | **Localization Completeness** | 6 dictionaries exist in `@caribbean/localization`, but only ~14 web files consume them | Flutter ships zero hardcoded UI strings using ARB localization (`en`, `es`, `fr`, `ht` at launch; `nl`/`pap` ready for expansion) |
| **GAP-22** | **Theme Token Fragmentation** | Split between `island-vibes` (legacy default) and `midnight-reef` (primary) | Flutter enforces one clean design system from `OFFICIAL_BRAND_PALETTE` (Midnight Reef dark + Island Daylight light) |
| **GAP-23** | **Low-Connectivity / Offline UX** | Web has `/offline` static page only; no draft/upload queue | Flutter caches profile/recent feed, persists drafts locally, queues uploads with retry, shows clear offline/pending sync badges |
| **GAP-24** | **Heavy Media Bandwidth** | Web hosts 31.7 MB uncompressed `.wav` files and raw full-size media | Flutter uses compressed uploads, aspect-ratio/thumbnail reuse, `cached_network_image`, range-streamed video preloading, and strict disposal for Caribbean mobile networks |
| **GAP-25** | **Typography Bundling** | Fonts exist as `.woff2` in `apps/web/src/app/fonts/`; `apps/mobile` has no custom fonts | Bundle OFL-licensed `.ttf` builds of `Inter`, `Plus Jakarta Sans`, and `Playfair Display` in `tukubi_mobile/assets/fonts/` |

---

## 4. Feature-by-Feature Mobile Scope Classification

| Feature | Target Scope in Flutter | Justification |
| :--- | :--- | :--- |
| Auth, Onboarding, Session, Deletion | **Fully implemented in mobile** | Core access + App Store / Play compliance |
| Home Feed, Posts, Comments, Reactions, Saved, Shares | **Fully implemented in mobile** | Core social loop |
| Explore, People Search, Communities, Pages | **Fully implemented in mobile** | Core Caribbean discovery |
| Create (Text, Multi-Image, Video, Camera, Gallery, Drafts, Retry) | **Fully implemented in mobile** | Core UGC loop |
| Messaging (Inbox, Friend Picker, 1:1, Group, Requests, Media, Realtime, Receipts, Typing, Block/Report) | **Fully implemented in mobile** | Critical TUKUBI product pillar |
| Profile, Friends, Privacy, Settings | **Fully implemented in mobile** | Core identity |
| Notifications + Push (FCM/APNs) | **Fully implemented in mobile** | Critical re-engagement |
| Reels / Shorts (vertical video, playback, upload, comments, likes) | **Fully implemented in mobile** (Phase 4) | Requires `00128` + `00130` fixes first |
| Podcasts (discovery, playback, seek/resume, background audio) | **Fully implemented in mobile** (Phase 4) | Strong real backend (`00100`) |
| Live Streaming (viewer + chat + status) | **Implemented with limited mobile functionality** (Phase 4) | Mobile ingest & gifts gated on real RTMPS/WHIP + ledger integration |
| Creator Studio | **Implemented with limited mobile functionality** (Phase 4) | Drafts, publishing, content list, basic stats; advanced editing web-first |
| Events | **Fully implemented in mobile** (Phase 5) | Real backend; add detail screen even before web `/events/[id]` |
| Marketplace (browse, details, wishlist, seller contact) | **Implemented with limited mobile functionality** (Phase 5) | Checkout gated by `MARKETPLACE_COMMERCE_ENABLED` & IAP/Play policy |
| Financial Center / Ads Manager / Seller Payouts | **Web-first with mobile entry point** | Avoids store-policy conflicts and protects against client ledger risk |
| Admin & Moderation Consoles | **Web-first only** | Desktop RBAC tools (`apps/admin`, `apps/moderation`) |
| Audio/Video Calling & Business AI Chat | **Deferred with justification** | Currently UI-only/mocked on web; no signaling/LLM backend |
| Relief Donations | **Deferred / browse-only** | Payment & admin-check defects on web backend (`relief/actions.ts`) |
| Recognition / Academy / Labs | **Deferred / web entry point** | Non-blocking secondary ecosystem module |
