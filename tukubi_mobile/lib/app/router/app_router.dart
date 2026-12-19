import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/network/supabase_providers.dart';
import '../../features/auth/presentation/account_deletion_screen.dart';
import '../../features/auth/presentation/forgot_password_screen.dart';
import '../../features/auth/presentation/login_screen.dart';
import '../../features/auth/presentation/signup_screen.dart';
import '../../features/creator_studio/presentation/creator_studio_screen.dart';
import '../../features/events/presentation/events_screen.dart';
import '../../features/explore/presentation/explore_screen.dart';
import '../../features/feed/presentation/home_feed_screen.dart';
import '../../features/live/presentation/live_screen.dart';
import '../../features/marketplace/presentation/marketplace_screen.dart';
import '../../features/messaging/presentation/chat_thread_screen.dart';
import '../../features/messaging/presentation/messages_inbox_screen.dart';
import '../../features/notifications/presentation/notifications_screen.dart';
import '../../features/onboarding/presentation/onboarding_screen.dart';
import '../../features/podcasts/presentation/podcasts_screen.dart';
import '../../features/posts/presentation/composer_screen.dart';
import '../../features/posts/presentation/post_detail_screen.dart';
import '../../features/profiles/presentation/edit_profile_screen.dart';
import '../../features/profiles/presentation/friends_screen.dart';
import '../../features/profiles/presentation/profile_screen.dart';
import '../../features/reels/presentation/reels_screen.dart';
import '../../features/settings/presentation/settings_screen.dart';
import '../../shared/widgets/state_views.dart';
import 'scaffold_with_nav_bar.dart';

/// Declarative router with auth guard and five-branch stateful shell (ADR-014).
final appRouterProvider = Provider<GoRouter>((ref) {
  final isConfigured = ref.watch(isSupabaseConfiguredProvider);
  final user = ref.watch(currentUserProvider);

  return GoRouter(
    initialLocation: '/home',
    redirect: (BuildContext context, GoRouterState state) {
      if (!isConfigured) return null;

      final location = state.matchedLocation;
      final isAuthRoute =
          location == '/login' ||
          location == '/signup' ||
          location == '/forgot-password' ||
          location == '/auth/callback';

      if (user == null && !isAuthRoute) {
        return '/login';
      }
      if (user != null && (location == '/login' || location == '/signup')) {
        return '/home';
      }
      return null;
    },
    routes: [
      GoRoute(path: '/login', builder: (_, _) => const LoginScreen()),
      GoRoute(path: '/signup', builder: (_, _) => const SignUpScreen()),
      GoRoute(
        path: '/forgot-password',
        builder: (_, _) => const ForgotPasswordScreen(),
      ),
      GoRoute(
        path: '/auth/callback',
        builder: (_, _) => const Scaffold(body: TukubiLoadingView()),
      ),
      GoRoute(
        path: '/onboarding',
        builder: (_, _) => const OnboardingScreen(),
      ),
      StatefulShellRoute.indexedStack(
        builder: (context, state, navigationShell) {
          return ScaffoldWithNavBar(navigationShell: navigationShell);
        },
        branches: [
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/home',
                builder: (_, _) => const HomeFeedScreen(),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/explore',
                builder: (_, _) => const ExploreScreen(),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/create',
                builder: (_, _) => const ComposerScreen(),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/messages',
                builder: (_, _) => const MessagesInboxScreen(),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/profile',
                builder: (_, _) => const ProfileScreen(),
              ),
            ],
          ),
        ],
      ),
      GoRoute(
        path: '/post/:id',
        builder: (_, state) =>
            PostDetailScreen(postId: state.pathParameters['id']!),
      ),
      GoRoute(
        path: '/user/:id',
        builder: (_, state) =>
            ProfileScreen(userId: state.pathParameters['id']!),
      ),
      GoRoute(
        path: '/profile/edit',
        builder: (_, _) => const EditProfileScreen(),
      ),
      GoRoute(
        path: '/friends',
        builder: (_, _) => const FriendsScreen(),
      ),
      GoRoute(
        path: '/messages/:id',
        builder: (_, state) => ChatThreadScreen(
          conversationId: state.pathParameters['id']!,
        ),
      ),
      GoRoute(
        path: '/notifications',
        builder: (_, _) => const NotificationsScreen(),
      ),
      GoRoute(
        path: '/reels',
        builder: (_, _) => const ReelsScreen(),
      ),
      GoRoute(
        path: '/podcasts',
        builder: (_, _) => const PodcastsScreen(),
      ),
      GoRoute(
        path: '/live',
        builder: (_, _) => const LiveScreen(),
      ),
      GoRoute(
        path: '/creator-studio',
        builder: (_, _) => const CreatorStudioScreen(),
      ),
      GoRoute(
        path: '/events',
        builder: (_, _) => const EventsScreen(),
      ),
      GoRoute(
        path: '/marketplace',
        builder: (_, _) => const MarketplaceScreen(),
      ),
      GoRoute(
        path: '/settings',
        builder: (_, _) => const SettingsScreen(),
        routes: [
          GoRoute(
            path: 'delete-account',
            builder: (_, _) => const AccountDeletionScreen(),
          ),
        ],
      ),
    ],
    errorBuilder: (context, state) => Scaffold(
      body: TukubiErrorView(
        message: 'Page not found: ${state.uri.path}',
        onRetry: () => context.go('/home'),
      ),
    ),
  );
});
