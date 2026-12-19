import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../app/theme/tukubi_tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/widgets/tukubi_button.dart';
import '../../../shared/widgets/tukubi_logo.dart';

/// Privacy-first onboarding screen. Cultural identity is optional and private
/// by default per AGENTS.md Mandate 8.
class OnboardingScreen extends ConsumerStatefulWidget {
  const OnboardingScreen({super.key});

  @override
  ConsumerState<OnboardingScreen> createState() => _OnboardingScreenState();
}

class _OnboardingScreenState extends ConsumerState<OnboardingScreen> {
  static const List<String> _territories = <String>[
    'Barbados',
    'Dominican Republic',
    'Grenada',
    'Guyana',
    'Haiti',
    'Jamaica',
    'Puerto Rico',
    'Saint Lucia',
    'Trinidad & Tobago',
    'Global Diaspora',
  ];

  static const List<String> _interestTopics = <String>[
    'Music & Culture',
    'Carnival',
    'Food & Culinary',
    'Creators & Media',
    'Travel & Islands',
    'Business & Tech',
    'Sports',
    'Community',
  ];

  String? _selectedTerritory;
  final Set<String> _selectedInterests = <String>{};

  void _finish() {
    context.go('/home');
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.tukubi;

    return Scaffold(
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(TukubiSpacing.lg),
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 480),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const SizedBox(height: TukubiSpacing.md),
                  const Center(child: TukubiLogo(height: 36)),
                  const SizedBox(height: TukubiSpacing.lg),
                  Text(
                    l10n.onboardingTitle,
                    style: Theme.of(context).textTheme.headlineMedium,
                  ),
                  const SizedBox(height: TukubiSpacing.xs),
                  Text(
                    l10n.onboardingSubtitle,
                    style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                      color: tokens.textMuted,
                    ),
                  ),
                  const SizedBox(height: TukubiSpacing.lg),
                  DropdownButtonFormField<String?>(
                    initialValue: _selectedTerritory,
                    decoration: InputDecoration(
                      labelText: l10n.onboardingTerritoryLabel,
                    ),
                    items: [
                      DropdownMenuItem<String?>(
                        value: null,
                        child: Text(l10n.onboardingTerritoryNone),
                      ),
                      ..._territories.map(
                        (territory) => DropdownMenuItem<String?>(
                          value: territory,
                          child: Text(territory),
                        ),
                      ),
                    ],
                    onChanged: (value) =>
                        setState(() => _selectedTerritory = value),
                  ),
                  const SizedBox(height: TukubiSpacing.lg),
                  Text(
                    l10n.onboardingInterestsLabel,
                    style: Theme.of(context).textTheme.titleMedium,
                  ),
                  const SizedBox(height: TukubiSpacing.sm),
                  Wrap(
                    spacing: TukubiSpacing.xs,
                    runSpacing: TukubiSpacing.xs,
                    children: _interestTopics.map((topic) {
                      final selected = _selectedInterests.contains(topic);
                      return FilterChip(
                        label: Text(topic),
                        selected: selected,
                        onSelected: (value) {
                          setState(() {
                            if (value) {
                              _selectedInterests.add(topic);
                            } else {
                              _selectedInterests.remove(topic);
                            }
                          });
                        },
                      );
                    }).toList(),
                  ),
                  const SizedBox(height: TukubiSpacing.md),
                  Text(
                    l10n.onboardingPrivacyNote,
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                  const SizedBox(height: TukubiSpacing.xl),
                  TukubiButton(
                    label: l10n.onboardingFinishButton,
                    onPressed: _finish,
                  ),
                  const SizedBox(height: TukubiSpacing.xs),
                  TextButton(
                    onPressed: _finish,
                    child: Text(l10n.actionSkip),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
