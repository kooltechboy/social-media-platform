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
      expect(expo.android.permissions).toContain('MODIFY_AUDIO_SETTINGS');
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

      const prevEasProjectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
      const prevIosBuild = process.env.EXPO_PUBLIC_IOS_BUILD_NUMBER;
      const prevAndroidCode = process.env.EXPO_PUBLIC_ANDROID_VERSION_CODE;

      try {
        delete process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
        delete process.env.EXPO_PUBLIC_IOS_BUILD_NUMBER;
        delete process.env.EXPO_PUBLIC_ANDROID_VERSION_CODE;

        const evaluatedDefault = buildConfig({ config: expo } as any);
        expect(evaluatedDefault.extra?.eas?.projectId).toBeUndefined();
        expect(evaluatedDefault.ios?.buildNumber).toBe('1');
        expect(evaluatedDefault.android?.versionCode).toBe(1);

        // Partial numeric string must NOT be accepted as a valid integer versionCode
        process.env.EXPO_PUBLIC_ANDROID_VERSION_CODE = '12abc';
        const evaluatedPartial = buildConfig({ config: expo } as any);
        expect(evaluatedPartial.android?.versionCode).toBe(1);

        process.env.EXPO_PUBLIC_EAS_PROJECT_ID = '11111111-2222-3333-4444-555555555555';
        process.env.EXPO_PUBLIC_IOS_BUILD_NUMBER = '42';
        process.env.EXPO_PUBLIC_ANDROID_VERSION_CODE = '42';
        const evaluatedOverride = buildConfig({ config: expo } as any);
        expect(evaluatedOverride.extra?.eas?.projectId).toBe(
          '11111111-2222-3333-4444-555555555555'
        );
        expect(evaluatedOverride.ios?.buildNumber).toBe('42');
        expect(evaluatedOverride.android?.versionCode).toBe(42);
      } finally {
        if (prevEasProjectId === undefined) delete process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
        else process.env.EXPO_PUBLIC_EAS_PROJECT_ID = prevEasProjectId;
        if (prevIosBuild === undefined) delete process.env.EXPO_PUBLIC_IOS_BUILD_NUMBER;
        else process.env.EXPO_PUBLIC_IOS_BUILD_NUMBER = prevIosBuild;
        if (prevAndroidCode === undefined) delete process.env.EXPO_PUBLIC_ANDROID_VERSION_CODE;
        else process.env.EXPO_PUBLIC_ANDROID_VERSION_CODE = prevAndroidCode;
      }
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

      const splashBuf = fs.readFileSync(path.join(mobileRoot, 'assets/splash.png'));
      expect(splashBuf.readUInt32BE(16)).toBe(1284);
      expect(splashBuf.readUInt32BE(20)).toBe(2778);
      expect(splashBuf[25]).toBe(2);
    });
  });

  describe('Task 2: Mobile Account Deletion, Legal Links & Web Store Compliance Endpoints', () => {
    it('executes mobile account deletion and cancellation RPC helpers cleanly and validates external legal URLs', async () => {
      const {
        STORE_LEGAL_URLS,
        fetchPendingAccountDeletion,
        requestMobileAccountDeletion,
        cancelMobileAccountDeletion,
        openExternalStoreUrl,
      } = await import('../../apps/mobile/src/lib/account');

      expect(STORE_LEGAL_URLS.privacy).toBe('https://tukubi.com/privacy');
      expect(STORE_LEGAL_URLS.terms).toBe('https://tukubi.com/terms');
      expect(STORE_LEGAL_URLS.safety).toBe('https://tukubi.com/safety');
      expect(STORE_LEGAL_URLS.deleteAccount).toBe('https://tukubi.com/delete-account');
      expect(typeof openExternalStoreUrl).toBe('function');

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
      expect(rpcCalls[1]).toEqual({
        fn: 'cancel_account_deletion',
        args: {
          p_request_id: 'del-req-1',
          p_cancellation_reason: 'Cancelled from TUKUBI Mobile app',
        },
      });
      expect(await fetchPendingAccountDeletion(mockSupabase, 'u-del-1')).toBeNull();
    });

    it('wires in-app deletion and legal links into ProfileScreen, AuthScreen (16+ aligned), and UgcTermsModal', () => {
      const profileSrc = fs.readFileSync(
        path.join(mobileRoot, 'src/screens/ProfileScreen.tsx'),
        'utf8'
      );
      expect(profileSrc).toContain("from '../lib/account'");
      expect(profileSrc).toContain('fetchPendingAccountDeletion');
      expect(profileSrc).toContain('requestMobileAccountDeletion');
      expect(profileSrc).toContain('cancelMobileAccountDeletion');
      expect(profileSrc).toContain('STORE_LEGAL_URLS.privacy');
      expect(profileSrc).toContain('STORE_LEGAL_URLS.terms');
      expect(profileSrc).toContain('STORE_LEGAL_URLS.safety');
      expect(profileSrc).toContain('STORE_LEGAL_URLS.deleteAccount');

      const authSrc = fs.readFileSync(
        path.join(mobileRoot, 'src/screens/AuthScreen.tsx'),
        'utf8'
      );
      expect(authSrc).toContain('16+');
      expect(authSrc).not.toContain('13+');
      expect(authSrc).toContain('STORE_LEGAL_URLS.terms');
      expect(authSrc).toContain('STORE_LEGAL_URLS.privacy');
      expect(authSrc).toContain('STORE_LEGAL_URLS.safety');

      const ugcSrc = fs.readFileSync(
        path.join(mobileRoot, 'src/components/UgcTermsModal.tsx'),
        'utf8'
      );
      expect(ugcSrc).toContain('STORE_LEGAL_URLS.privacy');
      expect(ugcSrc).toContain('STORE_LEGAL_URLS.terms');
      expect(ugcSrc).toContain('STORE_LEGAL_URLS.safety');
    });

    it('exposes /delete-account, /safety (CSAE), legal cross-links, and .well-known Universal Links / App Links route handlers with zero fake IDs', async () => {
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
      expect(delPage).toContain('privacy@tukubi.com');
      expect(delPage).toContain('18 U.S.C.');

      const safetyPage = fs.readFileSync(
        path.resolve(repoRoot, 'apps/web/src/app/safety/page.tsx'),
        'utf8'
      );
      expect(safetyPage).toContain('18 U.S.C.');
      expect(safetyPage).toContain('safety@tukubi.com');
      expect(safetyPage).toContain('/delete-account');
      expect(safetyPage).toContain('/privacy');
      expect(safetyPage).toContain('/terms');

      const privacyPage = fs.readFileSync(
        path.resolve(repoRoot, 'apps/web/src/app/privacy/page.tsx'),
        'utf8'
      );
      expect(privacyPage).toContain('/safety');
      expect(privacyPage).toContain('/delete-account');

      const termsPage = fs.readFileSync(
        path.resolve(repoRoot, 'apps/web/src/app/terms/page.tsx'),
        'utf8'
      );
      expect(termsPage).toContain('/safety');
      expect(termsPage).toContain('/delete-account');

      const middlewareSrc = fs.readFileSync(
        path.resolve(repoRoot, 'apps/web/src/middleware.ts'),
        'utf8'
      );
      expect(middlewareSrc).toContain("'/delete-account'");
      expect(middlewareSrc).toContain("'/safety'");
      expect(middlewareSrc).toContain("'/.well-known'");

      const { GET: getAasa } = await import(
        '../../apps/web/src/app/.well-known/apple-app-site-association/route'
      );
      const prevTeamId = process.env.APPLE_TEAM_ID;
      try {
        delete process.env.APPLE_TEAM_ID;
        const unconfiguredRes = await getAasa();
        expect(unconfiguredRes.headers.get('cache-control')).toContain('max-age=300');
        const unconfiguredAasa = await unconfiguredRes.json();
        expect(unconfiguredAasa.applinks.details).toEqual([]);
        expect(unconfiguredAasa.status).toBe('unconfigured');

        process.env.APPLE_TEAM_ID = 'ABCDE12345';
        const configuredAasa = await (await getAasa()).json();
        expect(configuredAasa.applinks.details[0].appIDs).toEqual([
          'ABCDE12345.com.tukubi.app',
        ]);
      } finally {
        if (prevTeamId === undefined) delete process.env.APPLE_TEAM_ID;
        else process.env.APPLE_TEAM_ID = prevTeamId;
      }

      const { GET: getAssetLinks } = await import(
        '../../apps/web/src/app/.well-known/assetlinks.json/route'
      );
      const prevFingerprints = process.env.ANDROID_SHA256_FINGERPRINTS;
      try {
        delete process.env.ANDROID_SHA256_FINGERPRINTS;
        const unconfiguredAsset = await (await getAssetLinks()).json();
        expect(unconfiguredAsset).toEqual([]);

        process.env.ANDROID_SHA256_FINGERPRINTS =
          'AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99';
        const configuredAsset = await (await getAssetLinks()).json();
        expect(configuredAsset[0].target.package_name).toBe('com.tukubi.app');
        expect(configuredAsset[0].target.sha256_cert_fingerprints).toHaveLength(1);
      } finally {
        if (prevFingerprints === undefined) delete process.env.ANDROID_SHA256_FINGERPRINTS;
        else process.env.ANDROID_SHA256_FINGERPRINTS = prevFingerprints;
      }
    });
  });
});
