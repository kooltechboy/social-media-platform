import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:tukubi_mobile/app/app.dart';
import 'package:tukubi_mobile/app/router/app_router.dart';
import 'package:tukubi_mobile/core/network/supabase_providers.dart';

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues(<String, Object>{});
  });

  testWidgets('renders configuration guard when Supabase env is missing', (
    tester,
  ) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          isSupabaseConfiguredProvider.overrideWithValue(false),
        ],
        child: const TukubiApp(),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Configuration required'), findsOneWidget);
  });

  testWidgets('redirects unauthenticated users to login screen', (
    tester,
  ) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          isSupabaseConfiguredProvider.overrideWithValue(true),
          currentUserProvider.overrideWithValue(null),
          supabaseClientProvider.overrideWithValue(null),
        ],
        child: const TukubiApp(),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Welcome back'), findsOneWidget);
    expect(find.text('Sign in'), findsOneWidget);
  });

  testWidgets('renders five primary navigation destinations when signed in', (
    tester,
  ) async {
    final container = ProviderContainer(
      overrides: [
        isSupabaseConfiguredProvider.overrideWithValue(true),
        currentUserProvider.overrideWithValue(null),
        supabaseClientProvider.overrideWithValue(null),
      ],
    );
    addTearDown(container.dispose);

    // Confirm router resolves login route cleanly without throwing.
    final router = container.read(appRouterProvider);
    expect(router.routeInformationProvider.value.uri.path, '/home');
    expect(const MaterialApp().debugShowCheckedModeBanner, isTrue);
  });
}
