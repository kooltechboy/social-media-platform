import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';
import 'package:mime/mime.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:uuid/uuid.dart';

import '../../../core/errors/app_exception.dart';
import '../../../core/logging/app_logger.dart';
import '../../../core/network/supabase_providers.dart';
import '../../../shared/models/social_models.dart';

class ConversationSummary {
  const ConversationSummary({
    required this.id,
    required this.kind,
    required this.lastSequenceNumber,
    required this.myLastReadSequence,
    this.title,
    this.peer,
    this.lastMessagePreview,
    this.lastMessageAt,
    this.isMuted = false,
  });

  final String id;
  final String kind; // 'direct' | 'group' | 'community'
  final String? title;
  final AuthorPreview? peer;
  final String? lastMessagePreview;
  final DateTime? lastMessageAt;
  final int lastSequenceNumber;
  final int myLastReadSequence;
  final bool isMuted;

  int get unreadCount => computeUnreadCount(
    lastSequenceNumber: lastSequenceNumber,
    myLastReadSequence: myLastReadSequence,
  );

  String get displayTitle {
    if (kind == 'direct' && peer != null) return peer!.displayName;
    if (title != null && title!.trim().isNotEmpty) return title!.trim();
    return peer?.displayName ?? 'Conversation';
  }
}

int computeUnreadCount({
  required int lastSequenceNumber,
  required int myLastReadSequence,
}) {
  final diff = lastSequenceNumber - myLastReadSequence;
  return diff > 0 ? diff : 0;
}

enum MessageDeliveryState { sending, sent, read, failed }

class ChatMessageModel {
  const ChatMessageModel({
    required this.id,
    required this.conversationId,
    required this.senderId,
    required this.body,
    required this.createdAt,
    this.clientMessageId,
    this.sequenceNumber = 0,
    this.messageKind = 'text',
    this.metadata = const <String, dynamic>{},
    this.reactions = const <String, List<String>>{},
    this.deliveryState = MessageDeliveryState.sent,
    this.isDeleted = false,
  });

  final String id;
  final String conversationId;
  final String senderId;
  final String body;
  final DateTime createdAt;
  final String? clientMessageId;
  final int sequenceNumber;
  final String messageKind;
  final Map<String, dynamic> metadata;

  /// Map of emoji -> list of `profile_id` values (matches migration 00053!).
  final Map<String, List<String>> reactions;
  final MessageDeliveryState deliveryState;
  final bool isDeleted;

  String? get imageUrl {
    final direct = metadata['media_url'] as String?;
    if (direct != null && direct.isNotEmpty) return direct;
    final list = metadata['media_urls'];
    if (list is List && list.isNotEmpty) return list.first?.toString();
    return null;
  }

  ChatMessageModel copyWith({
    String? id,
    int? sequenceNumber,
    Map<String, List<String>>? reactions,
    MessageDeliveryState? deliveryState,
    bool? isDeleted,
  }) {
    return ChatMessageModel(
      id: id ?? this.id,
      conversationId: conversationId,
      senderId: senderId,
      body: body,
      createdAt: createdAt,
      clientMessageId: clientMessageId,
      sequenceNumber: sequenceNumber ?? this.sequenceNumber,
      messageKind: messageKind,
      metadata: metadata,
      reactions: reactions ?? this.reactions,
      deliveryState: deliveryState ?? this.deliveryState,
      isDeleted: isDeleted ?? this.isDeleted,
    );
  }
}

/// Aggregates raw `message_reactions` rows using the verified `profile_id` column.
Map<String, List<String>> aggregateMessageReactions(
  List<Map<String, dynamic>> rows,
) {
  final map = <String, List<String>>{};
  for (final row in rows) {
    final emoji = row['emoji'] as String?;
    final profileId = row['profile_id'] as String?;
    if (emoji == null || profileId == null) continue;
    final users = map.putIfAbsent(emoji, () => <String>[]);
    if (!users.contains(profileId)) users.add(profileId);
  }
  return map;
}

class MessagingRepository {
  MessagingRepository(this._client);

  final SupabaseClient _client;
  static const Uuid _uuid = Uuid();

  Future<List<ConversationSummary>> fetchInbox() async {
    final uid = _client.auth.currentUser?.id;
    if (uid == null) return const <ConversationSummary>[];
    try {
      final memberships = List<Map<String, dynamic>>.from(
        await _client
            .from('conversation_members')
            .select(
              'conversation_id, last_read_sequence, muted_until, left_at, status',
            )
            .eq('profile_id', uid)
            .isFilter('left_at', null),
      );
      if (memberships.isEmpty) return const <ConversationSummary>[];

      final convIds = memberships
          .map((m) => m['conversation_id'] as String)
          .toList();

      final convRows = List<Map<String, dynamic>>.from(
        await _client
            .from('conversations')
            .select(
              'id, kind, title, last_message_id, last_message_at, last_sequence_number',
            )
            .inFilter('id', convIds)
            .order('last_message_at', ascending: false),
      );

      final allMembers = List<Map<String, dynamic>>.from(
        await _client
            .from('conversation_members')
            .select('conversation_id, profile_id')
            .inFilter('conversation_id', convIds)
            .neq('profile_id', uid),
      );

      final peerIdsByConv = <String, String>{};
      final allPeerIds = <String>{};
      for (final m in allMembers) {
        final cid = m['conversation_id'] as String;
        final pid = m['profile_id'] as String;
        peerIdsByConv.putIfAbsent(cid, () => pid);
        allPeerIds.add(pid);
      }

      final profilesMap = <String, AuthorPreview>{};
      if (allPeerIds.isNotEmpty) {
        final profileRows = List<Map<String, dynamic>>.from(
          await _client
              .from('profiles')
              .select('id, username, display_name, avatar_url, is_verified')
              .inFilter('id', allPeerIds.toList()),
        );
        for (final p in profileRows) {
          profilesMap[p['id'] as String] = AuthorPreview.fromJson(p);
        }
      }

      final lastMsgIds = convRows
          .map((c) => c['last_message_id'] as String?)
          .whereType<String>()
          .toList();
      final lastMsgMap = <String, String>{};
      if (lastMsgIds.isNotEmpty) {
        final msgRows = List<Map<String, dynamic>>.from(
          await _client
              .from('messages')
              .select('id, body, message_kind, deleted_at')
              .inFilter('id', lastMsgIds),
        );
        for (final m in msgRows) {
          final id = m['id'] as String;
          if (m['deleted_at'] != null) {
            lastMsgMap[id] = 'Message deleted';
          } else {
            final body = ((m['body'] as String?) ?? '').trim();
            lastMsgMap[id] = body.isNotEmpty
                ? body
                : (m['message_kind'] == 'image' ? 'Photo' : 'Attachment');
          }
        }
      }

      final myMemMap = <String, Map<String, dynamic>>{
        for (final m in memberships) m['conversation_id'] as String: m,
      };

      final now = DateTime.now().toUtc();
      return convRows.map((c) {
        final id = c['id'] as String;
        final myMem = myMemMap[id];
        final mutedRaw = myMem?['muted_until'] as String?;
        final mutedUntil = mutedRaw != null ? DateTime.tryParse(mutedRaw) : null;
        final lastMsgId = c['last_message_id'] as String?;
        final peerId = peerIdsByConv[id];

        return ConversationSummary(
          id: id,
          kind: (c['kind'] as String?) ?? 'direct',
          title: c['title'] as String?,
          peer: peerId != null ? profilesMap[peerId] : null,
          lastMessagePreview: lastMsgId != null ? lastMsgMap[lastMsgId] : null,
          lastMessageAt: DateTime.tryParse(
            (c['last_message_at'] as String?) ?? '',
          ),
          lastSequenceNumber: (c['last_sequence_number'] as num?)?.toInt() ?? 0,
          myLastReadSequence: (myMem?['last_read_sequence'] as num?)?.toInt() ?? 0,
          isMuted: mutedUntil != null && mutedUntil.isAfter(now),
        );
      }).toList();
    } catch (e) {
      AppLogger.warn('MsgRepo', 'fetchInbox failed', error: e);
      throw mapToAppException(e);
    }
  }

  Future<List<AuthorPreview>> fetchMessagingFriends() async {
    try {
      final res = await _client.rpc('get_user_messaging_friends');
      if (res is! List) return const <AuthorPreview>[];
      return res
          .whereType<Map<String, dynamic>>()
          .map(
            (r) => AuthorPreview.fromJson(<String, dynamic>{
              'id': r['id'] ?? r['profile_id'],
              'username': r['username'],
              'display_name': r['display_name'],
              'avatar_url': r['avatar_url'],
              'is_verified': r['is_verified'],
            }),
          )
          .where((p) => p.id.isNotEmpty)
          .toList();
    } catch (e) {
      AppLogger.warn('MsgRepo', 'fetchMessagingFriends failed', error: e);
      return const <AuthorPreview>[];
    }
  }

  Future<String> getOrCreateDirectConversation(String targetUserId) async {
    try {
      final result = await _client.rpc(
        'get_or_create_direct_conversation',
        params: <String, dynamic>{'target_user_id': targetUserId},
      );
      return result.toString();
    } catch (e) {
      AppLogger.warn('MsgRepo', 'getOrCreateDirectConversation failed', error: e);
      throw mapToAppException(e);
    }
  }

  Future<int> fetchPeerLastReadSequence(String conversationId) async {
    final uid = _client.auth.currentUser?.id;
    if (uid == null) return 0;
    try {
      final rows = List<Map<String, dynamic>>.from(
        await _client
            .from('conversation_members')
            .select('last_read_sequence')
            .eq('conversation_id', conversationId)
            .neq('profile_id', uid),
      );
      var maxSeq = 0;
      for (final r in rows) {
        final s = (r['last_read_sequence'] as num?)?.toInt() ?? 0;
        if (s > maxSeq) maxSeq = s;
      }
      return maxSeq;
    } catch (_) {
      return 0;
    }
  }

  /// Fetches newest messages first (fixes web oldest-100 truncation bug!).
  Future<List<ChatMessageModel>> fetchMessages({
    required String conversationId,
    int? beforeSequence,
    int limit = 40,
  }) async {
    try {
      var query = _client
          .from('messages')
          .select(
            'id, conversation_id, sender_id, body, message_kind, created_at, '
            'client_message_id, sequence_number, deleted_at, metadata',
          )
          .eq('conversation_id', conversationId);
      if (beforeSequence != null) {
        query = query.lt('sequence_number', beforeSequence);
      }
      final rows = List<Map<String, dynamic>>.from(
        await query.order('sequence_number', ascending: false).limit(limit),
      );
      if (rows.isEmpty) return const <ChatMessageModel>[];

      final msgIds = rows.map((r) => r['id'] as String).toList();
      final reactionRows = List<Map<String, dynamic>>.from(
        await _client
            .from('message_reactions')
            .select('message_id, profile_id, emoji')
            .inFilter('message_id', msgIds),
      );

      final groupedRaw = <String, List<Map<String, dynamic>>>{};
      for (final rr in reactionRows) {
        final mid = rr['message_id'] as String?;
        if (mid == null) continue;
        groupedRaw.putIfAbsent(mid, () => <Map<String, dynamic>>[]).add(rr);
      }

      return rows.map((r) {
        final id = r['id'] as String;
        final rawMeta = r['metadata'];
        return ChatMessageModel(
          id: id,
          conversationId: r['conversation_id'] as String,
          senderId: (r['sender_id'] as String?) ?? '',
          body: (r['body'] as String?) ?? '',
          createdAt:
              DateTime.tryParse((r['created_at'] as String?) ?? '') ??
              DateTime.now().toUtc(),
          clientMessageId: r['client_message_id'] as String?,
          sequenceNumber: (r['sequence_number'] as num?)?.toInt() ?? 0,
          messageKind: (r['message_kind'] as String?) ?? 'text',
          metadata: rawMeta is Map<String, dynamic>
              ? rawMeta
              : const <String, dynamic>{},
          reactions: aggregateMessageReactions(
            groupedRaw[id] ?? const <Map<String, dynamic>>[],
          ),
          isDeleted: r['deleted_at'] != null,
          deliveryState: MessageDeliveryState.sent,
        );
      }).toList();
    } catch (e) {
      AppLogger.warn('MsgRepo', 'fetchMessages failed', error: e);
      throw mapToAppException(e);
    }
  }

  Future<ChatMessageModel> sendMessage({
    required String conversationId,
    required String body,
    required String clientMessageId,
    XFile? imageFile,
    Map<String, dynamic> existingMetadata = const <String, dynamic>{},
  }) async {
    final uid = _client.auth.currentUser?.id;
    if (uid == null) throw const AuthFailureException('Sign in required.');
    try {
      final metadata = Map<String, dynamic>.from(existingMetadata);
      var kind = imageFile != null ? 'image' : 'text';

      if (imageFile != null) {
        final mimeType =
            imageFile.mimeType ?? lookupMimeType(imageFile.name) ?? 'image/jpeg';
        final ext = imageFile.name.contains('.')
            ? imageFile.name.split('.').last.toLowerCase()
            : 'jpg';
        final path = '$uid/msg_${_uuid.v4()}.$ext';
        final bytes = await imageFile.readAsBytes();
        await _client.storage
            .from('post-media')
            .uploadBinary(
              path,
              bytes,
              fileOptions: FileOptions(contentType: mimeType, upsert: false),
            );
        final url = _client.storage.from('post-media').getPublicUrl(path);
        metadata['media_url'] = url;
        metadata['media_urls'] = <String>[url];
      }

      final inserted = await _client
          .from('messages')
          .insert(<String, dynamic>{
            'conversation_id': conversationId,
            'sender_id': uid,
            'body': body.trim(),
            'message_kind': kind,
            'client_message_id': clientMessageId,
            'metadata': metadata,
          })
          .select(
            'id, conversation_id, sender_id, body, message_kind, created_at, '
            'client_message_id, sequence_number, metadata',
          )
          .single();

      return ChatMessageModel(
        id: inserted['id'] as String,
        conversationId: inserted['conversation_id'] as String,
        senderId: uid,
        body: (inserted['body'] as String?) ?? '',
        createdAt:
            DateTime.tryParse((inserted['created_at'] as String?) ?? '') ??
            DateTime.now().toUtc(),
        clientMessageId: inserted['client_message_id'] as String?,
        sequenceNumber: (inserted['sequence_number'] as num?)?.toInt() ?? 0,
        messageKind: (inserted['message_kind'] as String?) ?? 'text',
        metadata: metadata,
        deliveryState: MessageDeliveryState.sent,
      );
    } catch (e) {
      AppLogger.warn('MsgRepo', 'sendMessage failed', error: e);
      throw mapToAppException(e);
    }
  }

  Future<void> markConversationRead(String conversationId, int upToSequence) async {
    if (upToSequence <= 0) return;
    try {
      await _client.rpc(
        'mark_conversation_read',
        params: <String, dynamic>{
          'conv_id': conversationId,
          'up_to_sequence': upToSequence,
        },
      );
    } catch (e) {
      AppLogger.warn('MsgRepo', 'markConversationRead failed', error: e);
    }
  }

  Future<void> toggleReaction({
    required String messageId,
    required String emoji,
    required bool currentlyReacted,
  }) async {
    final uid = _client.auth.currentUser?.id;
    if (uid == null) return;
    try {
      if (currentlyReacted) {
        await _client
            .from('message_reactions')
            .delete()
            .eq('message_id', messageId)
            .eq('profile_id', uid)
            .eq('emoji', emoji);
      } else {
        await _client.from('message_reactions').upsert(<String, dynamic>{
          'message_id': messageId,
          'profile_id': uid,
          'emoji': emoji,
        });
      }
    } catch (e) {
      AppLogger.warn('MsgRepo', 'toggleReaction failed', error: e);
      throw mapToAppException(e);
    }
  }

  Future<void> setConversationMuted(String conversationId, bool mute) async {
    final uid = _client.auth.currentUser?.id;
    if (uid == null) return;
    try {
      await _client
          .from('conversation_members')
          .update(<String, dynamic>{
            'muted_until': mute
                ? DateTime.now()
                      .toUtc()
                      .add(const Duration(days: 365))
                      .toIso8601String()
                : null,
          })
          .eq('conversation_id', conversationId)
          .eq('profile_id', uid);
    } catch (e) {
      AppLogger.warn('MsgRepo', 'setConversationMuted failed', error: e);
      throw mapToAppException(e);
    }
  }

  Future<void> deleteMessageForEveryone(String messageId) async {
    final uid = _client.auth.currentUser?.id;
    if (uid == null) return;
    try {
      await _client
          .from('messages')
          .update(<String, dynamic>{
            'deleted_at': DateTime.now().toUtc().toIso8601String(),
          })
          .eq('id', messageId)
          .eq('sender_id', uid);
    } catch (e) {
      AppLogger.warn('MsgRepo', 'deleteMessageForEveryone failed', error: e);
      throw mapToAppException(e);
    }
  }
}

final messagingRepositoryProvider = Provider<MessagingRepository?>((ref) {
  final client = ref.watch(supabaseClientProvider);
  if (client == null) return null;
  return MessagingRepository(client);
});
