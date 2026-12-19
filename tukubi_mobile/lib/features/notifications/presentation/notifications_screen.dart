import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/tukubi_tokens.dart';
import '../../../core/errors/app_exception.dart';
import '../../../core/utils/relative_time.dart';
import '../../../shared/widgets/state_views.dart';
import '../data/notifications_repository.dart';

class NotificationsScreen extends ConsumerStatefulWidget {
  const NotificationsScreen({super.key});

  @override
  ConsumerState<NotificationsScreen> createState() =>
      _NotificationsScreenState();
}

class _NotificationsScreenState extends ConsumerState<NotificationsScreen> {
  List<NotificationItem> _items = <NotificationItem>[];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final repo = ref.read(notificationsRepositoryProvider);
    if (repo == null) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final list = await repo.fetchNotifications();
      if (mounted) setState(() => _items = list);
    } on AppException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _markAllRead() async {
    await ref.read(notificationsRepositoryProvider)?.markAllAsRead();
    await _load();
  }

  @override
  Widget build(BuildContext context) {
    final tokens = context.tukubi;
    final hasUnread = _items.any((n) => n.isUnread);

    return Scaffold(
      appBar: AppBar(
        title: const Text('Notifications'),
        actions: [
          if (hasUnread)
            TextButton(
              onPressed: _markAllRead,
              child: const Text('Mark all read'),
            ),
        ],
      ),
      body: _loading
          ? const TukubiLoadingView()
          : _error != null
          ? TukubiErrorView(message: _error!, onRetry: _load)
          : _items.isEmpty
          ? const TukubiEmptyView(
              icon: Icons.notifications_none_rounded,
              title: 'All caught up',
              message: 'Your messages, likes, comments, and requests appear here.',
            )
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView.separated(
                itemCount: _items.length,
                separatorBuilder: (_, _) => const Divider(height: 1),
                itemBuilder: (context, index) {
                  final item = _items[index];
                  return ListTile(
                    tileColor: item.isUnread
                        ? TukubiBrandColors.caribbeanTeal.withValues(alpha: 0.08)
                        : null,
                    leading: Icon(
                      switch (item.kind) {
                        'message' || 'new_message' =>
                          Icons.chat_bubble_outline_rounded,
                        'friend_request' || 'friend_accept' =>
                          Icons.person_add_outlined,
                        'comment' => Icons.mode_comment_outlined,
                        'reaction' => Icons.favorite_border_rounded,
                        _ => Icons.notifications_outlined,
                      },
                      color: item.isUnread
                          ? TukubiBrandColors.caribbeanTeal
                          : tokens.textMuted,
                    ),
                    title: Text(
                      item.displayTitle,
                      style: TextStyle(
                        fontWeight: item.isUnread
                            ? FontWeight.w700
                            : FontWeight.w500,
                      ),
                    ),
                    subtitle: Text(formatRelativeTime(item.createdAt)),
                    onTap: () async {
                      if (item.isUnread) {
                        await ref
                            .read(notificationsRepositoryProvider)
                            ?.markAsRead(item.id);
                      }
                      if (!context.mounted) return;
                      context.push(item.targetRoute);
                    },
                  );
                },
              ),
            ),
    );
  }
}
