import { describe, it, expect, vi, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import Module from 'node:module';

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
            f.data.some((d: any) => d.scheme === 'https' && d.host === 'tukubi.com') &&
            f.data.some((d: any) => d.scheme === 'https' && d.host === 'www.tukubi.com')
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

        // Invalid numeric/build strings must NOT be accepted as valid overrides
        process.env.EXPO_PUBLIC_IOS_BUILD_NUMBER = 'abc';
        process.env.EXPO_PUBLIC_ANDROID_VERSION_CODE = '12abc';
        const evaluatedPartial = buildConfig({ config: expo } as any);
        expect(evaluatedPartial.ios?.buildNumber).toBe('1');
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

      // Error handling & false cancellation guard
      const failingSupabase = {
        rpc: async (fn: string) => {
          if (fn === 'request_account_deletion') {
            return { data: null, error: { message: 'Deletion RPC denied' } };
          }
          if (fn === 'cancel_account_deletion') {
            return { data: false, error: null };
          }
          return { data: null, error: null };
        },
      };
      const reqErrRes = await requestMobileAccountDeletion(failingSupabase, 'test');
      expect(reqErrRes.success).toBe(false);
      expect(reqErrRes.error).toContain('Deletion RPC denied');

      const missingClientRes = await requestMobileAccountDeletion(null);
      expect(missingClientRes.success).toBe(false);

      const cancelFalseRes = await cancelMobileAccountDeletion(failingSupabase, 'del-req-missing');
      expect(cancelFalseRes.success).toBe(false);
      expect(cancelFalseRes.error).toMatch(/No active scheduled deletion/i);

      // openExternalStoreUrl rejects non-https URLs and handles Linking.canOpenURL/openURL fallback
      const alerts: Array<{ title: string; message?: string }> = [];
      const openedUrls: string[] = [];
      let canOpenResult = false;
      let shouldThrowOpen = false;
      const origLoad = (Module as any)._load;
      (Module as any)._load = function (request: string, parent: unknown, isMain: boolean) {
        if (request === 'react-native') {
          return {
            Alert: {
              alert: (title: string, message?: string) => alerts.push({ title, message }),
            },
            Linking: {
              canOpenURL: async () => canOpenResult,
              openURL: async (u: string) => {
                if (shouldThrowOpen) throw new Error('Intent failed');
                openedUrls.push(u);
              },
            },
          };
        }
        return origLoad.call(this, request, parent, isMain);
      };
      try {
        await openExternalStoreUrl('http://tukubi.com/privacy');
        await openExternalStoreUrl('javascript:alert(1)');
        expect(openedUrls).toEqual([]);
        expect(alerts).toHaveLength(2);
        expect(alerts[0].title).toBe('Cannot Open Link');

        canOpenResult = false;
        await openExternalStoreUrl(STORE_LEGAL_URLS.privacy);
        expect(openedUrls).toEqual([]);
        expect(alerts).toHaveLength(3);

        canOpenResult = true;
        shouldThrowOpen = true;
        await openExternalStoreUrl(STORE_LEGAL_URLS.terms);
        expect(openedUrls).toEqual([]);
        expect(alerts).toHaveLength(4);

        shouldThrowOpen = false;
        await openExternalStoreUrl(STORE_LEGAL_URLS.safety);
        expect(openedUrls).toEqual([STORE_LEGAL_URLS.safety]);
      } finally {
        (Module as any)._load = origLoad;
      }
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

      const sitemapSrc = fs.readFileSync(
        path.resolve(repoRoot, 'apps/web/src/app/sitemap.ts'),
        'utf8'
      );
      expect(sitemapSrc).toContain('/terms');
      expect(sitemapSrc).toContain('/privacy');
      expect(sitemapSrc).toContain('/safety');
      expect(sitemapSrc).toContain('/delete-account');

      const { GET: getAasa } = await import(
        '../../apps/web/src/app/.well-known/apple-app-site-association/route'
      );
      const prevTeamId = process.env.APPLE_TEAM_ID;
      try {
        delete process.env.APPLE_TEAM_ID;
        const unconfiguredRes = await getAasa();
        expect(unconfiguredRes.headers.get('content-type')).toContain('application/json');
        expect(unconfiguredRes.headers.get('cache-control')).toContain('max-age=300');
        const unconfiguredAasa = await unconfiguredRes.json();
        expect(unconfiguredAasa.applinks.details).toEqual([]);
        expect(unconfiguredAasa.status).toBe('unconfigured');

        process.env.APPLE_TEAM_ID = 'ABCDE12345';
        const configuredRes = await getAasa();
        expect(configuredRes.headers.get('content-type')).toContain('application/json');
        expect(configuredRes.headers.get('cache-control')).toContain('max-age=300');
        const configuredAasa = await configuredRes.json();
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
        const unconfiguredAssetRes = await getAssetLinks();
        expect(unconfiguredAssetRes.headers.get('content-type')).toContain('application/json');
        expect(unconfiguredAssetRes.headers.get('cache-control')).toContain('max-age=300');
        const unconfiguredAsset = await unconfiguredAssetRes.json();
        expect(unconfiguredAsset).toEqual([]);

        process.env.ANDROID_SHA256_FINGERPRINTS =
          'AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99';
        const configuredAssetRes = await getAssetLinks();
        expect(configuredAssetRes.headers.get('content-type')).toContain('application/json');
        expect(configuredAssetRes.headers.get('cache-control')).toContain('max-age=300');
        const configuredAsset = await configuredAssetRes.json();
        expect(configuredAsset[0].target.package_name).toBe('com.tukubi.app');
        expect(configuredAsset[0].target.sha256_cert_fingerprints).toHaveLength(1);
      } finally {
        if (prevFingerprints === undefined) delete process.env.ANDROID_SHA256_FINGERPRINTS;
        else process.env.ANDROID_SHA256_FINGERPRINTS = prevFingerprints;
      }
    });
  });

  describe('Task 3: Mobile IAP SKU Registry & Fail-Closed Server Verification Contract', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('maps canonical TUKUBI store SKUs strictly and fails closed when App Store / Play Console credentials are absent or receipts are invalid', async () => {
      const { STORE_IAP_PRODUCTS, resolveStoreSku, verifyStorePurchase } = await import(
        '../../packages/payments/src/store-iap'
      );

      expect(Object.keys(STORE_IAP_PRODUCTS)).toHaveLength(5);
      expect(resolveStoreSku('com.tukubi.patron.monthly')).toEqual({
        productId: 'com.tukubi.patron.monthly',
        tierId: 'user_premium',
        targetType: 'profile',
        billingInterval: 'monthly',
        amountMinor: 499,
        currency: 'USD',
      });
      expect(resolveStoreSku('com.tukubi.creator.plus.monthly')).toMatchObject({
        tierId: 'creator_plus',
        targetType: 'profile',
        amountMinor: 999,
      });
      expect(resolveStoreSku('com.tukubi.creator.pro.monthly')).toMatchObject({
        tierId: 'creator_pro',
        targetType: 'profile',
        amountMinor: 2499,
      });
      expect(resolveStoreSku('com.tukubi.seller.pro.monthly')).toMatchObject({
        tierId: 'seller_pro',
        targetType: 'business',
        amountMinor: 1499,
      });
      expect(resolveStoreSku('com.tukubi.business.plus.monthly')).toMatchObject({
        tierId: 'business_plus',
        targetType: 'business',
        amountMinor: 3999,
      });
      expect(resolveStoreSku('com.tukubi.unknown.sku')).toBeNull();
      expect(resolveStoreSku('toString')).toBeNull();

      const prevAppleSecret = process.env.APPLE_IAP_SHARED_SECRET;
      const prevPlayJson = process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON;
      try {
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

        const androidMissing = await verifyStorePurchase({
          platform: 'android',
          productId: 'com.tukubi.creator.plus.monthly',
          transactionId: 'tx-and-1',
          purchaseToken: 'tok-1',
        });
        expect(androidMissing.verified).toBe(false);
        expect(androidMissing.configured).toBe(false);

        const unknownSku = await verifyStorePurchase({
          platform: 'android',
          productId: 'com.tukubi.fake.tier',
          transactionId: 'tx-and-unknown',
          purchaseToken: 'tok-1',
        });
        expect(unknownSku.verified).toBe(false);
        expect(unknownSku.reason).toMatch(/Unknown store SKU/i);

        // Apple 21007 sandbox fallback succeeds when sandbox receipt validates com.tukubi.app
        process.env.APPLE_IAP_SHARED_SECRET = 'apple-test-secret';
        const futureMs = String(Date.now() + 30 * 86400 * 1000);
        const fetchSpy = vi
          .spyOn(globalThis, 'fetch')
          .mockResolvedValueOnce({
            ok: true,
            status: 200,
            json: async () => ({ status: 21007 }),
          } as Response)
          .mockResolvedValueOnce({
            ok: true,
            status: 200,
            json: async () => ({
              status: 0,
              receipt: {
                bundle_id: 'com.tukubi.app',
                in_app: [],
              },
              latest_receipt_info: [
                {
                  product_id: 'com.tukubi.creator.pro.monthly',
                  transaction_id: 'tx-sandbox-1',
                  original_transaction_id: 'orig-sandbox-1',
                  expires_date_ms: futureMs,
                },
              ],
            }),
          } as Response);

        const sandboxRes = await verifyStorePurchase({
          platform: 'ios',
          productId: 'com.tukubi.creator.pro.monthly',
          transactionId: 'tx-sandbox-1',
          receiptData: 'sandbox-receipt-b64',
        });
        expect(sandboxRes.verified).toBe(true);
        expect(sandboxRes.configured).toBe(true);
        expect(sandboxRes.environment).toBe('sandbox');
        expect(sandboxRes.expiresAt).toBe(new Date(Number(futureMs)).toISOString());
        expect(fetchSpy).toHaveBeenNthCalledWith(
          1,
          'https://buy.itunes.apple.com/verifyReceipt',
          expect.objectContaining({ method: 'POST' })
        );
        expect(fetchSpy).toHaveBeenNthCalledWith(
          2,
          'https://sandbox.itunes.apple.com/verifyReceipt',
          expect.objectContaining({ method: 'POST' })
        );

        // Rejects expired Apple receipt and does NOT retry sandbox when status !== 21007
        fetchSpy.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({
            status: 0,
            receipt: {
              bundle_id: 'com.tukubi.app',
              in_app: [
                {
                  product_id: 'com.tukubi.patron.monthly',
                  transaction_id: 'tx-expired-1',
                  expires_date_ms: String(Date.now() - 60_000),
                },
              ],
            },
          }),
        } as Response);
        const expiredRes = await verifyStorePurchase({
          platform: 'ios',
          productId: 'com.tukubi.patron.monthly',
          transactionId: 'tx-expired-1',
          receiptData: 'expired-receipt-b64',
        });
        expect(expiredRes.verified).toBe(false);
        expect(expiredRes.reason).toMatch(/expired/i);

        // Rejects cancelled Apple receipt
        fetchSpy.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({
            status: 0,
            receipt: {
              bundle_id: 'com.tukubi.app',
              in_app: [
                {
                  product_id: 'com.tukubi.patron.monthly',
                  transaction_id: 'tx-revoked-1',
                  cancellation_date: '2026-11-30 00:00:00 Etc/GMT',
                  expires_date_ms: futureMs,
                },
              ],
            },
          }),
        } as Response);
        const revokedRes = await verifyStorePurchase({
          platform: 'ios',
          productId: 'com.tukubi.patron.monthly',
          transactionId: 'tx-revoked-1',
          receiptData: 'revoked-receipt-b64',
        });
        expect(revokedRes.verified).toBe(false);
        expect(revokedRes.reason).toMatch(/cancel|revok/i);

        // Rejects invalid Google Play service account JSON cleanly (fail closed)
        process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON = '{not-json';
        const badPlayJson = await verifyStorePurchase({
          platform: 'android',
          productId: 'com.tukubi.patron.monthly',
          transactionId: 'GPA.1111-2222-3333-44444',
          purchaseToken: 'play-tok-1',
        });
        expect(badPlayJson.verified).toBe(false);
        expect(badPlayJson.configured).toBe(false);

        // Ephemeral RSA keypair verifies Google Play OAuth JWT + packageName check
        const { generateKeyPairSync } = await import('node:crypto');
        const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
        const pkcs8Pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
        process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON = JSON.stringify({
          client_email: 'play-verifier@tukubi-test.iam.gserviceaccount.com',
          private_key: pkcs8Pem,
        });

        const futureIso = new Date(Date.now() + 30 * 86400 * 1000).toISOString();
        fetchSpy
          .mockResolvedValueOnce({
            ok: true,
            status: 200,
            json: async () => ({ access_token: 'google-access-tok' }),
          } as Response)
          .mockResolvedValueOnce({
            ok: true,
            status: 200,
            json: async () => ({
              packageName: 'com.other.app',
              subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
              lineItems: [{ productId: 'com.tukubi.seller.pro.monthly', expiryTime: futureIso }],
            }),
          } as Response);

        const wrongPkgPlay = await verifyStorePurchase({
          platform: 'android',
          productId: 'com.tukubi.seller.pro.monthly',
          transactionId: 'GPA.2222-3333-4444-55555',
          purchaseToken: 'play-tok-wrong-pkg',
        });
        expect(wrongPkgPlay.verified).toBe(false);
        expect(wrongPkgPlay.reason).toMatch(/packageName/i);

        fetchSpy
          .mockResolvedValueOnce({
            ok: true,
            status: 200,
            json: async () => ({ access_token: 'google-access-tok' }),
          } as Response)
          .mockResolvedValueOnce({
            ok: true,
            status: 200,
            json: async () => ({
              packageName: 'com.tukubi.app',
              subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
              lineItems: [{ productId: 'com.tukubi.seller.pro.monthly', expiryTime: futureIso }],
            }),
          } as Response);

        const validPlay = await verifyStorePurchase({
          platform: 'android',
          productId: 'com.tukubi.seller.pro.monthly',
          transactionId: 'GPA.3333-4444-5555-66666',
          purchaseToken: 'play-tok-valid',
        });
        expect(validPlay.verified).toBe(true);
        expect(validPlay.configured).toBe(true);
        expect(validPlay.expiresAt).toBe(new Date(futureIso).toISOString());
      } finally {
        if (prevAppleSecret === undefined) delete process.env.APPLE_IAP_SHARED_SECRET;
        else process.env.APPLE_IAP_SHARED_SECRET = prevAppleSecret;
        if (prevPlayJson === undefined) delete process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON;
        else process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON = prevPlayJson;
      }
    });

    it('rejects unauthenticated requests, checks replay & business ownership before store API, fails closed 503 without store secrets, and activates subscription + ledger + Blue Star on verified IAP receipt', async () => {
      const prevAppleSecret = process.env.APPLE_IAP_SHARED_SECRET;
      try {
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
        const createMockClient = (opts?: {
          existingTx?: any;
          ownedBusinessId?: string | null;
        }) => {
          let txRow: any = opts?.existingTx ?? null;
          let commSubRow: any = null;
          const updates: any[] = [];
          const client: any = {
            auth: {
              getUser: async (token: string) =>
                token === 'mobile-jwt'
                  ? { data: { user: { id: 'u-iap-2', email: 'iap@t.com' } }, error: null }
                  : { data: { user: null }, error: { message: 'Invalid token' } },
            },
            rpc: async (_fn: string, args: any) => ({
              data: `ledger-acc-${args?.p_account_type || 'default'}`,
              error: null,
            }),
            from: (table: string) => {
              if (table === 'payment_transactions') {
                return {
                  select: () => ({
                    eq: (col: string, val: string) => {
                      const matched =
                        txRow &&
                        ((col === 'idempotency_key' && txRow.idempotency_key === val) ||
                          (col === 'provider_transaction_id' &&
                            txRow.provider_transaction_id === val) ||
                          (col === 'id' && txRow.id === val))
                          ? txRow
                          : null;
                      return {
                        maybeSingle: async () => ({ data: matched, error: null }),
                        single: async () => ({ data: matched, error: null }),
                      };
                    },
                  }),
                  insert: (payload: any) => ({
                    select: () => ({
                      single: async () => {
                        txRow = { id: 'tx-iap-2', ...payload };
                        updates.push({ table, payload: txRow });
                        return { data: txRow, error: null };
                      },
                    }),
                  }),
                  update: (payload: any) => ({
                    eq: () => ({
                      select: () => ({
                        single: async () => {
                          txRow = { ...txRow, ...payload };
                          updates.push({ table: 'payment_transactions_update', payload: txRow });
                          return { data: txRow, error: null };
                        },
                      }),
                    }),
                  }),
                };
              }
              if (table === 'monetization_tier_configs') {
                return {
                  select: () => ({
                    eq: () => ({
                      maybeSingle: async () => ({
                        data: {
                          id: 'user_premium',
                          price_minor_monthly: 499,
                          currency: 'USD',
                          account_category: 'user',
                        },
                        error: null,
                      }),
                    }),
                  }),
                };
              }
              if (table === 'businesses') {
                const bizRecord = opts?.ownedBusinessId
                  ? { id: opts.ownedBusinessId, deleted_at: null }
                  : null;
                return {
                  select: () => ({
                    eq: () => ({
                      eq: () => ({
                        is: () => ({
                          maybeSingle: async () => ({ data: bizRecord, error: null }),
                        }),
                        maybeSingle: async () => ({ data: bizRecord, error: null }),
                      }),
                      is: () => ({
                        order: () => ({
                          limit: () => ({
                            maybeSingle: async () => ({ data: bizRecord, error: null }),
                          }),
                        }),
                      }),
                      order: () => ({
                        limit: () => ({
                          maybeSingle: async () => ({ data: bizRecord, error: null }),
                        }),
                      }),
                    }),
                  }),
                };
              }
              if (table === 'commercial_subscriptions') {
                return {
                  select: () => ({
                    eq: (col: string, val: string) => ({
                      maybeSingle: async () => ({
                        data:
                          commSubRow &&
                          col === 'provider_subscription_id' &&
                          commSubRow.provider_subscription_id === val
                            ? commSubRow
                            : null,
                        error: null,
                      }),
                    }),
                  }),
                  upsert: async (payload: any) => {
                    commSubRow = { id: 'comm-sub-1', ...payload };
                    updates.push({ table, payload });
                    return { error: null };
                  },
                };
              }
              if (table === 'ledger_entries') {
                return {
                  insert: async (payload: any) => {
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
                insert: async () => ({ error: null }),
                update: () => ({ eq: async () => ({ error: null }) }),
              };
            },
          };
          return { client, updates };
        };

        const unconfMock = createMockClient();
        vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
          getCurrentUser: async () => null,
          createServiceSupabaseClient: async () => unconfMock.client,
        }));
        const { POST: unconfiguredPost } = await import(
          '../../apps/web/src/app/api/payments/iap/verify/route'
        );

        const badSkuRes = await unconfiguredPost(
          new Request('http://localhost/api/payments/iap/verify', {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: 'Bearer mobile-jwt',
            },
            body: JSON.stringify({
              platform: 'ios',
              productId: 'com.tukubi.nonexistent',
              transactionId: '1000001',
              receiptData: 'receipt-b64',
            }),
          }) as never
        );
        expect(badSkuRes.status).toBe(400);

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

        // 3. Business ownership check fails BEFORE external store API call -> 403
        process.env.APPLE_IAP_SHARED_SECRET = 'apple-test-secret';
        const bizSpy = vi.spyOn(globalThis, 'fetch');
        const forbiddenBizRes = await unconfiguredPost(
          new Request('http://localhost/api/payments/iap/verify', {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: 'Bearer mobile-jwt',
            },
            body: JSON.stringify({
              platform: 'ios',
              productId: 'com.tukubi.seller.pro.monthly',
              transactionId: '1000009',
              receiptData: 'receipt-b64',
              businessId: 'biz-not-owned',
            }),
          }) as never
        );
        expect(forbiddenBizRes.status).toBe(403);
        expect(bizSpy).not.toHaveBeenCalled();

        // 4. Verified Apple receipt -> activates platform sub + ledger + Blue Star, then blocks replay with 409
        vi.resetModules();
        process.env.APPLE_IAP_SHARED_SECRET = 'apple-test-secret';
        const verifiedMock = createMockClient();
        vi.doMock('next/server', () => ({
          NextRequest: Request,
          NextResponse: {
            json: (body: unknown, init?: ResponseInit) => Response.json(body, init),
          },
        }));
        vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
          getCurrentUser: async () => null,
          createServiceSupabaseClient: async () => verifiedMock.client,
        }));
        const appleFetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
          ok: true,
          status: 200,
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
        const okJson = await okRes.json();
        expect(okJson.success).toBe(true);
        expect(okJson.tierId).toBe('user_premium');
        expect(
          verifiedMock.updates.some(
            (u) =>
              u.table === 'commercial_subscriptions' &&
              u.payload.payment_provider === 'apple_pay' &&
              u.payload.tier_id === 'user_premium'
          )
        ).toBe(true);
        expect(
          verifiedMock.updates.some(
            (u) =>
              u.table === 'profiles' &&
              u.payload.is_verified === true &&
              u.payload.verification_source === 'subscription'
          )
        ).toBe(true);
        expect(verifiedMock.updates.some((u) => u.table === 'ledger_entries')).toBe(true);

        // Replay attempt with same transactionId -> rejected cleanly with 409 BEFORE calling Apple again
        const replayRes = await verifiedPost(
          new Request('http://localhost/api/payments/iap/verify', reqInit) as never
        );
        expect(replayRes.status).toBe(409);
        expect(appleFetchSpy).toHaveBeenCalledTimes(1);

        // 5. Rejects iOS original_transaction_id alias fallback (prevents duplicate settlement bypass)
        const { verifyStorePurchase } = await import('../../packages/payments/src/store-iap');
        const aliasResult = await verifyStorePurchase({
          platform: 'ios',
          productId: 'com.tukubi.patron.monthly',
          transactionId: 'orig-tx-only',
          receiptData: 'valid-base64-receipt',
          fetchFn: async () =>
            ({
              ok: true,
              status: 200,
              json: async () => ({
                status: 0,
                receipt: {
                  bundle_id: 'com.tukubi.app',
                  in_app: [
                    {
                      product_id: 'com.tukubi.patron.monthly',
                      transaction_id: 'renewed-tx-999',
                      original_transaction_id: 'orig-tx-only',
                      expires_date_ms: String(Date.now() + 30 * 86400 * 1000),
                    },
                  ],
                },
              }),
            }) as Response,
        });
        expect(aliasResult.verified).toBe(false);
        expect(aliasResult.reason).toMatch(/Matching Apple IAP transaction/i);
      } finally {
        if (prevAppleSecret === undefined) delete process.env.APPLE_IAP_SHARED_SECRET;
        else process.env.APPLE_IAP_SHARED_SECRET = prevAppleSecret;
      }
    });

    it('enforces Android testPurchaseContext sandbox isolation, purchaseToken replay guard, deleted business check, and middleware Bearer pass-through', async () => {
      const { generateKeyPairSync } = await import('node:crypto');
      const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
      const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
      const prevGoogleCreds = process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON;

      try {
        // 1. Middleware permits Bearer-carrying requests on /api/payments/iap/verify
        const middlewareSrc = fs.readFileSync(
          path.resolve(repoRoot, 'apps/web/src/middleware.ts'),
          'utf8'
        );
        expect(middlewareSrc).toContain("pathname === '/api/payments/iap/verify'");

        // 2. Soft-deleted businesses cannot own a subscription via resolveOwnedBusinessId
        const { resolveOwnedBusinessId } = await import(
          '../../apps/web/src/lib/payments/subscription-sync'
        );
        const softDeletedClient = {
          from: () => ({
            select: () => ({
              eq: () => ({
                eq: () => ({
                  is: () => ({
                    maybeSingle: async () => ({ data: null, error: null }),
                  }),
                }),
              }),
            }),
          }),
        };
        expect(
          await resolveOwnedBusinessId(softDeletedClient, 'u-1', 'biz-deleted')
        ).toBeNull();

        // 3. Google Play testPurchaseContext routes as sandbox (skipLedger) and blocks cross-txId purchaseToken replay
        vi.resetModules();
        process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON = JSON.stringify({
          client_email: 'play@tukubi-test.iam.gserviceaccount.com',
          private_key: pem,
          token_uri: 'https://oauth2.googleapis.com/token',
        });

        let commSubRow: any = null;
        const updates: any[] = [];
        const mockGoogleClient: any = {
          auth: {
            getUser: async () => ({
              data: { user: { id: 'u-gp-1', email: 'gp@t.com' } },
              error: null,
            }),
          },
          from: (table: string) => {
            if (table === 'payment_transactions') {
              return {
                select: () => ({
                  eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
                }),
              };
            }
            if (table === 'monetization_tier_configs') {
              return {
                select: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({
                      data: {
                        id: 'user_premium',
                        price_minor_monthly: 499,
                        currency: 'USD',
                        account_category: 'user',
                      },
                      error: null,
                    }),
                  }),
                }),
              };
            }
            if (table === 'commercial_subscriptions') {
              return {
                select: () => ({
                  eq: (_col: string, val: string) => ({
                    maybeSingle: async () => ({
                      data:
                        commSubRow?.provider_subscription_id === val ? commSubRow : null,
                      error: null,
                    }),
                  }),
                }),
                upsert: async (payload: any) => {
                  commSubRow = { id: 'comm-gp-1', ...payload };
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
                        id: 'u-gp-1',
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

        vi.doMock('next/server', () => ({
          NextRequest: Request,
          NextResponse: {
            json: (body: unknown, init?: ResponseInit) => Response.json(body, init),
          },
        }));
        vi.doMock('../../apps/web/src/lib/supabase/server', () => ({
          getCurrentUser: async () => null,
          createServiceSupabaseClient: async () => mockGoogleClient,
        }));

        vi.spyOn(globalThis, 'fetch')
          .mockResolvedValueOnce({
            ok: true,
            json: async () => ({ access_token: 'gp-oauth-tok' }),
          } as Response)
          .mockResolvedValueOnce({
            ok: true,
            json: async () => ({
              packageName: 'com.tukubi.app',
              subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
              latestOrderId: 'GPA.1234-5678-9012',
              testPurchaseContext: { fopType: 0 },
              lineItems: [
                {
                  productId: 'com.tukubi.patron.monthly',
                  expiryTime: new Date(Date.now() + 30 * 86400 * 1000).toISOString(),
                },
              ],
            }),
          } as Response);

        const { POST: googlePost } = await import(
          '../../apps/web/src/app/api/payments/iap/verify/route'
        );

        const firstGpRes = await googlePost(
          new Request('http://localhost/api/payments/iap/verify', {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: 'Bearer gp-jwt',
            },
            body: JSON.stringify({
              platform: 'android',
              productId: 'com.tukubi.patron.monthly',
              transactionId: 'GPA.1234-5678-9012',
              purchaseToken: 'shared-purchase-token-xyz',
            }),
          }) as never
        );
        expect(firstGpRes.status).toBe(200);
        const firstGpJson = await firstGpRes.json();
        expect(firstGpJson.environment).toBe('sandbox');
        // Sandbox license-tester purchase must NOT book production revenue ledger entries
        expect(updates.some((u) => u.table === 'ledger_entries')).toBe(false);
        expect(updates.some((u) => u.table === 'payment_transactions')).toBe(false);

        // Attempting to replay SAME purchaseToken with a DIFFERENT transactionId must return 409
        const replayWithDiffTxId = await googlePost(
          new Request('http://localhost/api/payments/iap/verify', {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: 'Bearer gp-jwt',
            },
            body: JSON.stringify({
              platform: 'android',
              productId: 'com.tukubi.patron.monthly',
              transactionId: 'GPA.ATTEMPTED-FORGED-TX',
              purchaseToken: 'shared-purchase-token-xyz',
            }),
          }) as never
        );
        expect(replayWithDiffTxId.status).toBe(409);
      } finally {
        if (prevGoogleCreds === undefined) delete process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON;
        else process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON = prevGoogleCreds;
      }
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
});
