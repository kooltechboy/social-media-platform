import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../../../core/errors/app_exception.dart';
import '../../../core/logging/app_logger.dart';
import '../../../core/network/supabase_providers.dart';

String formatDurationSeconds(int seconds) {
  final safe = seconds < 0 ? 0 : seconds;
  final mins = safe ~/ 60;
  final secs = safe % 60;
  final hrs = mins ~/ 60;
  if (hrs > 0) {
    final remMins = mins % 60;
    return '$hrs:${remMins.toString().padLeft(2, '0')}:${secs.toString().padLeft(2, '0')}';
  }
  return '$mins:${secs.toString().padLeft(2, '0')}';
}

class PodcastShow {
  const PodcastShow({
    required this.id,
    required this.title,
    this.description,
    this.artworkUrl,
    this.authorName,
    this.category,
    this.followerCount = 0,
  });

  final String id;
  final String title;
  final String? description;
  final String? artworkUrl;
  final String? authorName;
  final String? category;
  final int followerCount;
}

class PodcastEpisode {
  const PodcastEpisode({
    required this.id,
    required this.podcastId,
    required this.title,
    required this.audioUrl,
    this.description,
    this.durationSeconds = 0,
    this.artworkUrl,
    this.publishedAt,
  });

  final String id;
  final String podcastId;
  final String title;
  final String audioUrl;
  final String? description;
  final int durationSeconds;
  final String? artworkUrl;
  final DateTime? publishedAt;
}

class PodcastsRepository {
  PodcastsRepository(this._client);

  final SupabaseClient _client;

  Future<List<PodcastShow>> fetchShows({int limit = 30}) async {
    try {
      final rows = List<Map<String, dynamic>>.from(
        await _client
            .from('podcasts')
            .select(
              'id, title, description, cover_path, artwork_url, author_name, '
              'category, follower_count',
            )
            .order('follower_count', ascending: false)
            .limit(limit),
      );
      return rows.map((r) {
        final rawArt =
            (r['artwork_url'] as String?) ?? (r['cover_path'] as String?);
        final art = rawArt != null && rawArt.isNotEmpty
            ? (rawArt.startsWith('http')
                  ? rawArt
                  : _client.storage
                        .from('podcast-artwork')
                        .getPublicUrl(rawArt))
            : null;
        return PodcastShow(
          id: r['id'] as String,
          title: (r['title'] as String?) ?? 'Podcast',
          description: r['description'] as String?,
          artworkUrl: art,
          authorName: r['author_name'] as String?,
          category: r['category'] as String?,
          followerCount: (r['follower_count'] as num?)?.toInt() ?? 0,
        );
      }).toList();
    } catch (e) {
      AppLogger.warn('PodcastsRepo', 'fetchShows failed', error: e);
      throw mapToAppException(e);
    }
  }

  Future<List<PodcastEpisode>> fetchEpisodes(String podcastId) async {
    try {
      final rows = List<Map<String, dynamic>>.from(
        await _client
            .from('podcast_episodes')
            .select(
              'id, podcast_id, title, description, audio_path, duration_seconds, '
              'artwork_url, published_at',
            )
            .eq('podcast_id', podcastId)
            .order('published_at', ascending: false)
            .limit(50),
      );
      return rows.map((r) {
        final rawAudio = (r['audio_path'] as String?) ?? '';
        final audioUrl = rawAudio.startsWith('http')
            ? rawAudio
            : _client.storage.from('podcast-audio').getPublicUrl(rawAudio);
        return PodcastEpisode(
          id: r['id'] as String,
          podcastId: r['podcast_id'] as String,
          title: (r['title'] as String?) ?? 'Episode',
          audioUrl: audioUrl,
          description: r['description'] as String?,
          durationSeconds: (r['duration_seconds'] as num?)?.toInt() ?? 0,
          artworkUrl: r['artwork_url'] as String?,
          publishedAt: DateTime.tryParse(
            (r['published_at'] as String?) ?? '',
          ),
        );
      }).toList();
    } catch (e) {
      AppLogger.warn('PodcastsRepo', 'fetchEpisodes failed', error: e);
      throw mapToAppException(e);
    }
  }

  Future<void> saveProgress({
    required String episodeId,
    required int positionSeconds,
    bool completed = false,
  }) async {
    final uid = _client.auth.currentUser?.id;
    if (uid == null) return;
    try {
      await _client.from('podcast_progress').upsert(<String, dynamic>{
        'user_id': uid,
        'episode_id': episodeId,
        'current_position_seconds': positionSeconds,
        'completed': completed,
        'updated_at': DateTime.now().toUtc().toIso8601String(),
      });
    } catch (e) {
      AppLogger.warn('PodcastsRepo', 'saveProgress failed', error: e);
    }
  }
}

final podcastsRepositoryProvider = Provider<PodcastsRepository?>((ref) {
  final client = ref.watch(supabaseClientProvider);
  if (client == null) return null;
  return PodcastsRepository(client);
});
