import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../../../core/errors/app_exception.dart';
import '../../../core/logging/app_logger.dart';
import '../../../core/network/supabase_providers.dart';
import '../../../shared/models/social_models.dart';

/// Strips PostgREST filter metacharacters before building `.or()` expressions.
String sanitizeSearchTerm(String raw) {
  return raw.replaceAll(RegExp(r'[,()%*\\]'), ' ').trim();
}

class ExploreRepository {
  ExploreRepository(this._client);

  final SupabaseClient _client;

  Future<List<AuthorPreview>> searchPeople(String query, {int limit = 25}) async {
    try {
      final clean = sanitizeSearchTerm(query);
      var req = _client
          .from('profiles')
          .select('id, username, display_name, avatar_url, is_verified, bio')
          .eq('status', 'active');
      if (clean.isNotEmpty) {
        req = req.or('display_name.ilike.%$clean%,username.ilike.%$clean%');
      } else {
        req = req.eq('discoverable_by_name', true);
      }
      final rows = List<Map<String, dynamic>>.from(
        await req.order('is_verified', ascending: false).limit(limit),
      );
      return rows.map(AuthorPreview.fromJson).toList();
    } catch (e) {
      AppLogger.warn('ExploreRepo', 'searchPeople failed', error: e);
      throw mapToAppException(e);
    }
  }

  Future<List<CommunityModel>> searchCommunities(
    String query, {
    int limit = 25,
  }) async {
    final uid = _client.auth.currentUser?.id;
    try {
      final clean = sanitizeSearchTerm(query);
      var req = _client
          .from('communities')
          .select(
            'id, name, slug, description, avatar_url, member_count, join_policy',
          )
          .eq('is_archived', false);
      if (clean.isNotEmpty) {
        req = req.or('name.ilike.%$clean%,description.ilike.%$clean%');
      }
      final rows = List<Map<String, dynamic>>.from(
        await req.order('member_count', ascending: false).limit(limit),
      );

      final joinedIds = <String>{};
      if (uid != null && rows.isNotEmpty) {
        final memberships = await _client
            .from('community_members')
            .select('community_id')
            .eq('profile_id', uid)
            .eq('membership_status', 'active');
        for (final m in memberships) {
          final cid = m['community_id'] as String?;
          if (cid != null) joinedIds.add(cid);
        }
      }

      return rows
          .map(
            (r) => CommunityModel.fromJson(
              r,
              isJoined: joinedIds.contains(r['id'] as String),
            ),
          )
          .toList();
    } catch (e) {
      AppLogger.warn('ExploreRepo', 'searchCommunities failed', error: e);
      throw mapToAppException(e);
    }
  }

  Future<void> toggleCommunityMembership({
    required String communityId,
    required bool currentlyJoined,
  }) async {
    final uid = _client.auth.currentUser?.id;
    if (uid == null) {
      throw const AuthFailureException('Sign in to join communities.');
    }
    try {
      if (currentlyJoined) {
        await _client
            .from('community_members')
            .delete()
            .eq('community_id', communityId)
            .eq('profile_id', uid);
      } else {
        await _client.from('community_members').upsert(<String, dynamic>{
          'community_id': communityId,
          'profile_id': uid,
          'membership_status': 'active',
        });
      }
    } catch (e) {
      AppLogger.warn('ExploreRepo', 'toggleCommunityMembership failed', error: e);
      throw mapToAppException(e);
    }
  }

  Future<List<BusinessPageModel>> searchPages(
    String query, {
    int limit = 25,
  }) async {
    final uid = _client.auth.currentUser?.id;
    try {
      final clean = sanitizeSearchTerm(query);
      var req = _client
          .from('businesses')
          .select(
            'id, name, slug, category, description, avatar_url, logo_url, is_verified',
          )
          .eq('is_archived', false)
          .isFilter('deleted_at', null);
      if (clean.isNotEmpty) {
        req = req.or('name.ilike.%$clean%,category.ilike.%$clean%,description.ilike.%$clean%');
      }
      final rows = List<Map<String, dynamic>>.from(
        await req.order('is_verified', ascending: false).limit(limit),
      );

      final followedIds = <String>{};
      if (uid != null && rows.isNotEmpty) {
        final follows = await _client
            .from('page_followers')
            .select('page_id')
            .eq('user_id', uid);
        for (final f in follows) {
          final pid = f['page_id'] as String?;
          if (pid != null) followedIds.add(pid);
        }
      }

      return rows
          .map(
            (r) => BusinessPageModel.fromJson(
              r,
              isFollowing: followedIds.contains(r['id'] as String),
            ),
          )
          .toList();
    } catch (e) {
      AppLogger.warn('ExploreRepo', 'searchPages failed', error: e);
      throw mapToAppException(e);
    }
  }

  Future<bool> togglePageFollow(String pageId) async {
    try {
      final result = await _client.rpc(
        'toggle_page_follow',
        params: <String, dynamic>{'p_page_id': pageId},
      );
      return result == true;
    } catch (e) {
      AppLogger.warn('ExploreRepo', 'togglePageFollow failed', error: e);
      throw mapToAppException(e);
    }
  }
}

final exploreRepositoryProvider = Provider<ExploreRepository?>((ref) {
  final client = ref.watch(supabaseClientProvider);
  if (client == null) return null;
  return ExploreRepository(client);
});
