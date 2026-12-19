import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../../../app/theme/tukubi_tokens.dart';
import '../../../core/errors/app_exception.dart';
import '../../../core/network/supabase_providers.dart';
import '../../../core/utils/relative_time.dart';
import '../../../shared/models/social_models.dart';
import '../../../shared/widgets/blue_star_badge.dart';
import '../../../shared/widgets/state_views.dart';
import '../../../shared/widgets/tukubi_avatar.dart';
import '../../explore/data/explore_repository.dart';
import '../data/messaging_repository.dart';

class MessagesInboxScreen extends ConsumerStatefulWidget {
  const MessagesInboxScreen({super.key});

  @override
  ConsumerState<MessagesInboxScreen> createState() =>
      _MessagesInboxScreenState();
}

class _MessagesInboxScreenState extends ConsumerState<MessagesInboxScreen> {
  List<ConversationSummary> _conversations = <ConversationSummary>[];
  bool _loading = true;
  String? _error;
  RealtimeChannel? _channel;

  @override
  void initState() {
    super.initState();
    _loadInbox();
    _subscribeRealtime();
  }

  @override
  void dispose() {
    final client = ref.read(supabaseClientProvider);
    if (_channel != null && client != null) {
      client.removeChannel(_channel!);
    }
    super.dispose();
  }

  void _subscribeRealtime() {
    final client = ref.read(supabaseClientProvider);
    if (client == null) return;
    _channel = client
        .channel('tukubi-inbox-sync')
        .onPostgresChanges(
          event: PostgresChangeEvent.insert,
          schema: 'public',
          table: 'messages',
          callback: (_) {
            if (mounted) _loadInbox(silent: true);
          },
        )
        .onPostgresChanges(
          event: PostgresChangeEvent.update,
          schema: 'public',
          table: 'conversations',
          callback: (_) {
            if (mounted) _loadInbox(silent: true);
          },
        )
        .subscribe();
  }

  Future<void> _loadInbox({bool silent = false}) async {
    final repo = ref.read(messagingRepositoryProvider);
    if (repo == null) return;
    if (!silent) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }
    try {
      final list = await repo.fetchInbox();
      if (!mounted) return;
      setState(() => _conversations = list);
    } on AppException catch (e) {
      if (!mounted) return;
      if (!silent) setState(() => _error = e.message);
    } finally {
      if (mounted && !silent) setState(() => _loading = false);
    }
  }

  Future<void> _openNewMessagePicker() async {
    final targetUserId = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => const _NewMessagePickerSheet(),
    );
    if (targetUserId == null || !mounted) return;

    final repo = ref.read(messagingRepositoryProvider);
    if (repo == null) return;
    try {
      final convId = await repo.getOrCreateDirectConversation(targetUserId);
      if (!mounted) return;
      await context.push('/messages/$convId');
      _loadInbox(silent: true);
    } on AppException catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.message)),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final tokens = context.tukubi;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Messages'),
        actions: [
          IconButton(
            tooltip: 'New message',
            icon: const Icon(Icons.edit_square),
            onPressed: _openNewMessagePicker,
          ),
        ],
      ),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _openNewMessagePicker,
        icon: const Icon(Icons.chat_rounded),
        label: const Text('New message'),
      ),
      body: Column(
        children: [
          Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(
              horizontal: TukubiSpacing.md,
              vertical: TukubiSpacing.xs,
            ),
            color: tokens.surface,
            child: Row(
              children: [
                Icon(
                  Icons.lock_outline_rounded,
                  size: 14,
                  color: tokens.textMuted,
                ),
                const SizedBox(width: 6),
                Expanded(
                  child: Text(
                    'Messages are encrypted in transit (TLS) and at rest.',
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                ),
              ],
            ),
          ),
          const Divider(height: 1),
          Expanded(
            child: _loading
                ? const TukubiLoadingView()
                : _error != null
                ? TukubiErrorView(message: _error!, onRetry: _loadInbox)
                : _conversations.isEmpty
                ? TukubiEmptyView(
                    icon: Icons.chat_bubble_outline_rounded,
                    title: 'No conversations yet',
                    message:
                        'Start a direct conversation with a friend or member.',
                    actionLabel: 'Start a message',
                    onAction: _openNewMessagePicker,
                  )
                : RefreshIndicator(
                    onRefresh: _loadInbox,
                    child: ListView.separated(
                      padding: const EdgeInsets.only(bottom: 96),
                      itemCount: _conversations.length,
                      separatorBuilder: (_, _) => const Divider(height: 1),
                      itemBuilder: (context, index) {
                        final conv = _conversations[index];
                        final unread = conv.unreadCount;
                        return ListTile(
                          leading: TukubiAvatar(
                            name: conv.displayTitle,
                            imageUrl: conv.peer?.avatarUrl,
                            radius: 22,
                          ),
                          title: Row(
                            children: [
                              Flexible(
                                child: Text(
                                  conv.displayTitle,
                                  style: TextStyle(
                                    fontWeight: unread > 0
                                        ? FontWeight.w700
                                        : FontWeight.w500,
                                  ),
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ),
                              if (conv.peer?.isVerified == true) ...[
                                const SizedBox(width: 4),
                                const BlueStarBadge(size: 14),
                              ],
                              if (conv.isMuted) ...[
                                const SizedBox(width: 6),
                                Icon(
                                  Icons.notifications_off_outlined,
                                  size: 14,
                                  color: tokens.textMuted,
                                ),
                              ],
                            ],
                          ),
                          subtitle: Text(
                            conv.lastMessagePreview ?? 'No messages yet',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              color: unread > 0
                                  ? tokens.textPrimary
                                  : tokens.textMuted,
                              fontWeight: unread > 0
                                  ? FontWeight.w600
                                  : FontWeight.w400,
                            ),
                          ),
                          trailing: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            crossAxisAlignment: CrossAxisAlignment.end,
                            children: [
                              if (conv.lastMessageAt != null)
                                Text(
                                  formatRelativeTime(conv.lastMessageAt!),
                                  style: Theme.of(context).textTheme.bodySmall,
                                ),
                              if (unread > 0) ...[
                                const SizedBox(height: 4),
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 7,
                                    vertical: 2,
                                  ),
                                  decoration: BoxDecoration(
                                    color: TukubiBrandColors.caribbeanTeal,
                                    borderRadius: BorderRadius.circular(
                                      TukubiRadii.pill,
                                    ),
                                  ),
                                  child: Text(
                                    unread > 99 ? '99+' : '$unread',
                                    style: const TextStyle(
                                      fontSize: 11,
                                      fontWeight: FontWeight.w700,
                                      color: Color(0xFF04101F),
                                    ),
                                  ),
                                ),
                              ],
                            ],
                          ),
                          onTap: () async {
                            await context.push('/messages/${conv.id}');
                            _loadInbox(silent: true);
                          },
                        );
                      },
                    ),
                  ),
          ),
        ],
      ),
    );
  }
}

class _NewMessagePickerSheet extends ConsumerStatefulWidget {
  const _NewMessagePickerSheet();

  @override
  ConsumerState<_NewMessagePickerSheet> createState() =>
      _NewMessagePickerSheetState();
}

class _NewMessagePickerSheetState
    extends ConsumerState<_NewMessagePickerSheet> {
  final _searchController = TextEditingController();
  Timer? _debounce;
  List<AuthorPreview> _friends = <AuthorPreview>[];
  List<AuthorPreview> _searchResults = <AuthorPreview>[];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _loadInitial();
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _searchController.dispose();
    super.dispose();
  }

  Future<void> _loadInitial() async {
    final msgRepo = ref.read(messagingRepositoryProvider);
    final exploreRepo = ref.read(exploreRepositoryProvider);
    final myId = ref.read(currentUserProvider)?.id;
    final friends = await (msgRepo?.fetchMessagingFriends() ??
        Future.value(<AuthorPreview>[]));
    final people = await (exploreRepo?.searchPeople('', limit: 20) ??
        Future.value(<AuthorPreview>[]));
    if (!mounted) return;
    setState(() {
      _friends = friends.where((f) => f.id != myId).toList();
      _searchResults = people.where((p) => p.id != myId).toList();
      _loading = false;
    });
  }

  void _onSearch(String q) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 280), () async {
      final exploreRepo = ref.read(exploreRepositoryProvider);
      final myId = ref.read(currentUserProvider)?.id;
      if (exploreRepo == null) return;
      final results = await exploreRepo.searchPeople(q, limit: 25);
      if (mounted) {
        setState(
          () => _searchResults = results.where((p) => p.id != myId).toList(),
        );
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final isSearching = _searchController.text.trim().isNotEmpty;
    final list = isSearching || _friends.isEmpty ? _searchResults : _friends;

    return DraggableScrollableSheet(
      expand: false,
      initialChildSize: 0.72,
      minChildSize: 0.45,
      maxChildSize: 0.92,
      builder: (_, scrollController) => Column(
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: TukubiSpacing.md),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'New message',
                  style: Theme.of(context).textTheme.titleLarge,
                ),
                const SizedBox(height: TukubiSpacing.sm),
                TextField(
                  controller: _searchController,
                  onChanged: _onSearch,
                  decoration: const InputDecoration(
                    hintText: 'Search friends or members...',
                    prefixIcon: Icon(Icons.search_rounded),
                    isDense: true,
                  ),
                ),
                const SizedBox(height: TukubiSpacing.sm),
                Text(
                  isSearching || _friends.isEmpty ? 'Members' : 'Your friends',
                  style: Theme.of(context).textTheme.bodySmall,
                ),
              ],
            ),
          ),
          const SizedBox(height: TukubiSpacing.xs),
          Expanded(
            child: _loading
                ? const TukubiLoadingView()
                : list.isEmpty
                ? const TukubiEmptyView(
                    icon: Icons.person_search_outlined,
                    title: 'No matching users',
                  )
                : ListView.builder(
                    controller: scrollController,
                    itemCount: list.length,
                    itemBuilder: (_, index) {
                      final person = list[index];
                      return ListTile(
                        leading: TukubiAvatar(
                          name: person.displayName,
                          imageUrl: person.avatarUrl,
                        ),
                        title: Row(
                          children: [
                            Flexible(
                              child: Text(
                                person.displayName,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                            if (person.isVerified) ...[
                              const SizedBox(width: 4),
                              const BlueStarBadge(size: 14),
                            ],
                          ],
                        ),
                        subtitle: person.username != null
                            ? Text('@${person.username}')
                            : null,
                        onTap: () => Navigator.of(context).pop(person.id),
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }
}
