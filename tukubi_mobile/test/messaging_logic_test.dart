import 'package:flutter_test/flutter_test.dart';
import 'package:tukubi_mobile/features/messaging/data/messaging_repository.dart';
import 'package:tukubi_mobile/features/notifications/data/notifications_repository.dart';

void main() {
  group('Messaging pure logic', () {
    test('computeUnreadCount clamps negative sequences to zero', () {
      expect(computeUnreadCount(lastSequenceNumber: 12, myLastReadSequence: 7), 5);
      expect(computeUnreadCount(lastSequenceNumber: 7, myLastReadSequence: 7), 0);
      expect(computeUnreadCount(lastSequenceNumber: 5, myLastReadSequence: 9), 0);
    });

    test('aggregateMessageReactions uses profile_id and deduplicates', () {
      final result = aggregateMessageReactions(<Map<String, dynamic>>[
        {'emoji': '❤️', 'profile_id': 'u1'},
        {'emoji': '❤️', 'profile_id': 'u1'},
        {'emoji': '❤️', 'profile_id': 'u2'},
        {'emoji': '🔥', 'profile_id': 'u3'},
        {'emoji': '🔥', 'user_id': 'wrong_col_ignored'},
      ]);
      expect(result['❤️'], ['u1', 'u2']);
      expect(result['🔥'], ['u3']);
    });
  });

  group('NotificationItem.targetRoute', () {
    test('maps deep links cleanly without broken web routes', () {
      final msg = NotificationItem.fromJson(<String, dynamic>{
        'id': '1',
        'kind': 'message',
        'payload': {'conversation_id': 'conv-abc'},
        'created_at': '2026-12-19T00:00:00Z',
      });
      expect(msg.targetRoute, '/messages/conv-abc');

      final postComment = NotificationItem.fromJson(<String, dynamic>{
        'id': '2',
        'kind': 'comment',
        'entity_type': 'post',
        'entity_id': 'post-123',
        'created_at': '2026-12-19T00:00:00Z',
      });
      expect(postComment.targetRoute, '/post/post-123');

      final friend = NotificationItem.fromJson(<String, dynamic>{
        'id': '3',
        'kind': 'friend_request',
        'created_at': '2026-12-19T00:00:00Z',
      });
      expect(friend.targetRoute, '/friends');
    });
  });
}
