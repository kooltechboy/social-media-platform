# ADR-014 — Flutter Native Mobile Applications (iOS & Android)

**Status:** Accepted (supersedes [ADR-004](ADR-004-mobile-architecture.md))  
**Date:** 2026-12-19  
**Context:** The Phase 0 audit (`docs/flutter-mobile/`) established that the existing Expo React Native app (`apps/mobile`) contains dependency drift against SDK 52, zero automated tests, dead screens (`FeedsScreen.tsx`), and critical client-side financial integrity defects (`FinancialCenterScreen.tsx`). To deliver a world-class, 60/120 fps native experience tuned for mid-range Android hardware and variable Caribbean networks — while sharing one unified Supabase backend (`qixlaqwohhrynownvqwp`) with the Next.js web platform — the project owner approved transitioning native mobile development to **Flutter / Dart**.  
**Decision:**
- Build the official Android and iOS applications in **`tukubi_mobile/`** using **Flutter stable / Dart 3 stable**, **Riverpod**, **GoRouter**, **`supabase_flutter`** (PKCE + `flutter_secure_storage`), **Drift** (SQLite offline cache/drafts/upload queue), and **ARB localization** (`en`, `es`, `fr`, `ht`).
- Adopt the five-destination primary navigation bar: **`Home`, `Explore`, `Create`, `Messages`, `Profile`**.
- Keep `tukubi_mobile/` decoupled from `pnpm-workspace.yaml` so existing web tooling, builds, and deployments remain unaffected.
- Preserve `apps/mobile/` read-only until Flutter passes production parity certification and the project owner approves archival.
- Enforce store policy compliance (Apple IAP / Google Play Billing for digital goods via `/api/payments/iap/verify`), Rule Zero security (no service-role keys, no client-side financial ledger writes), and honest transport-encryption messaging.  
**Consequences:**
- Web and mobile share one backend identity, database schema, RLS layer, and API surface — **not** React UI code.
- `DESIGN-SYSTEM.md` primary mobile navigation tabs align to `Home, Explore, Create, Messages, Profile`.
- Design tokens are mirrored directly from `OFFICIAL_BRAND_PALETTE` (Midnight Reef dark default + Island Daylight light).
- Local Windows hosts build/test Android natively; iOS archive, TestFlight, and App Store builds run on macOS CI runners (GitHub Actions `macos-latest` or Codemagic).
