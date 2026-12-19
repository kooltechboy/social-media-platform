# TUKUBI Flutter Architecture Specification

**Date:** 2026-12-19  
**Target Directory:** `tukubi_mobile/` (alongside existing `apps/` and `packages/` — **zero** disruption to `pnpm-workspace.yaml` or `apps/web`)  
**Application ID / Bundle ID:** `com.tukubi.app` (matches existing `.well-known` routes, `store-iap.ts`, and `apps/mobile`)  
**Proposed ADR:** Supersedes `docs/adr/ADR-004-mobile-architecture.md` via proposed `ADR-014-flutter-native-mobile.md`.

---

## 1. Core Architectural Principles

1. **One Shared Ecosystem:** Connects directly to the existing Supabase project (`qixlaqwohhrynownvqwp`) and selected `tukubi.com` HTTPS API endpoints (`/api/v1/media/resolve-url`, `/api/payments/iap/verify`, `/api/translate`, `/api/v1/notifications/*`). **No** duplicate database, **no** parallel auth, **no** service-role keys in the app.
2. **Feature-First Clean Architecture (Pragmatic):** Each feature splits cleanly into `presentation/` (screens, widgets, Riverpod controllers), `domain/` (immutable models, repository interfaces, rules), and `data/` (Supabase / HTTP / local cache repositories). Avoid unnecessary ceremony for trivial read screens.
3. **Rule Zero Security:** Client checks are UX feedback only; Postgres RLS and server routes enforce authorization, pricing, moderation, and financial ledger writes.
4. **Caribbean Network Resilience First:** Every feed, inbox, profile, and composer flow assumes intermittent 3G/4G/Wi-Fi, expensive mobile data, and mid-range Android devices (3–4 GB RAM).
5. **Design System Fidelity:** Single token layer implementing `OFFICIAL_BRAND_PALETTE` with Midnight Reef dark mode (default) and Island Daylight light mode, WCAG 2.2 AA contrast, ≥48×48 dp touch targets (exceeds 44 pt), and dynamic font scaling.

---

## 2. Technology Stack & Package Selection Strategy

> [!NOTE]
> Exact package versions will be resolved against **pub.dev** using the installed Flutter stable SDK at Phase 1 initialization, verifying maintenance status, Dart 3 compatibility, license (MIT/BSD/Apache), and zero known security advisories.

| Concern | Selected Package / Approach | Rationale |
| :--- | :--- | :--- |
| **Framework** | Flutter stable / Dart 3 stable | Native Skia/Impeller rendering, predictable 60/120 fps scrolling on mid-range Android |
| **State Management & DI** | `flutter_riverpod` (+ `riverpod_annotation` where helpful) | Compile-safe, testable, handles async streams/pagination/auth lifecycle cleanly |
| **Routing & Deep Links** | `go_router` | Declarative URL-aligned routes matching `tukubi.com` Universal Links / App Links |
| **Backend SDK** | `supabase_flutter` | Official Auth, PostgREST, Realtime (Postgres Changes + Presence + Broadcast), Storage |
| **Immutable Models & JSON** | `freezed`, `json_annotation` (`build_runner`) | Safe deserialization matching Supabase schema columns, strict nullability |
| **Secure Storage** | `flutter_secure_storage` | Android Keystore / iOS Keychain for session tokens and sensitive flags |
| **Local Cache / Drafts / Offline Queue** | `drift` (SQLite) | Typed local persistence for profile cache, recent feed cache, composer drafts, queued uploads |
| **HTTP Client (REST APIs)** | `dio` | Interceptors for Bearer JWT, timeout, retry/backoff, structured logging |
| **Connectivity** | `connectivity_plus` | Reactive offline/reconnection banner and queue trigger |
| **Media & Images** | `cached_network_image`, `image_picker`, `flutter_image_compress` | Disk/memory caching, aspect-ratio sizing, client compression before upload |
| **Video (Reels / Feed / Live HLS)** | `video_player` (+ `chewie` / custom controller), `video_compress` | Native ExoPlayer (Android) / AVPlayer (iOS) with HLS `.m3u8` support and strict disposal |
| **Audio (Podcasts)** | `just_audio`, `audio_service`, `audio_session` | Seek/resume, background playback, lock-screen controls, headphone/call interruptions |
| **Camera / Recording** | `camera`, `record` | In-app photo/video capture and voice notes (optional Phase 3/4) |
| **Push Notifications** | `firebase_messaging` + `flutter_local_notifications` | FCM v1 on Android, APNs bridge on iOS, foreground banners, deep-link tap handling |
| **Localization** | `flutter_localizations` + `intl` (ARB files) | Official Flutter l10n for `en`, `es`, `fr`, `ht` (extensible to `nl`, `pap`) |
| **SVGs & Branding** | `flutter_svg` | Renders official TUKUBI vector brand marks directly |
| **Diagnostics & Telemetry** | `sentry_flutter` (with PII scrubbing) | Crash/ANR monitoring matching web Sentry integration |
| **In-App Updates / Store Info** | `package_info_plus`, `url_launcher` | Direct-APK version check against `tukubi.com` without bypassing Android security |
| **Testing** | `flutter_test`, `mocktail`, `integration_test`, `golden_toolkit` (optional) | Unit, widget, and real-device integration coverage |

---

## 3. Repository Layout (`tukubi_mobile/`)

```text
tukubi_mobile/
├── android/                  # Kotlin Gradle config, com.tukubi.app, signing (env-driven), App Links
├── ios/                      # Runner Xcode project, Info.plist, PrivacyInfo.xcprivacy, APNs, Universal Links
├── assets/
│   ├── branding/             # Official SVGs/PNGs copied from apps/web/public/brand/
│   ├── fonts/                # OFL .ttf Inter, Plus Jakarta Sans, Playfair Display
│   ├── icons/
│   └── images/
├── lib/
│   ├── main.dart             # Bootstrap, env validation, Sentry, ProviderScope
│   ├── app/
│   │   ├── app.dart          # MaterialApp.router, theme, locale, lifecycle observers
│   │   ├── config/           # AppConfig (from --dart-define-from-file, NO secrets)
│   │   ├── router/           # GoRouter, auth guard, deep-link mapper, 5-tab StatefulShellRoute
│   │   └── theme/            # TukubiTokens, Midnight Reef dark theme, Island Daylight light theme
│   ├── core/
│   │   ├── network/          # Supabase provider, Dio client, retry/connectivity service
│   │   ├── security/         # SecureSessionStorage, safe URL validator, redacting logger
│   │   ├── storage/          # Drift local database (drafts, feed cache, upload queue)
│   │   ├── errors/           # AppException hierarchy + user-friendly mapped error messages
│   │   ├── logging/          # Structured logger (debug-only verbose; PII stripped in prod)
│   │   └── utils/            # Date/currency formatters, media aspect ratio helpers, validators
│   ├── l10n/                 # app_en.arb, app_es.arb, app_fr.arb, app_ht.arb
│   ├── shared/
│   │   ├── models/           # Shared domain models (ProfileSummary, MediaAttachment, CursorPage)
│   │   ├── widgets/          # TukubiButton, TukubiAvatar, BlueStarBadge, StateViews, OfflineBanner
│   │   └── components/       # PostCard, MediaCarousel, SafetyActionSheet, UgcTermsDialog
│   └── features/
│       ├── auth/             # Login, signup, recovery, Google/Facebook/Apple OAuth, deletion
│       ├── onboarding/       # Cultural identity (optional/private), interests, legal consent
│       ├── home/             # Personalized feed shell, mode switcher (Following/Explore/Caribbean)
│       ├── posts/            # Post detail, composer, drafts, upload queue, link preview, saved
│       ├── comments/         # Threaded comments & composer
│       ├── reactions/        # Multi-reaction picker & optimistic toggle w/ rollback
│       ├── explore/          # Search, people, communities, pages, events, creators, trending
│       ├── profiles/         # Profile view/edit (w/ verified-rename warning), cover/avatar, privacy
│       ├── friends/          # Friend requests, list, mutual friends, suggestions
│       ├── communities/      # List, detail, join/leave, community feed
│       ├── pages/            # Business/entity pages, follow/unfollow
│       ├── messaging/        # Inbox, friend picker, 1:1/group thread, requests, presence, typing, media
│       ├── notifications/    # In-app feed, unread count, preferences, FCM/APNs token sync
│       ├── reels/            # Vertical video feed (preload/dispose window), upload, comments, likes
│       ├── podcasts/         # Discovery, episode list, background audio player, progress sync
│       ├── live/             # Live discovery, HLS viewer, realtime chat (ingest/gifts gated)
│       ├── creator_studio/   # Mobile drafts, published content list, basic analytics
│       ├── events/           # Discovery, detail, RSVP
│       ├── marketplace/      # Browse, product detail, wishlist (checkout gated)
│       └── settings/         # Theme, language, notifications, privacy, blocked/muted, updates, legal
├── test/                     # Unit & widget tests mirroring lib/
├── integration_test/         # End-to-end flows (auth, feed, composer, messaging)
└── README.md
```

---

## 4. Primary Navigation Architecture (5 Destinations)

Uses `StatefulShellRoute.indexedStack` to preserve scroll & input state across tabs:

1. **Home** (`/home`) — Personalized feed, stories rail, notifications bell (top bar w/ badge), search shortcut.
2. **Explore** (`/explore`) — Search, member discovery, communities, pages, events, creators, reels/podcasts entry points, real trending (hidden if stale/empty).
3. **Create** (`/create`) — Prominent center publishing center (modal/dedicated flow for post, photo/multi-image, video/reel, link, draft manager).
4. **Messages** (`/messages`) — Conversation inbox with unread badge, prominent **"New Message"** searchable friend picker, message requests tab.
5. **Profile** (`/profile`) — Own profile, media/posts/saved tabs, Creator Studio entry, Marketplace/Events shortcuts, Settings.

---

## 5. Deep-Link & Authentication Flow

- **Custom Scheme:** `tukubi://` (OAuth fallback, local dev).
- **Verified HTTPS Links:** `https://www.tukubi.com` and `https://tukubi.com` (Universal Links on iOS, App Links on Android).
- **Mapped Routes:** `/auth/callback`, `/home`, `/explore`, `/post/:id`, `/profile/:username`, `/messages`, `/messages/:conversationId`, `/notifications`, `/communities/:slug`, `/pages/:slug`, `/events/:id`, `/reels`, `/shorts`, `/podcasts/:slug`, `/live/:id`, `/marketplace/:id`, `/friends`, `/creator-studio`.
- **OAuth Strategy:** `supabase_flutter` PKCE flow (`AuthFlowType.pkce`) with secure session persistence in `flutter_secure_storage` (no plaintext `SharedPreferences`). Include **Sign in with Apple** on iOS alongside Google & Facebook once `[auth.external.apple]` is enabled in Supabase.

---

## 6. Messaging Engine Architecture (Fixing Web Flaws)

1. **Inbox Source:** Query `conversation_members` joined to `conversations` ordered by `last_message_at DESC` (NO global `.limit(200)` preview query!). Compute unread count accurately from `conversations.last_message_sequence - conversation_members.last_read_sequence` (server-synced per `00109`).
2. **Message Thread Pagination:** Fetch **newest 30 messages first** (`ORDER BY sequence_number DESC LIMIT 30`), reverse in list view, and load older pages via `sequence_number < oldestLoaded` cursor.
3. **Reactions:** Query and mutate using **`profile_id`** (matching `00053_messaging_2_hardening_and_architecture.sql`), aggregating cleanly into typed `Map<String, List<String>>` in Dart.
4. **Optimistic Send + Rollback:** Generate client `client_temp_id` (UUID v4), append local `pending` bubble, send insert/upload; reconcile on server response (or realtime INSERT matching `client_temp_id` to prevent duplicates). On failure, show `failed` state with **Retry** preserving all metadata/attachments — **never** show delivered when backend rejected.
5. **Read Receipts & Presence:** Call `mark_conversation_read(conv_id, up_to_sequence)` on open/new incoming message while visible. Display read checkmarks strictly from peer `last_read_sequence >= msg.sequence_number`. Typing indicators and online dots run on Supabase Realtime **Broadcast / Presence** channels with proper timer cancellation and disposal.
6. **Honest Security Messaging:** Do **not** display `"256-bit E2EE"` until genuine client-side end-to-end encryption is implemented; state `"Encrypted in transit (TLS) and at rest"`.
7. **Safety Controls:** Wire Mute (`conversation_members.is_muted` or preference), Block (`blocks` table), and Report (`submit_content_report()` RPC) to real backend mutations.

---

## 7. Media, Caching & Performance Budget

- **Low-end Android target:** Smooth 60 fps feed scroll on 3–4 GB RAM devices over variable LTE/3G.
- **Images:** Compress client-side (max 1920 px long edge, JPEG/WebP quality ~80%) before upload; store `width`, `height`, `aspect_ratio` on `post_media` (dual-column format per `00121`); decode thumbnails at display size using `CachedNetworkImage` `memCacheWidth`.
- **Reels Video Window:** Keep **at most 3** `VideoPlayerController` instances alive simultaneously (previous, current, next); aggressively dispose off-window controllers on swipe and app background (`AppLifecycleState.paused`).
- **Uploads:** Show determinate byte progress where supported, persist queued jobs in Drift SQLite, retry with exponential backoff on transient network failures, never discard user text/drafts on upload failure.
- **Audio (Podcasts):** Stream via `just_audio` + `audio_service` background notification; persist position to `podcast_progress` every 15s and on pause/dispose.

---

## 8. Configuration & Secret Handling

- **Zero hardcoded secrets.** Runtime config injected via `--dart-define-from-file=env/prod.json` (gitignored; template `env/example.json` committed):
  - `SUPABASE_URL` (public project URL)
  - `SUPABASE_ANON_KEY` (public anon key — RLS enforced)
  - `API_BASE_URL` (`https://www.tukubi.com`)
  - `SENTRY_DSN` (optional public DSN)
  - `APP_ENV` (`dev` | `staging` | `prod`)
  - `GOOGLE_WEB_CLIENT_ID` (public OAuth client ID if native Google Sign-In used)
- **Strictly forbidden in mobile bundle:** `SUPABASE_SERVICE_ROLE_KEY`, Stripe/PayPal secrets, Cloudflare Stream API tokens, DB passwords, VAPID/APNs/FCM server private keys, signing keystores.

---

## 9. Direct APK Distribution & Update Awareness (Android)

- Build flavors: `dev`, `staging`, `prod`.
- Signed release APK + Play Store AAB generated with gitignored upload keystore (CI secrets in GitHub Actions).
- On launch (non-blocking, cached 24h), app fetches `https://www.tukubi.com/api/v1/mobile/version?platform=android` (backed by proposed `00131_mobile_app_releases.sql`):
  - If `current < min_supported_version`: polite blocking update prompt opening `tukubi.com/download` or Play Store.
  - If `current < latest_version`: dismissible "Update Available" banner with release notes.
- Never silently install APKs or bypass Android package verification.
