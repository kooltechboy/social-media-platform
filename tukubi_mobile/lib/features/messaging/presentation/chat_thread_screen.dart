import 'dart:async';
import 'dart:io';

import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:uuid/uuid.dart';

import '../../../app/theme/tukubi_tokens.dart';
import '../../../core/errors/app_exception.dart';
import '../../../core/network/supabase_providers.dart';
import '../../../core/utils/relative_time.dart';
import '../../../shared/components/safety_action_sheet.dart';
import '../../../shared/widgets/state_views.dart';
import '../data/messaging_repository.dart';

/// Production-hardened 1:1 & group chat thread fixing all audited web bugs:
/// - Newest-first descending cursor pagination (never hides messages > 100)
/// - `message_reactions.profile_id` matching migration 00053
/// - Real read receipts from peer `last_read_sequence`
/// - Optimistic send with `client_message_id` dedupe + full-metadata retry
/// - Properly disposed Broadcast typing indicators
class ChatThreadScreen extends ConsumerStatefulWidget {
  const ChatThreadScreen({super.key, required this.conversationId});

  final String conversationId;

  @override
  ConsumerState<ChatThreadScreen> createState() => _ChatThreadScreenState();
}

class _ChatThreadScreenState extends ConsumerState<ChatThreadScreen> {
  static const List<String> _quickEmojis = <String>[
    '❤️',
    '😂',
    '👍',
    '🔥',
    '😮',
    '🙏',
  ];

  final _inputController = TextEditingController();
  final _scrollController = ScrollController();
  final _picker = ImagePicker();
  final _uuid = const Uuid();

  /// Stored newest-first (matches reversed ListView).
  List<ChatMessageModel> _messages = <ChatMessageModel>[];
  int _peerLastReadSequence = 0;
  bool _loading = true;
  bool _loadingOlder = false;
  bool _hasMore = true;
  bool _peerTyping = false;
  bool _muted = false;
  String? _error;

  RealtimeChannel? _channel;
  Timer? _typingClearTimer;
  Timer? _typingThrottleTimer;

  @override
  void initState() {
    super.initState();
    _scrollController.addListener(_onScroll);
    _loadInitial();
    _subscribeRealtime();
  }

  @override
  void dispose() {
    _typingClearTimer?.cancel();
    _typingThrottleTimer?.cancel();
    _scrollController.dispose();
    _inputController.dispose();
    final client = ref.read(supabaseClientProvider);
    if (_channel != null && client != null) {
      client.removeChannel(_channel!);
    }
    super.dispose();
  }

  void _onScroll() {
    if (_scrollController.position.pixels >=
            _scrollController.position.maxScrollExtent - 200 &&
        !_loadingOlder &&
        !_loading &&
        _hasMore &&
        _messages.isNotEmpty) {
      _loadOlder();
    }
  }

  void _subscribeRealtime() {
    final client = ref.read(supabaseClientProvider);
    final myId = ref.read(currentUserProvider)?.id;
    if (client == null || myId == null) return;

    _channel = client
        .channel('conv-${widget.conversationId}')
        .onPostgresChanges(
          event: PostgresChangeEvent.insert,
          schema: 'public',
          table: 'messages',
          filter: PostgresChangeFilter(
            type: PostgresChangeFilterType.eq,
            column: 'conversation_id',
            value: widget.conversationId,
          ),
          callback: (payload) {
            final row = payload.newRecord;
            if (!mounted || row.isEmpty) return;
            _mergeIncomingMessage(row);
          },
        )
        .onPostgresChanges(
          event: PostgresChangeEvent.update,
          schema: 'public',
          table: 'conversation_members',
          filter: PostgresChangeFilter(
            type: PostgresChangeFilterType.eq,
            column: 'conversation_id',
            value: widget.conversationId,
          ),
          callback: (payload) {
            final row = payload.newRecord;
            if (!mounted || row['profile_id'] == myId) return;
            final seq = (row['last_read_sequence'] as num?)?.toInt() ?? 0;
            if (seq > _peerLastReadSequence) {
              setState(() => _peerLastReadSequence = seq);
            }
          },
        )
        .onBroadcast(
          event: 'typing',
          callback: (payload) {
            if (!mounted || payload['user_id'] == myId) return;
            setState(() => _peerTyping = true);
            _typingClearTimer?.cancel();
            _typingClearTimer = Timer(const Duration(seconds: 3), () {
              if (mounted) setState(() => _peerTyping = false);
            });
          },
        )
        .subscribe();
  }

  void _mergeIncomingMessage(Map<String, dynamic> row) {
    final incomingId = row['id'] as String?;
    final incomingClientId = row['client_message_id'] as String?;
    if (incomingId == null) return;

    final rawMeta = row['metadata'];
    final msg = ChatMessageModel(
      id: incomingId,
      conversationId: row['conversation_id'] as String,
      senderId: (row['sender_id'] as String?) ?? '',
      body: (row['body'] as String?) ?? '',
      createdAt:
          DateTime.tryParse((row['created_at'] as String?) ?? '') ??
          DateTime.now().toUtc(),
      clientMessageId: incomingClientId,
      sequenceNumber: (row['sequence_number'] as num?)?.toInt() ?? 0,
      messageKind: (row['message_kind'] as String?) ?? 'text',
      metadata: rawMeta is Map<String, dynamic>
          ? rawMeta
          : const <String, dynamic>{},
      isDeleted: row['deleted_at'] != null,
      deliveryState: MessageDeliveryState.sent,
    );

    setState(() {
      final existingIdx = _messages.indexWhere(
        (m) =>
            m.id == incomingId ||
            (incomingClientId != null && m.clientMessageId == incomingClientId),
      );
      if (existingIdx >= 0) {
        _messages[existingIdx] = msg;
      } else {
        _messages.insert(0, msg);
      }
    });

    final myId = ref.read(currentUserProvider)?.id;
    if (msg.senderId != myId && msg.sequenceNumber > 0) {
      ref
          .read(messagingRepositoryProvider)
          ?.markConversationRead(widget.conversationId, msg.sequenceNumber);
    }
  }

  void _broadcastTyping() {
    if (_typingThrottleTimer?.isActive == true) return;
    final myId = ref.read(currentUserProvider)?.id;
    if (_channel == null || myId == null) return;
    _channel!.sendBroadcastMessage(
      event: 'typing',
      payload: <String, dynamic>{'user_id': myId},
    );
    _typingThrottleTimer = Timer(const Duration(seconds: 2), () {});
  }

  Future<void> _loadInitial() async {
    final repo = ref.read(messagingRepositoryProvider);
    if (repo == null) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final results = await Future.wait<dynamic>([
        repo.fetchMessages(conversationId: widget.conversationId),
        repo.fetchPeerLastReadSequence(widget.conversationId),
      ]);
      if (!mounted) return;
      final msgs = results[0] as List<ChatMessageModel>;
      final peerSeq = results[1] as int;
      setState(() {
        _messages = msgs;
        _peerLastReadSequence = peerSeq;
        _hasMore = msgs.length >= 40;
      });
      if (msgs.isNotEmpty && msgs.first.sequenceNumber > 0) {
        unawaited(
          repo.markConversationRead(
            widget.conversationId,
            msgs.first.sequenceNumber,
          ),
        );
      }
    } on AppException catch (e) {
      if (!mounted) return;
      setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _loadOlder() async {
    final repo = ref.read(messagingRepositoryProvider);
    if (repo == null || _messages.isEmpty) return;
    final oldestSeq = _messages.last.sequenceNumber;
    if (oldestSeq <= 1) {
      setState(() => _hasMore = false);
      return;
    }
    setState(() => _loadingOlder = true);
    try {
      final older = await repo.fetchMessages(
        conversationId: widget.conversationId,
        beforeSequence: oldestSeq,
      );
      if (!mounted) return;
      final ids = _messages.map((m) => m.id).toSet();
      final fresh = older.where((m) => !ids.contains(m.id)).toList();
      setState(() {
        _messages = [..._messages, ...fresh];
        _hasMore = older.length >= 40;
      });
    } finally {
      if (mounted) setState(() => _loadingOlder = false);
    }
  }

  Future<void> _sendText({File? imageFile}) async {
    final text = _inputController.text.trim();
    if (text.isEmpty && imageFile == null) return;
    final repo = ref.read(messagingRepositoryProvider);
    final myId = ref.read(currentUserProvider)?.id;
    if (repo == null || myId == null) return;

    final clientId = _uuid.v4();
    final optimistic = ChatMessageModel(
      id: 'local_$clientId',
      conversationId: widget.conversationId,
      senderId: myId,
      body: text,
      createdAt: DateTime.now().toUtc(),
      clientMessageId: clientId,
      messageKind: imageFile != null ? 'image' : 'text',
      deliveryState: MessageDeliveryState.sending,
    );

    _inputController.clear();
    setState(() => _messages.insert(0, optimistic));

    try {
      final saved = await repo.sendMessage(
        conversationId: widget.conversationId,
        body: text,
        clientMessageId: clientId,
        imageFile: imageFile,
      );
      if (!mounted) return;
      setState(() {
        final idx = _messages.indexWhere((m) => m.clientMessageId == clientId);
        if (idx >= 0) _messages[idx] = saved;
      });
    } on AppException catch (e) {
      if (!mounted) return;
      setState(() {
        final idx = _messages.indexWhere((m) => m.clientMessageId == clientId);
        if (idx >= 0) {
          _messages[idx] = _messages[idx].copyWith(
            deliveryState: MessageDeliveryState.failed,
          );
        }
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.message)),
      );
    }
  }

  Future<void> _retryMessage(ChatMessageModel failed) async {
    final repo = ref.read(messagingRepositoryProvider);
    if (repo == null) return;
    final clientId = failed.clientMessageId ?? _uuid.v4();
    setState(() {
      final idx = _messages.indexWhere((m) => m.id == failed.id);
      if (idx >= 0) {
        _messages[idx] = failed.copyWith(
          deliveryState: MessageDeliveryState.sending,
        );
      }
    });
    try {
      final saved = await repo.sendMessage(
        conversationId: widget.conversationId,
        body: failed.body,
        clientMessageId: clientId,
        existingMetadata: failed.metadata,
      );
      if (!mounted) return;
      setState(() {
        final idx = _messages.indexWhere((m) => m.id == failed.id);
        if (idx >= 0) _messages[idx] = saved;
      });
    } on AppException catch (e) {
      if (!mounted) return;
      setState(() {
        final idx = _messages.indexWhere((m) => m.id == failed.id);
        if (idx >= 0) {
          _messages[idx] = failed.copyWith(
            deliveryState: MessageDeliveryState.failed,
          );
        }
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.message)),
      );
    }
  }

  Future<void> _pickImage() async {
    final picked = await _picker.pickImage(
      source: ImageSource.gallery,
      imageQuality: 80,
      maxWidth: 1600,
    );
    if (picked != null && mounted) {
      await _sendText(imageFile: File(picked.path));
    }
  }

  void _showMessageActions(ChatMessageModel msg) {
    final myId = ref.read(currentUserProvider)?.id;
    final isOwner = myId != null && myId == msg.senderId;

    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Padding(
              padding: const EdgeInsets.symmetric(vertical: TukubiSpacing.sm),
              child: Wrap(
                spacing: TukubiSpacing.xs,
                children: _quickEmojis.map((emoji) {
                  final reacted =
                      myId != null && (msg.reactions[emoji]?.contains(myId) ?? false);
                  return ActionChip(
                    label: Text(emoji, style: const TextStyle(fontSize: 18)),
                    backgroundColor: reacted
                        ? TukubiBrandColors.caribbeanTeal.withValues(alpha: 0.25)
                        : null,
                    onPressed: () async {
                      Navigator.of(ctx).pop();
                      await ref
                          .read(messagingRepositoryProvider)
                          ?.toggleReaction(
                            messageId: msg.id,
                            emoji: emoji,
                            currentlyReacted: reacted,
                          );
                      _loadInitial();
                    },
                  );
                }).toList(),
              ),
            ),
            const Divider(height: 1),
            if (msg.deliveryState == MessageDeliveryState.failed)
              ListTile(
                leading: const Icon(Icons.refresh_rounded),
                title: const Text('Retry send'),
                onTap: () {
                  Navigator.of(ctx).pop();
                  _retryMessage(msg);
                },
              ),
            if (isOwner && !msg.isDeleted)
              ListTile(
                leading: const Icon(
                  Icons.delete_outline_rounded,
                  color: TukubiBrandColors.danger,
                ),
                title: const Text(
                  'Delete for everyone',
                  style: TextStyle(color: TukubiBrandColors.danger),
                ),
                onTap: () async {
                  Navigator.of(ctx).pop();
                  await ref
                      .read(messagingRepositoryProvider)
                      ?.deleteMessageForEveryone(msg.id);
                  setState(() {
                    final idx = _messages.indexWhere((m) => m.id == msg.id);
                    if (idx >= 0) {
                      _messages[idx] = _messages[idx].copyWith(isDeleted: true);
                    }
                  });
                },
              ),
            if (!isOwner)
              ListTile(
                leading: const Icon(Icons.flag_outlined),
                title: const Text('Report / Block'),
                onTap: () {
                  Navigator.of(ctx).pop();
                  SafetyActionSheet.show(
                    context,
                    targetType: 'message',
                    targetId: msg.id,
                    targetUserId: msg.senderId,
                  );
                },
              ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final myId = ref.watch(currentUserProvider)?.id;
    final tokens = context.tukubi;

    return Scaffold(
      appBar: AppBar(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('Conversation'),
            if (_peerTyping)
              const Text(
                'typing...',
                style: TextStyle(
                  fontSize: 12,
                  color: TukubiBrandColors.caribbeanTeal,
                ),
              ),
          ],
        ),
        actions: [
          IconButton(
            tooltip: _muted ? 'Unmute conversation' : 'Mute conversation',
            icon: Icon(
              _muted
                  ? Icons.notifications_off_outlined
                  : Icons.notifications_outlined,
            ),
            onPressed: () async {
              final next = !_muted;
              setState(() => _muted = next);
              await ref
                  .read(messagingRepositoryProvider)
                  ?.setConversationMuted(widget.conversationId, next);
            },
          ),
        ],
      ),
      body: Column(
        children: [
          Expanded(
            child: _loading
                ? const TukubiLoadingView()
                : _error != null
                ? TukubiErrorView(message: _error!, onRetry: _loadInitial)
                : _messages.isEmpty
                ? const TukubiEmptyView(
                    icon: Icons.waving_hand_outlined,
                    title: 'Say hello!',
                    message: 'Send a message to start the conversation.',
                  )
                : ListView.builder(
                    controller: _scrollController,
                    reverse: true,
                    padding: const EdgeInsets.all(TukubiSpacing.sm),
                    itemCount: _messages.length + (_loadingOlder ? 1 : 0),
                    itemBuilder: (context, index) {
                      if (index >= _messages.length) {
                        return const Padding(
                          padding: EdgeInsets.all(TukubiSpacing.sm),
                          child: Center(child: CircularProgressIndicator()),
                        );
                      }
                      final msg = _messages[index];
                      final isMine = msg.senderId == myId;
                      final isRead =
                          isMine &&
                          msg.sequenceNumber > 0 &&
                          _peerLastReadSequence >= msg.sequenceNumber;
                      return _MessageBubble(
                        message: msg,
                        isMine: isMine,
                        isRead: isRead,
                        onLongPress: () => _showMessageActions(msg),
                        onRetry: () => _retryMessage(msg),
                      );
                    },
                  ),
          ),
          SafeArea(
            top: false,
            child: Container(
              padding: const EdgeInsets.fromLTRB(
                TukubiSpacing.xs,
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
                  IconButton(
                    tooltip: 'Attach image',
                    onPressed: _pickImage,
                    icon: const Icon(Icons.photo_outlined),
                  ),
                  Expanded(
                    child: TextField(
                      controller: _inputController,
                      onChanged: (_) => _broadcastTyping(),
                      textInputAction: TextInputAction.send,
                      onSubmitted: (_) => _sendText(),
                      decoration: const InputDecoration(
                        hintText: 'Message...',
                        isDense: true,
                      ),
                    ),
                  ),
                  IconButton(
                    tooltip: 'Send message',
                    onPressed: _sendText,
                    icon: const Icon(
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

class _MessageBubble extends StatelessWidget {
  const _MessageBubble({
    required this.message,
    required this.isMine,
    required this.isRead,
    required this.onLongPress,
    required this.onRetry,
  });

  final ChatMessageModel message;
  final bool isMine;
  final bool isRead;
  final VoidCallback onLongPress;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final tokens = context.tukubi;
    final img = message.imageUrl;

    return Align(
      alignment: isMine ? Alignment.centerRight : Alignment.centerLeft,
      child: GestureDetector(
        onLongPress: onLongPress,
        child: Container(
          constraints: BoxConstraints(
            maxWidth: MediaQuery.sizeOf(context).width * 0.78,
          ),
          margin: const EdgeInsets.symmetric(vertical: 4),
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          decoration: BoxDecoration(
            color: message.deliveryState == MessageDeliveryState.failed
                ? TukubiBrandColors.danger.withValues(alpha: 0.25)
                : isMine
                ? TukubiBrandColors.oceanBlue
                : tokens.surfaceRaised,
            borderRadius: BorderRadius.circular(TukubiRadii.lg),
          ),
          child: Column(
            crossAxisAlignment: isMine
                ? CrossAxisAlignment.end
                : CrossAxisAlignment.start,
            children: [
              if (message.isDeleted)
                Text(
                  'Message deleted',
                  style: TextStyle(
                    fontStyle: FontStyle.italic,
                    color: isMine ? Colors.white70 : tokens.textMuted,
                  ),
                )
              else ...[
                if (img != null) ...[
                  ClipRRect(
                    borderRadius: BorderRadius.circular(TukubiRadii.md),
                    child: CachedNetworkImage(
                      imageUrl: img,
                      width: 220,
                      fit: BoxFit.cover,
                      memCacheWidth: 440,
                    ),
                  ),
                  if (message.body.trim().isNotEmpty) const SizedBox(height: 6),
                ],
                if (message.body.trim().isNotEmpty)
                  Text(
                    message.body.trim(),
                    style: TextStyle(
                      color: isMine ? const Color(0xFF04101F) : tokens.textPrimary,
                    ),
                  ),
              ],
              if (message.reactions.isNotEmpty) ...[
                const SizedBox(height: 4),
                Wrap(
                  spacing: 4,
                  children: message.reactions.entries.map((e) {
                    return Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 6,
                        vertical: 2,
                      ),
                      decoration: BoxDecoration(
                        color: tokens.surface,
                        borderRadius: BorderRadius.circular(TukubiRadii.pill),
                      ),
                      child: Text(
                        '${e.key} ${e.value.length}',
                        style: const TextStyle(fontSize: 11),
                      ),
                    );
                  }).toList(),
                ),
              ],
              const SizedBox(height: 3),
              Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    formatRelativeTime(message.createdAt),
                    style: TextStyle(
                      fontSize: 10,
                      color: isMine
                          ? const Color(0xFF04101F).withValues(alpha: 0.7)
                          : tokens.textMuted,
                    ),
                  ),
                  if (isMine) ...[
                    const SizedBox(width: 4),
                    if (message.deliveryState == MessageDeliveryState.sending)
                      const Icon(Icons.schedule_rounded, size: 12)
                    else if (message.deliveryState == MessageDeliveryState.failed)
                      GestureDetector(
                        onTap: onRetry,
                        child: const Icon(
                          Icons.error_outline_rounded,
                          size: 14,
                          color: TukubiBrandColors.danger,
                        ),
                      )
                    else if (isRead)
                      const Icon(
                        Icons.done_all_rounded,
                        size: 13,
                        color: Color(0xFF04101F),
                      )
                    else
                      const Icon(
                        Icons.done_rounded,
                        size: 13,
                        color: Color(0xFF04101F),
                      ),
                  ],
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}
