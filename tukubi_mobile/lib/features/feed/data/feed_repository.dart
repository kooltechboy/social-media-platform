import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';
import 'package:mime/mime.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:uuid/uuid.dart';

import '../../../core/errors/app_exception.dart';
import '../../../core/logging/app_logger.dart';
import '../../../core/network/supabase_providers.dart';
import '../../../shared/models/social_models.dart';

enum FeedMode { all, following, saved }

class FeedRepository {
  FeedRepository(this._client);

  final SupabaseClient _client;
  static const Uuid _uuid = Uuid();
  static const int defaultPageSize = 20;

  static const String _postSelect =
      'id, author_id, content, visibility, cultural_tags, media_urls, '
      'likes_count, comments_count, shares_count, created_at, is_official, '
      'community_id, page_id, post_status, is_hidden, deleted_at';

  Future<List<PostModel>> fetchFeed({
    FeedMode mode = FeedMode.all,
    int limit = defaultPageSize,
    DateTime? beforeCreatedAt,
    String? authorId,
    String? communityId,
  }) async {
    final currentUid = _client.auth.currentUser?.id;
    try {
      List<Map<String, dynamic>> rawPosts;

      if (mode == FeedMode.saved) {
        if (currentUid == null) return const <PostModel>[];
        final savedRows = await _client
            .from('saved_posts')
            .select('post_id, created_at')
            .eq('profile_id', currentUid)
            .order('created_at', ascending: false)
            .limit(limit);
        final postIds = savedRows
            .map((r) => r['post_id'] as String?)
            .whereType<String>()
            .toList();
        if (postIds.isEmpty) return const <PostModel>[];
        rawPosts = List<Map<String, dynamic>>.from(
          await _client
              .from('posts')
              .select(_postSelect)
              .inFilter('id', postIds)
              .isFilter('deleted_at', null)
              .eq('is_hidden', false)
              .order('created_at', ascending: false),
        );
      } else {
        var query = _client
            .from('posts')
            .select(_postSelect)
            .isFilter('deleted_at', null)
            .eq('is_hidden', false);

        if (authorId != null) {
          query = query.eq('author_id', authorId);
        }
        if (communityId != null) {
          query = query.eq('community_id', communityId);
        }
        if (mode == FeedMode.following && currentUid != null) {
          final follows = await _client
              .from('follows')
              .select('following_id')
              .eq('follower_id', currentUid);
          final ids = <String>{
            currentUid,
            ...follows
                .map((r) => r['following_id'] as String?)
                .whereType<String>(),
          }.toList();
          query = query.inFilter('author_id', ids);
        }
        if (beforeCreatedAt != null) {
          query = query.lt('created_at', beforeCreatedAt.toUtc().toIso8601String());
        }
        rawPosts = List<Map<String, dynamic>>.from(
          await query.order('created_at', ascending: false).limit(limit),
        );
      }

      return await _hydratePosts(rawPosts, currentUid);
    } catch (e) {
      AppLogger.warn('FeedRepo', 'fetchFeed failed', error: e);
      throw mapToAppException(e);
    }
  }

  Future<PostModel?> fetchPostById(String postId) async {
    final currentUid = _client.auth.currentUser?.id;
    try {
      final row = await _client
          .from('posts')
          .select(_postSelect)
          .eq('id', postId)
          .isFilter('deleted_at', null)
          .maybeSingle();
      if (row == null) return null;
      final hydrated = await _hydratePosts([row], currentUid);
      return hydrated.isEmpty ? null : hydrated.first;
    } catch (e) {
      AppLogger.warn('FeedRepo', 'fetchPostById failed', error: e);
      throw mapToAppException(e);
    }
  }

  Future<List<PostModel>> _hydratePosts(
    List<Map<String, dynamic>> rows,
    String? currentUid,
  ) async {
    if (rows.isEmpty) return const <PostModel>[];

    final postIds = rows.map((r) => r['id'] as String).toList();
    final authorIds = rows
        .map((r) => r['author_id'] as String?)
        .whereType<String>()
        .toSet()
        .toList();

    final authorsFuture = authorIds.isEmpty
        ? Future.value(<Map<String, dynamic>>[])
        : _client
              .from('profiles')
              .select('id, username, display_name, avatar_url, is_verified')
              .inFilter('id', authorIds)
              .then((v) => List<Map<String, dynamic>>.from(v));

    final mediaFuture = _client
        .from('post_media')
        .select(
          'id, post_id, storage_path, media_kind, media_url, media_type, '
          'position, thumbnail_url, aspect_ratio, alt_text',
        )
        .inFilter('post_id', postIds)
        .order('position', ascending: true)
        .then((v) => List<Map<String, dynamic>>.from(v));

    final likesFuture = currentUid == null
        ? Future.value(<String>{})
        : _client
              .from('post_reactions')
              .select('post_id')
              .eq('profile_id', currentUid)
              .inFilter('post_id', postIds)
              .then(
                (v) => v
                    .map((r) => r['post_id'] as String?)
                    .whereType<String>()
                    .toSet(),
              );

    final savesFuture = currentUid == null
        ? Future.value(<String>{})
        : _client
              .from('saved_posts')
              .select('post_id')
              .eq('profile_id', currentUid)
              .inFilter('post_id', postIds)
              .then(
                (v) => v
                    .map((r) => r['post_id'] as String?)
                    .whereType<String>()
                    .toSet(),
              );

    final results = await Future.wait<dynamic>([
      authorsFuture,
      mediaFuture,
      likesFuture,
      savesFuture,
    ]);

    final authorRows = results[0] as List<Map<String, dynamic>>;
    final mediaRows = results[1] as List<Map<String, dynamic>>;
    final likedIds = results[2] as Set<String>;
    final savedIds = results[3] as Set<String>;

    final authorMap = <String, AuthorPreview>{
      for (final row in authorRows)
        row['id'] as String: AuthorPreview.fromJson(row),
    };

    final mediaMap = <String, List<PostMediaItem>>{};
    for (final m in mediaRows) {
      final pid = m['post_id'] as String?;
      if (pid == null) continue;
      final item = PostMediaItem.fromJson(m);
      if (item.url.isEmpty) continue;
      mediaMap.putIfAbsent(pid, () => <PostMediaItem>[]).add(item);
    }

    return rows.map((row) {
      final id = row['id'] as String;
      final authorId = (row['author_id'] as String?) ?? '';
      final mediaList = mediaMap[id] ?? _fallbackLegacyMedia(row, id);
      final rawTags = row['cultural_tags'];
      final tags = rawTags is List
          ? rawTags.map((t) => t.toString()).toList()
          : const <String>[];

      return PostModel(
        id: id,
        authorId: authorId,
        author:
            authorMap[authorId] ??
            AuthorPreview(id: authorId, displayName: 'TUKUBI Member'),
        content: (row['content'] as String?) ?? '',
        visibility: (row['visibility'] as String?) ?? 'public',
        createdAt:
            DateTime.tryParse((row['created_at'] as String?) ?? '') ??
            DateTime.now().toUtc(),
        media: mediaList,
        likesCount: (row['likes_count'] as num?)?.toInt() ?? 0,
        commentsCount: (row['comments_count'] as num?)?.toInt() ?? 0,
        sharesCount: (row['shares_count'] as num?)?.toInt() ?? 0,
        isOfficial: row['is_official'] == true,
        isLikedByMe: likedIds.contains(id),
        isSavedByMe: savedIds.contains(id),
        communityId: row['community_id'] as String?,
        pageId: row['page_id'] as String?,
        culturalTags: tags,
      );
    }).toList();
  }

  List<PostMediaItem> _fallbackLegacyMedia(
    Map<String, dynamic> row,
    String postId,
  ) {
    final legacy = row['media_urls'];
    if (legacy is! List) return const <PostMediaItem>[];
    final items = <PostMediaItem>[];
    for (var i = 0; i < legacy.length; i++) {
      final url = legacy[i]?.toString().trim() ?? '';
      if (url.isNotEmpty) {
        items.add(
          PostMediaItem(
            id: '${postId}_legacy_$i',
            url: url,
            mediaKind: 'image',
            position: i,
          ),
        );
      }
    }
    return items;
  }

  Future<void> toggleLike({
    required String postId,
    required bool currentlyLiked,
  }) async {
    final uid = _client.auth.currentUser?.id;
    if (uid == null) {
      throw const AuthFailureException('Sign in to react to posts.');
    }
    try {
      if (currentlyLiked) {
        await _client
            .from('post_reactions')
            .delete()
            .eq('post_id', postId)
            .eq('profile_id', uid);
      } else {
        // Write both user_id and profile_id for web/mobile compatibility.
        await _client.from('post_reactions').upsert(<String, dynamic>{
          'post_id': postId,
          'user_id': uid,
          'profile_id': uid,
          'reaction_type': 'like',
        });
      }
    } catch (e) {
      AppLogger.warn('FeedRepo', 'toggleLike failed', error: e);
      throw mapToAppException(e);
    }
  }

  Future<void> toggleSave({
    required String postId,
    required bool currentlySaved,
  }) async {
    final uid = _client.auth.currentUser?.id;
    if (uid == null) {
      throw const AuthFailureException('Sign in to save posts.');
    }
    try {
      if (currentlySaved) {
        await _client
            .from('saved_posts')
            .delete()
            .eq('post_id', postId)
            .eq('profile_id', uid);
      } else {
        await _client.from('saved_posts').upsert(<String, dynamic>{
          'post_id': postId,
          'profile_id': uid,
        });
      }
    } catch (e) {
      AppLogger.warn('FeedRepo', 'toggleSave failed', error: e);
      throw mapToAppException(e);
    }
  }

  Future<List<CommentModel>> fetchComments(String postId) async {
    try {
      final rows = List<Map<String, dynamic>>.from(
        await _client
            .from('comments')
            .select('id, post_id, author_id, content, parent_id, created_at')
            .eq('post_id', postId)
            .eq('is_hidden', false)
            .order('created_at', ascending: true)
            .limit(200),
      );
      if (rows.isEmpty) return const <CommentModel>[];
      final authorIds = rows
          .map((r) => r['author_id'] as String?)
          .whereType<String>()
          .toSet()
          .toList();
      final authorRows = List<Map<String, dynamic>>.from(
        await _client
            .from('profiles')
            .select('id, username, display_name, avatar_url, is_verified')
            .inFilter('id', authorIds),
      );
      final authorMap = <String, AuthorPreview>{
        for (final a in authorRows)
          a['id'] as String: AuthorPreview.fromJson(a),
      };
      return rows.map((r) {
        final aid = (r['author_id'] as String?) ?? '';
        return CommentModel(
          id: r['id'] as String,
          postId: r['post_id'] as String,
          authorId: aid,
          author:
              authorMap[aid] ?? AuthorPreview(id: aid, displayName: 'Member'),
          content: (r['content'] as String?) ?? '',
          parentId: r['parent_id'] as String?,
          createdAt:
              DateTime.tryParse((r['created_at'] as String?) ?? '') ??
              DateTime.now().toUtc(),
        );
      }).toList();
    } catch (e) {
      AppLogger.warn('FeedRepo', 'fetchComments failed', error: e);
      throw mapToAppException(e);
    }
  }

  Future<CommentModel> addComment({
    required String postId,
    required String content,
    String? parentId,
  }) async {
    final uid = _client.auth.currentUser?.id;
    if (uid == null) {
      throw const AuthFailureException('Sign in to comment.');
    }
    try {
      final inserted = await _client
          .from('comments')
          .insert(<String, dynamic>{
            'post_id': postId,
            'author_id': uid,
            'created_by_user_id': uid,
            'publisher_type': 'personal',
            'content': content.trim(),
            'parent_id': parentId,
          })
          .select('id, post_id, author_id, content, parent_id, created_at')
          .single();

      final profile = await _client
          .from('profiles')
          .select('id, username, display_name, avatar_url, is_verified')
          .eq('id', uid)
          .maybeSingle();

      return CommentModel(
        id: inserted['id'] as String,
        postId: inserted['post_id'] as String,
        authorId: uid,
        author: profile != null
            ? AuthorPreview.fromJson(profile)
            : AuthorPreview(id: uid, displayName: 'You'),
        content: (inserted['content'] as String?) ?? '',
        parentId: inserted['parent_id'] as String?,
        createdAt:
            DateTime.tryParse((inserted['created_at'] as String?) ?? '') ??
            DateTime.now().toUtc(),
      );
    } catch (e) {
      AppLogger.warn('FeedRepo', 'addComment failed', error: e);
      throw mapToAppException(e);
    }
  }

  Future<String> publishPost({
    required String content,
    required String visibility,
    List<XFile> imageFiles = const <XFile>[],
    String? communityId,
    String? idempotencyKey,
  }) async {
    final uid = _client.auth.currentUser?.id;
    if (uid == null) {
      throw const AuthFailureException('Sign in to publish posts.');
    }
    final key = idempotencyKey ?? _uuid.v4();
    try {
      final uploadedUrls = <String>[];
      final uploadedPaths = <String>[];

      for (final file in imageFiles) {
        final mimeType = file.mimeType ?? lookupMimeType(file.name) ?? 'image/jpeg';
        final ext = file.name.contains('.')
            ? file.name.split('.').last.toLowerCase()
            : 'jpg';
        final objectPath = '$uid/${_uuid.v4()}.$ext';
        final bytes = await file.readAsBytes();
        await _client.storage
            .from('post-media')
            .uploadBinary(
              objectPath,
              bytes,
              fileOptions: FileOptions(contentType: mimeType, upsert: false),
            );
        final publicUrl = _client.storage
            .from('post-media')
            .getPublicUrl(objectPath);
        uploadedPaths.add(objectPath);
        uploadedUrls.add(publicUrl);
      }

      final postRow = await _client
          .from('posts')
          .insert(<String, dynamic>{
            'author_id': uid,
            'created_by_user_id': uid,
            'publisher_type': communityId != null ? 'community' : 'personal',
            'community_id': communityId,
            'content': content.trim(),
            'visibility': visibility,
            'post_status': 'published',
            'idempotency_key': key,
            'media_urls': uploadedUrls,
          })
          .select('id')
          .single();

      final postId = postRow['id'] as String;

      // Dual-column write per migration 00121 compatibility requirement.
      for (var i = 0; i < uploadedUrls.length; i++) {
        await _client.from('post_media').insert(<String, dynamic>{
          'post_id': postId,
          'storage_path': uploadedPaths[i],
          'media_kind': 'image',
          'media_url': uploadedUrls[i],
          'media_type': 'image',
          'position': i,
        });
      }

      return postId;
    } catch (e) {
      AppLogger.warn('FeedRepo', 'publishPost failed', error: e);
      throw mapToAppException(e);
    }
  }

  Future<void> deletePost(String postId) async {
    final uid = _client.auth.currentUser?.id;
    if (uid == null) return;
    try {
      await _client
          .from('posts')
          .update(<String, dynamic>{
            'deleted_at': DateTime.now().toUtc().toIso8601String(),
          })
          .eq('id', postId)
          .eq('author_id', uid);
    } catch (e) {
      AppLogger.warn('FeedRepo', 'deletePost failed', error: e);
      throw mapToAppException(e);
    }
  }
}

final feedRepositoryProvider = Provider<FeedRepository?>((ref) {
  final client = ref.watch(supabaseClientProvider);
  if (client == null) return null;
  return FeedRepository(client);
});
