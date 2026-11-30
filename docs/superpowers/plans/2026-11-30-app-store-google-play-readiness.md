# Apple App Store & Google Play Store-Build Readiness Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prepare TUKUBI (`apps/mobile`, `apps/web`, `@caribbean/payments`) for Apple App Store and Google Play production builds with compliant Expo/EAS configs, minimal permissions, in-app & web account deletion, public Child Safety (CSAE) & legal routes, Universal/App Links descriptors, and a fail-closed mobile IAP verification API contract.

**Architecture:** Preserve `apps/mobile/app.json` as the static Midnight Reef store baseline extended dynamically by `apps/mobile/app.config.ts` (`{ ...config, ... }`) paired with `apps/mobile/eas.json`; wire Mobile Account Deletion (`apps/mobile/src/lib/account.ts`, `ProfileScreen.tsx`) directly to existing migration `00116` RPCs alongside public `/delete-account`, `/safety`, and `.well-known` Web endpoints; and define canonical IAP SKU mapping + fail-closed `POST /api/payments/iap/verify` in `@caribbean/payments` and `apps/web` integrated with `activatePlatformSubscription` / `syncSubscriberBlueStar`.

**Tech Stack:** Expo SDK 52 (`expo ~52.0.0`, `eas.json`, `expo-config-plugins`), React Native `0.76.5`, Next.js 15 App Router, Supabase RPC (`00116_legal_consent_and_account_lifecycle.sql`), TypeScript, Vitest (`pnpm.cmd exec vitest run`).

**Spec:** [docs/superpowers/specs/2026-11-30-app-store-google-play-readiness-design.md](docs/superpowers/specs/2026-11-30-app-store-google-play-readiness-design.md)

## Global Constraints

- Brand & identifiers: `name: "TUKUBI"`, `slug: "tukubi"`, `scheme: "tukubi"`, `ios.bundleIdentifier: "com.tukubi.app"`, `android.package: "com.tukubi.app"`, `newArchEnabled: true`, `backgroundColor: "#070D1A"`.
- Zero hardcoded secrets, fake UUIDs, fake Apple Team IDs, or fake keystore fingerprints in Git — read `EXPO_PUBLIC_EAS_PROJECT_ID`, `EXPO_PUBLIC_IOS_BUILD_NUMBER`, `EXPO_PUBLIC_ANDROID_VERSION_CODE`, `APPLE_TEAM_ID`, `ANDROID_SHA256_FINGERPRINTS`, `APPLE_IAP_*`, and `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` from environment variables only.
- Minimum user age copy must match `TermsPage` (§3) and `PrivacyPage` (§10): **16+** (fix `AuthScreen.tsx` `13+` copy).
- Strict separation between mobile IAP digital goods (`apple_pay` / `google_pay`) and web rails (`PaymentPolicyEngine`, Apple §3.1.1); never accept unverified client IAP receipts.
- Windows PowerShell commands use `pnpm.cmd` / `npx.cmd` and `;` separators. Zero prohibited legacy payment brand terms.

---

### Task 1: Native Store Packaging, Permissions Hygiene & EAS Build Config (`apps/mobile`)

**Files:**
- Modify: `apps/mobile/app.json:1-49`
- Create: `apps/mobile/app.config.ts`
- Create: `apps/mobile/eas.json`
- Modify: `apps/mobile/package.json:6-12`
- Test: `tests/unit/store-build-readiness.test.ts`

**Interfaces:**
- Produces: Evaluated Expo SDK 52 config via `apps/mobile/app.config.ts` extending `apps/mobile/app.json`, `apps/mobile/eas.json` build/submit profiles (`development`, `preview`, `production`), and validated `icon.png` (`1024×1024` RGB non-alpha) & `splash.png` assets.

- [ ] **Step 1: Write the failing tests for Task 1**

Create `tests/unit/store-build-readiness.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

describe('Sub-Project 5 — Apple App Store & Google Play Store-Build Readiness', () => {
  const repoRoot = process.cwd();
  const mobileRoot = path.resolve(repoRoot, 'apps/mobile');

  describe('Task 1: Native Store Packaging, Permissions Hygiene & EAS Config', () => {
    it('configures apps/mobile/app.json and app.config.ts with store-ready iOS/Android metadata, Privacy Manifest, and plugins', async () => {
      const appJson = JSON.parse(
        fs.readFileSync(path.join(mobileRoot, 'app.json'), 'utf8')
      );
      const expo = appJson.expo;
      expect(expo.name).toBe('TUKUBI');
      expect(expo.slug).toBe('tukubi');
      expect(expo.scheme).toBe('tukubi');
      expect(expo.newArchEnabled).toBe(true);

      // iOS Store Compliance
      expect(expo.ios.bundleIdentifier).toBe('com.tukubi.app');
      expect(expo.ios.buildNumber).toBe('1');
      expect(expo.ios.associatedDomains).toEqual([
        'applinks:tukubi.com',
        'applinks:www.tukubi.com',
      ]);
      expect(expo.ios.infoPlist.ITSAppUsesNonExemptEncryption).toBe(false);
      expect(expo.ios.infoPlist.NSCameraUsageDescription).toBeTruthy();
      expect(expo.ios.infoPlist.NSMicrophoneUsageDescription).toBeTruthy();
      expect(expo.ios.infoPlist.NSPhotoLibraryUsageDescription).toBeTruthy();
      expect(expo.ios.infoPlist.NSPhotoLibraryAddOnlyUsageDescription).toBeTruthy();

      const accessedTypes = expo.ios.privacyManifests?.NSPrivacyAccessedAPITypes || [];
      const categories = accessedTypes.map((t: any) => t.NSPrivacyAccessedAPIType);
      expect(categories).toContain('NSPrivacyAccessedAPICategoryUserDefaults');
      expect(categories).toContain('NSPrivacyAccessedAPICategoryFileTimestamp');

      // Android Store Compliance & Permission Hygiene
      expect(expo.android.package).toBe('com.tukubi.app');
      expect(expo.android.versionCode).toBe(1);
      expect(expo.android.permissions).not.toContain('ACCESS_FINE_LOCATION');
      expect(expo.android.permissions).not.toContain('USE_BIOMETRIC');
      expect(expo.android.permissions).toContain('CAMERA');
      expect(expo.android.permissions).toContain('RECORD_AUDIO');
      expect(expo.android.permissions).toContain('READ_MEDIA_IMAGES');
      expect(expo.android.permissions).toContain('READ_MEDIA_VIDEO');

      const intentFilters = expo.android.intentFilters || [];
      expect(
        intentFilters.some(
          (f: any) =>
            f.autoVerify === true &&
            Array.isArray(f.data) &&
            f.data.some((d: any) => d.scheme === 'https' && d.host === 'tukubi.com')
        )
      ).toBe(true);

      // Expo SDK 52 Config Plugins
      const pluginNames = (expo.plugins || []).map((p: any) =>
        Array.isArray(p) ? p[0] : p
      );
      expect(pluginNames).toContain('expo-image-picker');
      expect(pluginNames).toContain('expo-av');
      expect(pluginNames).toContain('expo-font');

      // Dynamic app.config.ts extension (env-driven, zero fake UUIDs)
      const appConfigPath = path.join(mobileRoot, 'app.config.ts');
      expect(fs.existsSync(appConfigPath)).toBe(true);
      const { default: buildConfig } = await import('../../apps/mobile/app.config');
      delete process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
      const evaluatedDefault = buildConfig({ config: expo } as any);
      expect(evaluatedDefault.extra?.eas?.projectId).toBeUndefined();

      process.env.EXPO_PUBLIC_EAS_PROJECT_ID = '11111111-2222-3333-4444-555555555555';
      process.env.EXPO_PUBLIC_IOS_BUILD_NUMBER = '42';
      process.env.EXPO_PUBLIC_ANDROID_VERSION_CODE = '42';
      const evaluatedOverride = buildConfig({ config: expo } as any);
      expect(evaluatedOverride.extra?.eas?.projectId).toBe(
        '11111111-2222-3333-4444-555555555555'
      );
      expect(evaluatedOverride.ios?.buildNumber).toBe('42');
      expect(evaluatedOverride.android?.versionCode).toBe(42);
      delete process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
      delete process.env.EXPO_PUBLIC_IOS_BUILD_NUMBER;
      delete process.env.EXPO_PUBLIC_ANDROID_VERSION_CODE;
    });

    it('provides valid EAS Build & Submit config (eas.json), mobile scripts, and compliant store PNG assets', () => {
      const easPath = path.join(mobileRoot, 'eas.json');
      expect(fs.existsSync(easPath)).toBe(true);
      const eas = JSON.parse(fs.readFileSync(easPath, 'utf8'));
      expect(eas.cli?.appVersionSource).toBe('local');
      expect(eas.build?.development?.developmentClient).toBe(true);
      expect(eas.build?.preview?.android?.buildType).toBe('apk');
      expect(eas.build?.preview?.ios?.simulator).toBe(true);
      expect(eas.build?.production?.autoIncrement).toBe(true);
      expect(eas.build?.production?.android?.buildType).toBe('app-bundle');
      expect(eas.submit?.production?.ios).toBeDefined();
      expect(eas.submit?.production?.android).toBeDefined();

      const pkg = JSON.parse(
        fs.readFileSync(path.join(mobileRoot, 'package.json'), 'utf8')
      );
      expect(pkg.scripts['config:check']).toBeDefined();
      expect(pkg.scripts['prebuild:check']).toBeDefined();

      // Apple App Store requires 1024x1024 RGB non-alpha PNG icon (colorType === 2)
      const iconBuf = fs.readFileSync(path.join(mobileRoot, 'assets/icon.png'));
      expect(iconBuf.readUInt32BE(16)).toBe(1024);
      expect(iconBuf.readUInt32BE(20)).toBe(1024);
      expect(iconBuf[25]).toBe(2);

      const adaptiveBuf = fs.readFileSync(
        path.join(mobileRoot, 'assets/adaptive-icon.png')
      );
      expect(adaptiveBuf.readUInt32BE(16)).toBe(1024);
      expect(adaptiveBuf.readUInt32BE(20)).toBe(1024);
    });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm.cmd exec vitest run tests/unit/store-build-readiness.test.ts`
Expected: FAIL (`ios.buildNumber`, `eas.json`, and `app.config.ts` do not exist yet).

- [ ] **Step 3: Implement minimal Task 1 files**

Update `apps/mobile/app.json`:
```json
{
  "expo": {
    "name": "TUKUBI",
    "slug": "tukubi",
    "version": "1.0.0",
    "orientation": "portrait",
    "icon": "./assets/icon.png",
    "userInterfaceStyle": "dark",
    "newArchEnabled": true,
    "backgroundColor": "#070D1A",
    "splash": {
      "image": "./assets/splash.png",
      "resizeMode": "contain",
      "backgroundColor": "#070D1A"
    },
    "ios": {
      "supportsTablet": true,
      "bundleIdentifier": "com.tukubi.app",
      "buildNumber": "1",
      "associatedDomains": [
        "applinks:tukubi.com",
        "applinks:www.tukubi.com"
      ],
      "infoPlist": {
        "ITSAppUsesNonExemptEncryption": false,
        "NSCameraUsageDescription": "TUKUBI uses your camera to capture photos and videos for posts, stories, reels, and live streams.",
        "NSMicrophoneUsageDescription": "TUKUBI uses your microphone for reels, live broadcasts, podcasts, and voice notes.",
        "NSPhotoLibraryUsageDescription": "TUKUBI accesses your photo library so you can upload images and videos from your device.",
        "NSPhotoLibraryAddOnlyUsageDescription": "TUKUBI saves captured media to your photo library when you choose to export or download."
      },
      "privacyManifests": {
        "NSPrivacyAccessedAPITypes": [
          {
            "NSPrivacyAccessedAPIType": "NSPrivacyAccessedAPICategoryUserDefaults",
            "NSPrivacyAccessedAPITypeReasons": ["CA92.1"]
          },
          {
            "NSPrivacyAccessedAPIType": "NSPrivacyAccessedAPICategoryFileTimestamp",
            "NSPrivacyAccessedAPITypeReasons": ["C617.1"]
          }
        ]
      }
    },
    "android": {
      "adaptiveIcon": {
        "foregroundImage": "./assets/adaptive-icon.png",
        "backgroundColor": "#070D1A"
      },
      "package": "com.tukubi.app",
      "versionCode": 1,
      "permissions": [
        "CAMERA",
        "RECORD_AUDIO",
        "MODIFY_AUDIO_SETTINGS",
        "READ_MEDIA_IMAGES",
        "READ_MEDIA_VIDEO"
      ],
      "intentFilters": [
        {
          "action": "VIEW",
          "data": [{ "scheme": "tukubi" }],
          "category": ["BROWSABLE", "DEFAULT"]
        },
        {
          "action": "VIEW",
          "autoVerify": true,
          "data": [
            { "scheme": "https", "host": "tukubi.com", "pathPrefix": "/home" },
            { "scheme": "https", "host": "tukubi.com", "pathPrefix": "/explore" },
            { "scheme": "https", "host": "tukubi.com", "pathPrefix": "/marketplace" },
            { "scheme": "https", "host": "tukubi.com", "pathPrefix": "/reels" },
            { "scheme": "https", "host": "tukubi.com", "pathPrefix": "/shorts" },
            { "scheme": "https", "host": "tukubi.com", "pathPrefix": "/profile" },
            { "scheme": "https", "host": "tukubi.com", "pathPrefix": "/messages" },
            { "scheme": "https", "host": "tukubi.com", "pathPrefix": "/notifications" },
            { "scheme": "https", "host": "tukubi.com", "pathPrefix": "/friends" },
            { "scheme": "https", "host": "tukubi.com", "pathPrefix": "/finance" }
          ],
          "category": ["BROWSABLE", "DEFAULT"]
        }
      ]
    },
    "web": {
      "favicon": "./assets/favicon.png"
    },
    "plugins": [
      [
        "expo-image-picker",
        {
          "photosPermission": "TUKUBI accesses your photo library so you can upload images and videos from your device.",
          "cameraPermission": "TUKUBI uses your camera to capture photos and videos for posts, stories, reels, and live streams.",
          "microphonePermission": "TUKUBI uses your microphone when recording videos for reels and stories."
        }
      ],
      [
        "expo-av",
        {
          "microphonePermission": "TUKUBI uses your microphone for reels, live broadcasts, podcasts, and voice notes."
        }
      ],
      "expo-font"
    ],
    "scheme": "tukubi"
  }
}
```

Create `apps/mobile/app.config.ts`:
```ts
import type { ConfigContext, ExpoConfig } from 'expo/config';

export default ({ config }: ConfigContext): ExpoConfig => {
  const easProjectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID?.trim();
  const iosBuildNumber =
    process.env.EXPO_PUBLIC_IOS_BUILD_NUMBER?.trim() ||
    config.ios?.buildNumber ||
    '1';
  const rawAndroidCode = process.env.EXPO_PUBLIC_ANDROID_VERSION_CODE?.trim();
  const parsedAndroidCode = rawAndroidCode ? Number.parseInt(rawAndroidCode, 10) : NaN;
  const androidVersionCode =
    Number.isFinite(parsedAndroidCode) && parsedAndroidCode > 0
      ? parsedAndroidCode
      : config.android?.versionCode || 1;

  const existingExtra =
    config.extra && typeof config.extra === 'object' ? { ...config.extra } : {};
  if (easProjectId) {
    existingExtra.eas = {
      ...(typeof existingExtra.eas === 'object' && existingExtra.eas ? existingExtra.eas : {}),
      projectId: easProjectId,
    };
  }

  return {
    ...config,
    name: config.name || 'TUKUBI',
    slug: config.slug || 'tukubi',
    ios: {
      ...config.ios,
      buildNumber: iosBuildNumber,
    },
    android: {
      ...config.android,
      versionCode: androidVersionCode,
    },
    ...(Object.keys(existingExtra).length > 0 ? { extra: existingExtra } : {}),
  };
};
```

Create `apps/mobile/eas.json`:
```json
{
  "cli": {
    "version": ">= 12.0.0",
    "appVersionSource": "local"
  },
  "build": {
    "development": {
      "developmentClient": true,
      "distribution": "internal",
      "channel": "development"
    },
    "preview": {
      "distribution": "internal",
      "channel": "preview",
      "android": {
        "buildType": "apk"
      },
      "ios": {
        "simulator": true
      }
    },
    "production": {
      "autoIncrement": true,
      "channel": "production",
      "android": {
        "buildType": "app-bundle"
      },
      "ios": {
        "resourceClass": "m-medium"
      }
    }
  },
  "submit": {
    "production": {
      "ios": {},
      "android": {}
    }
  }
}
```

Update `apps/mobile/package.json` `"scripts"` to add `"config:check": "expo config --type public"` and `"prebuild:check": "expo prebuild --clean --no-install"`.

- [ ] **Step 4: Run tests & Expo config evaluation**

Run: `pnpm.cmd exec vitest run tests/unit/store-build-readiness.test.ts tests/unit/island-vibes-theme.test.ts ; cd apps/mobile ; npx.cmd expo config --json > $null`
Expected: All tests PASS and `expo config --json` exits `0`.

- [ ] **Step 5: Commit Task 1**

```bash
git add apps/mobile/app.json apps/mobile/app.config.ts apps/mobile/eas.json apps/mobile/package.json tests/unit/store-build-readiness.test.ts
git commit -m "chore(mobile): configure App Store & Google Play manifests, plugins, Privacy Manifest, and EAS profiles"
```

---

### Task 2: Mobile Account Deletion, Legal/Safety Links & Web Store Compliance Endpoints

**Files:**
- Create: `apps/mobile/src/lib/account.ts`
- Modify: `apps/mobile/src/screens/ProfileScreen.tsx`
- Modify: `apps/mobile/src/screens/AuthScreen.tsx`
- Modify: `apps/mobile/src/components/UgcTermsModal.tsx`
- Create: `apps/web/src/app/delete-account/page.tsx`
- Create: `apps/web/src/app/safety/page.tsx`
- Modify: `apps/web/src/app/privacy/page.tsx:105-116`
- Modify: `apps/web/src/app/terms/page.tsx:95-106`
- Create: `apps/web/src/app/.well-known/apple-app-site-association/route.ts`
- Create: `apps/web/src/app/.well-known/assetlinks.json/route.ts`
- Test: `tests/unit/store-build-readiness.test.ts`

**Interfaces:**
- Consumes: `supabase.rpc('request_account_deletion', { p_reason })`, `supabase.rpc('cancel_account_deletion', { p_request_id, p_cancellation_reason })`, `public.account_deletion_requests` RLS (`00116_legal_consent_and_account_lifecycle.sql`).
- Produces: `STORE_LEGAL_URLS`, `fetchPendingAccountDeletion`, `requestMobileAccountDeletion`, `cancelMobileAccountDeletion`, `openExternalStoreUrl` in `apps/mobile/src/lib/account.ts`; Web `/delete-account`, `/safety`, `.well-known/apple-app-site-association`, `.well-known/assetlinks.json`.

- [ ] **Step 1: Write the failing tests for Task 2**

Append Task 2 test suite to `tests/unit/store-build-readiness.test.ts`:

```ts
  describe('Task 2: Mobile Account Deletion, Legal Links & Web Store Compliance Endpoints', () => {
    it('executes mobile account deletion and cancellation RPC helpers cleanly and validates external legal URLs', async () => {
      const {
        STORE_LEGAL_URLS,
        fetchPendingAccountDeletion,
        requestMobileAccountDeletion,
        cancelMobileAccountDeletion,
      } = await import('../../apps/mobile/src/lib/account');

      expect(STORE_LEGAL_URLS.privacy).toBe('https://tukubi.com/privacy');
      expect(STORE_LEGAL_URLS.terms).toBe('https://tukubi.com/terms');
      expect(STORE_LEGAL_URLS.safety).toBe('https://tukubi.com/safety');
      expect(STORE_LEGAL_URLS.deleteAccount).toBe('https://tukubi.com/delete-account');

      const rpcCalls: Array<{ fn: string; args: any }> = [];
      let scheduledRow: any = null;
      const mockSupabase = {
        rpc: async (fn: string, args: any) => {
          rpcCalls.push({ fn, args });
          if (fn === 'request_account_deletion') {
            scheduledRow = {
              id: 'del-req-1',
              user_id: 'u-del-1',
              status: 'scheduled',
              scheduled_deletion_at: '2026-12-30T00:00:00.000Z',
              reason: args.p_reason,
            };
            return { data: 'del-req-1', error: null };
          }
          if (fn === 'cancel_account_deletion') {
            scheduledRow = { ...scheduledRow, status: 'cancelled' };
            return { data: true, error: null };
          }
          return { data: null, error: null };
        },
        from: (table: string) => {
          expect(table).toBe('account_deletion_requests');
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  order: () => ({
                    limit: () => ({
                      maybeSingle: async () => ({
                        data: scheduledRow?.status === 'scheduled' ? scheduledRow : null,
                        error: null,
                      }),
                    }),
                  }),
                }),
              }),
            }),
          };
        },
      };

      const noneInitially = await fetchPendingAccountDeletion(mockSupabase, 'u-del-1');
      expect(noneInitially).toBeNull();

      const reqRes = await requestMobileAccountDeletion(mockSupabase, 'Leaving platform');
      expect(reqRes.success).toBe(true);
      expect(reqRes.requestId).toBe('del-req-1');
      expect(rpcCalls[0]).toEqual({
        fn: 'request_account_deletion',
        args: { p_reason: 'Leaving platform' },
      });

      const activeDeletion = await fetchPendingAccountDeletion(mockSupabase, 'u-del-1');
      expect(activeDeletion?.id).toBe('del-req-1');

      const cancelRes = await cancelMobileAccountDeletion(mockSupabase, 'del-req-1');
      expect(cancelRes.success).toBe(true);
      expect(await fetchPendingAccountDeletion(mockSupabase, 'u-del-1')).toBeNull();
    });

    it('wires in-app deletion and legal links into ProfileScreen, AuthScreen (16+ aligned), and UgcTermsModal', () => {
      const profileSrc = fs.readFileSync(
        path.join(mobileRoot, 'src/screens/ProfileScreen.tsx'),
        'utf8'
      );
      expect(profileSrc).toContain("from '../lib/account'");
      expect(profileSrc).toContain('requestMobileAccountDeletion');
      expect(profileSrc).toContain('cancelMobileAccountDeletion');
      expect(profileSrc).toContain('STORE_LEGAL_URLS.privacy');
      expect(profileSrc).toContain('STORE_LEGAL_URLS.terms');
      expect(profileSrc).toContain('STORE_LEGAL_URLS.safety');

      const authSrc = fs.readFileSync(
        path.join(mobileRoot, 'src/screens/AuthScreen.tsx'),
        'utf8'
      );
      expect(authSrc).toContain('16+');
      expect(authSrc).not.toContain('13+');
      expect(authSrc).toContain('STORE_LEGAL_URLS.terms');
      expect(authSrc).toContain('STORE_LEGAL_URLS.privacy');

      const ugcSrc = fs.readFileSync(
        path.join(mobileRoot, 'src/components/UgcTermsModal.tsx'),
        'utf8'
      );
      expect(ugcSrc).toContain('STORE_LEGAL_URLS.safety');
      expect(ugcSrc).toContain('STORE_LEGAL_URLS.privacy');
    });

    it('exposes /delete-account, /safety (CSAE), and .well-known Universal Links / App Links route handlers with zero fake IDs', async () => {
      for (const relPath of [
        'apps/web/src/app/delete-account/page.tsx',
        'apps/web/src/app/safety/page.tsx',
        'apps/web/src/app/.well-known/apple-app-site-association/route.ts',
        'apps/web/src/app/.well-known/assetlinks.json/route.ts',
      ]) {
        expect(fs.existsSync(path.resolve(repoRoot, relPath)), `Missing ${relPath}`).toBe(true);
      }

      const delPage = fs.readFileSync(
        path.resolve(repoRoot, 'apps/web/src/app/delete-account/page.tsx'),
        'utf8'
      );
      expect(delPage).toContain('30 days');
      expect(delPage).toContain('/settings');

      const safetyPage = fs.readFileSync(
        path.resolve(repoRoot, 'apps/web/src/app/safety/page.tsx'),
        'utf8'
      );
      expect(safetyPage).toContain('18 U.S.C.');
      expect(safetyPage).toContain('safety@tukubi.com');
      expect(safetyPage).toContain('/delete-account');

      const { GET: getAasa } = await import(
        '../../apps/web/src/app/.well-known/apple-app-site-association/route'
      );
      delete process.env.APPLE_TEAM_ID;
      const unconfiguredAasa = await (await getAasa()).json();
      expect(unconfiguredAasa.applinks.details).toEqual([]);
      expect(unconfiguredAasa.status).toBe('unconfigured');

      process.env.APPLE_TEAM_ID = 'ABCDE12345';
      const configuredAasa = await (await getAasa()).json();
      expect(configuredAasa.applinks.details[0].appIDs).toEqual([
        'ABCDE12345.com.tukubi.app',
      ]);
      delete process.env.APPLE_TEAM_ID;

      const { GET: getAssetLinks } = await import(
        '../../apps/web/src/app/.well-known/assetlinks.json/route'
      );
      delete process.env.ANDROID_SHA256_FINGERPRINTS;
      const unconfiguredAsset = await (await getAssetLinks()).json();
      expect(unconfiguredAsset).toEqual([]);

      process.env.ANDROID_SHA256_FINGERPRINTS =
        'AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99';
      const configuredAsset = await (await getAssetLinks()).json();
      expect(configuredAsset[0].target.package_name).toBe('com.tukubi.app');
      expect(configuredAsset[0].target.sha256_cert_fingerprints).toHaveLength(1);
      delete process.env.ANDROID_SHA256_FINGERPRINTS;
    });
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm.cmd exec vitest run tests/unit/store-build-readiness.test.ts`
Expected: FAIL (`apps/mobile/src/lib/account.ts`, `/delete-account`, `/safety`, `.well-known` routes not found).

- [ ] **Step 3: Implement Task 2 Mobile utilities, UI flows, and Web endpoints**

1. Create `apps/mobile/src/lib/account.ts`:
```ts
import { Alert, Linking } from 'react-native';

export const STORE_LEGAL_URLS = {
  privacy: 'https://tukubi.com/privacy',
  terms: 'https://tukubi.com/terms',
  safety: 'https://tukubi.com/safety',
  deleteAccount: 'https://tukubi.com/delete-account',
} as const;

export interface PendingDeletionRequest {
  id: string;
  scheduled_deletion_at: string;
  reason?: string | null;
}

export async function fetchPendingAccountDeletion(
  supabase: any,
  userId: string
): Promise<PendingDeletionRequest | null> {
  if (!supabase || !userId) return null;
  try {
    const { data, error } = await supabase
      .from('account_deletion_requests')
      .select('id, scheduled_deletion_at, reason')
      .eq('user_id', userId)
      .eq('status', 'scheduled')
      .order('requested_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error || !data) return null;
    return data as PendingDeletionRequest;
  } catch {
    return null;
  }
}

export async function requestMobileAccountDeletion(
  supabase: any,
  reason = 'Requested via TUKUBI Mobile app'
): Promise<{ success: boolean; requestId?: string; error?: string }> {
  if (!supabase) return { success: false, error: 'Database service unavailable.' };
  try {
    const { data, error } = await supabase.rpc('request_account_deletion', {
      p_reason: reason.trim() || 'Requested via TUKUBI Mobile app',
    });
    if (error) {
      return { success: false, error: error.message || 'Unable to schedule account deletion.' };
    }
    return { success: true, requestId: typeof data === 'string' ? data : undefined };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Unable to schedule account deletion.' };
  }
}

export async function cancelMobileAccountDeletion(
  supabase: any,
  requestId: string
): Promise<{ success: boolean; error?: string }> {
  if (!supabase || !requestId) {
    return { success: false, error: 'Missing scheduled deletion request ID.' };
  }
  try {
    const { error } = await supabase.rpc('cancel_account_deletion', {
      p_request_id: requestId,
      p_cancellation_reason: 'Cancelled from TUKUBI Mobile app',
    });
    if (error) {
      return { success: false, error: error.message || 'Unable to cancel scheduled deletion.' };
    }
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Unable to cancel scheduled deletion.' };
  }
}

export async function openExternalStoreUrl(url: string): Promise<void> {
  try {
    const supported = await Linking.canOpenURL(url);
    if (!supported) {
      Alert.alert('Cannot Open Link', `Please open ${url} in your browser.`);
      return;
    }
    await Linking.openURL(url);
  } catch {
    Alert.alert('Cannot Open Link', `Please open ${url} in your browser.`);
  }
}
```

2. Update `apps/mobile/src/screens/ProfileScreen.tsx`:
   - Import `fetchPendingAccountDeletion`, `requestMobileAccountDeletion`, `cancelMobileAccountDeletion`, `openExternalStoreUrl`, `STORE_LEGAL_URLS`, and `type PendingDeletionRequest` from `'../lib/account'`.
   - Track `pendingDeletion` and `deletionBusy` state, load `fetchPendingAccountDeletion(supabase, targetUserId)` in `loadUserProfile()` when `isOwnProfile`, and render an **Account, Legal & Privacy** panel below the profile tabs when `isOwnProfile` showing:
     - Clickable **Privacy Policy**, **Terms of Service**, **Safety & Child Protection Standards**, and **Web Deletion Guide** rows calling `openExternalStoreUrl(...)` (minimum height `44` for WCAG touch target).
     - **Delete Account** button (with two-step confirmation `Alert.alert` explaining 30-day grace deletion) or **Cancel Scheduled Deletion** + scheduled date badge when `pendingDeletion` is present.

3. Update `apps/mobile/src/screens/AuthScreen.tsx`:
   - Import `openExternalStoreUrl`, `STORE_LEGAL_URLS` from `'../lib/account'`.
   - Update line 380 copy from `Age-verified (13+)` to `Age-verified (16+)` and add tappable `Terms of Service`, `Privacy Policy`, and `Safety Standards` links right below the trust row.

4. Update `apps/mobile/src/components/UgcTermsModal.tsx`:
   - Import `openExternalStoreUrl`, `STORE_LEGAL_URLS` from `'../lib/account'` and add tappable `Privacy Policy`, `Terms of Service`, and `Child Safety Standards` link pills inside the modal scroll content above the consent buttons.

5. Create `apps/web/src/app/delete-account/page.tsx` and `apps/web/src/app/safety/page.tsx` (Island Vibes `#080D18` Midnight Reef styling matching `/privacy` & `/terms`, documenting 30-day grace deletion, data deleted vs statutorily retained, CSAE zero-tolerance + 18 U.S.C. § 2258A, `safety@tukubi.com`, `privacy@tukubi.com`, cross-linked cleanly from `/privacy` and `/terms`).

6. Create `apps/web/src/app/.well-known/apple-app-site-association/route.ts` and `apps/web/src/app/.well-known/assetlinks.json/route.ts` reading strictly from `process.env.APPLE_TEAM_ID` and `process.env.ANDROID_SHA256_FINGERPRINTS`.

- [ ] **Step 4: Run tests and verify Task 2 passes**

Run: `pnpm.cmd exec vitest run tests/unit/store-build-readiness.test.ts`
Expected: PASS (Task 1 + Task 2 tests green).

- [ ] **Step 5: Commit Task 2**

```bash
git add apps/mobile/src/ apps/web/src/app/ tests/unit/store-build-readiness.test.ts
git commit -m "feat(store): add mobile account deletion, legal/CSAE pages, and .well-known App Links"
```

---

### Task 3: Mobile IAP SKU Registry, Fail-Closed `/api/payments/iap/verify` & Store Policy Guard

**Files:**
- Create: `packages/payments/src/store-iap.ts`
- Modify: `packages/payments/src/index.ts:1-22`
- Create: `apps/web/src/app/api/payments/iap/verify/route.ts`
- Modify: `apps/mobile/src/screens/FinancialCenterScreen.tsx`
- Test: `tests/unit/store-build-readiness.test.ts`

**Interfaces:**
- Produces: `STORE_IAP_PRODUCTS`, `resolveStoreSku`, `verifyStorePurchase` in `@caribbean/payments`; `POST /api/payments/iap/verify` supporting session cookies OR `Authorization: Bearer <token>`, fail-closed `503` when store secrets missing, replay guard on `iap_${platform}_${transactionId}`, and `activatePlatformSubscription` / `syncSubscriberBlueStar`.
- Consumes: `PaymentPolicyEngine` (`packages/payments/src/policy-engine.ts`), `activatePlatformSubscription` (`apps/web/src/lib/payments/subscription-sync.ts`), `getCurrentUser` / `createServiceSupabaseClient` (`apps/web/src/lib/supabase/server.ts`).

- [ ] **Step 1: Write the failing tests for Task 3**

Append Task 3 test suite to `tests/unit/store-build-readiness.test.ts`:

```ts
  describe('Task 3: Mobile IAP SKU Registry & Fail-Closed Server Verification Contract', () => {
    it('maps canonical TUKUBI store SKUs strictly and fails closed when App Store / Play Console credentials are absent', async () => {
      const { resolveStoreSku, verifyStorePurchase } = await import(
        '../../packages/payments/src/store-iap'
      );

      expect(resolveStoreSku('com.tukubi.patron.monthly')?.tierId).toBe('user_premium');
      expect(resolveStoreSku('com.tukubi.creator.plus.monthly')?.tierId).toBe('creator_plus');
      expect(resolveStoreSku('com.tukubi.creator.pro.monthly')?.tierId).toBe('creator_pro');
      expect(resolveStoreSku('com.tukubi.seller.pro.monthly')?.tierId).toBe('seller_pro');
      expect(resolveStoreSku('com.tukubi.business.plus.monthly')?.tierId).toBe('business_plus');
      expect(resolveStoreSku('com.tukubi.unknown.sku')).toBeNull();

      delete process.env.APPLE_IAP_SHARED_SECRET;
      delete process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON;

      const iosMissing = await verifyStorePurchase({
        platform: 'ios',
        productId: 'com.tukubi.patron.monthly',
        transactionId: 'tx-ios-1',
        receiptData: 'base64-receipt',
      });
      expect(iosMissing.verified).toBe(false);
      expect(iosMissing.configured).toBe(false);

      const unknownSku = await verifyStorePurchase({
        platform: 'android',
        productId: 'com.tukubi.fake.tier',
        transactionId: 'tx-and-1',
        purchaseToken: 'tok-1',
      });
      expect(unknownSku.verified).toBe(false);
      expect(unknownSku.reason).toMatch(/Unknown store SKU/i);
    });

    it('rejects unauthenticated requests, fails closed 503 without store secrets, blocks replay, and activates subscription + Blue Star on verified IAP receipt', async () => {
      // 1. Unauthenticated -> 401
      vi.resetModules();
      vi.doMock('next/server', () => ({
        NextRequest: Request,
        NextResponse: {
          json: (body: unknown, init?: ResponseInit) => Response.json(body, init),
        },
      }));
      vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
        getCurrentUser: async () => null,
        createServiceSupabaseClient: async () => null,
      }));
      const { POST: unauthPost } = await import(
        '../../apps/web/src/app/api/payments/iap/verify/route'
      );
      const unauthRes = await unauthPost(
        new Request('http://localhost/api/payments/iap/verify', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            platform: 'ios',
            productId: 'com.tukubi.patron.monthly',
            transactionId: '1000001',
            receiptData: 'receipt-b64',
          }),
        }) as never
      );
      expect(unauthRes.status).toBe(401);

      // 2. Bearer token auth + unconfigured IAP -> 503
      vi.resetModules();
      delete process.env.APPLE_IAP_SHARED_SECRET;
      vi.doMock('next/server', () => ({
        NextRequest: Request,
        NextResponse: {
          json: (body: unknown, init?: ResponseInit) => Response.json(body, init),
        },
      }));
      const mockServiceClient: any = {
        auth: {
          getUser: async (token: string) =>
            token === 'mobile-jwt'
              ? { data: { user: { id: 'u-iap-1', email: 'm@t.com' } }, error: null }
              : { data: { user: null }, error: { message: 'Invalid token' } },
        },
        from: (table: string) => {
          if (table === 'payment_transactions') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: null, error: null }),
                }),
              }),
              insert: async () => ({ error: null }),
            };
          }
          if (table === 'commercial_subscriptions') {
            return {
              select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
              upsert: async () => ({ error: null }),
            };
          }
          return {
            select: () => ({
              eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
              or: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
            }),
            update: () => ({ eq: async () => ({ error: null }) }),
          };
        },
      };
      vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
        getCurrentUser: async () => null,
        createServiceSupabaseClient: async () => mockServiceClient,
      }));
      const { POST: unconfiguredPost } = await import(
        '../../apps/web/src/app/api/payments/iap/verify/route'
      );
      const unconfRes = await unconfiguredPost(
        new Request('http://localhost/api/payments/iap/verify', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: 'Bearer mobile-jwt',
          },
          body: JSON.stringify({
            platform: 'ios',
            productId: 'com.tukubi.patron.monthly',
            transactionId: '1000001',
            receiptData: 'receipt-b64',
          }),
        }) as never
      );
      expect(unconfRes.status).toBe(503);

      // 3. Verified Apple receipt -> activates platform sub + syncs Blue Star + blocks replay on 2nd call
      vi.resetModules();
      process.env.APPLE_IAP_SHARED_SECRET = 'apple-test-secret';
      let existingTx: any = null;
      const updates: any[] = [];
      const mockVerifiedClient: any = {
        auth: {
          getUser: async () => ({
            data: { user: { id: 'u-iap-2', email: 'iap@t.com' } },
            error: null,
          }),
        },
        from: (table: string) => {
          if (table === 'payment_transactions') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: existingTx, error: null }),
                }),
              }),
              insert: async (payload: any) => {
                existingTx = { id: 'tx-iap-2', status: 'completed', ...payload };
                return { error: null };
              },
            };
          }
          if (table === 'commercial_subscriptions') {
            return {
              select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
              upsert: async (payload: any) => {
                updates.push({ table, payload });
                return { error: null };
              },
            };
          }
          if (table === 'profiles') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: 'u-iap-2',
                      status: 'active',
                      is_verified: false,
                      is_official: false,
                      verification_source: 'none',
                    },
                    error: null,
                  }),
                }),
              }),
              update: (payload: any) => ({
                eq: async () => {
                  updates.push({ table, payload });
                  return { error: null };
                },
              }),
            };
          }
          return {
            select: () => ({
              eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
              or: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
            }),
            update: () => ({ eq: async () => ({ error: null }) }),
          };
        },
      };
      vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
        getCurrentUser: async () => null,
        createServiceSupabaseClient: async () => mockVerifiedClient,
      }));
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          status: 0,
          receipt: {
            bundle_id: 'com.tukubi.app',
            in_app: [
              {
                product_id: 'com.tukubi.patron.monthly',
                transaction_id: '1000002',
                expires_date_ms: String(Date.now() + 30 * 86400 * 1000),
              },
            ],
          },
        }),
      } as Response);

      const { POST: verifiedPost } = await import(
        '../../apps/web/src/app/api/payments/iap/verify/route'
      );
      const reqInit = {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer mobile-jwt',
        },
        body: JSON.stringify({
          platform: 'ios',
          productId: 'com.tukubi.patron.monthly',
          transactionId: '1000002',
          receiptData: 'valid-base64-receipt',
        }),
      };

      const okRes = await verifiedPost(
        new Request('http://localhost/api/payments/iap/verify', reqInit) as never
      );
      expect(okRes.status).toBe(200);
      expect(
        updates.some(
          (u) => u.table === 'profiles' && u.payload.is_verified === true && u.payload.verification_source === 'subscription'
        )
      ).toBe(true);

      // Replay attempt with same transactionId -> rejected cleanly with 409
      const replayRes = await verifiedPost(
        new Request('http://localhost/api/payments/iap/verify', reqInit) as never
      );
      expect(replayRes.status).toBe(409);

      delete process.env.APPLE_IAP_SHARED_SECRET;
    });

    it('keeps FinancialCenterScreen free of prohibited external digital-goods checkout links (App Store §3.1.1)', () => {
      const finSrc = fs.readFileSync(
        path.join(mobileRoot, 'src/screens/FinancialCenterScreen.tsx'),
        'utf8'
      );
      expect(finSrc).toContain('Apple In-App Purchase / Google Play Billing');
      expect(finSrc).not.toMatch(/checkout\.stripe\.com|paypal\.com\/checkout|\/financial-center\/subscriptions/i);
    });
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm.cmd exec vitest run tests/unit/store-build-readiness.test.ts`
Expected: FAIL (`packages/payments/src/store-iap` and `/api/payments/iap/verify/route` do not exist).

- [ ] **Step 3: Implement `packages/payments/src/store-iap.ts` and `apps/web/src/app/api/payments/iap/verify/route.ts`**

1. Create `packages/payments/src/store-iap.ts`:
   - Define `StoreIapPlatform = 'ios' | 'android'`, `StoreSkuDefinition`, `STORE_IAP_PRODUCTS` for all 5 canonical self-serve tiers (`user_premium`, `creator_plus`, `creator_pro`, `seller_pro`, `business_plus`) aligned with `@caribbean/payments/monetization.ts` / `TIER_ENTITLEMENT_MAP`.
   - Export `resolveStoreSku(productId)` and `verifyStorePurchase(...)`:
     - Uses `PaymentPolicyEngine` (`digital_subscription`, platform, `amountMinor`).
     - iOS uses `APPLE_IAP_SHARED_SECRET` against Apple's official `buy.itunes.apple.com/verifyReceipt` (with `status === 21007` automatic retry against `sandbox.itunes.apple.com/verifyReceipt` per Apple App Review guidelines!) and validates `bundle_id === 'com.tukubi.app'` + matching `product_id` + `transaction_id` / `original_transaction_id`.
     - Android validates `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` presence (failing closed `configured: false` until service account OAuth token exchange / `purchases.subscriptionsv2.get` is provisioned).
2. Re-export `export * from './store-iap';` in `packages/payments/src/index.ts`.
3. Create `apps/web/src/app/api/payments/iap/verify/route.ts`:
   - Resolves authenticated user via `getCurrentUser()` OR `Authorization: Bearer <token>` validated with `serviceSupabase.auth.getUser(token)`.
   - Validates `platform`, `productId`, `transactionId`, `receiptData` / `purchaseToken`.
   - Enforces replay protection BEFORE external verification on `payment_transactions.idempotency_key = iap_${platform}_${transactionId}` (`409` on duplicate).
   - Calls `verifyStorePurchase(...)` -> `503` if `!result.configured`, `422` if `!result.verified`.
   - Delegates directly to existing `activatePlatformSubscription(serviceSupabase, { tierId, userId, providerSubscriptionId: iap_${platform}_${transactionId}, provider: platform === 'ios' ? 'apple_pay' : 'google_pay', businessId, billingInterval, periodEnd, idempotencyKey: iap_${platform}_${transactionId} })` (omitting `providerPlanId` so PayPal plan validation is skipped), which handles business ownership verification, `commercial_subscriptions` upsert, double-entry ledger recording, and `syncSubscriberBlueStar` with zero duplicated logic.
4. Inspect `apps/mobile/src/screens/FinancialCenterScreen.tsx` to verify §3.1.1 copy and zero external checkout links remain compliant.

- [ ] **Step 4: Run full verification suite**

Run:
`pnpm.cmd exec vitest run tests/unit/store-build-readiness.test.ts tests/unit/verified-blue-star-accounts.test.ts tests/unit/paypal-monetization-tier-audit.test.ts tests/unit/mobile-hardening.test.ts tests/unit/mobile-screen-parity.test.ts tests/unit/island-vibes-theme.test.ts`
`pnpm.cmd run typecheck`
`node scripts/audit-zero-mock.js`
`cd apps/mobile ; npx.cmd expo config --json > $null`

Expected: All Vitest suites PASS, `31/31` typecheck packages PASS, `audit-zero-mock.js` exits `0`, and `expo config --json` exits `0`.

- [ ] **Step 5: Commit Task 3**

```bash
git add packages/payments/src/ apps/web/src/app/api/payments/iap/ apps/mobile/src/screens/FinancialCenterScreen.tsx tests/unit/store-build-readiness.test.ts
git commit -m "feat(payments): add store IAP SKU registry and fail-closed /api/payments/iap/verify route"
```

---

## Self-Review Against Spec
- Spec §3.1 (`app.json`, `app.config.ts`, `eas.json`, `package.json` scripts) -> covered in **Task 1**.
- Spec §3.2 (`mobile/src/lib/account.ts`, `ProfileScreen.tsx`, `AuthScreen.tsx`, `UgcTermsModal.tsx`) -> covered in **Task 2**.
- Spec §3.3 (`/delete-account`, `/safety`, `.well-known/apple-app-site-association`, `.well-known/assetlinks.json`) -> covered in **Task 2**.
- Spec §3.4 (`packages/payments/src/store-iap.ts`, `POST /api/payments/iap/verify`, `FinancialCenterScreen.tsx` §3.1.1 check) -> covered in **Task 3**.
- Zero placeholders, consistent identifiers across Tasks 1–3 (`STORE_LEGAL_URLS`, `requestMobileAccountDeletion`, `cancelMobileAccountDeletion`, `resolveStoreSku`, `verifyStorePurchase`).
