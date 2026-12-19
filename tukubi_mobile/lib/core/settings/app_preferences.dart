import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Non-sensitive UI preferences only (theme mode & locale).
/// Auth tokens and sensitive data NEVER live in SharedPreferences.
abstract final class _PrefKeys {
  static const String themeMode = 'tukubi_theme_mode';
  static const String localeCode = 'tukubi_locale_code';
}

const List<Locale> kSupportedLocales = <Locale>[
  Locale('en'),
  Locale('es'),
  Locale('fr'),
  Locale('ht'),
];

class ThemeModeNotifier extends Notifier<ThemeMode> {
  @override
  ThemeMode build() {
    _restore();
    return ThemeMode.dark; // Midnight Reef default
  }

  Future<void> _restore() async {
    final prefs = await SharedPreferences.getInstance();
    final saved = prefs.getString(_PrefKeys.themeMode);
    if (saved == 'light') state = ThemeMode.light;
    if (saved == 'system') state = ThemeMode.system;
    if (saved == 'dark') state = ThemeMode.dark;
  }

  Future<void> setThemeMode(ThemeMode mode) async {
    state = mode;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_PrefKeys.themeMode, mode.name);
  }
}

final themeModeProvider = NotifierProvider<ThemeModeNotifier, ThemeMode>(
  ThemeModeNotifier.new,
);

class LocaleNotifier extends Notifier<Locale> {
  @override
  Locale build() {
    _restore();
    return const Locale('en');
  }

  Future<void> _restore() async {
    final prefs = await SharedPreferences.getInstance();
    final code = prefs.getString(_PrefKeys.localeCode);
    if (code != null && kSupportedLocales.any((l) => l.languageCode == code)) {
      state = Locale(code);
    }
  }

  Future<void> setLocale(Locale locale) async {
    if (!kSupportedLocales.any((l) => l.languageCode == locale.languageCode)) {
      return;
    }
    state = locale;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_PrefKeys.localeCode, locale.languageCode);
  }
}

final localeProvider = NotifierProvider<LocaleNotifier, Locale>(
  LocaleNotifier.new,
);
