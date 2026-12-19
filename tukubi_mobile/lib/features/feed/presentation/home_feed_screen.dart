import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/tukubi_tokens.dart';
import '../../../core/errors/app_exception.dart';
import '../../../core/network/supabase_providers.dart';
import '../../../shared/models/social_models.dart';
import '../../../shared/widgets/state_views.dart';
import '../../../shared/widgets/tukubi_logo.dart';
import '../data/feed_repository.dart';
import 'post_card.dart';

/// Real Supabase-backed Home feed supporting All / Following / Saved modes,
/// pull-to-refresh, cursor pagination, and optimistic like/save with rollback.
class HomeFeedScreen extends ConsumerStatefulWidget {
  const HomeFeedScreen({super.key});

  @override
  ConsumerState<HomeFeedScreen> createState() => _HomeFeedScreenState();
}

class _HomeFeedScreenState extends ConsumerState<HomeFeedScreen> {
  final _scrollController = ScrollController();
  FeedMode _mode = FeedMode.all;
  List<PostModel> _posts = <PostModel>[];
  bool _loading = true;
  bool _loadingMore = false;
  bool _hasMore = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _scrollController.addListener(_onScroll);
    _loadInitial();
  }

  @override
  void dispose() {
    _scrollController.dispose();
    super.dispose();
  }

  void _onScroll() {
    if (_scrollController.position.pixels >=
            _scrollController.position.maxScrollExtent - 300 &&
        !_loadingMore &&
        !_loading &&
        _hasMore &&
        _mode != FeedMode.saved) {
      _loadMore();
    }
  }

  Future<void> _loadInitial() async {
    final repo = ref.read(feedRepositoryProvider);
    if (repo == null) return;
    setState(() {
      _loading = true;
      _error = null;
      _hasMore = true;
    });
    try {
      final items = await repo.fetchFeed(mode: _mode);
      if (!mounted) return;
      setState(() {
        _posts = items;
        _hasMore = items.length >= FeedRepository.defaultPageSize;
      });
    } on AppException catch (e) {
      if (!mounted) return;
      setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _loadMore() async {
    final repo = ref.read(feedRepositoryProvider);
    if (repo == null || _posts.isEmpty) return;
    setState(() => _loadingMore = true);
    try {
      final cursor = _posts.last.createdAt;
      final items = await repo.fetchFeed(mode: _mode, beforeCreatedAt: cursor);
      if (!mounted) return;
      final existingIds = _posts.map((p) => p.id).toSet();
      final fresh = items.where((p) => !existingIds.contains(p.id)).toList();
      setState(() {
        _posts = [..._posts, ...fresh];
        _hasMore = items.length >= FeedRepository.defaultPageSize;
      });
    } catch (_) {
      // Quietly leave existing list intact on transient pagination error.
    } finally {
      if (mounted) setState(() => _loadingMore = false);
    }
  }

  Future<void> _toggleLike(int index) async {
    final repo = ref.read(feedRepositoryProvider);
    if (repo == null) return;
    final original = _posts[index];
    final nextLiked = !original.isLikedByMe;
    final nextCount = nextLiked
        ? original.likesCount + 1
        : (original.likesCount > 0 ? original.likesCount - 1 : 0);

    setState(() {
      _posts[index] = original.copyWith(
        isLikedByMe: nextLiked,
        likesCount: nextCount,
      );
    });
    try {
      await repo.toggleLike(
        postId: original.id,
        currentlyLiked: original.isLikedByMe,
      );
    } on AppException catch (e) {
      if (!mounted) return;
      setState(() => _posts[index] = original); // Rollback!
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.message)),
      );
    }
  }

  Future<void> _toggleSave(int index) async {
    final repo = ref.read(feedRepositoryProvider);
    if (repo == null) return;
    final original = _posts[index];
    final nextSaved = !original.isSavedByMe;
    setState(() => _posts[index] = original.copyWith(isSavedByMe: nextSaved));
    try {
      await repo.toggleSave(
        postId: original.id,
        currentlySaved: original.isSavedByMe,
      );
      if (_mode == FeedMode.saved && !nextSaved && mounted) {
        setState(() => _posts.removeAt(index));
      }
    } on AppException catch (e) {
      if (!mounted) return;
      setState(() => _posts[index] = original); // Rollback!
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.message)),
      );
    }
  }

  Future<void> _deletePost(int index) async {
    final repo = ref.read(feedRepositoryProvider);
    if (repo == null) return;
    final target = _posts[index];
    try {
      await repo.deletePost(target.id);
      if (!mounted) return;
      setState(() => _posts.removeAt(index));
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Post deleted.')),
      );
    } on AppException catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.message)),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final currentUserId = ref.watch(currentUserProvider)?.id;

    return Scaffold(
      appBar: AppBar(
        title: const TukubiLogo(height: 28),
        actions: [
          IconButton(
            tooltip: 'Notifications',
            icon: const Icon(Icons.notifications_outlined),
            onPressed: () => context.push('/notifications'),
          ),
          IconButton(
            tooltip: 'Friends',
            icon: const Icon(Icons.people_outline_rounded),
            onPressed: () => context.push('/friends'),
          ),
          IconButton(
            tooltip: 'Search',
            icon: const Icon(Icons.search_rounded),
            onPressed: () => context.go('/explore'),
          ),
        ],
      ),
      body: Column(
        children: [
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(
              horizontal: TukubiSpacing.sm,
              vertical: TukubiSpacing.xs,
            ),
            child: Row(
              children: [
                _modeChip(FeedMode.all, 'For You'),
                const SizedBox(width: TukubiSpacing.xs),
                _modeChip(FeedMode.following, 'Following'),
                const SizedBox(width: TukubiSpacing.xs),
                _modeChip(FeedMode.saved, 'Saved'),
              ],
            ),
          ),
          Expanded(
            child: _loading
                ? const TukubiLoadingView()
                : _error != null
                ? TukubiErrorView(message: _error!, onRetry: _loadInitial)
                : _posts.isEmpty
                ? TukubiEmptyView(
                    icon: Icons.dynamic_feed_outlined,
                    title: _mode == FeedMode.saved
                        ? 'No saved posts yet'
                        : 'No posts to show yet',
                    message: _mode == FeedMode.saved
                        ? 'Bookmark posts you love to find them here anytime.'
                        : 'Be the first to share an update with the Caribbean.',
                    actionLabel: 'Create a post',
                    onAction: () => context.go('/create'),
                  )
                : RefreshIndicator(
                    onRefresh: _loadInitial,
                    child: ListView.builder(
                      controller: _scrollController,
                      physics: const AlwaysScrollableScrollPhysics(),
                      padding: const EdgeInsets.only(bottom: TukubiSpacing.xl),
                      itemCount: _posts.length + (_loadingMore ? 1 : 0),
                      itemBuilder: (context, index) {
                        if (index >= _posts.length) {
                          return const Padding(
                            padding: EdgeInsets.all(TukubiSpacing.md),
                            child: Center(child: CircularProgressIndicator()),
                          );
                        }
                        final post = _posts[index];
                        return PostCard(
                          post: post,
                          currentUserId: currentUserId,
                          onToggleLike: () => _toggleLike(index),
                          onToggleSave: () => _toggleSave(index),
                          onOpenComments: () =>
                              context.push('/post/${post.id}'),
                          onOpenAuthor: () =>
                              context.push('/user/${post.authorId}'),
                          onDelete: () => _deletePost(index),
                          onBlocked: () => setState(() {
                            _posts.removeWhere(
                              (p) => p.authorId == post.authorId,
                            );
                          }),
                        );
                      },
                    ),
                  ),
          ),
        ],
      ),
    );
  }

  Widget _modeChip(FeedMode mode, String label) {
    final selected = _mode == mode;
    return ChoiceChip(
      label: Text(label),
      selected: selected,
      onSelected: (_) {
        if (_mode == mode) return;
        setState(() => _mode = mode);
        _loadInitial();
      },
    );
  }
}
