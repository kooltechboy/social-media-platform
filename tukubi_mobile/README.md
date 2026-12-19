# TUKUBI Native Mobile (Flutter)

Official Android and iOS mobile application for **TUKUBI — The Caribbean Connected.**  
*Born in the Caribbean. Built for the World.*

This app shares the **existing TUKUBI Supabase backend** (`qixlaqwohhrynownvqwp`) with `https://www.tukubi.com/`. It does **not** create a separate social network or store any service-role keys/secrets.

## Architecture & Docs
See `../docs/flutter-mobile/` for all Phase 0 audit reports, architecture specs, roadmap, and risk register, plus `../docs/adr/ADR-014-flutter-native-mobile.md`.

## Prerequisites
- Flutter stable SDK (`3.50.3` / Dart `3.14.3` verified on Windows)
- Android SDK `36.1.0` + JDK 17 (for Android builds)
- macOS + Xcode + CocoaPods (for iOS builds / TestFlight)

## Configuration (Zero Secrets in Repo)
Copy `env/example.json` to `env/dev.json` (gitignored) and supply only **public** client credentials:

```json
{
  "APP_ENV": "dev",
  "SUPABASE_URL": "https://<project-ref>.supabase.co",
  "SUPABASE_ANON_KEY": "<public-anon-key>",
  "API_BASE_URL": "https://www.tukubi.com",
  "SENTRY_DSN": ""
}
```

## Common Commands
```bash
flutter pub get
flutter gen-l10n
flutter analyze
flutter test
flutter run --dart-define-from-file=env/dev.json
flutter build apk --release --dart-define-from-file=env/prod.json
```

## Localization
Supports **English (`en`)**, **Spanish (`es`)**, **French (`fr`)**, and **Haitian Kreyòl (`ht`)** via ARB files in `lib/l10n/`.
