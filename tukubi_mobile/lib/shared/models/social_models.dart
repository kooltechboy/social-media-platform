/// Immutable domain models mirroring verified live Postgres 17 columns
/// on Supabase project `qixlaqwohhrynownvqwp`.
class AuthorPreview {
  const AuthorPreview({
    required this.id,
    required this.displayName,
    this.username,
    this.avatarUrl,
    this.isVerified = false,
    this.bio,
  });

  final String id;
  final String displayName;
  final String? username;
  final String? avatarUrl;
  final bool isVerified;
  final String? bio;

  factory AuthorPreview.fromJson(Map<String, dynamic> json) {
    final display = (json['display_name'] as String?)?.trim();
    final handle = (json['username'] as String?)?.trim();
    return AuthorPreview(
      id: json['id'] as String,
      displayName: (display != null && display.isNotEmpty)
          ? display
          : (handle != null && handle.isNotEmpty)
          ? handle
          : 'TUKUBI Member',
      username: handle,
      avatarUrl: json['avatar_url'] as String?,
      isVerified: json['is_verified'] == true,
      bio: json['bio'] as String?,
    );
  }
}

class PostMediaItem {
  const PostMediaItem({
    required this.id,
    required this.url,
    required this.mediaKind,
    this.position = 0,
    this.thumbnailUrl,
    this.aspectRatio,
    this.altText,
  });

  final String id;
  final String url;
  final String mediaKind; // 'image' | 'video'
  final int position;
  final String? thumbnailUrl;
  final double? aspectRatio;
  final String? altText;

  bool get isVideo => mediaKind.toLowerCase() == 'video';

  factory PostMediaItem.fromJson(Map<String, dynamic> json) {
    final rawUrl =
        (json['media_url'] as String?) ??
        (json['storage_path'] as String?) ??
        '';
    final kind =
        (json['media_kind'] as String?) ??
        (json['media_type'] as String?) ??
        'image';
    final rawAspect = json['aspect_ratio'];
    return PostMediaItem(
      id: (json['id'] as String?) ?? rawUrl,
      url: rawUrl,
      mediaKind: kind,
      position: (json['position'] as num?)?.toInt() ?? 0,
      thumbnailUrl: json['thumbnail_url'] as String?,
      aspectRatio: rawAspect is num ? rawAspect.toDouble() : null,
      altText: json['alt_text'] as String?,
    );
  }
}

class PostModel {
  const PostModel({
    required this.id,
    required this.authorId,
    required this.author,
    required this.content,
    required this.visibility,
    required this.createdAt,
    this.media = const <PostMediaItem>[],
    this.likesCount = 0,
    this.commentsCount = 0,
    this.sharesCount = 0,
    this.isOfficial = false,
    this.isLikedByMe = false,
    this.isSavedByMe = false,
    this.communityId,
    this.pageId,
    this.culturalTags = const <String>[],
  });

  final String id;
  final String authorId;
  final AuthorPreview author;
  final String content;
  final String visibility;
  final DateTime createdAt;
  final List<PostMediaItem> media;
  final int likesCount;
  final int commentsCount;
  final int sharesCount;
  final bool isOfficial;
  final bool isLikedByMe;
  final bool isSavedByMe;
  final String? communityId;
  final String? pageId;
  final List<String> culturalTags;

  PostModel copyWith({
    int? likesCount,
    int? commentsCount,
    int? sharesCount,
    bool? isLikedByMe,
    bool? isSavedByMe,
  }) {
    return PostModel(
      id: id,
      authorId: authorId,
      author: author,
      content: content,
      visibility: visibility,
      createdAt: createdAt,
      media: media,
      likesCount: likesCount ?? this.likesCount,
      commentsCount: commentsCount ?? this.commentsCount,
      sharesCount: sharesCount ?? this.sharesCount,
      isOfficial: isOfficial,
      isLikedByMe: isLikedByMe ?? this.isLikedByMe,
      isSavedByMe: isSavedByMe ?? this.isSavedByMe,
      communityId: communityId,
      pageId: pageId,
      culturalTags: culturalTags,
    );
  }
}

class CommentModel {
  const CommentModel({
    required this.id,
    required this.postId,
    required this.authorId,
    required this.author,
    required this.content,
    required this.createdAt,
    this.parentId,
  });

  final String id;
  final String postId;
  final String authorId;
  final AuthorPreview author;
  final String content;
  final DateTime createdAt;
  final String? parentId;
}

class CommunityModel {
  const CommunityModel({
    required this.id,
    required this.name,
    required this.slug,
    this.description,
    this.avatarUrl,
    this.memberCount = 0,
    this.joinPolicy = 'open',
    this.isJoined = false,
  });

  final String id;
  final String name;
  final String slug;
  final String? description;
  final String? avatarUrl;
  final int memberCount;
  final String joinPolicy;
  final bool isJoined;

  CommunityModel copyWith({bool? isJoined, int? memberCount}) {
    return CommunityModel(
      id: id,
      name: name,
      slug: slug,
      description: description,
      avatarUrl: avatarUrl,
      memberCount: memberCount ?? this.memberCount,
      joinPolicy: joinPolicy,
      isJoined: isJoined ?? this.isJoined,
    );
  }

  factory CommunityModel.fromJson(
    Map<String, dynamic> json, {
    bool isJoined = false,
  }) {
    return CommunityModel(
      id: json['id'] as String,
      name: (json['name'] as String?) ?? 'Community',
      slug: (json['slug'] as String?) ?? '',
      description: json['description'] as String?,
      avatarUrl: json['avatar_url'] as String?,
      memberCount: (json['member_count'] as num?)?.toInt() ?? 0,
      joinPolicy: (json['join_policy'] as String?) ?? 'open',
      isJoined: isJoined,
    );
  }
}

class BusinessPageModel {
  const BusinessPageModel({
    required this.id,
    required this.name,
    required this.slug,
    this.category,
    this.description,
    this.avatarUrl,
    this.isVerified = false,
    this.isFollowing = false,
  });

  final String id;
  final String name;
  final String slug;
  final String? category;
  final String? description;
  final String? avatarUrl;
  final bool isVerified;
  final bool isFollowing;

  BusinessPageModel copyWith({bool? isFollowing}) {
    return BusinessPageModel(
      id: id,
      name: name,
      slug: slug,
      category: category,
      description: description,
      avatarUrl: avatarUrl,
      isVerified: isVerified,
      isFollowing: isFollowing ?? this.isFollowing,
    );
  }

  factory BusinessPageModel.fromJson(
    Map<String, dynamic> json, {
    bool isFollowing = false,
  }) {
    return BusinessPageModel(
      id: json['id'] as String,
      name: (json['name'] as String?) ?? 'Page',
      slug: (json['slug'] as String?) ?? '',
      category: json['category'] as String?,
      description: json['description'] as String?,
      avatarUrl:
          (json['avatar_url'] as String?) ?? (json['logo_url'] as String?),
      isVerified: json['is_verified'] == true,
      isFollowing: isFollowing,
    );
  }
}

enum FriendshipRelation { none, outgoingPending, incomingPending, accepted }

class FriendshipRecord {
  const FriendshipRecord({
    required this.id,
    required this.otherUser,
    required this.status,
    required this.isIncoming,
  });

  final String id;
  final AuthorPreview otherUser;
  final String status; // 'pending' | 'accepted'
  final bool isIncoming;
}
