import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Dynamically extends the static app.json store baseline with environment-driven
 * EAS project metadata and CI build numbers without embedding secrets or dummy IDs.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const easProjectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID?.trim();
  const rawIosBuildNumber = process.env.EXPO_PUBLIC_IOS_BUILD_NUMBER?.trim();
  const iosBuildNumber =
    rawIosBuildNumber && /^\d+(\.\d+){0,2}$/.test(rawIosBuildNumber)
      ? rawIosBuildNumber
      : config.ios?.buildNumber || '1';
  const rawAndroidCode = process.env.EXPO_PUBLIC_ANDROID_VERSION_CODE?.trim();
  const parsedAndroidCode =
    rawAndroidCode && /^\d+$/.test(rawAndroidCode)
      ? Number.parseInt(rawAndroidCode, 10)
      : NaN;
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
