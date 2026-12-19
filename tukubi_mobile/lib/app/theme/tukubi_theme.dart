import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';

import 'tukubi_tokens.dart';

/// Builds the official TUKUBI dark (Midnight Reef) and light (Island Daylight)
/// Material 3 themes with WCAG 2.2 AA contrast and >= 48dp touch targets.
abstract final class TukubiTheme {
  static ThemeData dark() => _build(
    brightness: Brightness.dark,
    tokens: TukubiSurfaceTheme.dark,
    colorScheme: const ColorScheme.dark(
      primary: MidnightReefTokens.primary,
      onPrimary: MidnightReefTokens.onPrimary,
      secondary: MidnightReefTokens.secondary,
      onSecondary: Color(0xFF04101F),
      tertiary: TukubiBrandColors.violet,
      surface: MidnightReefTokens.surface,
      onSurface: MidnightReefTokens.textPrimary,
      onSurfaceVariant: MidnightReefTokens.textMuted,
      outline: MidnightReefTokens.border,
      error: TukubiBrandColors.danger,
      onError: Colors.white,
    ),
    overlayStyle: SystemUiOverlayStyle.light.copyWith(
      statusBarColor: Colors.transparent,
      systemNavigationBarColor: MidnightReefTokens.surface,
    ),
  );

  static ThemeData light() => _build(
    brightness: Brightness.light,
    tokens: TukubiSurfaceTheme.light,
    colorScheme: const ColorScheme.light(
      primary: IslandDaylightTokens.primary,
      onPrimary: IslandDaylightTokens.onPrimary,
      secondary: IslandDaylightTokens.secondary,
      onSecondary: Colors.white,
      tertiary: TukubiBrandColors.violet,
      surface: IslandDaylightTokens.surface,
      onSurface: IslandDaylightTokens.textPrimary,
      onSurfaceVariant: IslandDaylightTokens.textMuted,
      outline: IslandDaylightTokens.border,
      error: Color(0xFFBE123C),
      onError: Colors.white,
    ),
    overlayStyle: SystemUiOverlayStyle.dark.copyWith(
      statusBarColor: Colors.transparent,
      systemNavigationBarColor: IslandDaylightTokens.surface,
    ),
  );

  static ThemeData _build({
    required Brightness brightness,
    required TukubiSurfaceTheme tokens,
    required ColorScheme colorScheme,
    required SystemUiOverlayStyle overlayStyle,
  }) {
    final baseText = brightness == Brightness.dark
        ? Typography.material2021().white
        : Typography.material2021().black;

    final textTheme = baseText.copyWith(
      displaySmall: baseText.displaySmall?.copyWith(
        fontWeight: FontWeight.w700,
        letterSpacing: -0.5,
        color: tokens.textPrimary,
      ),
      headlineMedium: baseText.headlineMedium?.copyWith(
        fontWeight: FontWeight.w700,
        letterSpacing: -0.3,
        color: tokens.textPrimary,
      ),
      titleLarge: baseText.titleLarge?.copyWith(
        fontWeight: FontWeight.w600,
        color: tokens.textPrimary,
      ),
      titleMedium: baseText.titleMedium?.copyWith(
        fontWeight: FontWeight.w600,
        color: tokens.textPrimary,
      ),
      bodyLarge: baseText.bodyLarge?.copyWith(
        fontSize: 16,
        height: 1.45,
        color: tokens.textPrimary,
      ),
      bodyMedium: baseText.bodyMedium?.copyWith(
        fontSize: 14,
        height: 1.45,
        color: tokens.textPrimary,
      ),
      bodySmall: baseText.bodySmall?.copyWith(
        fontSize: 12,
        height: 1.4,
        color: tokens.textMuted,
      ),
      labelLarge: baseText.labelLarge?.copyWith(
        fontWeight: FontWeight.w600,
        letterSpacing: 0.1,
      ),
    );

    return ThemeData(
      useMaterial3: true,
      brightness: brightness,
      colorScheme: colorScheme,
      scaffoldBackgroundColor: tokens.canvas,
      canvasColor: tokens.canvas,
      textTheme: textTheme,
      extensions: <ThemeExtension<dynamic>>[tokens],
      appBarTheme: AppBarTheme(
        backgroundColor: tokens.canvas,
        foregroundColor: tokens.textPrimary,
        elevation: 0,
        scrolledUnderElevation: 0,
        centerTitle: false,
        systemOverlayStyle: overlayStyle,
        surfaceTintColor: Colors.transparent,
      ),
      cardTheme: CardThemeData(
        color: tokens.surface,
        elevation: 0,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(TukubiRadii.lg),
          side: BorderSide(color: tokens.border, width: 1),
        ),
      ),
      dividerTheme: DividerThemeData(
        color: tokens.border,
        thickness: 1,
        space: 1,
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: tokens.surfaceRaised,
        contentPadding: const EdgeInsets.symmetric(
          horizontal: TukubiSpacing.md,
          vertical: 14,
        ),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(TukubiRadii.md),
          borderSide: BorderSide(color: tokens.border),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(TukubiRadii.md),
          borderSide: BorderSide(color: tokens.border),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(TukubiRadii.md),
          borderSide: BorderSide(color: colorScheme.primary, width: 1.5),
        ),
        errorBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(TukubiRadii.md),
          borderSide: BorderSide(color: colorScheme.error),
        ),
        hintStyle: TextStyle(color: tokens.textMuted),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          minimumSize: const Size(TukubiSpacing.minTouchTarget, 48),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(TukubiRadii.md),
          ),
          textStyle: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          minimumSize: const Size(TukubiSpacing.minTouchTarget, 48),
          side: BorderSide(color: tokens.border),
          foregroundColor: tokens.textPrimary,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(TukubiRadii.md),
          ),
          textStyle: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600),
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          minimumSize: const Size(
            TukubiSpacing.minTouchTarget,
            TukubiSpacing.minTouchTarget,
          ),
        ),
      ),
      navigationBarTheme: NavigationBarThemeData(
        backgroundColor: tokens.surface,
        indicatorColor: colorScheme.secondary.withValues(alpha: 0.16),
        elevation: 0,
        height: 68,
        surfaceTintColor: Colors.transparent,
        labelTextStyle: WidgetStateProperty.resolveWith((states) {
          final selected = states.contains(WidgetState.selected);
          return TextStyle(
            fontSize: 11,
            fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
            color: selected ? colorScheme.secondary : tokens.textMuted,
          );
        }),
        iconTheme: WidgetStateProperty.resolveWith((states) {
          final selected = states.contains(WidgetState.selected);
          return IconThemeData(
            size: 24,
            color: selected ? colorScheme.secondary : tokens.textMuted,
          );
        }),
      ),
      snackBarTheme: SnackBarThemeData(
        behavior: SnackBarBehavior.floating,
        backgroundColor: tokens.surfaceRaised,
        contentTextStyle: TextStyle(color: tokens.textPrimary),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(TukubiRadii.md),
          side: BorderSide(color: tokens.border),
        ),
      ),
    );
  }
}
