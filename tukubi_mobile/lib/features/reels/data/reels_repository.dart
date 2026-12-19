import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';
import 'package:mime/mime.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:uuid/uuid.dart';

import '../../../core/errors/app_exception.dart';
import '../../../core/logging/app_logger.dart';
import '../../../core/network/supabase_providers.dart';
import '../../../shared/models/social_models.dart';

class ReelVideo {
  const ReelVideo({
    required this.id,
    required this.creatorId,
    required this.creator,
    required this.title,
    required this.videoUrl,
    required this.createdAt,
    this.thumbnailUrl,
    this.durationSeconds = 0,
    this.likesCount = 0,
    this.commentsCount = 0,
    this.sharesCount = 0,
    this.viewCount = 0,
    this.isLikedByMe = false,
    this.category,
  });

  final String id;
  final String creatorId;
  final AuthorPreview creator;
  final String title;
  final String videoUrl;
  final String? thumbnailUrl;
  final int durationSeconds;
  final int likesCount;
  final int commentsCount;
  final int sharesCount;
  final int viewCount;
  final bool isLikedByMe;
  final String? category;
  final DateTime createdAt;

  ReelVideo copyWith({bool? isLikedByMe, int? likesCount}) {
    return ReelVideo(
      id: id,
      creatorId: creatorId,
      creator: creator,
      title: title,
      videoUrl: videoUrl,
      thumbnailUrl: thumbnailUrl,
      durationSeconds: durationSeconds,
      likesCount: likesCount ?? this.likesCount,
      commentsCount: commentsCount,
      sharesCount: sharesCount,
      viewCount: viewCount,
      isLikedByMe: isLikedByMe ?? this.isLikedByMe,
      category: category,
      createdAt: createdAt,
    );
  }
}

/// Returns indices of video controllers to keep alive (max 3: prev, current, next).
Set<int> activeReelControllerIndices(int currentIndex, int totalCount) {
  if (totalCount <= 0) return const <int>{};
  final result = <int>{};
  for (var i = currentIndex - 1; i <= currentIndex + 1; i++) {
    if (i >= 0 && i < totalCount) result.add(i);
  }
  return result;
}

class ReelsRepository {
  ReelsRepository(this._client);

  final SupabaseClient _client;
  static const Uuid _uuid = Uuid();

  Future<List<ReelVideo>> fetchReels({int limit = 20}) async {
    final uid = _client.auth.currentUser?.id;
    try {
      final rows = List<Map<String, dynamic>>.from(
        await _client
            .from('videos')
            .select(
              'id, creator_id, title, video_kind, storage_path, thumbnail_path, '
              'duration_seconds, view_count, likes_count, comments_count, '
              'shares_count, category, created_at',
            )
            .inFilter('video_kind', ['reel', 'short'])
            .eq('moderation_status', 'approved')
            .order('created_at', ascending: false)
            .limit(limit),
      );
      if (rows.isEmpty) return const <ReelVideo>[];

      final creatorIds = rows
          .map((r) => r['creator_id'] as String?)
          .whereType<String>()
          .toSet()
          .toList();
      final videoIds = rows.map((r) => r['id'] as String).toList();

      final creatorRows = List<Map<String, dynamic>>.from(
        await _client
            .from('profiles')
            .select('id, username, display_name, avatar_url, is_verified')
            .inFilter('id', creatorIds),
      );
      final creatorMap = <String, AuthorPreview>{
        for (final c in creatorRows)
          c['id'] as String: AuthorPreview.fromJson(c),
      };

      final likedIds = <String>{};
      if (uid != null) {
        final likes = await _client
            .from('video_likes')
            .select('video_id')
            .eq('profile_id', uid)
            .inFilter('video_id', videoIds);
        for (final l in likes) {
          final vid = l['video_id'] as String?;
          if (vid != null) likedIds.add(vid);
        }
      }

      return rows.map((r) {
        final id = r['id'] as String;
        final cid = (r['creator_id'] as String?) ?? '';
        final rawPath = (r['storage_path'] as String?) ?? '';
        final url = rawPath.startsWith('http')
            ? rawPath
            : _client.storage.from('video-uploads').getPublicUrl(rawPath);
        return ReelVideo(
          id: id,
          creatorId: cid,
          creator:
              creatorMap[cid] ??
              AuthorPreview(id: cid, displayName: 'Creator'),
          title: (r['title'] as String?) ?? '',
          videoUrl: url,
          thumbnailUrl: r['thumbnail_path'] as String?,
          durationSeconds: (r['duration_seconds'] as num?)?.toInt() ?? 0,
          likesCount: (r['likes_count'] as num?)?.toInt() ?? 0,
          commentsCount: (r['comments_count'] as num?)?.toInt() ?? 0,
          sharesCount: (r['shares_count'] as num?)?.toInt() ?? 0,
          viewCount: (r['view_count'] as num?)?.toInt() ?? 0,
          isLikedByMe: likedIds.contains(id),
          category: r['category'] as String?,
          createdAt:
              DateTime.tryParse((r['created_at'] as String?) ?? '') ??
              DateTime.now().toUtc(),
        );
      }).toList();
    } catch (e) {
      AppLogger.warn('ReelsRepo', 'fetchReels failed', error: e);
      throw mapToAppException(e);
    }
  }

  /// Uses dedicated `public.video_likes` table (migration 00130) with atomic
  /// DB trigger — fixes web `video_views.completed` overloading bug.
  Future<void> toggleLike({
    required String videoId,
    required bool currentlyLiked,
  }) async {
    final uid = _client.auth.currentUser?.id;
    if (uid == null) throw const AuthFailureException('Sign in to like reels.');
    try {
      if (currentlyLiked) {
        await _client
            .from('video_likes')
            .delete()
            .eq('video_id', videoId)
            .eq('profile_id', uid);
      } else {
        await _client.from('video_likes').upsert(<String, dynamic>{
          'video_id': videoId,
          'profile_id': uid,
        });
      }
    } catch (e) {
      AppLogger.warn('ReelsRepo', 'toggleLike failed', error: e);
      throw mapToAppException(e);
    }
  }

  /// Uploads video strictly into owner folder prefix (enforced by 00128!).
  Future<void> uploadReel({
    required XFile videoFile,
    required String title,
    String category = 'general',
    int durationSeconds = 15,
  }) async {
    final uid = _client.auth.currentUser?.id;
    if (uid == null) throw const AuthFailureException('Sign in required.');
    try {
      final ext = videoFile.name.contains('.')
          ? videoFile.name.split('.').last.toLowerCase()
          : 'mp4';
      final mimeType =
          videoFile.mimeType ?? lookupMimeType(videoFile.name) ?? 'video/mp4';
      final objectPath = '$uid/reel_${_uuid.v4()}.$ext';
      final bytes = await videoFile.readAsBytes();
      await _client.storage
          .from('video-uploads')
          .uploadBinary(
            objectPath,
            bytes,
            fileOptions: FileOptions(contentType: mimeType, upsert: false),
          );
      final publicUrl = _client.storage
          .from('video-uploads')
          .getPublicUrl(objectPath);

      await _client.from('videos').insert(<String, dynamic>{
        'creator_id': uid,
        'title': title.trim(),
        'video_kind': 'reel',
        'storage_path': publicUrl,
        'duration_seconds': durationSeconds,
        'visibility': 'public',
        'category': category,
      });
    } catch (e) {
      AppLogger.warn('ReelsRepo', 'uploadReel failed', error: e);
      throw mapToAppException(e);
    }
  }
}

final reelsRepositoryProvider = Provider<ReelsRepository?>((ref) {
  final client = ref.watch(supabaseClientProvider);
  if (client == null) return null;
  return ReelsRepository(client);
});
