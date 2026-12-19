import 'package:flutter/foundation.dart';

/// Structured logger that suppresses verbose logs in release builds and
/// redacts sensitive tokens, passwords, and authorization headers.
abstract final class AppLogger {
  static final RegExp _secretPattern = RegExp(
    r'(bearer\s+[a-z0-9._-]+|eyj[a-z0-9._-]+|"password"\s*:\s*"[^"]*"|apikey\s*[:=]\s*[^\s&]+)',
    caseSensitive: false,
  );

  static String _redact(String input) =>
      input.replaceAll(_secretPattern, '[REDACTED]');

  static void info(String tag, String message) {
    if (kDebugMode) {
      debugPrint('[TUKUBI][$tag] ${_redact(message)}');
    }
  }

  static void warn(String tag, String message, {Object? error}) {
    if (kDebugMode) {
      debugPrint(
        '[TUKUBI][$tag][WARN] ${_redact(message)}'
        '${error != null ? ' | ${_redact(error.toString())}' : ''}',
      );
    }
  }

  static void error(
    String tag,
    String message, {
    Object? error,
    StackTrace? stackTrace,
  }) {
    if (kDebugMode) {
      debugPrint(
        '[TUKUBI][$tag][ERROR] ${_redact(message)}'
        '${error != null ? ' | ${_redact(error.toString())}' : ''}',
      );
      if (stackTrace != null) {
        debugPrint(stackTrace.toString());
      }
    }
    // Production crash/error reporting hooks into Sentry in Phase 6 when DSN is set.
  }
}
