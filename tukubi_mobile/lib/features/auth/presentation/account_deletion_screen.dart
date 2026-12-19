import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/theme/tukubi_tokens.dart';
import '../../../core/errors/app_exception.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/widgets/state_views.dart';
import '../../../shared/widgets/tukubi_button.dart';
import '../data/auth_repository.dart';

/// App Store Guideline 5.1.1(v) compliant in-app account deletion workflow
/// wired directly to migration `00116` RPCs (`request_account_deletion`,
/// `cancel_account_deletion`).
class AccountDeletionScreen extends ConsumerStatefulWidget {
  const AccountDeletionScreen({super.key});

  @override
  ConsumerState<AccountDeletionScreen> createState() =>
      _AccountDeletionScreenState();
}

class _AccountDeletionScreenState extends ConsumerState<AccountDeletionScreen> {
  final _reasonController = TextEditingController();
  bool _submitting = false;

  @override
  void dispose() {
    _reasonController.dispose();
    super.dispose();
  }

  Future<void> _requestDeletion() async {
    final repo = ref.read(authRepositoryProvider);
    if (repo == null) return;
    setState(() => _submitting = true);
    try {
      await repo.requestAccountDeletion(reason: _reasonController.text);
      ref.invalidate(activeDeletionRequestProvider);
      ref.invalidate(currentProfileProvider);
    } on AppException catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.message)),
      );
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  Future<void> _cancelDeletion(String requestId) async {
    final repo = ref.read(authRepositoryProvider);
    if (repo == null) return;
    final l10n = AppLocalizations.of(context)!;
    setState(() => _submitting = true);
    try {
      await repo.cancelAccountDeletion(requestId);
      ref.invalidate(activeDeletionRequestProvider);
      ref.invalidate(currentProfileProvider);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.deleteAccountCancelled)),
      );
    } on AppException catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.message)),
      );
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.tukubi;
    final requestAsync = ref.watch(activeDeletionRequestProvider);

    return Scaffold(
      appBar: AppBar(title: Text(l10n.deleteAccountTitle)),
      body: SafeArea(
        child: requestAsync.when(
          loading: () => const TukubiLoadingView(),
          error: (e, _) => TukubiErrorView(
            message: mapToAppException(e).message,
            onRetry: () => ref.invalidate(activeDeletionRequestProvider),
          ),
          data: (existing) {
            return SingleChildScrollView(
              padding: const EdgeInsets.all(TukubiSpacing.lg),
              child: existing != null
                  ? Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        const Icon(
                          Icons.schedule_rounded,
                          size: 48,
                          color: TukubiBrandColors.warning,
                        ),
                        const SizedBox(height: TukubiSpacing.md),
                        Text(
                          l10n.deleteAccountPendingTitle,
                          textAlign: TextAlign.center,
                          style: Theme.of(context).textTheme.headlineMedium,
                        ),
                        const SizedBox(height: TukubiSpacing.xs),
                        Text(
                          l10n.deleteAccountPendingBody,
                          textAlign: TextAlign.center,
                          style: Theme.of(context).textTheme.bodyMedium
                              ?.copyWith(color: tokens.textMuted),
                        ),
                        const SizedBox(height: TukubiSpacing.lg),
                        TukubiButton(
                          label: l10n.deleteAccountCancelButton,
                          isLoading: _submitting,
                          onPressed: () => _cancelDeletion(existing.id),
                        ),
                      ],
                    )
                  : Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Container(
                          padding: const EdgeInsets.all(TukubiSpacing.md),
                          decoration: BoxDecoration(
                            color: TukubiBrandColors.danger.withValues(
                              alpha: 0.12,
                            ),
                            borderRadius: BorderRadius.circular(TukubiRadii.md),
                            border: Border.all(
                              color: TukubiBrandColors.danger.withValues(
                                alpha: 0.4,
                              ),
                            ),
                          ),
                          child: Text(
                            l10n.deleteAccountWarning,
                            style: Theme.of(context).textTheme.bodyMedium,
                          ),
                        ),
                        const SizedBox(height: TukubiSpacing.lg),
                        TextField(
                          controller: _reasonController,
                          maxLines: 3,
                          decoration: InputDecoration(
                            labelText: l10n.deleteAccountReasonLabel,
                            hintText: l10n.deleteAccountReasonHint,
                          ),
                        ),
                        const SizedBox(height: TukubiSpacing.lg),
                        TukubiButton(
                          label: l10n.deleteAccountRequestButton,
                          variant: TukubiButtonVariant.danger,
                          isLoading: _submitting,
                          onPressed: _requestDeletion,
                        ),
                      ],
                    ),
            );
          },
        ),
      ),
    );
  }
}
