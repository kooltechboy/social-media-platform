import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:tukubi_mobile/core/errors/app_exception.dart';

void main() {
  group('mapToAppException', () {
    test('maps SocketException to NetworkException', () {
      final result = mapToAppException(const SocketException('Offline'));
      expect(result, isA<NetworkException>());
      expect(result.code, 'network_error');
    });

    test('maps invalid login credentials safely', () {
      final result = mapToAppException(
        const AuthException('Invalid login credentials'),
      );
      expect(result, isA<AuthFailureException>());
      expect(result.code, 'invalid_credentials');
    });

    test('maps unconfirmed email safely', () {
      final result = mapToAppException(
        const AuthException('Email not confirmed'),
      );
      expect(result, isA<AuthFailureException>());
      expect(result.code, 'email_not_confirmed');
    });

    test('redacts raw PostgrestException details', () {
      final result = mapToAppException(
        const PostgrestException(
          message: 'relation secret_internal_table does not exist',
          code: '42P01',
        ),
      );
      expect(result, isA<BackendException>());
      expect(result.message, isNot(contains('secret_internal_table')));
    });
  });
}
