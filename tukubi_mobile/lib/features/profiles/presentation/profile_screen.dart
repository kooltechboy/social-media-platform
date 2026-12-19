import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/tukubi_tokens.dart';
import '../../../core/errors/app_exception.dart';
import '../../../core/network/supabase_providers.dart';
import '../../../shared/components/safety_action_sheet.dart';
import '../../../shared/models/social_models.dart';
import '../../../shared/widgets/blue_star_badge.dart';
import '../../../shared/widgets/state_views.dart';
import '../../../shared/widgets/tukubi_avatar.dart';
import '../../../shared/widgets/tukubi_button.dart';
import '../../feed/data/feed_repository.dart';
import '../../feed/presentation/post_card.dart';
import '../../messaging/data/messaging_repository.dart';
import '../data/profile_repository.dart';

class ProfileScreen extends ConsumerStatefulWidget {
  const ProfileScreen({super.key, this.userId});

  /// Null means the currently signed-in user's own profile.
  final String? userId;

  @override
  ConsumerState<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends ConsumerState<ProfileScreen> {
  FullProfile? _profile;
  List<PostModel> _posts = <PostModel>[];
  FriendshipRelation _relation = FriendshipRelation.none;
  String? _friendshipId;
  bool _loading = true;
  bool _actionBusy = false;
  String? _error;

  String? get _effectiveUserId =>
      widget.userId ?? ref.read(currentUserProvider)?.id;

  bool get _isOwnProfile {
    final current = ref.read(currentUserProvider)?.id;
    return current != null && current == _effectiveUserId;
  }

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final uid = _effectiveUserId;
    final profileRepo = ref.read(profileRepositoryProvider);
    final feedRepo = ref.read(feedRepositoryProvider);
    if (uid == null || profileRepo == null || feedRepo == null) return;

    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final results = await Future.wait<dynamic>([
        profileRepo.fetchProfile(uid),
        feedRepo.fetchFeed(authorId: uid, limit: 30),
        if (!_isOwnProfile) profileRepo.getFriendshipStatus(uid),
      ]);
      if (!mounted) return;
      setState(() {
        _profile = results[0] as FullProfile?;
        _posts = results[1] as List<PostModel>;
        if (!_isOwnProfile && results.length > 2) {
          final pair = results[2] as (FriendshipRelation, String?);
          _relation = pair.$1;
          _friendshipId = pair.$2;
        }
      });
    } on AppException catch (e) {
      if (!mounted) return;
      setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _handleFriendAction() async {
    final repo = ref.read(profileRepositoryProvider);
    final targetId = _effectiveUserId;
    if (repo == null || targetId == null || _actionBusy) return;
    setState(() => _actionBusy = true);
    try {
      switch (_relation) {
        case FriendshipRelation.none:
          await repo.sendFriendRequest(targetId);
          break;
        case FriendshipRelation.incomingPending:
          if (_friendshipId != null) {
            await repo.acceptFriendRequest(_friendshipId!);
          }
          break;
        case FriendshipRelation.outgoingPending:
        case FriendshipRelation.accepted:
          if (_friendshipId != null) {
            await repo.removeFriendship(_friendshipId!);
          }
          break;
      }
      await _load();
    } on AppException catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.message)),
      );
    } finally {
      if (mounted) setState(() => _actionBusy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final tokens = context.tukubi;
    final currentUserId = ref.watch(currentUserProvider)?.id;

    return Scaffold(
      appBar: AppBar(
        title: Text(_profile?.username != null ? '@${_profile!.username}' : 'Profile'),
        actions: [
          if (_isOwnProfile) ...[
            IconButton(
              tooltip: 'Friends',
              icon: const Icon(Icons.people_outline_rounded),
              onPressed: () => context.push('/friends'),
            ),
            IconButton(
              tooltip: 'Settings',
              icon: const Icon(Icons.settings_outlined),
              onPressed: () => context.push('/settings'),
            ),
          ] else if (_profile != null)
            IconButton(
              tooltip: 'More options',
              icon: const Icon(Icons.more_horiz_rounded),
              onPressed: () => SafetyActionSheet.show(
                context,
                targetType: 'profile',
                targetId: _profile!.id,
                targetUserId: _profile!.id,
                onBlocked: () => context.pop(),
              ),
            ),
        ],
      ),
      body: _loading
          ? const TukubiLoadingView()
          : _error != null
          ? TukubiErrorView(message: _error!, onRetry: _load)
          : _profile == null
          ? const TukubiEmptyView(
              icon: Icons.person_off_outlined,
              title: 'Profile not found',
            )
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView(
                padding: const EdgeInsets.only(bottom: TukubiSpacing.xl),
                children: [
                  Padding(
                    padding: const EdgeInsets.all(TukubiSpacing.lg),
                    child: Column(
                      children: [
                        TukubiAvatar(
                          name: _profile!.displayName,
                          imageUrl: _profile!.avatarUrl,
                          radius: 46,
                          showBorder: true,
                        ),
                        const SizedBox(height: TukubiSpacing.md),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            Flexible(
                              child: Text(
                                _profile!.displayName,
                                style: Theme.of(context).textTheme.headlineMedium,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                            if (_profile!.isVerified || _profile!.isOfficial) ...[
                              const SizedBox(width: 6),
                              const BlueStarBadge(size: 20),
                            ],
                          ],
                        ),
                        if (_profile!.username != null) ...[
                          const SizedBox(height: 2),
                          Text(
                            '@${_profile!.username}',
                            style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                              color: TukubiBrandColors.caribbeanTeal,
                            ),
                          ),
                        ],
                        if (_profile!.bio != null &&
                            _profile!.bio!.trim().isNotEmpty) ...[
                          const SizedBox(height: TukubiSpacing.sm),
                          Text(
                            _profile!.bio!.trim(),
                            textAlign: TextAlign.center,
                            style: Theme.of(context).textTheme.bodyMedium,
                          ),
                        ],
                        if (_profile!.country != null &&
                            _profile!.country!.trim().isNotEmpty) ...[
                          const SizedBox(height: TukubiSpacing.xs),
                          Row(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              Icon(
                                Icons.location_on_outlined,
                                size: 14,
                                color: tokens.textMuted,
                              ),
                              const SizedBox(width: 4),
                              Text(
                                _profile!.country!.trim(),
                                style: Theme.of(context).textTheme.bodySmall,
                              ),
                            ],
                          ),
                        ],
                        const SizedBox(height: TukubiSpacing.md),
                        if (_isOwnProfile)
                          Row(
                            children: [
                              Expanded(
                                child: TukubiButton(
                                  label: 'Edit profile',
                                  variant: TukubiButtonVariant.secondary,
                                  icon: Icons.edit_outlined,
                                  onPressed: () async {
                                    await context.push('/profile/edit');
                                    _load();
                                  },
                                ),
                              ),
                              const SizedBox(width: TukubiSpacing.xs),
                              Expanded(
                                child: TukubiButton(
                                  label: 'Creator Studio',
                                  variant: TukubiButtonVariant.secondary,
                                  icon: Icons.dashboard_outlined,
                                  onPressed: () =>
                                      context.push('/creator-studio'),
                                ),
                              ),
                            ],
                          )
                        else
                          Row(
                            children: [
                              Expanded(
                                child: TukubiButton(
                                  label: switch (_relation) {
                                    FriendshipRelation.none => 'Add friend',
                                    FriendshipRelation.outgoingPending =>
                                      'Cancel request',
                                    FriendshipRelation.incomingPending =>
                                      'Accept',
                                    FriendshipRelation.accepted => 'Friends',
                                  },
                                  variant:
                                      _relation == FriendshipRelation.none ||
                                          _relation ==
                                              FriendshipRelation.incomingPending
                                      ? TukubiButtonVariant.primary
                                      : TukubiButtonVariant.secondary,
                                  isLoading: _actionBusy,
                                  onPressed: _handleFriendAction,
                                ),
                              ),
                              const SizedBox(width: TukubiSpacing.sm),
                              Expanded(
                                child: TukubiButton(
                                  label: 'Message',
                                  icon: Icons.chat_bubble_outline_rounded,
                                  variant: TukubiButtonVariant.secondary,
                                  onPressed: () async {
                                    final targetId = _effectiveUserId;
                                    final msgRepo = ref.read(
                                      messagingRepositoryProvider,
                                    );
                                    if (targetId == null || msgRepo == null) {
                                      return;
                                    }
                                    try {
                                      final convId = await msgRepo
                                          .getOrCreateDirectConversation(
                                            targetId,
                                          );
                                      if (!context.mounted) return;
                                      context.push('/messages/$convId');
                                    } on AppException catch (e) {
                                      if (!context.mounted) return;
                                      ScaffoldMessenger.of(context)
                                          .showSnackBar(
                                            SnackBar(content: Text(e.message)),
                                          );
                                    }
                                  },
                                ),
                              ),
                            ],
                          ),
                      ],
                    ),
                  ),
                  const Divider(height: 1),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(
                      TukubiSpacing.md,
                      TukubiSpacing.md,
                      TukubiSpacing.md,
                      TukubiSpacing.xs,
                    ),
                    child: Text(
                      'Posts (${_posts.length})',
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                  ),
                  if (_posts.isEmpty)
                    const Padding(
                      padding: EdgeInsets.all(TukubiSpacing.xl),
                      child: TukubiEmptyView(
                        icon: Icons.dynamic_feed_outlined,
                        title: 'No posts yet',
                      ),
                    )
                  else
                    ...List.generate(_posts.length, (index) {
                      final post = _posts[index];
                      return PostCard(
                        post: post,
                        currentUserId: currentUserId,
                        onToggleLike: () async {
                          final repo = ref.read(feedRepositoryProvider);
                          if (repo == null) return;
                          final orig = _posts[index];
                          setState(() {
                            _posts[index] = orig.copyWith(
                              isLikedByMe: !orig.isLikedByMe,
                              likesCount: !orig.isLikedByMe
                                  ? orig.likesCount + 1
                                  : (orig.likesCount > 0 ? orig.likesCount - 1 : 0),
                            );
                          });
                          try {
                            await repo.toggleLike(
                              postId: orig.id,
                              currentlyLiked: orig.isLikedByMe,
                            );
                          } catch (_) {
                            if (mounted) setState(() => _posts[index] = orig);
                          }
                        },
                        onToggleSave: () async {
                          final repo = ref.read(feedRepositoryProvider);
                          if (repo == null) return;
                          final orig = _posts[index];
                          setState(() {
                            _posts[index] = orig.copyWith(
                              isSavedByMe: !orig.isSavedByMe,
                            );
                          });
                          try {
                            await repo.toggleSave(
                              postId: orig.id,
                              currentlySaved: orig.isSavedByMe,
                            );
                          } catch (_) {
                            if (mounted) setState(() => _posts[index] = orig);
                          }
                        },
                        onOpenComments: () => context.push('/post/${post.id}'),
                        onOpenAuthor: () {},
                      );
                    }),
                ],
              ),
            ),
    );
  }
}
