import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:video_player/video_player.dart';

import '../../../app/theme/tukubi_tokens.dart';
import '../../../core/errors/app_exception.dart';
import '../../../core/network/supabase_providers.dart';
import '../../../shared/widgets/state_views.dart';

class LiveSessionSummary {
  const LiveSessionSummary({
    required this.id,
    required this.title,
    required this.state,
    this.playbackHlsUrl,
    this.viewerCount = 0,
    this.category,
    this.description,
    this.allowChat = true,
  });

  final String id;
  final String title;
  final String state;
  final String? playbackHlsUrl;
  final int viewerCount;
  final String? category;
  final String? description;
  final bool allowChat;

  bool get isLive => state == 'live';
}

/// Live discovery and HLS viewer backed by real `public.livestreams` rows.
/// Never selects ingest secrets (`rtmps_key`/`ingest_key_hash`) and never
/// simulates live streams with prerecorded video.
class LiveScreen extends ConsumerStatefulWidget {
  const LiveScreen({super.key});

  @override
  ConsumerState<LiveScreen> createState() => _LiveScreenState();
}

class _LiveScreenState extends ConsumerState<LiveScreen> {
  List<LiveSessionSummary> _sessions = <LiveSessionSummary>[];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final client = ref.read(supabaseClientProvider);
    if (client == null) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final rows = List<Map<String, dynamic>>.from(
        await client
            .from('livestreams')
            .select(
              'id, title, description, state, playback_hls_url, stream_url, '
              'viewer_count, category, allow_chat, scheduled_for, started_at',
            )
            .inFilter('state', ['live', 'scheduled'])
            .order('started_at', ascending: false)
            .limit(30),
      );
      if (!mounted) return;
      setState(() {
        _sessions = rows.map((r) {
          final hls =
              (r['playback_hls_url'] as String?) ??
              (r['stream_url'] as String?);
          return LiveSessionSummary(
            id: r['id'] as String,
            title: (r['title'] as String?) ?? 'Live Session',
            state: (r['state'] as String?) ?? 'scheduled',
            playbackHlsUrl: hls,
            viewerCount: (r['viewer_count'] as num?)?.toInt() ?? 0,
            category: r['category'] as String?,
            description: r['description'] as String?,
            allowChat: r['allow_chat'] != false,
          );
        }).toList();
      });
    } catch (e) {
      if (mounted) setState(() => _error = mapToAppException(e).message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Live')),
      body: _loading
          ? const TukubiLoadingView()
          : _error != null
          ? TukubiErrorView(message: _error!, onRetry: _load)
          : _sessions.isEmpty
          ? const TukubiEmptyView(
              icon: Icons.live_tv_rounded,
              title: 'No live sessions right now',
              message: 'Live broadcasts from Caribbean creators appear here when streaming.',
            )
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView.separated(
                padding: const EdgeInsets.all(TukubiSpacing.sm),
                itemCount: _sessions.length,
                separatorBuilder: (_, _) =>
                    const SizedBox(height: TukubiSpacing.xs),
                itemBuilder: (context, index) {
                  final s = _sessions[index];
                  return Card(
                    child: ListTile(
                      leading: Icon(
                        s.isLive ? Icons.sensors_rounded : Icons.schedule_rounded,
                        color: s.isLive
                            ? TukubiBrandColors.danger
                            : TukubiBrandColors.warning,
                      ),
                      title: Text(s.title),
                      subtitle: Text(
                        s.isLive
                            ? 'LIVE · ${s.viewerCount} watching'
                            : 'Scheduled${s.category != null ? ' · ${s.category}' : ''}',
                      ),
                      trailing: const Icon(Icons.chevron_right_rounded),
                      onTap: () => Navigator.of(context).push(
                        MaterialPageRoute<void>(
                          builder: (_) => _LiveViewerPage(session: s),
                        ),
                      ),
                    ),
                  );
                },
              ),
            ),
    );
  }
}

class _LiveViewerPage extends ConsumerStatefulWidget {
  const _LiveViewerPage({required this.session});

  final LiveSessionSummary session;

  @override
  ConsumerState<_LiveViewerPage> createState() => _LiveViewerPageState();
}

class _LiveViewerPageState extends ConsumerState<_LiveViewerPage> {
  VideoPlayerController? _controller;
  final _chatInput = TextEditingController();
  final List<(String, String)> _chatMessages = <(String, String)>[];
  RealtimeChannel? _chatChannel;

  @override
  void initState() {
    super.initState();
    final url = widget.session.playbackHlsUrl;
    if (widget.session.isLive && url != null && url.startsWith('https://')) {
      _controller = VideoPlayerController.networkUrl(Uri.parse(url))
        ..initialize().then((_) {
          if (!mounted) return;
          setState(() {});
          _controller?.play();
        });
    }
    if (widget.session.allowChat) {
      final client = ref.read(supabaseClientProvider);
      if (client != null) {
        _chatChannel = client
            .channel('live-chat-${widget.session.id}')
            .onBroadcast(
              event: 'chat',
              callback: (payload) {
                final text = payload['text']?.toString() ?? '';
                final sender = payload['sender']?.toString() ?? 'Viewer';
                if (mounted && text.isNotEmpty) {
                  setState(() => _chatMessages.add((sender, text)));
                }
              },
            )
            .subscribe();
      }
    }
  }

  @override
  void dispose() {
    _controller?.dispose();
    _chatInput.dispose();
    final client = ref.read(supabaseClientProvider);
    if (_chatChannel != null && client != null) {
      client.removeChannel(_chatChannel!);
    }
    super.dispose();
  }

  void _sendChat() {
    final text = _chatInput.text.trim();
    if (text.isEmpty || _chatChannel == null) return;
    final user = ref.read(currentUserProvider);
    final sender = user?.email?.split('@').first ?? 'Viewer';
    _chatInput.clear();
    _chatChannel!.sendBroadcastMessage(
      event: 'chat',
      payload: <String, dynamic>{'sender': sender, 'text': text},
    );
    setState(() => _chatMessages.add((sender, text)));
  }

  @override
  Widget build(BuildContext context) {
    final tokens = context.tukubi;
    final ready = _controller != null && _controller!.value.isInitialized;

    return Scaffold(
      appBar: AppBar(title: Text(widget.session.title)),
      body: Column(
        children: [
          AspectRatio(
            aspectRatio: 16 / 9,
            child: ColoredBox(
              color: Colors.black,
              child: ready
                  ? VideoPlayer(_controller!)
                  : Center(
                      child: Text(
                        widget.session.isLive
                            ? 'Connecting to live stream...'
                            : 'This stream has not started yet.',
                        style: const TextStyle(color: Colors.white70),
                      ),
                    ),
            ),
          ),
          Expanded(
            child: _chatMessages.isEmpty
                ? const TukubiEmptyView(
                    icon: Icons.chat_bubble_outline_rounded,
                    title: 'Live chat',
                    message: 'Say hi to the host and viewers!',
                  )
                : ListView.builder(
                    padding: const EdgeInsets.all(TukubiSpacing.sm),
                    itemCount: _chatMessages.length,
                    itemBuilder: (_, idx) {
                      final (sender, text) = _chatMessages[idx];
                      return Padding(
                        padding: const EdgeInsets.symmetric(vertical: 4),
                        child: RichText(
                          text: TextSpan(
                            children: [
                              TextSpan(
                                text: '$sender: ',
                                style: const TextStyle(
                                  fontWeight: FontWeight.w700,
                                  color: TukubiBrandColors.caribbeanTeal,
                                ),
                              ),
                              TextSpan(
                                text: text,
                                style: TextStyle(color: tokens.textPrimary),
                              ),
                            ],
                          ),
                        ),
                      );
                    },
                  ),
          ),
          if (widget.session.allowChat)
            SafeArea(
              top: false,
              child: Container(
                padding: const EdgeInsets.all(TukubiSpacing.xs),
                decoration: BoxDecoration(
                  color: tokens.surface,
                  border: Border(top: BorderSide(color: tokens.border)),
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: _chatInput,
                        onSubmitted: (_) => _sendChat(),
                        decoration: const InputDecoration(
                          hintText: 'Join the chat...',
                          isDense: true,
                        ),
                      ),
                    ),
                    IconButton(
                      onPressed: _sendChat,
                      icon: const Icon(
                        Icons.send_rounded,
                        color: TukubiBrandColors.caribbeanTeal,
                      ),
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
