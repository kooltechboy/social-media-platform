import 'package:flutter_test/flutter_test.dart';
import 'package:tukubi_mobile/features/marketplace/presentation/marketplace_screen.dart';
import 'package:tukubi_mobile/features/podcasts/data/podcasts_repository.dart';
import 'package:tukubi_mobile/features/reels/data/reels_repository.dart';
import 'package:tukubi_mobile/features/settings/data/app_update_service.dart';

void main() {
  test('activeReelControllerIndices caps live controllers to at most 3', () {
    expect(activeReelControllerIndices(0, 0), isEmpty);
    expect(activeReelControllerIndices(0, 10), {0, 1});
    expect(activeReelControllerIndices(5, 10), {4, 5, 6});
    expect(activeReelControllerIndices(9, 10), {8, 9});
  });

  test('formatDurationSeconds formats minutes and hours cleanly', () {
    expect(formatDurationSeconds(-5), '0:00');
    expect(formatDurationSeconds(65), '1:05');
    expect(formatDurationSeconds(3661), '1:01:01');
  });

  test('formatMinorPrice formats integer minor currency units safely', () {
    expect(formatMinorPrice(1499, 'usd'), 'USD 14.99');
    expect(formatMinorPrice(0, 'TTD'), 'TTD 0.00');
    expect(formatMinorPrice(250, 'jmd'), 'JMD 2.50');
  });

  test('evaluateAppUpdate classifies up-to-date, optional, and required', () {
    expect(
      evaluateAppUpdate(
        currentBuildNumber: 10,
        minSupportedBuildNumber: 5,
        latestBuildNumber: 10,
      ),
      UpdateStatus.upToDate,
    );
    expect(
      evaluateAppUpdate(
        currentBuildNumber: 8,
        minSupportedBuildNumber: 5,
        latestBuildNumber: 10,
      ),
      UpdateStatus.optionalUpdate,
    );
    expect(
      evaluateAppUpdate(
        currentBuildNumber: 4,
        minSupportedBuildNumber: 5,
        latestBuildNumber: 10,
      ),
      UpdateStatus.requiredUpdate,
    );
  });
}
