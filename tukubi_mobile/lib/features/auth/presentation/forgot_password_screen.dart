import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/theme/tukubi_tokens.dart';
import '../../../core/errors/app_exception.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/widgets/tukubi_button.dart';
import '../data/auth_repository.dart';
import '../domain/auth_validators.dart';

class ForgotPasswordScreen extends ConsumerStatefulWidget {
  const ForgotPasswordScreen({super.key});

  @override
  ConsumerState<ForgotPasswordScreen> createState() =>
      _ForgotPasswordScreenState();
}

class _ForgotPasswordScreenState extends ConsumerState<ForgotPasswordScreen> {
  final _formKey = GlobalKey<FormState>();
  final _emailController = TextEditingController();
  bool _isLoading = false;
  bool _sent = false;
  String? _errorText;

  @override
  void dispose() {
    _emailController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;
    final repo = ref.read(authRepositoryProvider);
    if (repo == null) return;

    setState(() {
      _isLoading = true;
      _errorText = null;
    });

    try {
      await repo.sendPasswordResetEmail(_emailController.text);
      if (mounted) setState(() => _sent = true);
    } on AppException catch (e) {
      if (mounted) setState(() => _errorText = e.message);
    } finally {
      if (mounted) setState(() => _isLoading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.tukubi;

    return Scaffold(
      appBar: AppBar(title: Text(l10n.authResetTitle)),
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(TukubiSpacing.lg),
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 440),
              child: _sent
                  ? Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(
                          Icons.mark_email_read_outlined,
                          size: 48,
                          color: TukubiBrandColors.caribbeanTeal,
                        ),
                        const SizedBox(height: TukubiSpacing.md),
                        Text(
                          l10n.authResetSent,
                          textAlign: TextAlign.center,
                          style: Theme.of(context).textTheme.bodyLarge,
                        ),
                      ],
                    )
                  : Form(
                      key: _formKey,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Text(
                            l10n.authResetSubtitle,
                            style: Theme.of(context).textTheme.bodyMedium
                                ?.copyWith(color: tokens.textMuted),
                          ),
                          const SizedBox(height: TukubiSpacing.lg),
                          if (_errorText != null) ...[
                            Text(
                              _errorText!,
                              style: const TextStyle(
                                color: TukubiBrandColors.danger,
                              ),
                            ),
                            const SizedBox(height: TukubiSpacing.md),
                          ],
                          TextFormField(
                            controller: _emailController,
                            keyboardType: TextInputType.emailAddress,
                            decoration: InputDecoration(
                              labelText: l10n.authEmailLabel,
                              hintText: l10n.authEmailHint,
                              prefixIcon: const Icon(Icons.mail_outline_rounded),
                            ),
                            validator: (v) =>
                                AuthValidators.isValidEmail(v ?? '')
                                ? null
                                : l10n.authErrorEmailInvalid,
                          ),
                          const SizedBox(height: TukubiSpacing.lg),
                          TukubiButton(
                            label: l10n.authResetButton,
                            onPressed: _submit,
                            isLoading: _isLoading,
                          ),
                        ],
                      ),
                    ),
            ),
          ),
        ),
      ),
    );
  }
}
