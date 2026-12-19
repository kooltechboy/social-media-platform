import 'package:flutter_test/flutter_test.dart';
import 'package:tukubi_mobile/core/utils/relative_time.dart';

void main() {
  final now = DateTime.utc(2026, 12, 19, 12, 0, 0);

  test('formats relative timestamps cleanly', () {
    expect(formatRelativeTime(now.subtract(const Duration(seconds: 15)), now: now), 'now');
    expect(formatRelativeTime(now.subtract(const Duration(minutes: 5)), now: now), '5m');
    expect(formatRelativeTime(now.subtract(const Duration(hours: 3)), now: now), '3h');
    expect(formatRelativeTime(now.subtract(const Duration(days: 2)), now: now), '2d');
    expect(formatRelativeTime(now.subtract(const Duration(days: 14)), now: now), '2w');
    expect(formatRelativeTime(now.subtract(const Duration(days: 60)), now: now), '2mo');
    expect(formatRelativeTime(now.subtract(const Duration(days: 400)), now: now), '1y');
  });
}
