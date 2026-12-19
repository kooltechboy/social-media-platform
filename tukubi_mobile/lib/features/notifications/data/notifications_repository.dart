import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../../../core/errors/app_exception.dart';
import '../../../core/logging/app_logger.dart';
import '../../../core/network/supabase_providers.dart';

class NotificationItem {
  const NotificationItem({
    required this.id,
    required this.kind,
    required this.createdAt,
    this.actorId,
    this.entityType,
    this.entityId,
    this.payload = const <String, dynamic>{},
    this.readAt,
  });

  final String id;
  final String kind;
  final String? actorId;
  final String? entityType;
  final String? entityId;
  final Map<String, dynamic> payload;
  final DateTime? readAt;
  final DateTime createdAt;

  bool get isUnread => readAt == null;

  /// Resolves safe in-app GoRouter route for a notification tap (fixes web
  /// `packages/notifications/src/push.ts` comment/reaction/event deep-link bug).
  String get targetRoute {
    switch (kind) {
      case 'message':
      case 'new_message':
        final convId = payload['conversation_id'] as String?;
        return convId != null && convId.isNotEmpty
            ? '/messages/$convId'
            : '/messages';
      case 'friend_request':
      case 'friend_accept':
        return '/friends';
      case 'comment':
      case 'reaction':
      case 'mention':
        if (entityType == 'post' && entityId != null && entityId!.isNotEmpty) {
          return '/post/$entityId';
        }
        return '/home';
      case 'follow':
        return actorId != null ? '/user/$actorId' : '/home';
      default:
        return '/home';
    }
  }

  String get displayTitle {
    final custom = payload['title'] as String?;
    if (custom != null && custom.trim().isNotEmpty) return custom.trim();
    return switch (kind) {
      'message' || 'new_message' => 'New message',
      'friend_request' => 'New friend request',
      'friend_accept' => 'Friend request accepted',
      'comment' => 'New comment on your post',
      'reaction' => 'Someone reacted to your post',
      'follow' => 'You have a new follower',
      'mention' => 'You were mentioned',
      _ => 'New notification',
    };
  }

  factory NotificationItem.fromJson(Map<String, dynamic> json) {
    final rawPayload = json['payload'];
    final readRaw = json['read_at'] as String?;
    return NotificationItem(
      id: json['id'] as String,
      kind: (json['kind'] as String?) ?? 'general',
      actorId: json['actor_id'] as String?,
      entityType: json['entity_type'] as String?,
      entityId: json['entity_id'] as String?,
      payload: rawPayload is Map<String, dynamic>
          ? rawPayload
          : const <String, dynamic>{},
      readAt: readRaw != null ? DateTime.tryParse(readRaw) : null,
      createdAt:
          DateTime.tryParse((json['created_at'] as String?) ?? '') ??
          DateTime.now().toUtc(),
    );
  }
}

class NotificationsRepository {
  NotificationsRepository(this._client);

  final SupabaseClient _client;

  Future<List<NotificationItem>> fetchNotifications({int limit = 50}) async {
    final uid = _client.auth.currentUser?.id;
    if (uid == null) return const <NotificationItem>[];
    try {
      final rows = List<Map<String, dynamic>>.from(
        await _client
            .from('notifications')
            .select(
              'id, kind, actor_id, entity_type, entity_id, payload, read_at, created_at',
            )
            .eq('recipient_id', uid)
            .order('created_at', ascending: false)
            .limit(limit),
      );
      return rows.map(NotificationItem.fromJson).toList();
    } catch (e) {
      AppLogger.warn('NotifRepo', 'fetchNotifications failed', error: e);
      throw mapToAppException(e);
    }
  }

  Future<void> markAsRead(String id) async {
    try {
      await _client
          .from('notifications')
          .update(<String, dynamic>{
            'read_at': DateTime.now().toUtc().toIso8601String(),
          })
          .eq('id', id);
    } catch (e) {
      AppLogger.warn('NotifRepo', 'markAsRead failed', error: e);
    }
  }

  Future<void> markAllAsRead() async {
    final uid = _client.auth.currentUser?.id;
    if (uid == null) return;
    try {
      await _client
          .from('notifications')
          .update(<String, dynamic>{
            'read_at': DateTime.now().toUtc().toIso8601String(),
          })
          .eq('recipient_id', uid)
          .isFilter('read_at', null);
    } catch (e) {
      AppLogger.warn('NotifRepo', 'markAllAsRead failed', error: e);
    }
  }

  /// Registers a native FCM (Android) or APNs (iOS) device token in live
  /// `public.mobile_push_tokens` (`00129`). Ready for Firebase/APNs SDK hookup
  /// once project credentials are provisioned.
  Future<void> registerPushToken({
    required String token,
    String? appVersion,
    String locale = 'en',
  }) async {
    final uid = _client.auth.currentUser?.id;
    if (uid == null || token.trim().length < 16) return;
    final isIos = defaultTargetPlatform == TargetPlatform.iOS;
    try {
      await _client.from('mobile_push_tokens').upsert(
        <String, dynamic>{
          'user_id': uid,
          'platform': isIos ? 'ios' : 'android',
          'token_provider': isIos ? 'apns' : 'fcm',
          'token': token.trim(),
          'app_version': appVersion,
          'locale': locale,
          'is_active': true,
          'last_seen_at': DateTime.now().toUtc().toIso8601String(),
        },
        onConflict: 'user_id,token',
      );
    } catch (e) {
      AppLogger.warn('NotifRepo', 'registerPushToken failed', error: e);
    }
  }

  Future<void> deactivatePushToken(String token) async {
    final uid = _client.auth.currentUser?.id;
    if (uid == null) return;
    try {
      await _client
          .from('mobile_push_tokens')
          .update(<String, dynamic>{'is_active': false})
          .eq('user_id', uid)
          .eq('token', token.trim());
    } catch (e) {
      AppLogger.warn('NotifRepo', 'deactivatePushToken failed', error: e);
    }
  }
}

final notificationsRepositoryProvider = Provider<NotificationsRepository?>((
  ref,
) {
  final client = ref.watch(supabaseClientProvider);
  if (client == null) return null;
  return NotificationsRepository(client);
});
