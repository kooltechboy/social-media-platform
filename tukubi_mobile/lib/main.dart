import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'app/app.dart';
import 'app/config/app_config.dart';
import 'core/logging/app_logger.dart';
import 'core/security/secure_session_storage.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();

  if (AppConfig.isSupabaseConfigured && !AppConfig.containsUnsafeKey) {
    await Supabase.initialize(
      url: AppConfig.supabaseUrl,
      publishableKey: AppConfig.supabaseAnonKey,
      authOptions: FlutterAuthClientOptions(
        authFlowType: AuthFlowType.pkce,
        localStorage: SecureSessionStorage(),
      ),
      debug: !AppConfig.isProduction,
    );
    AppLogger.info('Bootstrap', 'Supabase initialized (${AppConfig.appEnv})');
  } else {
    AppLogger.warn(
      'Bootstrap',
      'Supabase not configured or unsafe key detected; launching config gate.',
    );
  }

  runApp(const ProviderScope(child: TukubiApp()));
}
