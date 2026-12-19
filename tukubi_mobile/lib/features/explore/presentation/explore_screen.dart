import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app/theme/tukubi_tokens.dart';
import '../../../core/errors/app_exception.dart';
import '../../../shared/models/social_models.dart';
import '../../../shared/widgets/blue_star_badge.dart';
import '../../../shared/widgets/state_views.dart';
import '../../../shared/widgets/tukubi_avatar.dart';
import '../data/explore_repository.dart';

/// Real Supabase-backed Explore & Search across People, Communities, and Pages.
/// Never displays fabricated trending topics.
class ExploreScreen extends ConsumerStatefulWidget {
  const ExploreScreen({super.key});

  @override
  ConsumerState<ExploreScreen> createState() => _ExploreScreenState();
}

class _ExploreScreenState extends ConsumerState<ExploreScreen>
    with SingleTickerProviderStateMixin {
  late final TabController _tabController;
  final _searchController = TextEditingController();
  Timer? _debounce;

  List<AuthorPreview> _people = <AuthorPreview>[];
  List<CommunityModel> _communities = <CommunityModel>[];
  List<BusinessPageModel> _pages = <BusinessPageModel>[];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _tabController = TabController(length: 3, vsync: this);
    _runSearch('');
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _tabController.dispose();
    _searchController.dispose();
    super.dispose();
  }

  void _onQueryChanged(String value) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 300), () {
      _runSearch(value);
    });
  }

  Future<void> _runSearch(String query) async {
    final repo = ref.read(exploreRepositoryProvider);
    if (repo == null) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final results = await Future.wait<dynamic>([
        repo.searchPeople(query),
        repo.searchCommunities(query),
        repo.searchPages(query),
      ]);
      if (!mounted) return;
      setState(() {
        _people = results[0] as List<AuthorPreview>;
        _communities = results[1] as List<CommunityModel>;
        _pages = results[2] as List<BusinessPageModel>;
      });
    } on AppException catch (e) {
      if (!mounted) return;
      setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _toggleCommunity(int index) async {
    final repo = ref.read(exploreRepositoryProvider);
    if (repo == null) return;
    final original = _communities[index];
    final nextJoined = !original.isJoined;
    setState(() {
      _communities[index] = original.copyWith(
        isJoined: nextJoined,
        memberCount: nextJoined
            ? original.memberCount + 1
            : (original.memberCount > 0 ? original.memberCount - 1 : 0),
      );
    });
    try {
      await repo.toggleCommunityMembership(
        communityId: original.id,
        currentlyJoined: original.isJoined,
      );
    } on AppException catch (e) {
      if (!mounted) return;
      setState(() => _communities[index] = original);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.message)),
      );
    }
  }

  Future<void> _togglePageFollow(int index) async {
    final repo = ref.read(exploreRepositoryProvider);
    if (repo == null) return;
    final original = _pages[index];
    setState(() {
      _pages[index] = original.copyWith(isFollowing: !original.isFollowing);
    });
    try {
      final following = await repo.togglePageFollow(original.id);
      if (!mounted) return;
      setState(() => _pages[index] = original.copyWith(isFollowing: following));
    } on AppException catch (e) {
      if (!mounted) return;
      setState(() => _pages[index] = original);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.message)),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Explore'),
        bottom: PreferredSize(
          preferredSize: const Size.fromHeight(152),
          child: Column(
            children: [
              SizedBox(
                height: 44,
                child: ListView(
                  scrollDirection: Axis.horizontal,
                  padding: const EdgeInsets.symmetric(
                    horizontal: TukubiSpacing.md,
                  ),
                  children: [
                    ActionChip(
                      avatar: const Icon(Icons.smart_display_outlined, size: 16),
                      label: const Text('Reels'),
                      onPressed: () => context.push('/reels'),
                    ),
                    const SizedBox(width: 8),
                    ActionChip(
                      avatar: const Icon(Icons.podcasts_rounded, size: 16),
                      label: const Text('Podcasts'),
                      onPressed: () => context.push('/podcasts'),
                    ),
                    const SizedBox(width: 8),
                    ActionChip(
                      avatar: const Icon(Icons.live_tv_rounded, size: 16),
                      label: const Text('Live'),
                      onPressed: () => context.push('/live'),
                    ),
                    const SizedBox(width: 8),
                    ActionChip(
                      avatar: const Icon(Icons.event_outlined, size: 16),
                      label: const Text('Events'),
                      onPressed: () => context.push('/events'),
                    ),
                    const SizedBox(width: 8),
                    ActionChip(
                      avatar: const Icon(Icons.storefront_outlined, size: 16),
                      label: const Text('Marketplace'),
                      onPressed: () => context.push('/marketplace'),
                    ),
                  ],
                ),
              ),
              Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: TukubiSpacing.md,
                  vertical: TukubiSpacing.xs,
                ),
                child: TextField(
                  controller: _searchController,
                  onChanged: _onQueryChanged,
                  decoration: InputDecoration(
                    hintText: 'Search people, communities, pages...',
                    prefixIcon: const Icon(Icons.search_rounded),
                    isDense: true,
                    suffixIcon: _searchController.text.isNotEmpty
                        ? IconButton(
                            icon: const Icon(Icons.clear_rounded),
                            onPressed: () {
                              _searchController.clear();
                              _runSearch('');
                            },
                          )
                        : null,
                  ),
                ),
              ),
              TabBar(
                controller: _tabController,
                tabs: [
                  Tab(text: 'People (${_people.length})'),
                  Tab(text: 'Communities (${_communities.length})'),
                  Tab(text: 'Pages (${_pages.length})'),
                ],
              ),
            ],
          ),
        ),
      ),
      body: _loading
          ? const TukubiLoadingView()
          : _error != null
          ? TukubiErrorView(
              message: _error!,
              onRetry: () => _runSearch(_searchController.text),
            )
          : TabBarView(
              controller: _tabController,
              children: [
                _buildPeople(),
                _buildCommunities(),
                _buildPages(),
              ],
            ),
    );
  }

  Widget _buildPeople() {
    if (_people.isEmpty) {
      return const TukubiEmptyView(
        icon: Icons.people_outline_rounded,
        title: 'No matching members',
      );
    }
    return RefreshIndicator(
      onRefresh: () => _runSearch(_searchController.text),
      child: ListView.separated(
        itemCount: _people.length,
        separatorBuilder: (_, _) => const Divider(height: 1),
        itemBuilder: (context, index) {
          final person = _people[index];
          return ListTile(
            leading: TukubiAvatar(
              name: person.displayName,
              imageUrl: person.avatarUrl,
            ),
            title: Row(
              children: [
                Flexible(
                  child: Text(
                    person.displayName,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
                if (person.isVerified) ...[
                  const SizedBox(width: 4),
                  const BlueStarBadge(size: 14),
                ],
              ],
            ),
            subtitle: person.username != null
                ? Text('@${person.username}')
                : null,
            onTap: () => context.push('/user/${person.id}'),
          );
        },
      ),
    );
  }

  Widget _buildCommunities() {
    if (_communities.isEmpty) {
      return const TukubiEmptyView(
        icon: Icons.groups_outlined,
        title: 'No matching communities',
      );
    }
    return RefreshIndicator(
      onRefresh: () => _runSearch(_searchController.text),
      child: ListView.separated(
        itemCount: _communities.length,
        separatorBuilder: (_, _) => const Divider(height: 1),
        itemBuilder: (context, index) {
          final c = _communities[index];
          return ListTile(
            leading: TukubiAvatar(name: c.name, imageUrl: c.avatarUrl),
            title: Text(c.name, overflow: TextOverflow.ellipsis),
            subtitle: Text(
              '${c.memberCount} members${c.description != null && c.description!.isNotEmpty ? ' · ${c.description}' : ''}',
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
            ),
            trailing: c.isJoined
                ? OutlinedButton(
                    onPressed: () => _toggleCommunity(index),
                    child: const Text('Joined'),
                  )
                : FilledButton(
                    onPressed: () => _toggleCommunity(index),
                    child: const Text('Join'),
                  ),
          );
        },
      ),
    );
  }

  Widget _buildPages() {
    if (_pages.isEmpty) {
      return const TukubiEmptyView(
        icon: Icons.storefront_outlined,
        title: 'No matching pages',
      );
    }
    return RefreshIndicator(
      onRefresh: () => _runSearch(_searchController.text),
      child: ListView.separated(
        itemCount: _pages.length,
        separatorBuilder: (_, _) => const Divider(height: 1),
        itemBuilder: (context, index) {
          final p = _pages[index];
          return ListTile(
            leading: TukubiAvatar(name: p.name, imageUrl: p.avatarUrl),
            title: Row(
              children: [
                Flexible(
                  child: Text(p.name, overflow: TextOverflow.ellipsis),
                ),
                if (p.isVerified) ...[
                  const SizedBox(width: 4),
                  const BlueStarBadge(size: 14),
                ],
              ],
            ),
            subtitle: p.category != null
                ? Text(p.category!)
                : p.description != null
                ? Text(
                    p.description!,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  )
                : null,
            trailing: p.isFollowing
                ? OutlinedButton(
                    onPressed: () => _togglePageFollow(index),
                    child: const Text('Following'),
                  )
                : FilledButton(
                    onPressed: () => _togglePageFollow(index),
                    child: const Text('Follow'),
                  ),
          );
        },
      ),
    );
  }
}
