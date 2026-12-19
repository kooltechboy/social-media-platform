import 'dart:async';

import 'package:audio_session/audio_session.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:just_audio/just_audio.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/tukubi_tokens.dart';
import '../../../core/errors/app_exception.dart';
import '../../../shared/widgets/state_views.dart';
import '../../../shared/widgets/tukubi_avatar.dart';
import '../data/podcasts_repository.dart';

class PodcastsScreen extends ConsumerStatefulWidget {
  const PodcastsScreen({super.key});

  @override
  ConsumerState<PodcastsScreen> createState() => _PodcastsScreenState();
}

class _PodcastsScreenState extends ConsumerState<PodcastsScreen> {
  final _player = AudioPlayer();
  List<PodcastShow> _shows = <PodcastShow>[];
  List<PodcastEpisode> _episodes = <PodcastEpisode>[];
  PodcastShow? _selectedShow;
  PodcastEpisode? _activeEpisode;
  Duration _position = Duration.zero;
  Duration _duration = Duration.zero;
  bool _loading = true;
  bool _playing = false;
  String? _error;
  Timer? _progressSyncTimer;
  StreamSubscription<Duration>? _posSub;
  StreamSubscription<Duration?>? _durSub;
  StreamSubscription<PlayerState>? _stateSub;

  @override
  void initState() {
    super.initState();
    _initAudio();
    _loadShows();
  }

  Future<void> _initAudio() async {
    final session = await AudioSession.instance;
    await session.configure(const AudioSessionConfiguration.speech());
    _posSub = _player.positionStream.listen((p) {
      if (mounted) setState(() => _position = p);
    });
    _durSub = _player.durationStream.listen((d) {
      if (mounted && d != null) setState(() => _duration = d);
    });
    _stateSub = _player.playerStateStream.listen((st) {
      if (mounted) setState(() => _playing = st.playing);
    });
    _progressSyncTimer = Timer.periodic(const Duration(seconds: 15), (_) {
      final ep = _activeEpisode;
      if (ep != null && _playing) {
        ref
            .read(podcastsRepositoryProvider)
            ?.saveProgress(
              episodeId: ep.id,
              positionSeconds: _position.inSeconds,
            );
      }
    });
  }

  @override
  void dispose() {
    _progressSyncTimer?.cancel();
    _posSub?.cancel();
    _durSub?.cancel();
    _stateSub?.cancel();
    _player.dispose();
    super.dispose();
  }

  Future<void> _loadShows() async {
    final repo = ref.read(podcastsRepositoryProvider);
    if (repo == null) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final list = await repo.fetchShows();
      if (mounted) setState(() => _shows = list);
    } on AppException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _openShow(PodcastShow show) async {
    final repo = ref.read(podcastsRepositoryProvider);
    if (repo == null) return;
    setState(() {
      _selectedShow = show;
      _loading = true;
    });
    try {
      final eps = await repo.fetchEpisodes(show.id);
      if (mounted) setState(() => _episodes = eps);
    } on AppException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _playEpisode(PodcastEpisode ep) async {
    try {
      if (_activeEpisode?.id == ep.id) {
        _playing ? await _player.pause() : await _player.play();
        return;
      }
      setState(() => _activeEpisode = ep);
      await _player.setUrl(ep.audioUrl);
      await _player.play();
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Unable to play this episode.')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final tokens = context.tukubi;
    return Scaffold(
      appBar: AppBar(
        title: Text(_selectedShow?.title ?? 'Podcasts'),
        leading: _selectedShow != null
            ? IconButton(
                icon: const Icon(Icons.arrow_back_rounded),
                onPressed: () => setState(() => _selectedShow = null),
              )
            : null,
      ),
      body: Column(
        children: [
          Expanded(
            child: _loading
                ? const TukubiLoadingView()
                : _error != null
                ? TukubiErrorView(message: _error!, onRetry: _loadShows)
                : _selectedShow == null
                ? _shows.isEmpty
                      ? const TukubiEmptyView(
                          icon: Icons.podcasts_rounded,
                          title: 'No podcasts yet',
                          message: 'Caribbean shows will appear here once published.',
                        )
                      : ListView.separated(
                          itemCount: _shows.length,
                          separatorBuilder: (_, _) => const Divider(height: 1),
                          itemBuilder: (context, idx) {
                            final show = _shows[idx];
                            return ListTile(
                              leading: TukubiAvatar(
                                name: show.title,
                                imageUrl: show.artworkUrl,
                                radius: 24,
                              ),
                              title: Text(show.title),
                              subtitle: Text(
                                show.authorName ??
                                    show.category ??
                                    '${show.followerCount} followers',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                              trailing: const Icon(Icons.chevron_right_rounded),
                              onTap: () => _openShow(show),
                            );
                          },
                        )
                : _episodes.isEmpty
                ? const TukubiEmptyView(
                    icon: Icons.library_music_outlined,
                    title: 'No episodes yet',
                  )
                : ListView.separated(
                    itemCount: _episodes.length,
                    separatorBuilder: (_, _) => const Divider(height: 1),
                    itemBuilder: (context, idx) {
                      final ep = _episodes[idx];
                      final isActive = _activeEpisode?.id == ep.id;
                      return ListTile(
                        leading: Icon(
                          isActive && _playing
                              ? Icons.pause_circle_filled_rounded
                              : Icons.play_circle_filled_rounded,
                          size: 36,
                          color: isActive
                              ? TukubiBrandColors.caribbeanTeal
                              : tokens.textMuted,
                        ),
                        title: Text(
                          ep.title,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                        ),
                        subtitle: Text(
                          formatDurationSeconds(ep.durationSeconds),
                        ),
                        onTap: () => _playEpisode(ep),
                      );
                    },
                  ),
          ),
          if (_activeEpisode != null)
            SafeArea(
              top: false,
              child: Container(
                padding: const EdgeInsets.all(TukubiSpacing.sm),
                decoration: BoxDecoration(
                  color: tokens.surfaceRaised,
                  border: Border(top: BorderSide(color: tokens.border)),
                ),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            _activeEpisode!.title,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontWeight: FontWeight.w600),
                          ),
                        ),
                        IconButton(
                          onPressed: () =>
                              _playing ? _player.pause() : _player.play(),
                          icon: Icon(
                            _playing
                                ? Icons.pause_rounded
                                : Icons.play_arrow_rounded,
                          ),
                        ),
                      ],
                    ),
                    if (_duration.inSeconds > 0)
                      Slider(
                        value: _position.inSeconds
                            .clamp(0, _duration.inSeconds)
                            .toDouble(),
                        max: _duration.inSeconds.toDouble(),
                        onChanged: (v) =>
                            _player.seek(Duration(seconds: v.round())),
                      ),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(
                          formatDurationSeconds(_position.inSeconds),
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                        Text(
                          formatDurationSeconds(_duration.inSeconds),
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}
