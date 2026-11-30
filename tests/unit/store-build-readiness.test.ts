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
