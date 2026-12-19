import 'package:flutter_test/flutter_test.dart';
import 'package:tukubi_mobile/features/auth/domain/auth_validators.dart';

void main() {
  group('AuthValidators', () {
    test('validates email addresses accurately', () {
      expect(AuthValidators.isValidEmail('user@tukubi.com'), isTrue);
      expect(AuthValidators.isValidEmail('  HELLO@island.org  '), isTrue);
      expect(AuthValidators.isValidEmail('invalid-email'), isFalse);
      expect(AuthValidators.isValidEmail('missing@domain'), isFalse);
      expect(AuthValidators.isValidEmail(''), isFalse);
    });

    test('validates minimum 8-character password policy', () {
      expect(AuthValidators.isValidPassword('12345678'), isTrue);
      expect(AuthValidators.isValidPassword('caribbean2026!'), isTrue);
      expect(AuthValidators.isValidPassword('1234567'), isFalse);
      expect(AuthValidators.isValidPassword(''), isFalse);
    });

    test('validates username rules (3-30 lowercase alphanumeric + _)', () {
      expect(AuthValidators.isValidUsername('island_creator'), isTrue);
      expect(AuthValidators.isValidUsername('abc'), isTrue);
      expect(AuthValidators.isValidUsername('ab'), isFalse);
      expect(AuthValidators.isValidUsername('bad username'), isFalse);
      expect(AuthValidators.isValidUsername('bad-handle'), isFalse);
      expect(AuthValidators.isValidUsername('a' * 31), isFalse);
    });

    test('validates display name length', () {
      expect(AuthValidators.isValidDisplayName('Asha'), isTrue);
      expect(AuthValidators.isValidDisplayName('A'), isFalse);
      expect(AuthValidators.isValidDisplayName('   '), isFalse);
    });
  });
}
