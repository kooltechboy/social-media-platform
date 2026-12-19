import 'package:flutter/foundation.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../../../core/logging/app_logger.dart';

enum UpdateStatus { upToDate, optionalUpdate, requiredUpdate }

class AppUpdateInfo {
  const AppUpdateInfo({
    required this.status,
    required this.latestVersion,
    this.downloadUrl,
    this.sha256Checksum,
    this.releaseNotes,
  });

  final UpdateStatus status;
  final String latestVersion;
  final String? downloadUrl;
  final String? sha256Checksum;
  final String? releaseNotes;
}

/// Pure version comparison helper for unit testing and release enforcement.
UpdateStatus evaluateAppUpdate({
  required int currentBuildNumber,
  required int minSupportedBuildNumber,
  required int latestBuildNumber,
}) {
  if (currentBuildNumber < minSupportedBuildNumber) {
    return UpdateStatus.requiredUpdate;
  }
  if (currentBuildNumber < latestBuildNumber) {
    return UpdateStatus.optionalUpdate;
  }
  return UpdateStatus.upToDate;
}

/// Reads live `public.mobile_app_releases` (`00131`) for direct Android APK
/// update awareness without bypassing platform security.
class AppUpdateService {
  AppUpdateService(this._client);

  final SupabaseClient _client;

  Future<AppUpdateInfo?> checkForUpdate({String channel = 'production'}) async {
    try {
      final info = await PackageInfo.fromPlatform();
      final currentBuild = int.tryParse(info.buildNumber) ?? 1;
      final platform = defaultTargetPlatform == TargetPlatform.iOS
          ? 'ios'
          : 'android';

      final row = await _client
          .from('mobile_app_releases')
          .select(
            'latest_version, latest_build_number, min_supported_build_number, '
            'download_url, sha256_checksum, release_notes',
          )
          .eq('platform', platform)
          .eq('channel', channel)
          .eq('is_active', true)
          .maybeSingle();
      if (row == null) return null;

      final latestBuild = (row['latest_build_number'] as num?)?.toInt() ?? 0;
      final minBuild =
          (row['min_supported_build_number'] as num?)?.toInt() ?? 0;

      return AppUpdateInfo(
        status: evaluateAppUpdate(
          currentBuildNumber: currentBuild,
          minSupportedBuildNumber: minBuild,
          latestBuildNumber: latestBuild,
        ),
        latestVersion: (row['latest_version'] as String?) ?? info.version,
        downloadUrl: row['download_url'] as String?,
        sha256Checksum: row['sha256_checksum'] as String?,
        releaseNotes: row['release_notes'] as String?,
      );
    } catch (e) {
      AppLogger.warn('AppUpdate', 'checkForUpdate skipped', error: e);
      return null;
    }
  }
}
