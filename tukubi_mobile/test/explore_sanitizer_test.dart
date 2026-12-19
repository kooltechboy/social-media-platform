import 'package:flutter_test/flutter_test.dart';
import 'package:tukubi_mobile/features/explore/data/explore_repository.dart';

void main() {
  test('sanitizeSearchTerm strips PostgREST filter metacharacters', () {
    expect(sanitizeSearchTerm('kingston,jamaica()%*\\'), 'kingston jamaica');
    expect(sanitizeSearchTerm('  Soca Music  '), 'Soca Music');
    expect(sanitizeSearchTerm(',,,'), '');
  });
}
