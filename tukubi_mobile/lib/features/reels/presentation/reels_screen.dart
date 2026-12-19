import 'dart:io';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:share_plus/share_plus.dart';
import 'package:video_player/video_player.dart';

import '../../../app/config/app_config.dart';
import '../../../app/theme/tukubi_tokens.dart';
import '../../../core/errors/app_exception.dart';
import '../../../core/network/supabase_providers.dart';
import '../../../shared/components/safety_action_sheet.dart';
import '../../../shared/widgets/blue_star_badge.dart';
import '../../../shared/widgets/state_views.dart';
import '../../../shared/widgets/tukubi_avatar.dart';
import '../data/reels_repository.dart';

/// Vertical swipe Reels/Shorts player keeping at most 3 VideoPlayerControllers
/// alive simultaneously and disposing cleanly on background/unmount.
class ReelsScreen extends ConsumerStatefulWidget {
  const ReelsScreen({super.key});

  @override
  ConsumerState<ReelsScreen> createState() => _ReelsScreenState();
}

class _ReelsScreenState extends ConsumerState<ReelsScreen>
    with WidgetsBindingObserver {
  final _pageController = PageController();
  final Map<int, VideoPlayerController> _controllers =
      <int, VideoPlayerController>{};
  List<ReelVideo> _reels = <ReelVideo>[];
  int _currentIndex = 0;
  bool _loading = true;
  bool _uploading = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _load();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _pageController.dispose();
    _disposeAllControllers();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state != AppLifecycleState.resumed) {
      _controllers[_currentIndex]?.pause();
    }
  }

  void _disposeAllControllers() {
    for (final c in _controllers.values) {
      c.dispose();
    }
    _controllers.clear();
  }

  Future<void> _load() async {
    final repo = ref.read(reelsRepositoryProvider);
    if (repo == null) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final list = await repo.fetchReels();
      if (!mounted) return;
      _disposeAllControllers();
      setState(() {
        _reels = list;
        _currentIndex = 0;
      });
      _syncControllerWindow(0);
    } on AppException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _syncControllerWindow(int index) {
    final keep = activeReelControllerIndices(index, _reels.length);
    final toRemove = _controllers.keys.where((k) => !keep.contains(k)).toList();
    for (final k in toRemove) {
      _controllers.remove(k)?.dispose();
    }
    for (final i in keep) {
      if (!_controllers.containsKey(i)) {
        final uri = Uri.tryParse(_reels[i].videoUrl);
        if (uri == null || !uri.hasScheme) continue;
        final ctrl = VideoPlayerController.networkUrl(uri)
          ..setLooping(true)
          ..initialize().then((_) {
            if (!mounted) return;
            setState(() {});
            if (i == _currentIndex) _controllers[i]?.play();
          });
        _controllers[i] = ctrl;
      } else if (i == index) {
        _controllers[i]?.play();
      } else {
        _controllers[i]?.pause();
      }
    }
  }

  Future<void> _toggleLike(int index) async {
    final repo = ref.read(reelsRepositoryProvider);
    if (repo == null) return;
    final orig = _reels[index];
    final nextLiked = !orig.isLikedByMe;
    setState(() {
      _reels[index] = orig.copyWith(
        isLikedByMe: nextLiked,
        likesCount: nextLiked
            ? orig.likesCount + 1
            : (orig.likesCount > 0 ? orig.likesCount - 1 : 0),
      );
    });
    try {
      await repo.toggleLike(
        videoId: orig.id,
        currentlyLiked: orig.isLikedByMe,
      );
    } on AppException catch (e) {
      if (!mounted) return;
      setState(() => _reels[index] = orig);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.message)),
      );
    }
  }

  Future<void> _pickAndUploadReel() async {
    final picker = ImagePicker();
    final picked = await picker.pickVideo(
      source: ImageSource.gallery,
      maxDuration: const Duration(minutes: 2),
    );
    if (picked == null || !mounted) return;

    final titleController = TextEditingController();
    final title = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Reel caption'),
        content: TextField(
          controller: titleController,
          decoration: const InputDecoration(hintText: 'Describe your reel...'),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(titleController.text.trim()),
            child: const Text('Upload'),
          ),
        ],
      ),
    );
    titleController.dispose();
    if (title == null || title.isEmpty || !mounted) return;

    setState(() => _uploading = true);
    try {
      await ref.read(reelsRepositoryProvider)?.uploadReel(
        videoFile: File(picked.path),
        title: title,
      );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Reel uploaded!')),
      );
      await _load();
    } on AppException catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.message)),
      );
    } finally {
      if (mounted) setState(() => _uploading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final myId = ref.watch(currentUserProvider)?.id;

    return Scaffold(
      backgroundColor: Colors.black,
      extendBodyBehindAppBar: true,
      appBar: AppBar(
        backgroundColor: Colors.transparent,
        foregroundColor: Colors.white,
        title: const Text('Reels'),
        actions: [
          IconButton(
            tooltip: 'Upload reel',
            onPressed: _uploading ? null : _pickAndUploadReel,
            icon: _uploading
                ? const SizedBox(
                    width: 20,
                    height: 20,
                    child: CircularProgressIndicator(
                      strokeWidth: 2,
                      color: Colors.white,
                    ),
                  )
                : const Icon(Icons.video_call_outlined),
          ),
        ],
      ),
      body: _loading
          ? const TukubiLoadingView()
          : _error != null
          ? TukubiErrorView(message: _error!, onRetry: _load)
          : _reels.isEmpty
          ? const TukubiEmptyView(
              icon: Icons.smart_display_outlined,
              title: 'No reels yet',
              message: 'Upload a short video to share with the Caribbean.',
            )
          : PageView.builder(
              controller: _pageController,
              scrollDirection: Axis.vertical,
              itemCount: _reels.length,
              onPageChanged: (idx) {
                setState(() => _currentIndex = idx);
                _syncControllerWindow(idx);
              },
              itemBuilder: (context, index) {
                final reel = _reels[index];
                final ctrl = _controllers[index];
                final ready = ctrl != null && ctrl.value.isInitialized;
                final isOwner = myId != null && myId == reel.creatorId;

                return GestureDetector(
                  onTap: () {
                    if (!ready) return;
                    ctrl.value.isPlaying ? ctrl.pause() : ctrl.play();
                    setState(() {});
                  },
                  child: Stack(
                    fit: StackFit.expand,
                    children: [
                      if (ready)
                        FittedBox(
                          fit: BoxFit.cover,
                          child: SizedBox(
                            width: ctrl.value.size.width,
                            height: ctrl.value.size.height,
                            child: VideoPlayer(ctrl),
                          ),
                        )
                      else
                        const Center(
                          child: CircularProgressIndicator(color: Colors.white),
                        ),
                      // Scrim for legibility
                      const Positioned(
                        left: 0,
                        right: 0,
                        bottom: 0,
                        height: 220,
                        child: DecoratedBox(
                          decoration: BoxDecoration(
                            gradient: LinearGradient(
                              begin: Alignment.bottomCenter,
                              end: Alignment.topCenter,
                              colors: [Colors.black87, Colors.transparent],
                            ),
                          ),
                        ),
                      ),
                      // Bottom creator metadata
                      Positioned(
                        left: TukubiSpacing.md,
                        right: 84,
                        bottom: TukubiSpacing.xl,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            InkWell(
                              onTap: () =>
                                  context.push('/user/${reel.creatorId}'),
                              child: Row(
                                children: [
                                  TukubiAvatar(
                                    name: reel.creator.displayName,
                                    imageUrl: reel.creator.avatarUrl,
                                    radius: 18,
                                  ),
                                  const SizedBox(width: 8),
                                  Flexible(
                                    child: Text(
                                      reel.creator.displayName,
                                      style: const TextStyle(
                                        color: Colors.white,
                                        fontWeight: FontWeight.w700,
                                        fontSize: 15,
                                      ),
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                  ),
                                  if (reel.creator.isVerified) ...[
                                    const SizedBox(width: 4),
                                    const BlueStarBadge(size: 14),
                                  ],
                                ],
                              ),
                            ),
                            if (reel.title.isNotEmpty) ...[
                              const SizedBox(height: 8),
                              Text(
                                reel.title,
                                maxLines: 3,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  color: Colors.white,
                                  fontSize: 14,
                                ),
                              ),
                            ],
                          ],
                        ),
                      ),
                      // Side action rail
                      Positioned(
                        right: TukubiSpacing.sm,
                        bottom: TukubiSpacing.xl,
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            IconButton(
                              onPressed: () => _toggleLike(index),
                              icon: Icon(
                                reel.isLikedByMe
                                    ? Icons.favorite_rounded
                                    : Icons.favorite_border_rounded,
                                color: reel.isLikedByMe
                                    ? TukubiBrandColors.danger
                                    : Colors.white,
                                size: 30,
                              ),
                            ),
                            Text(
                              '${reel.likesCount}',
                              style: const TextStyle(
                                color: Colors.white,
                                fontSize: 12,
                              ),
                            ),
                            const SizedBox(height: 12),
                            IconButton(
                              onPressed: () => SharePlus.instance.share(
                                ShareParams(
                                  text:
                                      '${reel.title}\n${AppConfig.apiBaseUrl}/reels?id=${reel.id}',
                                ),
                              ),
                              icon: const Icon(
                                Icons.share_outlined,
                                color: Colors.white,
                                size: 28,
                              ),
                            ),
                            const SizedBox(height: 8),
                            IconButton(
                              onPressed: () => SafetyActionSheet.show(
                                context,
                                targetType: 'video',
                                targetId: reel.id,
                                targetUserId: reel.creatorId,
                                isOwner: isOwner,
                              ),
                              icon: const Icon(
                                Icons.more_horiz_rounded,
                                color: Colors.white,
                                size: 26,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                );
              },
            ),
    );
  }
}
