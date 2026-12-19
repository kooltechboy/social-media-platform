import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../app/config/app_config.dart';
import '../../../app/theme/tukubi_tokens.dart';
import '../../../core/errors/app_exception.dart';
import '../../../core/network/supabase_providers.dart';
import '../../../shared/widgets/state_views.dart';
import '../../../shared/widgets/tukubi_button.dart';

/// Mobile Creator Studio subset reading real creator data from Supabase.
/// Advanced editing, monetization setup, and payouts remain web-first.
class CreatorStudioScreen extends ConsumerStatefulWidget {
  const CreatorStudioScreen({super.key});

  @override
  ConsumerState<CreatorStudioScreen> createState() =>
      _CreatorStudioScreenState();
}

class _CreatorStudioScreenState extends ConsumerState<CreatorStudioScreen> {
  int _videoCount = 0;
  int _podcastCount = 0;
  int _draftCount = 0;
  String? _kycStatus;
  bool _monetizationEnabled = false;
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
    if (client == null || uid == null) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final results = await Future.wait<dynamic>([
        client
            .from('creator_accounts')
            .select('kyc_status, monetization_enabled')
            .eq('profile_id', uid)
            .maybeSingle(),
        client.from('videos').select('id').eq('creator_id', uid),
        client.from('podcasts').select('id').eq('creator_id', uid),
        client
            .from('creator_content_drafts')
            .select('id')
            .eq('creator_id', uid),
      ]);
      if (!mounted) return;
      final creator = results[0] as Map<String, dynamic>?;
      setState(() {
        _kycStatus = creator?['kyc_status'] as String?;
        _monetizationEnabled = creator?['monetization_enabled'] == true;
        _videoCount = (results[1] as List).length;
        _podcastCount = (results[2] as List).length;
        _draftCount = (results[3] as List).length;
      });
    } catch (e) {
      if (mounted) setState(() => _error = mapToAppException(e).message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _openWebStudio() async {
    final uri = Uri.parse('${AppConfig.apiBaseUrl}/creator-studio');
    if (await canLaunchUrl(uri)) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    }
  }

  @override
  Widget build(BuildContext context) {
    final tokens = context.tukubi;
    return Scaffold(
      appBar: AppBar(title: const Text('Creator Studio')),
      body: _loading
          ? const TukubiLoadingView()
          : _error != null
          ? TukubiErrorView(message: _error!, onRetry: _load)
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView(
                padding: const EdgeInsets.all(TukubiSpacing.md),
                children: [
                  Row(
                    children: [
                      _statCard('Videos', '$_videoCount', Icons.smart_display_outlined),
                      const SizedBox(width: TukubiSpacing.xs),
                      _statCard('Podcasts', '$_podcastCount', Icons.podcasts_rounded),
                      const SizedBox(width: TukubiSpacing.xs),
                      _statCard('Drafts', '$_draftCount', Icons.drafts_outlined),
                    ],
                  ),
                  const SizedBox(height: TukubiSpacing.md),
                  Card(
                    child: ListTile(
                      leading: Icon(
                        _monetizationEnabled
                            ? Icons.verified_outlined
                            : Icons.account_balance_wallet_outlined,
                        color: TukubiBrandColors.caribbeanTeal,
                      ),
                      title: const Text('Creator Status'),
                      subtitle: Text(
                        _kycStatus != null
                            ? 'KYC: $_kycStatus · Monetization ${_monetizationEnabled ? 'enabled' : 'inactive'}'
                            : 'Complete creator onboarding on tukubi.com',
                      ),
                    ),
                  ),
                  const SizedBox(height: TukubiSpacing.md),
                  Card(
                    child: Column(
                      children: [
                        ListTile(
                          leading: const Icon(Icons.smart_display_outlined),
                          title: const Text('Manage & upload Reels'),
                          trailing: const Icon(Icons.chevron_right_rounded),
                          onTap: () => context.push('/reels'),
                        ),
                        const Divider(height: 1),
                        ListTile(
                          leading: const Icon(Icons.podcasts_rounded),
                          title: const Text('Browse Podcasts'),
                          trailing: const Icon(Icons.chevron_right_rounded),
                          onTap: () => context.push('/podcasts'),
                        ),
                        const Divider(height: 1),
                        ListTile(
                          leading: const Icon(Icons.live_tv_rounded),
                          title: const Text('Live Streams'),
                          trailing: const Icon(Icons.chevron_right_rounded),
                          onTap: () => context.push('/live'),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: TukubiSpacing.lg),
                  TukubiButton(
                    label: 'Open full Creator Studio on Web',
                    icon: Icons.open_in_new_rounded,
                    variant: TukubiButtonVariant.secondary,
                    onPressed: _openWebStudio,
                  ),
                  const SizedBox(height: TukubiSpacing.xs),
                  Text(
                    'Advanced editing, payouts, and ads remain web-first for full control and store policy compliance.',
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: tokens.textMuted,
                    ),
                    textAlign: TextAlign.center,
                  ),
                ],
              ),
            ),
    );
  }

  Widget _statCard(String label, String value, IconData icon) {
    return Expanded(
      child: Card(
        child: Padding(
          padding: const EdgeInsets.all(TukubiSpacing.sm),
          child: Column(
            children: [
              Icon(icon, color: TukubiBrandColors.caribbeanTeal),
              const SizedBox(height: 4),
              Text(value, style: Theme.of(context).textTheme.titleLarge),
              Text(label, style: Theme.of(context).textTheme.bodySmall),
            ],
          ),
        ),
      ),
    );
  }
}
