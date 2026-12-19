import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../../../app/theme/tukubi_tokens.dart';
import '../../../core/errors/app_exception.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/widgets/tukubi_button.dart';
import '../../../shared/widgets/tukubi_logo.dart';
import '../data/auth_repository.dart';
import '../domain/auth_validators.dart';

class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key});

  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  final _formKey = GlobalKey<FormState>();
  final _emailController = TextEditingController();
  final _passwordController = TextEditingController();
  bool _obscurePassword = true;
  bool _isLoading = false;
  String? _errorText;

  @override
  void dispose() {
    _emailController.dispose();
    _passwordController.dispose();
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
      await repo.signInWithPassword(
        email: _emailController.text,
        password: _passwordController.text,
      );
    } on AppException catch (e) {
      if (!mounted) return;
      final l10n = AppLocalizations.of(context)!;
      setState(() {
        _errorText = e.code == 'invalid_credentials'
            ? l10n.authErrorInvalidCredentials
            : e is NetworkException
            ? l10n.authErrorNetwork
            : e.message;
      });
    } finally {
      if (mounted) setState(() => _isLoading = false);
    }
  }

  Future<void> _signInOAuth(OAuthProvider provider) async {
    final repo = ref.read(authRepositoryProvider);
    if (repo == null) return;

    setState(() {
      _isLoading = true;
      _errorText = null;
    });

    try {
      await repo.signInWithOAuth(provider);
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
    final isIos = defaultTargetPlatform == TargetPlatform.iOS;

    return Scaffold(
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
                    const SizedBox(height: TukubiSpacing.lg),
                    const Center(child: TukubiLogo(height: 44)),
                    const SizedBox(height: TukubiSpacing.sm),
                    Text(
                      l10n.appTagline,
                      textAlign: TextAlign.center,
                      style: Theme.of(context).textTheme.bodySmall?.copyWith(
                        color: TukubiBrandColors.caribbeanTeal,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: TukubiSpacing.xl),
                    Text(
                      l10n.authSignInTitle,
                      style: Theme.of(context).textTheme.headlineMedium,
                    ),
                    const SizedBox(height: TukubiSpacing.xs),
                    Text(
                      l10n.authSignInSubtitle,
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
                          border: Border.all(
                            color: TukubiBrandColors.danger.withValues(
                              alpha: 0.4,
                            ),
                          ),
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
                      controller: _emailController,
                      keyboardType: TextInputType.emailAddress,
                      autofillHints: const [AutofillHints.email],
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
                      autofillHints: const [AutofillHints.password],
                      textInputAction: TextInputAction.done,
                      onFieldSubmitted: (_) => _submit(),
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
                    Align(
                      alignment: Alignment.centerRight,
                      child: TextButton(
                        onPressed: () => context.push('/forgot-password'),
                        child: Text(l10n.authForgotPassword),
                      ),
                    ),
                    const SizedBox(height: TukubiSpacing.xs),
                    TukubiButton(
                      label: l10n.authSignInButton,
                      onPressed: _submit,
                      isLoading: _isLoading,
                    ),
                    const SizedBox(height: TukubiSpacing.lg),
                    Row(
                      children: [
                        const Expanded(child: Divider()),
                        Padding(
                          padding: const EdgeInsets.symmetric(
                            horizontal: TukubiSpacing.sm,
                          ),
                          child: Text(
                            l10n.authOrContinueWith,
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                        ),
                        const Expanded(child: Divider()),
                      ],
                    ),
                    const SizedBox(height: TukubiSpacing.md),
                    TukubiButton(
                      label: l10n.authContinueGoogle,
                      icon: Icons.g_mobiledata_rounded,
                      variant: TukubiButtonVariant.secondary,
                      onPressed: _isLoading
                          ? null
                          : () => _signInOAuth(OAuthProvider.google),
                    ),
                    const SizedBox(height: TukubiSpacing.sm),
                    TukubiButton(
                      label: l10n.authContinueFacebook,
                      icon: Icons.facebook_rounded,
                      variant: TukubiButtonVariant.secondary,
                      onPressed: _isLoading
                          ? null
                          : () => _signInOAuth(OAuthProvider.facebook),
                    ),
                    if (isIos) ...[
                      const SizedBox(height: TukubiSpacing.sm),
                      TukubiButton(
                        label: l10n.authContinueApple,
                        icon: Icons.apple_rounded,
                        variant: TukubiButtonVariant.secondary,
                        onPressed: _isLoading
                            ? null
                            : () => _signInOAuth(OAuthProvider.apple),
                      ),
                    ],
                    const SizedBox(height: TukubiSpacing.xl),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Text(
                          l10n.authNoAccount,
                          style: Theme.of(context).textTheme.bodyMedium
                              ?.copyWith(color: tokens.textMuted),
                        ),
                        TextButton(
                          onPressed: () => context.push('/signup'),
                          child: Text(l10n.authCreateAccountButton),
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
