import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';
import 'package:mime/mime.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:uuid/uuid.dart';

import '../../../core/errors/app_exception.dart';
import '../../../core/logging/app_logger.dart';
import '../../../core/network/supabase_providers.dart';
import '../../../shared/models/social_models.dart';

class FullProfile {
  const FullProfile({
    required this.id,
    required this.displayName,
    this.username,
    this.bio,
    this.avatarUrl,
    this.coverUrl,
    this.website,
    this.country,
    this.isVerified = false,
    this.isOfficial = false,
    this.isPrivate = false,
    this.status = 'active',
  });

  final String id;
  final String displayName;
  final String? username;
  final String? bio;
  final String? avatarUrl;
  final String? coverUrl;
  final String? website;
  final String? country;
  final bool isVerified;
  final bool isOfficial;
  final bool isPrivate;
  final String status;

  factory FullProfile.fromJson(Map<String, dynamic> json) {
    final display = (json['display_name'] as String?)?.trim();
    final handle = (json['username'] as String?)?.trim();
    return FullProfile(
      id: json['id'] as String,
      displayName: (display != null && display.isNotEmpty)
          ? display
          : (handle ?? 'TUKUBI Member'),
      username: handle,
      bio: json['bio'] as String?,
      avatarUrl: json['avatar_url'] as String?,
      coverUrl:
          (json['cover_url'] as String?) ?? (json['banner_url'] as String?),
      website: json['website'] as String?,
      country: json['country'] as String?,
      isVerified: json['is_verified'] == true,
      isOfficial: json['is_official'] == true,
      isPrivate: json['is_private'] == true,
      status: (json['status'] as String?) ?? 'active',
    );
  }
}

class ProfileRepository {
  ProfileRepository(this._client);

  final SupabaseClient _client;
  static const Uuid _uuid = Uuid();

  static const String _select =
      'id, username, display_name, bio, avatar_url, cover_url, banner_url, '
      'website, country, is_verified, is_official, is_private, status';

  Future<FullProfile?> fetchProfile(String userId) async {
    try {
      final row = await _client
          .from('profiles')
          .select(_select)
          .eq('id', userId)
          .maybeSingle();
      if (row == null) return null;
      return FullProfile.fromJson(row);
    } catch (e) {
      AppLogger.warn('ProfileRepo', 'fetchProfile failed', error: e);
      throw mapToAppException(e);
    }
  }

  Future<String> uploadAvatar(XFile file) async {
    final uid = _client.auth.currentUser?.id;
    if (uid == null) throw const AuthFailureException('Sign in required.');
    try {
      final mimeType = file.mimeType ?? lookupMimeType(file.name) ?? 'image/jpeg';
      final ext = file.name.contains('.')
          ? file.name.split('.').last.toLowerCase()
          : 'jpg';
      final path = '$uid/avatar_${_uuid.v4()}.$ext';
      final bytes = await file.readAsBytes();
      await _client.storage
          .from('avatars')
          .uploadBinary(
            path,
            bytes,
            fileOptions: FileOptions(contentType: mimeType, upsert: true),
          );
      return _client.storage.from('avatars').getPublicUrl(path);
    } catch (e) {
      AppLogger.warn('ProfileRepo', 'uploadAvatar failed', error: e);
      throw mapToAppException(e);
    }
  }

  Future<void> updateProfile({
    required String displayName,
    String? username,
    String? bio,
    String? website,
    String? country,
    String? avatarUrl,
  }) async {
    final uid = _client.auth.currentUser?.id;
    if (uid == null) throw const AuthFailureException('Sign in required.');
    try {
      final payload = <String, dynamic>{
        'display_name': displayName.trim(),
        'bio': bio?.trim(),
        'website': website?.trim(),
        'country': country?.trim(),
        'updated_at': DateTime.now().toUtc().toIso8601String(),
      };
      if (username != null && username.trim().isNotEmpty) {
        payload['username'] = username.trim().toLowerCase();
      }
      if (avatarUrl != null && avatarUrl.isNotEmpty) {
        payload['avatar_url'] = avatarUrl;
      }
      await _client.from('profiles').update(payload).eq('id', uid);
    } catch (e) {
      AppLogger.warn('ProfileRepo', 'updateProfile failed', error: e);
      throw mapToAppException(e);
    }
  }

  Future<(FriendshipRelation, String?)> getFriendshipStatus(
    String targetUserId,
  ) async {
    final uid = _client.auth.currentUser?.id;
    if (uid == null || uid == targetUserId) {
      return (FriendshipRelation.none, null);
    }
    try {
      final row = await _client
          .from('friendships')
          .select('id, requester_id, addressee_id, status')
          .or(
            'and(requester_id.eq.$uid,addressee_id.eq.$targetUserId),'
            'and(requester_id.eq.$targetUserId,addressee_id.eq.$uid)',
          )
          .limit(1)
          .maybeSingle();
      if (row == null) return (FriendshipRelation.none, null);
      final id = row['id'] as String;
      final status = (row['status'] as String?) ?? 'pending';
      if (status == 'accepted') return (FriendshipRelation.accepted, id);
      if (row['requester_id'] == uid) {
        return (FriendshipRelation.outgoingPending, id);
      }
      return (FriendshipRelation.incomingPending, id);
    } catch (e) {
      AppLogger.warn('ProfileRepo', 'getFriendshipStatus failed', error: e);
      return (FriendshipRelation.none, null);
    }
  }

  Future<void> sendFriendRequest(String targetUserId) async {
    final uid = _client.auth.currentUser?.id;
    if (uid == null) throw const AuthFailureException('Sign in required.');
    try {
      await _client.from('friendships').insert(<String, dynamic>{
        'requester_id': uid,
        'addressee_id': targetUserId,
        'status': 'pending',
      });
    } catch (e) {
      throw mapToAppException(e);
    }
  }

  Future<void> acceptFriendRequest(String friendshipId) async {
    try {
      await _client
          .from('friendships')
          .update(<String, dynamic>{
            'status': 'accepted',
            'updated_at': DateTime.now().toUtc().toIso8601String(),
          })
          .eq('id', friendshipId);
    } catch (e) {
      throw mapToAppException(e);
    }
  }

  Future<void> removeFriendship(String friendshipId) async {
    try {
      await _client.from('friendships').delete().eq('id', friendshipId);
    } catch (e) {
      throw mapToAppException(e);
    }
  }

  Future<List<FriendshipRecord>> fetchFriendships() async {
    final uid = _client.auth.currentUser?.id;
    if (uid == null) return const <FriendshipRecord>[];
    try {
      final rows = List<Map<String, dynamic>>.from(
        await _client
            .from('friendships')
            .select('id, requester_id, addressee_id, status')
            .or('requester_id.eq.$uid,addressee_id.eq.$uid')
            .inFilter('status', ['pending', 'accepted'])
            .order('updated_at', ascending: false),
      );
      if (rows.isEmpty) return const <FriendshipRecord>[];

      final otherIds = rows
          .map(
            (r) => r['requester_id'] == uid
                ? r['addressee_id'] as String
                : r['requester_id'] as String,
          )
          .toSet()
          .toList();

      final profileRows = List<Map<String, dynamic>>.from(
        await _client
            .from('profiles')
            .select('id, username, display_name, avatar_url, is_verified')
            .inFilter('id', otherIds),
      );
      final map = <String, AuthorPreview>{
        for (final p in profileRows)
          p['id'] as String: AuthorPreview.fromJson(p),
      };

      return rows.map((r) {
        final isIncoming = r['addressee_id'] == uid;
        final otherId = isIncoming
            ? r['requester_id'] as String
            : r['addressee_id'] as String;
        return FriendshipRecord(
          id: r['id'] as String,
          otherUser:
              map[otherId] ??
              AuthorPreview(id: otherId, displayName: 'TUKUBI Member'),
          status: (r['status'] as String?) ?? 'pending',
          isIncoming: isIncoming,
        );
      }).toList();
    } catch (e) {
      AppLogger.warn('ProfileRepo', 'fetchFriendships failed', error: e);
      throw mapToAppException(e);
    }
  }
}

final profileRepositoryProvider = Provider<ProfileRepository?>((ref) {
  final client = ref.watch(supabaseClientProvider);
  if (client == null) return null;
  return ProfileRepository(client);
});
