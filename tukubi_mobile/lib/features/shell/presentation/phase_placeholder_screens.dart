import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../app/theme/tukubi_tokens.dart';
import '../../../core/network/supabase_providers.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/widgets/blue_star_badge.dart';
import '../../../shared/widgets/state_views.dart';
import '../../../shared/widgets/tukubi_avatar.dart';
import '../../../shared/widgets/tukubi_logo.dart';
import '../../auth/data/auth_repository.dart';

/// Phase 1 authenticated Home shell (no fake posts or mock users).
class HomeShellScreen extends ConsumerWidget {
  const HomeShellScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context)!;
    return Scaffold(
      appBar: AppBar(title: const TukubiLogo(height: 28)),
      body: TukubiEmptyView(
        icon: Icons.home_outlined,
        title: l10n.homeTitle,
        message: l10n.homePhaseNote,
      ),
    );
  }
}

class ExploreShellScreen extends StatelessWidget {
  const ExploreShellScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    return Scaffold(
      appBar: AppBar(title: Text(l10n.exploreTitle)),
      body: TukubiEmptyView(
        icon: Icons.explore_outlined,
        title: l10n.exploreTitle,
        message: l10n.explorePhaseNote,
      ),
    );
  }
}

class CreateShellScreen extends StatelessWidget {
  const CreateShellScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    return Scaffold(
      appBar: AppBar(title: Text(l10n.createTitle)),
      body: TukubiEmptyView(
        icon: Icons.add_circle_outline_rounded,
        title: l10n.createTitle,
        message: l10n.createPhaseNote,
      ),
    );
  }
}

class MessagesShellScreen extends StatelessWidget {
  const MessagesShellScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.tukubi;
    return Scaffold(
      appBar: AppBar(title: Text(l10n.messagesTitle)),
      body: Column(
        children: [
          Expanded(
            child: TukubiEmptyView(
              icon: Icons.chat_bubble_outline_rounded,
              title: l10n.messagesTitle,
              message: l10n.messagesPhaseNote,
            ),
          ),
          Padding(
            padding: const EdgeInsets.all(TukubiSpacing.md),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Icon(Icons.lock_outline_rounded, size: 14, color: tokens.textMuted),
                const SizedBox(width: TukubiSpacing.xxs),
                Flexible(
                  child: Text(
                    l10n.messagesSecurityNotice,
                    style: Theme.of(context).textTheme.bodySmall,
                    textAlign: TextAlign.center,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// Phase 1 Profile shell backed by the REAL signed-in Supabase profile row.
class ProfileShellScreen extends ConsumerWidget {
  const ProfileShellScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.tukubi;
    final user = ref.watch(currentUserProvider);
    final profileAsync = ref.watch(currentProfileProvider);

    return Scaffold(
      appBar: AppBar(
        title: Text(l10n.profileTitle),
        actions: [
          IconButton(
            tooltip: l10n.actionOpenSettings,
            onPressed: () => context.push('/settings'),
            icon: const Icon(Icons.settings_outlined),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () async => ref.invalidate(currentProfileProvider),
        child: ListView(
          padding: const EdgeInsets.all(TukubiSpacing.lg),
          children: [
            profileAsync.when(
              loading: () => const Padding(
                padding: EdgeInsets.all(TukubiSpacing.xl),
                child: TukubiLoadingView(),
              ),
              error: (_, _) => TukubiErrorView(
                message: l10n.stateErrorTitle,
                onRetry: () => ref.invalidate(currentProfileProvider),
              ),
              data: (profile) {
                final displayName =
                    profile?.displayName ??
                    profile?.username ??
                    user?.email ??
                    'TUKUBI';
                final handle = profile?.username;
                return Column(
                  children: [
                    TukubiAvatar(
                      name: displayName,
                      imageUrl: profile?.avatarUrl,
                      radius: 44,
                      showBorder: true,
                    ),
                    const SizedBox(height: TukubiSpacing.md),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Flexible(
                          child: Text(
                            displayName,
                            style: Theme.of(context).textTheme.headlineMedium,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                        if (profile?.isVerified == true) ...[
                          const SizedBox(width: TukubiSpacing.xxs),
                          const BlueStarBadge(size: 20),
                        ],
                      ],
                    ),
                    if (handle != null && handle.isNotEmpty) ...[
                      const SizedBox(height: TukubiSpacing.xxs),
                      Text(
                        '@$handle',
                        style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                          color: TukubiBrandColors.caribbeanTeal,
                        ),
                      ),
                    ],
                    if (user?.email != null) ...[
                      const SizedBox(height: TukubiSpacing.xs),
                      Text(
                        l10n.profileSignedInAs(user!.email!),
                        style: Theme.of(context).textTheme.bodySmall?.copyWith(
                          color: tokens.textMuted,
                        ),
                      ),
                    ],
                    const SizedBox(height: TukubiSpacing.xl),
                    Card(
                      child: Padding(
                        padding: const EdgeInsets.all(TukubiSpacing.md),
                        child: Text(
                          l10n.profileEditComingSoon,
                          style: Theme.of(context).textTheme.bodyMedium
                              ?.copyWith(color: tokens.textMuted),
                          textAlign: TextAlign.center,
                        ),
                      ),
                    ),
                  ],
                );
              },
            ),
          ],
        ),
      ),
    );
  }
}
