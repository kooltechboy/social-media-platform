import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/tukubi_tokens.dart';
import '../../../core/errors/app_exception.dart';
import '../../../shared/models/social_models.dart';
import '../../../shared/widgets/blue_star_badge.dart';
import '../../../shared/widgets/state_views.dart';
import '../../../shared/widgets/tukubi_avatar.dart';
import '../data/profile_repository.dart';

class FriendsScreen extends ConsumerStatefulWidget {
  const FriendsScreen({super.key});

  @override
  ConsumerState<FriendsScreen> createState() => _FriendsScreenState();
}

class _FriendsScreenState extends ConsumerState<FriendsScreen> {
  List<FriendshipRecord> _records = <FriendshipRecord>[];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final repo = ref.read(profileRepositoryProvider);
    if (repo == null) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final list = await repo.fetchFriendships();
      if (mounted) setState(() => _records = list);
    } on AppException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final incoming = _records
        .where((r) => r.status == 'pending' && r.isIncoming)
        .toList();
    final friends = _records.where((r) => r.status == 'accepted').toList();

    return Scaffold(
      appBar: AppBar(title: const Text('Friends')),
      body: _loading
          ? const TukubiLoadingView()
          : _error != null
          ? TukubiErrorView(message: _error!, onRetry: _load)
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView(
                padding: const EdgeInsets.only(bottom: TukubiSpacing.xl),
                children: [
                  if (incoming.isNotEmpty) ...[
                    Padding(
                      padding: const EdgeInsets.all(TukubiSpacing.md),
                      child: Text(
                        'Friend Requests (${incoming.length})',
                        style: Theme.of(context).textTheme.titleMedium,
                      ),
                    ),
                    ...incoming.map(
                      (r) => ListTile(
                        leading: TukubiAvatar(
                          name: r.otherUser.displayName,
                          imageUrl: r.otherUser.avatarUrl,
                        ),
                        title: Text(r.otherUser.displayName),
                        trailing: Wrap(
                          spacing: 6,
                          children: [
                            FilledButton(
                              onPressed: () async {
                                await ref
                                    .read(profileRepositoryProvider)
                                    ?.acceptFriendRequest(r.id);
                                _load();
                              },
                              child: const Text('Accept'),
                            ),
                            OutlinedButton(
                              onPressed: () async {
                                await ref
                                    .read(profileRepositoryProvider)
                                    ?.removeFriendship(r.id);
                                _load();
                              },
                              child: const Text('Decline'),
                            ),
                          ],
                        ),
                        onTap: () => context.push('/user/${r.otherUser.id}'),
                      ),
                    ),
                    const Divider(),
                  ],
                  Padding(
                    padding: const EdgeInsets.all(TukubiSpacing.md),
                    child: Text(
                      'Friends (${friends.length})',
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                  ),
                  if (friends.isEmpty)
                    const TukubiEmptyView(
                      icon: Icons.people_outline_rounded,
                      title: 'No friends yet',
                      message: 'Find people across the Caribbean in Explore.',
                    )
                  else
                    ...friends.map(
                      (r) => ListTile(
                        leading: TukubiAvatar(
                          name: r.otherUser.displayName,
                          imageUrl: r.otherUser.avatarUrl,
                        ),
                        title: Row(
                          children: [
                            Flexible(
                              child: Text(
                                r.otherUser.displayName,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                            if (r.otherUser.isVerified) ...[
                              const SizedBox(width: 4),
                              const BlueStarBadge(size: 14),
                            ],
                          ],
                        ),
                        subtitle: r.otherUser.username != null
                            ? Text('@${r.otherUser.username}')
                            : null,
                        onTap: () => context.push('/user/${r.otherUser.id}'),
                      ),
                    ),
                ],
              ),
            ),
    );
  }
}
