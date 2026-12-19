# iOS Build, TestFlight & App Store Submission Guide — TUKUBI

> [!IMPORTANT]
> This development workstation runs **Windows**, so iOS archives cannot be compiled locally. `.github/workflows/flutter-mobile.yml` includes a `macos-latest` CI job (`flutter build ios --release --no-codesign`) to validate iOS compilation automatically.

## 1. Apple Developer Account Prerequisites
- Bundle ID: **`com.tukubi.app`** (matches `apps/web` `.well-known/apple-app-site-association` & `packages/payments/src/store-iap.ts`).
- Associated Domains capability enabled:
  - `applinks:tukubi.com`
  - `applinks:www.tukubi.com`
- Push Notifications capability enabled + **APNs Auth Key (`.p8`)** generated.
- **Sign in with Apple** capability enabled (mandatory under App Store Guideline 4.8 whenever Google/Facebook OAuth is offered!).

## 2. Backend Prerequisites Before Submission
1. Enable `[auth.external.apple]` in Supabase Dashboard (`qixlaqwohhrynownvqwp`) and `supabase/config.toml`.
2. Set `APPLE_TEAM_ID` in Vercel env for `apps/web` so `https://www.tukubi.com/.well-known/apple-app-site-association` returns active Universal Links.
3. Expand `UNIVERSAL_LINK_PATHS` in `apps/web/src/app/.well-known/apple-app-site-association/route.ts` to include `/post*`, `/communities*`, `/events*`, `/podcasts*`, `/live*`, `/auth/callback*`, `/creator-studio*`.
4. Deploy an automated 30-day hard-purge worker/cron fulfilling `public.account_deletion_requests` (`00116`) to satisfy Guideline 5.1.1(v).
5. Ensure digital subscriptions route through Apple IAP verified at `/api/payments/iap/verify`.

## 3. App Store Privacy & UGC Checklist
- [x] In-app **Account Deletion** request & cancel (`AccountDeletionScreen` → `00116` RPCs).
- [x] In-app **Report & Block** controls (`SafetyActionSheet` → `submit_content_report` + `public.blocks`).
- [x] Camera, Photo Library, and Microphone usage descriptions in `ios/Runner/Info.plist`.
- [x] `ITSAppUsesNonExemptEncryption = false`.
- [x] Honest transport-encryption notice in Messaging (no false E2EE claim).
- [ ] Upload `PrivacyInfo.xcprivacy` verified on Xcode archive.
- [ ] Complete App Store Connect screenshots (6.9", 6.5", iPad if supported), age rating (13+/17+ UGC), and support/privacy URLs (`https://www.tukubi.com/privacy`).
- [ ] Build & upload TestFlight IPA via Xcode / Codemagic / GitHub Actions macOS runner with App Store distribution certificate & provisioning profile.
