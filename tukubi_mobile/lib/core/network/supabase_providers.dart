import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../../app/config/app_config.dart';

/// Exposes whether the app was launched with valid public Supabase client config.
final isSupabaseConfiguredProvider = Provider<bool>(
  (ref) => AppConfig.isSupabaseConfigured && !AppConfig.containsUnsafeKey,
);

/// Exposes the initialized SupabaseClient (null only when running unconfigured).
final supabaseClientProvider = Provider<SupabaseClient?>((ref) {
  if (!ref.watch(isSupabaseConfiguredProvider)) return null;
  return Supabase.instance.client;
});

/// Reactive Supabase AuthState stream driving router guards and session UI.
final authStateStreamProvider = StreamProvider<AuthState>((ref) {
  final client = ref.watch(supabaseClientProvider);
  if (client == null) return const Stream.empty();
  return client.auth.onAuthStateChange;
});

/// Currently signed-in user (updates automatically on sign-in/refresh/logout).
final currentUserProvider = Provider<User?>((ref) {
  final client = ref.watch(supabaseClientProvider);
  final authState = ref.watch(authStateStreamProvider);
  return authState.asData?.value.session?.user ?? client?.auth.currentUser;
});
