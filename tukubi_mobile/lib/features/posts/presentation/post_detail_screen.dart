import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/tukubi_tokens.dart';
import '../../../core/errors/app_exception.dart';
import '../../../core/network/supabase_providers.dart';
import '../../../core/utils/relative_time.dart';
import '../../../shared/models/social_models.dart';
import '../../../shared/widgets/blue_star_badge.dart';
import '../../../shared/widgets/state_views.dart';
import '../../../shared/widgets/tukubi_avatar.dart';
import '../../feed/data/feed_repository.dart';
import '../../feed/presentation/post_card.dart';

class PostDetailScreen extends ConsumerStatefulWidget {
  const PostDetailScreen({super.key, required this.postId});

  final String postId;

  @override
  ConsumerState<PostDetailScreen> createState() => _PostDetailScreenState();
}

class _PostDetailScreenState extends ConsumerState<PostDetailScreen> {
  final _commentController = TextEditingController();
  PostModel? _post;
  List<CommentModel> _comments = <CommentModel>[];
  bool _loading = true;
  bool _sending = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _commentController.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final repo = ref.read(feedRepositoryProvider);
    if (repo == null) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final results = await Future.wait<dynamic>([
        repo.fetchPostById(widget.postId),
        repo.fetchComments(widget.postId),
      ]);
      if (!mounted) return;
      setState(() {
        _post = results[0] as PostModel?;
        _comments = results[1] as List<CommentModel>;
      });
    } on AppException catch (e) {
      if (!mounted) return;
      setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _sendComment() async {
    final text = _commentController.text.trim();
    if (text.isEmpty || _sending) return;
    final repo = ref.read(feedRepositoryProvider);
    if (repo == null) return;
    setState(() => _sending = true);
    try {
      final created = await repo.addComment(
        postId: widget.postId,
        content: text,
      );
      if (!mounted) return;
      _commentController.clear();
      setState(() {
        _comments = [..._comments, created];
        if (_post != null) {
          _post = _post!.copyWith(commentsCount: _post!.commentsCount + 1);
        }
      });
    } on AppException catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.message)),
      );
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  Future<void> _toggleLike() async {
    final post = _post;
    final repo = ref.read(feedRepositoryProvider);
    if (post == null || repo == null) return;
    final next = !post.isLikedByMe;
    setState(() {
      _post = post.copyWith(
        isLikedByMe: next,
        likesCount: next
            ? post.likesCount + 1
            : (post.likesCount > 0 ? post.likesCount - 1 : 0),
      );
    });
    try {
      await repo.toggleLike(postId: post.id, currentlyLiked: post.isLikedByMe);
    } on AppException catch (e) {
      if (!mounted) return;
      setState(() => _post = post);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.message)),
      );
    }
  }

  Future<void> _toggleSave() async {
    final post = _post;
    final repo = ref.read(feedRepositoryProvider);
    if (post == null || repo == null) return;
    final next = !post.isSavedByMe;
    setState(() => _post = post.copyWith(isSavedByMe: next));
    try {
      await repo.toggleSave(postId: post.id, currentlySaved: post.isSavedByMe);
    } on AppException catch (e) {
      if (!mounted) return;
      setState(() => _post = post);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.message)),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final currentUserId = ref.watch(currentUserProvider)?.id;
    final tokens = context.tukubi;

    return Scaffold(
      appBar: AppBar(title: const Text('Post')),
      body: _loading
          ? const TukubiLoadingView()
          : _error != null
          ? TukubiErrorView(message: _error!, onRetry: _load)
          : _post == null
          ? const TukubiEmptyView(
              icon: Icons.article_outlined,
              title: 'Post unavailable',
              message: 'This post may have been removed or is private.',
            )
          : Column(
              children: [
                Expanded(
                  child: RefreshIndicator(
                    onRefresh: _load,
                    child: ListView(
                      padding: const EdgeInsets.only(bottom: TukubiSpacing.lg),
                      children: [
                        PostCard(
                          post: _post!,
                          currentUserId: currentUserId,
                          onToggleLike: _toggleLike,
                          onToggleSave: _toggleSave,
                          onOpenComments: () {},
                          onOpenAuthor: () =>
                              context.push('/user/${_post!.authorId}'),
                        ),
                        Padding(
                          padding: const EdgeInsets.symmetric(
                            horizontal: TukubiSpacing.md,
                            vertical: TukubiSpacing.xs,
                          ),
                          child: Text(
                            'Comments (${_comments.length})',
                            style: Theme.of(context).textTheme.titleMedium,
                          ),
                        ),
                        if (_comments.isEmpty)
                          Padding(
                            padding: const EdgeInsets.all(TukubiSpacing.lg),
                            child: Text(
                              'No comments yet. Start the conversation!',
                              style: Theme.of(context).textTheme.bodyMedium
                                  ?.copyWith(color: tokens.textMuted),
                              textAlign: TextAlign.center,
                            ),
                          )
                        else
                          ..._comments.map(
                            (c) => ListTile(
                              leading: GestureDetector(
                                onTap: () => context.push('/user/${c.authorId}'),
                                child: TukubiAvatar(
                                  name: c.author.displayName,
                                  imageUrl: c.author.avatarUrl,
                                  radius: 16,
                                ),
                              ),
                              title: Row(
                                children: [
                                  Flexible(
                                    child: Text(
                                      c.author.displayName,
                                      style: Theme.of(context)
                                          .textTheme
                                          .bodyMedium
                                          ?.copyWith(
                                            fontWeight: FontWeight.w600,
                                          ),
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                  ),
                                  if (c.author.isVerified) ...[
                                    const SizedBox(width: 4),
                                    const BlueStarBadge(size: 13),
                                  ],
                                  const SizedBox(width: 6),
                                  Text(
                                    formatRelativeTime(c.createdAt),
                                    style: Theme.of(context).textTheme.bodySmall,
                                  ),
                                ],
                              ),
                              subtitle: Padding(
                                padding: const EdgeInsets.only(top: 2),
                                child: Text(
                                  c.content,
                                  style: Theme.of(context).textTheme.bodyMedium,
                                ),
                              ),
                            ),
                          ),
                      ],
                    ),
                  ),
                ),
                SafeArea(
                  top: false,
                  child: Container(
                    padding: const EdgeInsets.fromLTRB(
                      TukubiSpacing.sm,
                      TukubiSpacing.xs,
                      TukubiSpacing.xs,
                      TukubiSpacing.xs,
                    ),
                    decoration: BoxDecoration(
                      color: tokens.surface,
                      border: Border(top: BorderSide(color: tokens.border)),
                    ),
                    child: Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: _commentController,
                            textInputAction: TextInputAction.send,
                            onSubmitted: (_) => _sendComment(),
                            decoration: const InputDecoration(
                              hintText: 'Write a comment...',
                              isDense: true,
                            ),
                          ),
                        ),
                        const SizedBox(width: TukubiSpacing.xs),
                        IconButton(
                          tooltip: 'Send comment',
                          onPressed: _sending ? null : _sendComment,
                          icon: _sending
                              ? const SizedBox(
                                  width: 20,
                                  height: 20,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                  ),
                                )
                              : const Icon(
                                  Icons.send_rounded,
                                  color: TukubiBrandColors.caribbeanTeal,
                                ),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
    );
  }
}
