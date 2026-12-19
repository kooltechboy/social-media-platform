import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../app/config/app_config.dart';
import '../../../app/theme/tukubi_tokens.dart';
import '../../../core/errors/app_exception.dart';
import '../../../core/network/supabase_providers.dart';
import '../../../shared/widgets/state_views.dart';

String formatMinorPrice(int amountMinor, String currency) {
  final major = (amountMinor / 100).toStringAsFixed(2);
  return '${currency.toUpperCase()} $major';
}

/// Real Marketplace browsing & wishlist. Checkout remains web-first / gated
/// behind server Payment Policy Engine & store IAP/Play compliance.
class MarketplaceScreen extends ConsumerStatefulWidget {
  const MarketplaceScreen({super.key});

  @override
  ConsumerState<MarketplaceScreen> createState() => _MarketplaceScreenState();
}

class _MarketplaceScreenState extends ConsumerState<MarketplaceScreen> {
  List<Map<String, dynamic>> _products = <Map<String, dynamic>>[];
  Set<String> _wishlistedIds = <String>{};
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
            .from('products')
            .select(
              'id, title, description, price_minor, currency, condition, '
              'location_city, location_country_iso, is_active',
            )
            .eq('is_active', true)
            .order('created_at', ascending: false)
            .limit(40),
      );
      final wished = <String>{};
      if (uid != null && rows.isNotEmpty) {
        final wRows = await client
            .from('marketplace_wishlists')
            .select('product_id')
            .eq('user_id', uid);
        for (final w in wRows) {
          final pid = w['product_id'] as String?;
          if (pid != null) wished.add(pid);
        }
      }
      if (!mounted) return;
      setState(() {
        _products = rows;
        _wishlistedIds = wished;
      });
    } catch (e) {
      if (mounted) setState(() => _error = mapToAppException(e).message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _toggleWishlist(String productId) async {
    final client = ref.read(supabaseClientProvider);
    final uid = ref.read(currentUserProvider)?.id;
    if (client == null || uid == null) return;
    final saved = _wishlistedIds.contains(productId);
    setState(() {
      saved ? _wishlistedIds.remove(productId) : _wishlistedIds.add(productId);
    });
    try {
      if (saved) {
        await client
            .from('marketplace_wishlists')
            .delete()
            .eq('product_id', productId)
            .eq('user_id', uid);
      } else {
        await client.from('marketplace_wishlists').upsert(<String, dynamic>{
          'product_id': productId,
          'user_id': uid,
        });
      }
    } catch (e) {
      if (!mounted) return;
      setState(() {
        saved ? _wishlistedIds.add(productId) : _wishlistedIds.remove(productId);
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(mapToAppException(e).message)),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Marketplace')),
      body: _loading
          ? const TukubiLoadingView()
          : _error != null
          ? TukubiErrorView(message: _error!, onRetry: _load)
          : _products.isEmpty
          ? const TukubiEmptyView(
              icon: Icons.storefront_outlined,
              title: 'No listings yet',
              message: 'Verified Caribbean marketplace listings will appear here.',
            )
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView.separated(
                padding: const EdgeInsets.all(TukubiSpacing.sm),
                itemCount: _products.length,
                separatorBuilder: (_, _) =>
                    const SizedBox(height: TukubiSpacing.xs),
                itemBuilder: (context, idx) {
                  final p = _products[idx];
                  final id = p['id'] as String;
                  final price = formatMinorPrice(
                    (p['price_minor'] as num?)?.toInt() ?? 0,
                    (p['currency'] as String?) ?? 'USD',
                  );
                  final city = (p['location_city'] as String?) ?? '';
                  final saved = _wishlistedIds.contains(id);
                  return Card(
                    child: ListTile(
                      leading: const Icon(
                        Icons.shopping_bag_outlined,
                        color: TukubiBrandColors.caribbeanTeal,
                      ),
                      title: Text((p['title'] as String?) ?? 'Product'),
                      subtitle: Text(
                        '$price${city.isNotEmpty ? ' · $city' : ''}',
                      ),
                      trailing: IconButton(
                        tooltip: saved
                            ? 'Remove from wishlist'
                            : 'Save to wishlist',
                        onPressed: () => _toggleWishlist(id),
                        icon: Icon(
                          saved
                              ? Icons.favorite_rounded
                              : Icons.favorite_border_rounded,
                          color: saved ? TukubiBrandColors.danger : null,
                        ),
                      ),
                      onTap: () async {
                        final uri = Uri.parse(
                          '${AppConfig.apiBaseUrl}/marketplace/$id',
                        );
                        if (await canLaunchUrl(uri)) {
                          await launchUrl(
                            uri,
                            mode: LaunchMode.externalApplication,
                          );
                        }
                      },
                    ),
                  );
                },
              ),
            ),
    );
  }
}
