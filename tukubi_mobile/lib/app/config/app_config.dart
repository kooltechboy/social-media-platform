/// Runtime configuration loaded strictly via `--dart-define` /
/// `--dart-define-from-file`. Never hardcode secrets or service-role keys.
class AppConfig {
  const AppConfig._();

  static const String appEnv = String.fromEnvironment(
    'APP_ENV',
    defaultValue: 'dev',
  );

  static const String supabaseUrl = String.fromEnvironment('SUPABASE_URL');
  static const String supabaseAnonKey = String.fromEnvironment(
    'SUPABASE_ANON_KEY',
  );

  static const String apiBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'https://www.tukubi.com',
  );

  static const String sentryDsn = String.fromEnvironment('SENTRY_DSN');

  /// Custom scheme callback used by Supabase OAuth PKCE flow.
  static const String oauthRedirectUrl = 'tukubi://auth/callback';

  /// True only when both public client credentials are present and non-placeholder.
  static bool get isSupabaseConfigured =>
      supabaseUrl.isNotEmpty &&
      supabaseAnonKey.isNotEmpty &&
      !supabaseUrl.contains('YOUR_PROJECT_REF') &&
      !supabaseAnonKey.contains('YOUR_SUPABASE_') &&
      Uri.tryParse(supabaseUrl)?.scheme == 'https';

  static bool get isProduction => appEnv == 'prod';

  /// Guardrail against accidentally passing a privileged JWT into a client build.
  static bool get containsUnsafeKey {
    final key = supabaseAnonKey.toLowerCase();
    return key.contains('service_role');
  }
}
