import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../../../core/errors/app_exception.dart';
import '../../../core/logging/app_logger.dart';
import '../../../core/network/supabase_providers.dart';

/// UGC safety & moderation controls wired to live RPCs (`00124`
/// `submit_content_report`) and `public.blocks`.
class SafetyRepository {
  SafetyRepository(this._client);

  final SupabaseClient _client;

  Future<void> reportContent({
    required String targetType,
    required String targetId,
    required String reason,
    String? details,
  }) async {
    try {
      await _client.rpc(
        'submit_content_report',
        params: <String, dynamic>{
          'p_target_type': targetType,
          'p_target_id': targetId,
          'p_reason': reason,
          'p_details': details?.trim(),
        },
      );
    } catch (e) {
      AppLogger.warn('SafetyRepo', 'reportContent failed', error: e);
      throw mapToAppException(e);
    }
  }

  Future<void> blockUser(String targetUserId) async {
    final uid = _client.auth.currentUser?.id;
    if (uid == null || uid == targetUserId) return;
    try {
      await _client.from('blocks').upsert(<String, dynamic>{
        'blocker_id': uid,
        'blocked_id': targetUserId,
      });
    } catch (e) {
      AppLogger.warn('SafetyRepo', 'blockUser failed', error: e);
      throw mapToAppException(e);
    }
  }

  Future<void> unblockUser(String targetUserId) async {
    final uid = _client.auth.currentUser?.id;
    if (uid == null) return;
    try {
      await _client
          .from('blocks')
          .delete()
          .eq('blocker_id', uid)
          .eq('blocked_id', targetUserId);
    } catch (e) {
      AppLogger.warn('SafetyRepo', 'unblockUser failed', error: e);
      throw mapToAppException(e);
    }
  }
}

final safetyRepositoryProvider = Provider<SafetyRepository?>((ref) {
  final client = ref.watch(supabaseClientProvider);
  if (client == null) return null;
  return SafetyRepository(client);
});
