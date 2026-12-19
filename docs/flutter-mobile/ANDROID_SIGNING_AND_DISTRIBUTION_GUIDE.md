# Android Signing & Direct APK Distribution Guide — TUKUBI

## 1. Current Signing State
Release APK and AAB artifacts produced locally are currently signed with the **debug placeholder key** inside `tukubi_mobile/android/app/build.gradle.kts` (`signingConfigs.getByName("debug")`) because no production upload keystore has been provisioned yet. **Never distribute debug-signed binaries to end users or Google Play.**

## 2. Generate Production Upload Keystore (Owner Action — Store Securely!)
```bash
keytool -genkey -v \
  -keystore tukubi-upload-keystore.jks \
  -keyalg RSA -keysize 2048 -validity 10000 \
  -alias upload
```
Back up `tukubi-upload-keystore.jks` and passwords in an encrypted password manager / vault. Losing the upload keystore permanently blocks updates for direct-APK installs.

## 3. Configure Local Signing (Gitignored)
Copy `tukubi_mobile/android/key.properties.example` to `tukubi_mobile/android/key.properties` and fill in your real values. Never commit `key.properties` or `*.jks`.

## 4. Build Production Signed Artifacts
Supply real public Supabase credentials via gitignored `env/prod.json`:
```bash
flutter build apk --release --dart-define-from-file=env/prod.json
flutter build appbundle --release --dart-define-from-file=env/prod.json
```
Verify SHA-256 checksum:
```powershell
Get-FileHash build\app\outputs\flutter-apk\app-release.apk -Algorithm SHA256
```

## 5. Android App Links (`assetlinks.json`)
Extract your release certificate SHA-256 fingerprint:
```bash
keytool -list -v -keystore tukubi-upload-keystore.jks -alias upload
```
Set `ANDROID_SHA256_FINGERPRINTS` in the `apps/web` production environment (Vercel) so `https://www.tukubi.com/.well-known/assetlinks.json` serves your verified fingerprint for `com.tukubi.app`.

## 6. Direct APK Hosting & In-App Update Check (`00131`)
1. Host the signed APK at an HTTPS URL (e.g., `https://www.tukubi.com/downloads/tukubi-android-latest.apk`).
2. Upsert the release row in `public.mobile_app_releases` (`platform='android'`, `channel='production'`, `latest_version`, `latest_build_number`, `min_supported_build_number`, `download_url`, `sha256_checksum`).
3. `AppUpdateService` automatically checks and prompts users cleanly without bypassing Android installation security.
