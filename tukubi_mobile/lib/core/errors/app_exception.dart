import 'package:supabase_flutter/supabase_flutter.dart';

/// Normalized application error hierarchy so UI layers never leak raw stack
/// traces, Postgres internals, or secret strings to end users.
sealed class AppException implements Exception {
  const AppException(this.message, {this.code, this.cause});

  final String message;
  final String? code;
  final Object? cause;

  @override
  String toString() => 'AppException($code): $message';
}

class NetworkException extends AppException {
  const NetworkException(
    super.message, {
    super.code = 'network_error',
    super.cause,
  });
}

class AuthFailureException extends AppException {
  const AuthFailureException(super.message, {super.code, super.cause});
}

class ValidationException extends AppException {
  const ValidationException(
    super.message, {
    super.code = 'validation_error',
    super.cause,
  });
}

class BackendException extends AppException {
  const BackendException(super.message, {super.code, super.cause});
}

/// Converts arbitrary SDK/network exceptions into a safe [AppException].
AppException mapToAppException(Object error) {
  if (error is AppException) return error;
  if (error.runtimeType.toString().contains('SocketException') ||
      error.toString().contains('SocketException') ||
      error.toString().contains('ClientException')) {
    return NetworkException(
      'Unable to reach TUKUBI servers. Check your connection.',
      cause: error,
    );
  }
  if (error is AuthException) {
    final normalized = error.message.toLowerCase();
    if (normalized.contains('invalid login credentials')) {
      return AuthFailureException(
        'Invalid email or password.',
        code: 'invalid_credentials',
        cause: error,
      );
    }
    if (normalized.contains('email not confirmed')) {
      return AuthFailureException(
        'Please confirm your email before signing in.',
        code: 'email_not_confirmed',
        cause: error,
      );
    }
    if (normalized.contains('network') || normalized.contains('socket')) {
      return NetworkException(
        'Network error during authentication.',
        cause: error,
      );
    }
    return AuthFailureException(error.message, code: error.code, cause: error);
  }
  if (error is PostgrestException) {
    return BackendException(
      'Unable to complete your request right now.',
      code: error.code,
      cause: error,
    );
  }
  return BackendException('Unexpected error occurred.', cause: error);
}
