import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../core/network/supabase_providers.dart';
import '../core/settings/app_preferences.dart';
import '../l10n/app_localizations.dart';
import '../shared/widgets/tukubi_logo.dart';
import 'config/app_config.dart';
import 'router/app_router.dart';
import 'theme/tukubi_theme.dart';
import 'theme/tukubi_tokens.dart';

class TukubiApp extends ConsumerWidget {
  const TukubiApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final themeMode = ref.watch(themeModeProvider);
    final locale = ref.watch(localeProvider);
    final isConfigured = ref.watch(isSupabaseConfiguredProvider);

    if (!isConfigured) {
      return MaterialApp(
        title: 'TUKUBI',
        debugShowCheckedModeBanner: false,
        theme: TukubiTheme.light(),
        darkTheme: TukubiTheme.dark(),
        themeMode: themeMode,
        locale: locale,
        supportedLocales: kSupportedLocales,
        localizationsDelegates: const [
          AppLocalizations.delegate,
          ...GlobalMaterialLocalizations.delegates,
        ],
        home: const _ConfigurationRequiredScreen(),
      );
    }

    final router = ref.watch(appRouterProvider);
    return MaterialApp.router(
      title: 'TUKUBI',
      debugShowCheckedModeBanner: false,
      theme: TukubiTheme.light(),
      darkTheme: TukubiTheme.dark(),
      themeMode: themeMode,
      locale: locale,
      supportedLocales: kSupportedLocales,
      localizationsDelegates: const [
        AppLocalizations.delegate,
        ...GlobalMaterialLocalizations.delegates,
      ],
      routerConfig: router,
    );
  }
}

class _ConfigurationRequiredScreen extends StatelessWidget {
  const _ConfigurationRequiredScreen();

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.tukubi;
    final unsafeKey = AppConfig.containsUnsafeKey;

    return Scaffold(
      body: SafeArea(
        child: Center(
          child: Padding(
            padding: const EdgeInsets.all(TukubiSpacing.xl),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const TukubiLogo(height: 44),
                const SizedBox(height: TukubiSpacing.lg),
                Icon(
                  unsafeKey ? Icons.gpp_bad_outlined : Icons.settings_outlined,
                  size: 40,
                  color: unsafeKey
                      ? TukubiBrandColors.danger
                      : TukubiBrandColors.warning,
                ),
                const SizedBox(height: TukubiSpacing.md),
                Text(
                  l10n.configMissingTitle,
                  style: Theme.of(context).textTheme.headlineMedium,
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: TukubiSpacing.xs),
                Text(
                  unsafeKey
                      ? 'Unsafe credential detected. Remove service_role keys from client builds.'
                      : l10n.configMissingBody,
                  style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                    color: tokens.textMuted,
                  ),
                  textAlign: TextAlign.center,
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
