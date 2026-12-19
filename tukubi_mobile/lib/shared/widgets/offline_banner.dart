import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/tukubi_tokens.dart';
import '../../core/network/connectivity_provider.dart';
import '../../l10n/app_localizations.dart';

/// Displays a slim accessible banner whenever device connectivity drops.
class OfflineBanner extends ConsumerWidget {
  const OfflineBanner({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final isOffline = ref.watch(isOfflineProvider).asData?.value ?? false;
    if (!isOffline) return const SizedBox.shrink();

    final l10n = AppLocalizations.of(context);
    return Material(
      color: TukubiBrandColors.warning.withValues(alpha: 0.16),
      child: SafeArea(
        bottom: false,
        child: Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: TukubiSpacing.md,
            vertical: TukubiSpacing.xs,
          ),
          child: Row(
            children: [
              const Icon(
                Icons.wifi_off_rounded,
                size: 16,
                color: TukubiBrandColors.warning,
              ),
              const SizedBox(width: TukubiSpacing.xs),
              Expanded(
                child: Text(
                  l10n?.offlineBanner ??
                      'You are offline. Changes will sync when reconnected.',
                  style: Theme.of(context).textTheme.bodySmall?.copyWith(
                    color: TukubiBrandColors.warning,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
