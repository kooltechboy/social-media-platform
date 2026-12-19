import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../app/theme/tukubi_tokens.dart';
import '../../../core/errors/app_exception.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/widgets/tukubi_button.dart';
import '../../../shared/widgets/tukubi_logo.dart';
import '../data/auth_repository.dart';
import '../domain/auth_validators.dart';

class SignUpScreen extends ConsumerStatefulWidget {
  const SignUpScreen({super.key});

  @override
  ConsumerState<SignUpScreen> createState() => _SignUpScreenState();
}

class _SignUpScreenState extends ConsumerState<SignUpScreen> {
  final _formKey = GlobalKey<FormState>();
  final _displayNameController = TextEditingController();
  final _usernameController = TextEditingController();
  final _emailController = TextEditingController();
  final _passwordController = TextEditingController();
  final _confirmController = TextEditingController();
  bool _acceptedTerms = false;
  bool _obscurePassword = true;
  bool _isLoading = false;
  String? _errorText;

  @override
  void dispose() {
    _displayNameController.dispose();
    _usernameController.dispose();
    _emailController.dispose();
    _passwordController.dispose();
    _confirmController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final l10n = AppLocalizations.of(context)!;
    if (!_formKey.currentState!.validate()) return;
    if (!_acceptedTerms) {
      setState(() => _errorText = l10n.authErrorTermsRequired);
      return;
    }

    final repo = ref.read(authRepositoryProvider);
    if (repo == null) return;

    setState(() {
      _isLoading = true;
      _errorText = null;
    });

    try {
      final result = await repo.signUp(
        email: _emailController.text,
        password: _passwordController.text,
        username: _usernameController.text,
        displayName: _displayNameController.text,
      );

      if (!mounted) return;
      if (result.requiresEmailConfirmation) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(l10n.authEmailVerificationSent)),
        );
        context.go('/login');
      } else {
        context.go('/onboarding');
      }
    } on AppException catch (e) {
      if (!mounted) return;
      setState(() => _errorText = e.message);
    } finally {
      if (mounted) setState(() => _isLoading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.tukubi;

    return Scaffold(
      appBar: AppBar(title: Text(l10n.authSignUpTitle)),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(TukubiSpacing.lg),
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 440),
              child: Form(
                key: _formKey,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Center(child: TukubiLogo(height: 36)),
                    const SizedBox(height: TukubiSpacing.sm),
                    Text(
                      l10n.authSignUpSubtitle,
                      textAlign: TextAlign.center,
                      style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                        color: tokens.textMuted,
                      ),
                    ),
                    const SizedBox(height: TukubiSpacing.lg),
                    if (_errorText != null) ...[
                      Container(
                        padding: const EdgeInsets.all(TukubiSpacing.sm),
                        decoration: BoxDecoration(
                          color: TukubiBrandColors.danger.withValues(
                            alpha: 0.12,
                          ),
                          borderRadius: BorderRadius.circular(TukubiRadii.md),
                        ),
                        child: Text(
                          _errorText!,
                          style: const TextStyle(
                            color: TukubiBrandColors.danger,
                          ),
                        ),
                      ),
                      const SizedBox(height: TukubiSpacing.md),
                    ],
                    TextFormField(
                      controller: _displayNameController,
                      textInputAction: TextInputAction.next,
                      decoration: InputDecoration(
                        labelText: l10n.authDisplayNameLabel,
                        hintText: l10n.authDisplayNameHint,
                        prefixIcon: const Icon(Icons.person_outline_rounded),
                      ),
                      validator: (v) =>
                          AuthValidators.isValidDisplayName(v ?? '')
                          ? null
                          : l10n.authErrorDisplayNameRequired,
                    ),
                    const SizedBox(height: TukubiSpacing.md),
                    TextFormField(
                      controller: _usernameController,
                      textInputAction: TextInputAction.next,
                      autocorrect: false,
                      decoration: InputDecoration(
                        labelText: l10n.authUsernameLabel,
                        hintText: l10n.authUsernameHint,
                        prefixIcon: const Icon(Icons.alternate_email_rounded),
                        prefixText: '@',
                      ),
                      validator: (v) =>
                          AuthValidators.isValidUsername(v ?? '')
                          ? null
                          : l10n.authErrorUsernameInvalid,
                    ),
                    const SizedBox(height: TukubiSpacing.md),
                    TextFormField(
                      controller: _emailController,
                      keyboardType: TextInputType.emailAddress,
                      textInputAction: TextInputAction.next,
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
                    const SizedBox(height: TukubiSpacing.md),
                    TextFormField(
                      controller: _passwordController,
                      obscureText: _obscurePassword,
                      textInputAction: TextInputAction.next,
                      decoration: InputDecoration(
                        labelText: l10n.authPasswordLabel,
                        hintText: l10n.authPasswordHint,
                        prefixIcon: const Icon(Icons.lock_outline_rounded),
                        suffixIcon: IconButton(
                          onPressed: () => setState(
                            () => _obscurePassword = !_obscurePassword,
                          ),
                          icon: Icon(
                            _obscurePassword
                                ? Icons.visibility_outlined
                                : Icons.visibility_off_outlined,
                          ),
                        ),
                      ),
                      validator: (v) =>
                          AuthValidators.isValidPassword(v ?? '')
                          ? null
                          : l10n.authErrorPasswordShort,
                    ),
                    const SizedBox(height: TukubiSpacing.md),
                    TextFormField(
                      controller: _confirmController,
                      obscureText: _obscurePassword,
                      textInputAction: TextInputAction.done,
                      decoration: InputDecoration(
                        labelText: l10n.authConfirmPasswordLabel,
                        prefixIcon: const Icon(Icons.lock_outline_rounded),
                        suffixIcon: IconButton(
                          onPressed: () => setState(
                            () => _obscurePassword = !_obscurePassword,
                          ),
                          icon: Icon(
                            _obscurePassword
                                ? Icons.visibility_outlined
                                : Icons.visibility_off_outlined,
                          ),
                        ),
                      ),
                      validator: (v) => v == _passwordController.text
                          ? null
                          : l10n.authErrorPasswordMismatch,
                    ),
                    const SizedBox(height: TukubiSpacing.sm),
                    CheckboxListTile(
                      contentPadding: EdgeInsets.zero,
                      controlAffinity: ListTileControlAffinity.leading,
                      value: _acceptedTerms,
                      onChanged: (v) =>
                          setState(() => _acceptedTerms = v ?? false),
                      title: Text(
                        l10n.authTermsAgreement,
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                    ),
                    const SizedBox(height: TukubiSpacing.md),
                    TukubiButton(
                      label: l10n.authCreateAccountButton,
                      onPressed: _submit,
                      isLoading: _isLoading,
                    ),
                    const SizedBox(height: TukubiSpacing.md),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Text(
                          l10n.authHaveAccount,
                          style: Theme.of(context).textTheme.bodyMedium
                              ?.copyWith(color: tokens.textMuted),
                        ),
                        TextButton(
                          onPressed: () => context.pop(),
                          child: Text(l10n.authSignInButton),
                        ),
                      ],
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
