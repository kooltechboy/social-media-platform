import 'package:material_ui/material_ui.dart';

import '../../app/theme/tukubi_tokens.dart';
import '../../l10n/app_localizations.dart';
import 'tukubi_button.dart';

/// Reusable loading view for async screens.
class TukubiLoadingView extends StatelessWidget {
  const TukubiLoadingView({super.key, this.label});

  final String? label;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    return Semantics(
      label: label ?? l10n?.stateLoadingLabel ?? 'Loading',
      child: const Center(child: CircularProgressIndicator()),
    );
  }
}

/// Reusable empty state view.
class TukubiEmptyView extends StatelessWidget {
  const TukubiEmptyView({
    super.key,
    required this.icon,
    required this.title,
    this.message,
    this.actionLabel,
    this.onAction,
  });

  final IconData icon;
  final String title;
  final String? message;
  final String? actionLabel;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    final tokens = context.tukubi;
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(TukubiSpacing.xl),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              padding: const EdgeInsets.all(TukubiSpacing.md),
              decoration: BoxDecoration(
                color: tokens.surfaceRaised,
                shape: BoxShape.circle,
              ),
              child: Icon(icon, size: 32, color: TukubiBrandColors.caribbeanTeal),
            ),
            const SizedBox(height: TukubiSpacing.md),
            Text(
              title,
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.titleLarge,
            ),
            if (message != null) ...[
              const SizedBox(height: TukubiSpacing.xs),
              Text(
                message!,
                textAlign: TextAlign.center,
                style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                  color: tokens.textMuted,
                ),
              ),
            ],
            if (actionLabel != null && onAction != null) ...[
              const SizedBox(height: TukubiSpacing.lg),
              TukubiButton(
                label: actionLabel!,
                onPressed: onAction,
                expand: false,
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// Reusable error state view with retry button.
class TukubiErrorView extends StatelessWidget {
  const TukubiErrorView({
    super.key,
    required this.message,
    this.title,
    this.onRetry,
  });

  final String message;
  final String? title;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final tokens = context.tukubi;
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(TukubiSpacing.xl),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(
              Icons.error_outline_rounded,
              size: 40,
              color: TukubiBrandColors.danger,
            ),
            const SizedBox(height: TukubiSpacing.md),
            Text(
              title ?? l10n?.stateErrorTitle ?? 'Something went wrong',
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.titleLarge,
            ),
            const SizedBox(height: TukubiSpacing.xs),
            Text(
              message,
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                color: tokens.textMuted,
              ),
            ),
            if (onRetry != null) ...[
              const SizedBox(height: TukubiSpacing.lg),
              TukubiButton(
                label: l10n?.actionRetry ?? 'Retry',
                icon: Icons.refresh_rounded,
                onPressed: onRetry,
                expand: false,
                variant: TukubiButtonVariant.secondary,
              ),
            ],
          ],
        ),
      ),
    );
  }
}
