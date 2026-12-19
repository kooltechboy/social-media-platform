import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/tukubi_tokens.dart';
import '../../../core/errors/app_exception.dart';
import '../../../core/network/supabase_providers.dart';
import '../../../shared/widgets/state_views.dart';

class EventsScreen extends ConsumerStatefulWidget {
  const EventsScreen({super.key});

  @override
  ConsumerState<EventsScreen> createState() => _EventsScreenState();
}

class _EventsScreenState extends ConsumerState<EventsScreen> {
  List<Map<String, dynamic>> _events = <Map<String, dynamic>>[];
  Set<String> _rsvpedIds = <String>{};
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final client = ref.read(supabaseClientProvider);
    final uid = ref.read(currentUserProvider)?.id;
    if (client == null) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final rows = List<Map<String, dynamic>>.from(
        await client
            .from('events')
            .select(
              'id, title, description, venue, country_iso, starts_at, is_paid, '
              'is_cancelled, organizer_name',
            )
            .eq('is_cancelled', false)
            .order('starts_at', ascending: true)
            .limit(40),
      );
      final rsvps = <String>{};
      if (uid != null && rows.isNotEmpty) {
        final att = await client
            .from('event_attendees')
            .select('event_id')
            .eq('profile_id', uid);
        for (final a in att) {
          final eid = a['event_id'] as String?;
          if (eid != null) rsvps.add(eid);
        }
      }
      if (!mounted) return;
      setState(() {
        _events = rows;
        _rsvpedIds = rsvps;
      });
    } catch (e) {
      if (mounted) setState(() => _error = mapToAppException(e).message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _toggleRsvp(String eventId) async {
    final client = ref.read(supabaseClientProvider);
    final uid = ref.read(currentUserProvider)?.id;
    if (client == null || uid == null) return;
    final going = _rsvpedIds.contains(eventId);
    setState(() {
      going ? _rsvpedIds.remove(eventId) : _rsvpedIds.add(eventId);
    });
    try {
      if (going) {
        await client
            .from('event_attendees')
            .delete()
            .eq('event_id', eventId)
            .eq('profile_id', uid);
      } else {
        await client.from('event_attendees').upsert(<String, dynamic>{
          'event_id': eventId,
          'profile_id': uid,
          'rsvp_status': 'going',
        });
      }
    } catch (e) {
      if (!mounted) return;
      setState(() {
        going ? _rsvpedIds.add(eventId) : _rsvpedIds.remove(eventId);
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(mapToAppException(e).message)),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Events')),
      body: _loading
          ? const TukubiLoadingView()
          : _error != null
          ? TukubiErrorView(message: _error!, onRetry: _load)
          : _events.isEmpty
          ? const TukubiEmptyView(
              icon: Icons.event_outlined,
              title: 'No upcoming events',
              message: 'Caribbean gatherings, fetes, and community events appear here.',
            )
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView.separated(
                padding: const EdgeInsets.all(TukubiSpacing.sm),
                itemCount: _events.length,
                separatorBuilder: (_, _) =>
                    const SizedBox(height: TukubiSpacing.xs),
                itemBuilder: (context, idx) {
                  final e = _events[idx];
                  final id = e['id'] as String;
                  final going = _rsvpedIds.contains(id);
                  final venue = (e['venue'] as String?) ?? '';
                  final iso = (e['country_iso'] as String?) ?? '';
                  final rawStart = (e['starts_at'] as String?) ?? '';
                  final start = DateTime.tryParse(rawStart)?.toLocal();
                  final dateLabel = start != null
                      ? '${start.year}-${start.month.toString().padLeft(2, '0')}-${start.day.toString().padLeft(2, '0')}'
                      : '';
                  return Card(
                    child: ListTile(
                      leading: const Icon(
                        Icons.event_rounded,
                        color: TukubiBrandColors.sunsetOrange,
                      ),
                      title: Text((e['title'] as String?) ?? 'Event'),
                      subtitle: Text(
                        [dateLabel, venue, iso]
                            .where((s) => s.isNotEmpty)
                            .join(' · '),
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                      ),
                      trailing: going
                          ? OutlinedButton(
                              onPressed: () => _toggleRsvp(id),
                              child: const Text('Going'),
                            )
                          : FilledButton(
                              onPressed: () => _toggleRsvp(id),
                              child: const Text('RSVP'),
                            ),
                    ),
                  );
                },
              ),
            ),
    );
  }
}
