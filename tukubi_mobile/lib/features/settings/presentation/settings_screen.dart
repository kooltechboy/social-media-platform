import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../app/config/app_config.dart';
import '../../../app/theme/tukubi_tokens.dart';
import '../../../core/settings/app_preferences.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/widgets/tukubi_button.dart';
import '../../auth/data/auth_repository.dart';

final _packageVersionProvider = FutureProvider<String>((ref) async {
  final info = await PackageInfo.fromPlatform();
  return '${info.version} (${info.buildNumber})';
});

class SettingsScreen extends ConsumerWidget {
  const SettingsScreen({super.key});

  static const Map<String, String> _localeNames = <String, String>{
    'en': 'English',
    'es': 'Español',
    'fr': 'Français',
    'ht': 'Kreyòl Ayisyen',
  };

  Future<void> _openExternal(String path) async {
    final uri = Uri.parse('${AppConfig.apiBaseUrl}$path');
    if (await canLaunchUrl(uri)) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    }
  }

  Future<void> _confirmSignOut(BuildContext context, WidgetRef ref) async {
    final l10n = AppLocalizations.of(context)!;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: Text(l10n.actionSignOut),
        content: Text(l10n.settingsSignOutConfirm),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(false),
            child: Text(l10n.actionCancel),
          ),
          FilledButton(
            onPressed: () => Navigator.of(dialogContext).pop(true),
            child: Text(l10n.actionConfirm),
          ),
        ],
      ),
    );

    if (confirmed == true) {
      await ref.read(authRepositoryProvider)?.signOut();
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.tukubi;
    final themeMode = ref.watch(themeModeProvider);
    final locale = ref.watch(localeProvider);
    final version = ref.watch(_packageVersionProvider).asData?.value ?? '1.0.0';

    return Scaffold(
      appBar: AppBar(title: Text(l10n.settingsTitle)),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(TukubiSpacing.md),
          children: [
            Text(
              l10n.settingsAppearance,
              style: Theme.of(context).textTheme.titleMedium?.copyWith(
                color: TukubiBrandColors.caribbeanTeal,
              ),
            ),
            const SizedBox(height: TukubiSpacing.xs),
            Card(
              child: RadioGroup<ThemeMode>(
                groupValue: themeMode,
                onChanged: (v) {
                  if (v != null) {
                    ref.read(themeModeProvider.notifier).setThemeMode(v);
                  }
                },
                child: Column(
                  children: [
                    RadioListTile<ThemeMode>(
                      value: ThemeMode.dark,
                      title: Text(l10n.settingsThemeDark),
                    ),
                    const Divider(height: 1),
                    RadioListTile<ThemeMode>(
                      value: ThemeMode.light,
                      title: Text(l10n.settingsThemeLight),
                    ),
                    const Divider(height: 1),
                    RadioListTile<ThemeMode>(
                      value: ThemeMode.system,
                      title: Text(l10n.settingsThemeSystem),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: TukubiSpacing.lg),
            Text(
              l10n.settingsLanguage,
              style: Theme.of(context).textTheme.titleMedium?.copyWith(
                color: TukubiBrandColors.caribbeanTeal,
              ),
            ),
            const SizedBox(height: TukubiSpacing.xs),
            Card(
              child: RadioGroup<String>(
                groupValue: locale.languageCode,
                onChanged: (v) {
                  if (v != null) {
                    ref.read(localeProvider.notifier).setLocale(Locale(v));
                  }
                },
                child: Column(
                  children: kSupportedLocales.map((supported) {
                    final code = supported.languageCode;
                    return RadioListTile<String>(
                      value: code,
                      title: Text(_localeNames[code] ?? code),
                    );
                  }).toList(),
                ),
              ),
            ),
            const SizedBox(height: TukubiSpacing.lg),
            Text(
              l10n.settingsPrivacySafety,
              style: Theme.of(context).textTheme.titleMedium?.copyWith(
                color: TukubiBrandColors.caribbeanTeal,
              ),
            ),
            const SizedBox(height: TukubiSpacing.xs),
            Card(
              child: Column(
                children: [
                  ListTile(
                    leading: const Icon(Icons.policy_outlined),
                    title: Text(l10n.settingsLegal),
                    trailing: const Icon(Icons.open_in_new_rounded, size: 18),
                    onTap: () => _openExternal('/privacy'),
                  ),
                  const Divider(height: 1),
                  ListTile(
                    leading: const Icon(
                      Icons.delete_outline_rounded,
                      color: TukubiBrandColors.danger,
                    ),
                    title: Text(
                      l10n.settingsDeleteAccount,
                      style: const TextStyle(color: TukubiBrandColors.danger),
                    ),
                    subtitle: Text(l10n.settingsDeleteAccountSubtitle),
                    trailing: const Icon(Icons.chevron_right_rounded),
                    onTap: () => context.push('/settings/delete-account'),
                  ),
                ],
              ),
            ),
            const SizedBox(height: TukubiSpacing.lg),
            TukubiButton(
              label: l10n.actionSignOut,
              icon: Icons.logout_rounded,
              variant: TukubiButtonVariant.secondary,
              onPressed: () => _confirmSignOut(context, ref),
            ),
            const SizedBox(height: TukubiSpacing.md),
            Text(
              l10n.settingsAppVersion(version),
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: tokens.textMuted,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
