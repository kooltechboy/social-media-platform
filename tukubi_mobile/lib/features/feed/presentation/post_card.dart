import 'package:cached_network_image/cached_network_image.dart';
import 'package:material_ui/material_ui.dart';
import 'package:share_plus/share_plus.dart';

import '../../../app/config/app_config.dart';
import '../../../app/theme/tukubi_tokens.dart';
import '../../../core/utils/relative_time.dart';
import '../../../shared/components/safety_action_sheet.dart';
import '../../../shared/models/social_models.dart';
import '../../../shared/widgets/blue_star_badge.dart';
import '../../../shared/widgets/tukubi_avatar.dart';

/// Production feed card mirroring TUKUBI Caribbean Futurism design tokens.
class PostCard extends StatelessWidget {
  const PostCard({
    super.key,
    required this.post,
    required this.currentUserId,
    required this.onToggleLike,
    required this.onToggleSave,
    required this.onOpenComments,
    required this.onOpenAuthor,
    this.onDelete,
    this.onBlocked,
  });

  final PostModel post;
  final String? currentUserId;
  final VoidCallback onToggleLike;
  final VoidCallback onToggleSave;
  final VoidCallback onOpenComments;
  final VoidCallback onOpenAuthor;
  final VoidCallback? onDelete;
  final VoidCallback? onBlocked;

  void _share() {
    final url = '${AppConfig.apiBaseUrl}/post/${post.id}';
    final snippet = post.content.trim().isNotEmpty
        ? '${post.content.trim()}\n\n$url'
        : url;
    SharePlus.instance.share(ShareParams(text: snippet));
  }

  @override
  Widget build(BuildContext context) {
    final tokens = context.tukubi;
    final isOwner = currentUserId != null && currentUserId == post.authorId;

    return Card(
      margin: const EdgeInsets.symmetric(
        horizontal: TukubiSpacing.sm,
        vertical: TukubiSpacing.xxs + 2,
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(TukubiRadii.lg),
        onTap: onOpenComments,
        child: Padding(
          padding: const EdgeInsets.all(TukubiSpacing.md),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Header
              Row(
                children: [
                  GestureDetector(
                    onTap: onOpenAuthor,
                    child: TukubiAvatar(
                      name: post.author.displayName,
                      imageUrl: post.author.avatarUrl,
                      radius: 20,
                    ),
                  ),
                  const SizedBox(width: TukubiSpacing.sm),
                  Expanded(
                    child: GestureDetector(
                      onTap: onOpenAuthor,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Flexible(
                                child: Text(
                                  post.author.displayName,
                                  style: Theme.of(context).textTheme.titleMedium,
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ),
                              if (post.author.isVerified || post.isOfficial) ...[
                                const SizedBox(width: 4),
                                const BlueStarBadge(size: 15),
                              ],
                            ],
                          ),
                          Row(
                            children: [
                              if (post.author.username != null)
                                Flexible(
                                  child: Text(
                                    '@${post.author.username} · ',
                                    style: Theme.of(context).textTheme.bodySmall,
                                    overflow: TextOverflow.ellipsis,
                                  ),
                                ),
                              Text(
                                formatRelativeTime(post.createdAt),
                                style: Theme.of(context).textTheme.bodySmall,
                              ),
                              const SizedBox(width: 6),
                              Icon(
                                post.visibility == 'public'
                                    ? Icons.public_rounded
                                    : post.visibility == 'followers'
                                    ? Icons.group_outlined
                                    : Icons.lock_outline_rounded,
                                size: 12,
                                color: tokens.textMuted,
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
                  IconButton(
                    tooltip: 'More options',
                    icon: const Icon(Icons.more_horiz_rounded),
                    onPressed: () => SafetyActionSheet.show(
                      context,
                      targetType: 'post',
                      targetId: post.id,
                      targetUserId: post.authorId,
                      isOwner: isOwner,
                      onDelete: onDelete,
                      onBlocked: onBlocked,
                    ),
                  ),
                ],
              ),
              // Body
              if (post.content.trim().isNotEmpty) ...[
                const SizedBox(height: TukubiSpacing.sm),
                Text(
                  post.content.trim(),
                  style: Theme.of(context).textTheme.bodyLarge,
                ),
              ],
              // Media gallery
              if (post.media.isNotEmpty) ...[
                const SizedBox(height: TukubiSpacing.sm),
                _MediaPreview(items: post.media),
              ],
              // Cultural tags
              if (post.culturalTags.isNotEmpty) ...[
                const SizedBox(height: TukubiSpacing.xs),
                Wrap(
                  spacing: 6,
                  runSpacing: 4,
                  children: post.culturalTags.take(4).map((tag) {
                    return Text(
                      tag.startsWith('#') ? tag : '#$tag',
                      style: Theme.of(context).textTheme.bodySmall?.copyWith(
                        color: TukubiBrandColors.caribbeanTeal,
                        fontWeight: FontWeight.w600,
                      ),
                    );
                  }).toList(),
                ),
              ],
              const SizedBox(height: TukubiSpacing.sm),
              const Divider(height: 1),
              const SizedBox(height: TukubiSpacing.xxs),
              // Action bar
              Row(
                children: [
                  _ActionButton(
                    icon: post.isLikedByMe
                        ? Icons.favorite_rounded
                        : Icons.favorite_border_rounded,
                    color: post.isLikedByMe
                        ? TukubiBrandColors.danger
                        : tokens.textMuted,
                    label: post.likesCount > 0 ? '${post.likesCount}' : '',
                    semanticLabel: 'Like post',
                    onTap: onToggleLike,
                  ),
                  const SizedBox(width: TukubiSpacing.md),
                  _ActionButton(
                    icon: Icons.chat_bubble_outline_rounded,
                    color: tokens.textMuted,
                    label: post.commentsCount > 0
                        ? '${post.commentsCount}'
                        : '',
                    semanticLabel: 'Comments',
                    onTap: onOpenComments,
                  ),
                  const SizedBox(width: TukubiSpacing.md),
                  _ActionButton(
                    icon: Icons.share_outlined,
                    color: tokens.textMuted,
                    label: post.sharesCount > 0 ? '${post.sharesCount}' : '',
                    semanticLabel: 'Share post',
                    onTap: _share,
                  ),
                  const Spacer(),
                  IconButton(
                    tooltip: post.isSavedByMe ? 'Remove bookmark' : 'Save post',
                    onPressed: onToggleSave,
                    icon: Icon(
                      post.isSavedByMe
                          ? Icons.bookmark_rounded
                          : Icons.bookmark_border_rounded,
                      color: post.isSavedByMe
                          ? TukubiBrandColors.caribbeanTeal
                          : tokens.textMuted,
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _MediaPreview extends StatelessWidget {
  const _MediaPreview({required this.items});

  final List<PostMediaItem> items;

  @override
  Widget build(BuildContext context) {
    final first = items.first;
    final imageUrl = first.isVideo ? (first.thumbnailUrl ?? '') : first.url;
    if (imageUrl.isEmpty) return const SizedBox.shrink();

    final aspect = (first.aspectRatio != null && first.aspectRatio! > 0.4)
        ? first.aspectRatio!.clamp(0.75, 1.91)
        : 16 / 10;

    return ClipRRect(
      borderRadius: BorderRadius.circular(TukubiRadii.md),
      child: Stack(
        alignment: Alignment.center,
        children: [
          AspectRatio(
            aspectRatio: aspect,
            child: CachedNetworkImage(
              imageUrl: imageUrl,
              fit: BoxFit.cover,
              memCacheWidth: 960,
              placeholder: (_, _) => Container(
                color: context.tukubi.surfaceRaised,
              ),
              errorWidget: (_, _, _) => Container(
                color: context.tukubi.surfaceRaised,
                child: const Icon(Icons.broken_image_outlined, size: 32),
              ),
            ),
          ),
          if (first.isVideo)
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: Colors.black.withValues(alpha: 0.6),
                shape: BoxShape.circle,
              ),
              child: const Icon(
                Icons.play_arrow_rounded,
                color: Colors.white,
                size: 30,
              ),
            ),
          if (items.length > 1)
            Positioned(
              top: 8,
              right: 8,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                decoration: BoxDecoration(
                  color: Colors.black.withValues(alpha: 0.65),
                  borderRadius: BorderRadius.circular(TukubiRadii.pill),
                ),
                child: Text(
                  '1/${items.length}',
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 11,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _ActionButton extends StatelessWidget {
  const _ActionButton({
    required this.icon,
    required this.color,
    required this.label,
    required this.semanticLabel,
    required this.onTap,
  });

  final IconData icon;
  final Color color;
  final String label;
  final String semanticLabel;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      label: semanticLabel,
      child: InkWell(
        borderRadius: BorderRadius.circular(TukubiRadii.pill),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 10),
          child: Row(
            children: [
              Icon(icon, size: 20, color: color),
              if (label.isNotEmpty) ...[
                const SizedBox(width: 5),
                Text(
                  label,
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                    color: color,
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
