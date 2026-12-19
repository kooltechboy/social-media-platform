import 'package:material_ui/material_ui.dart';

/// Official TUKUBI brand palette mirroring `packages/design-system/src/index.ts`
/// (`OFFICIAL_BRAND_PALETTE`) and `docs/BRAND-IDENTITY-GUIDE.md`.
abstract final class TukubiBrandColors {
  static const Color caribbeanTeal = Color(0xFF00C2A8);
  static const Color oceanBlue = Color(0xFF0EA5E9);
  static const Color violet = Color(0xFF8B5CF6);
  static const Color sunsetOrange = Color(0xFFF59E0B);
  static const Color deepNavy = Color(0xFF0B1B3B);
  static const Color sand = Color(0xFFF8FAFC);

  // Semantic feedback
  static const Color success = Color(0xFF10B981);
  static const Color warning = Color(0xFFF4AE45);
  static const Color danger = Color(0xFFF43F5E);
  static const Color info = oceanBlue;
}

/// Midnight Reef (dark default) tokens mirroring `@caribbean/design-system`.
abstract final class MidnightReefTokens {
  static const Color canvas = Color(0xFF070D1A);
  static const Color surface = Color(0xFF0D1628);
  static const Color surfaceRaised = Color(0xFF15213A);
  static const Color surfaceTrust = Color(0xFF0B1B3B);
  static const Color border = Color(0xFF1E2D4A);
  static const Color primary = TukubiBrandColors.oceanBlue;
  static const Color onPrimary = Color(0xFF04101F);
  static const Color secondary = TukubiBrandColors.caribbeanTeal;
  static const Color accent = Color(0xFFF4AE45);
  static const Color textPrimary = Color(0xFFE8EDF5);
  static const Color textMuted = Color(0xFFA7B3C5);
  static const Color textDim = Color(0xFF94A3B8);
}

/// Island Daylight (light theme) tokens mirroring `@caribbean/design-system`.
abstract final class IslandDaylightTokens {
  static const Color canvas = Color(0xFFFFFDF9);
  static const Color surface = Color(0xFFFFFFFF);
  static const Color surfaceRaised = Color(0xFFF4EFE6);
  static const Color border = Color(0xFFE5DFD5);
  static const Color primary = Color(0xFF0E7490);
  static const Color onPrimary = Color(0xFFFFFFFF);
  static const Color secondary = Color(0xFF0F766E);
  static const Color accent = Color(0xFFB45309);
  static const Color textPrimary = Color(0xFF18181B);
  static const Color textMuted = Color(0xFF52525B);
}

/// 4pt base spacing scale matching `DESIGN-SYSTEM.md`.
abstract final class TukubiSpacing {
  static const double xxs = 4;
  static const double xs = 8;
  static const double sm = 12;
  static const double md = 16;
  static const double lg = 24;
  static const double xl = 32;
  static const double xxl = 48;

  /// Minimum interactive touch target (exceeds WCAG 2.2 AA 44pt guideline).
  static const double minTouchTarget = 48;
}

abstract final class TukubiRadii {
  static const double sm = 8;
  static const double md = 12;
  static const double lg = 16;
  static const double xl = 24;
  static const double pill = 999;
}

/// Theme extension for TUKUBI surface tokens not covered by Material ColorScheme.
@immutable
class TukubiSurfaceTheme extends ThemeExtension<TukubiSurfaceTheme> {
  const TukubiSurfaceTheme({
    required this.canvas,
    required this.surface,
    required this.surfaceRaised,
    required this.border,
    required this.textPrimary,
    required this.textMuted,
    required this.accent,
    required this.brandTeal,
    required this.brandBlue,
    required this.brandViolet,
  });

  final Color canvas;
  final Color surface;
  final Color surfaceRaised;
  final Color border;
  final Color textPrimary;
  final Color textMuted;
  final Color accent;
  final Color brandTeal;
  final Color brandBlue;
  final Color brandViolet;

  static const TukubiSurfaceTheme dark = TukubiSurfaceTheme(
    canvas: MidnightReefTokens.canvas,
    surface: MidnightReefTokens.surface,
    surfaceRaised: MidnightReefTokens.surfaceRaised,
    border: MidnightReefTokens.border,
    textPrimary: MidnightReefTokens.textPrimary,
    textMuted: MidnightReefTokens.textMuted,
    accent: MidnightReefTokens.accent,
    brandTeal: TukubiBrandColors.caribbeanTeal,
    brandBlue: TukubiBrandColors.oceanBlue,
    brandViolet: TukubiBrandColors.violet,
  );

  static const TukubiSurfaceTheme light = TukubiSurfaceTheme(
    canvas: IslandDaylightTokens.canvas,
    surface: IslandDaylightTokens.surface,
    surfaceRaised: IslandDaylightTokens.surfaceRaised,
    border: IslandDaylightTokens.border,
    textPrimary: IslandDaylightTokens.textPrimary,
    textMuted: IslandDaylightTokens.textMuted,
    accent: IslandDaylightTokens.accent,
    brandTeal: TukubiBrandColors.caribbeanTeal,
    brandBlue: TukubiBrandColors.oceanBlue,
    brandViolet: TukubiBrandColors.violet,
  );

  @override
  TukubiSurfaceTheme copyWith({
    Color? canvas,
    Color? surface,
    Color? surfaceRaised,
    Color? border,
    Color? textPrimary,
    Color? textMuted,
    Color? accent,
    Color? brandTeal,
    Color? brandBlue,
    Color? brandViolet,
  }) {
    return TukubiSurfaceTheme(
      canvas: canvas ?? this.canvas,
      surface: surface ?? this.surface,
      surfaceRaised: surfaceRaised ?? this.surfaceRaised,
      border: border ?? this.border,
      textPrimary: textPrimary ?? this.textPrimary,
      textMuted: textMuted ?? this.textMuted,
      accent: accent ?? this.accent,
      brandTeal: brandTeal ?? this.brandTeal,
      brandBlue: brandBlue ?? this.brandBlue,
      brandViolet: brandViolet ?? this.brandViolet,
    );
  }

  @override
  TukubiSurfaceTheme lerp(ThemeExtension<TukubiSurfaceTheme>? other, double t) {
    if (other is! TukubiSurfaceTheme) return this;
    return TukubiSurfaceTheme(
      canvas: Color.lerp(canvas, other.canvas, t)!,
      surface: Color.lerp(surface, other.surface, t)!,
      surfaceRaised: Color.lerp(surfaceRaised, other.surfaceRaised, t)!,
      border: Color.lerp(border, other.border, t)!,
      textPrimary: Color.lerp(textPrimary, other.textPrimary, t)!,
      textMuted: Color.lerp(textMuted, other.textMuted, t)!,
      accent: Color.lerp(accent, other.accent, t)!,
      brandTeal: Color.lerp(brandTeal, other.brandTeal, t)!,
      brandBlue: Color.lerp(brandBlue, other.brandBlue, t)!,
      brandViolet: Color.lerp(brandViolet, other.brandViolet, t)!,
    );
  }
}

extension TukubiThemeContext on BuildContext {
  TukubiSurfaceTheme get tukubi =>
      Theme.of(this).extension<TukubiSurfaceTheme>() ??
      TukubiSurfaceTheme.dark;
}
