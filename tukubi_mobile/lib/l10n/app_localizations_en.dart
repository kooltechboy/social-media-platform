// ignore: unused_import
import 'package:intl/intl.dart' as intl;

import 'app_localizations.dart';

// ignore_for_file: type=lint

/// The translations for English (`en`).
class AppLocalizationsEn extends AppLocalizations {
  AppLocalizationsEn([String locale = 'en']) : super(locale);

  @override
  String get appName => 'TUKUBI';

  @override
  String get appTagline => 'The Caribbean Connected.';

  @override
  String get appSubTagline => 'Born in the Caribbean. Built for the World.';

  @override
  String get navHome => 'Home';

  @override
  String get navExplore => 'Explore';

  @override
  String get navCreate => 'Create';

  @override
  String get navMessages => 'Messages';

  @override
  String get navProfile => 'Profile';

  @override
  String get actionContinue => 'Continue';

  @override
  String get actionSave => 'Save';

  @override
  String get actionCancel => 'Cancel';

  @override
  String get actionRetry => 'Retry';

  @override
  String get actionSkip => 'Skip for now';

  @override
  String get actionSignOut => 'Sign out';

  @override
  String get actionBack => 'Back';

  @override
  String get actionOpenSettings => 'Settings';

  @override
  String get actionConfirm => 'Confirm';

  @override
  String get offlineBanner =>
      'You are offline. Changes will sync when reconnected.';

  @override
  String get configMissingTitle => 'Configuration required';

  @override
  String get configMissingBody =>
      'Provide SUPABASE_URL and SUPABASE_ANON_KEY via --dart-define-from-file to launch TUKUBI.';

  @override
  String get authSignInTitle => 'Welcome back';

  @override
  String get authSignInSubtitle =>
      'Sign in to connect across the Caribbean and the diaspora.';

  @override
  String get authSignUpTitle => 'Join TUKUBI';

  @override
  String get authSignUpSubtitle => 'One account for Web, Android, and iOS.';

  @override
  String get authEmailLabel => 'Email address';

  @override
  String get authEmailHint => 'you@example.com';

  @override
  String get authPasswordLabel => 'Password';

  @override
  String get authPasswordHint => 'Minimum 8 characters';

  @override
  String get authConfirmPasswordLabel => 'Confirm password';

  @override
  String get authUsernameLabel => 'Username';

  @override
  String get authUsernameHint => 'e.g. islandcreator';

  @override
  String get authDisplayNameLabel => 'Display name';

  @override
  String get authDisplayNameHint => 'Your public name';

  @override
  String get authSignInButton => 'Sign in';

  @override
  String get authCreateAccountButton => 'Create account';

  @override
  String get authForgotPassword => 'Forgot password?';

  @override
  String get authNoAccount => 'New to TUKUBI?';

  @override
  String get authHaveAccount => 'Already have an account?';

  @override
  String get authOrContinueWith => 'or continue with';

  @override
  String get authContinueGoogle => 'Continue with Google';

  @override
  String get authContinueFacebook => 'Continue with Facebook';

  @override
  String get authContinueApple => 'Continue with Apple';

  @override
  String get authResetTitle => 'Reset your password';

  @override
  String get authResetSubtitle =>
      'Enter the email linked to your TUKUBI account and we will send a reset link.';

  @override
  String get authResetButton => 'Send reset link';

  @override
  String get authResetSent => 'Check your email for the password reset link.';

  @override
  String get authNewPasswordTitle => 'Set a new password';

  @override
  String get authNewPasswordButton => 'Update password';

  @override
  String get authPasswordUpdated =>
      'Password updated. You are ready to continue.';

  @override
  String get authEmailVerificationSent =>
      'Check your email to confirm your account before signing in.';

  @override
  String get authTermsAgreement =>
      'I agree to the TUKUBI Terms of Service, Privacy Notice, and Community Standards.';

  @override
  String get authErrorInvalidCredentials =>
      'Invalid email or password. Please try again.';

  @override
  String get authErrorNetwork =>
      'Network error. Check your connection and try again.';

  @override
  String get authErrorEmailInvalid => 'Enter a valid email address.';

  @override
  String get authErrorPasswordShort =>
      'Password must be at least 8 characters.';

  @override
  String get authErrorPasswordMismatch => 'Passwords do not match.';

  @override
  String get authErrorUsernameInvalid =>
      'Use 3–30 lowercase letters, numbers, or underscores.';

  @override
  String get authErrorDisplayNameRequired => 'Display name is required.';

  @override
  String get authErrorTermsRequired => 'Please accept the terms to continue.';

  @override
  String get onboardingTitle => 'Make TUKUBI yours';

  @override
  String get onboardingSubtitle =>
      'Share your Caribbean roots only if you choose — cultural identity is optional and private by default.';

  @override
  String get onboardingTerritoryLabel =>
      'Caribbean territory or diaspora hub (optional)';

  @override
  String get onboardingTerritoryNone => 'Prefer not to share';

  @override
  String get onboardingInterestsLabel => 'Choose topics you enjoy';

  @override
  String get onboardingPrivacyNote =>
      'You can change or hide these details anytime in Settings.';

  @override
  String get onboardingFinishButton => 'Enter TUKUBI';

  @override
  String get homeTitle => 'Home';

  @override
  String get homePhaseNote =>
      'Connected to your live TUKUBI account. Full ranked feed, stories, and engagement arrive in Phase 2.';

  @override
  String get exploreTitle => 'Explore';

  @override
  String get explorePhaseNote =>
      'People search, communities, pages, events, and creator discovery arrive in Phase 2.';

  @override
  String get createTitle => 'Create';

  @override
  String get createPhaseNote =>
      'Text, multi-photo, video, link preview composer with offline drafts arrives in Phase 2.';

  @override
  String get messagesTitle => 'Messages';

  @override
  String get messagesPhaseNote =>
      'Real-time 1:1 and group messaging with friend picker, receipts, and push arrives in Phase 3.';

  @override
  String get messagesSecurityNotice =>
      'Messages are encrypted in transit (TLS) and at rest.';

  @override
  String get profileTitle => 'Profile';

  @override
  String profileSignedInAs(String email) {
    return 'Signed in as $email';
  }

  @override
  String get profileEditComingSoon =>
      'Profile editing and media tabs arrive in Phase 2.';

  @override
  String get settingsTitle => 'Settings';

  @override
  String get settingsAppearance => 'Appearance';

  @override
  String get settingsThemeDark => 'Midnight Reef (Dark)';

  @override
  String get settingsThemeLight => 'Island Daylight (Light)';

  @override
  String get settingsThemeSystem => 'System default';

  @override
  String get settingsLanguage => 'Language';

  @override
  String get settingsPrivacySafety => 'Privacy & Safety';

  @override
  String get settingsLegal => 'Terms, Privacy & Safety';

  @override
  String settingsAppVersion(String version) {
    return 'App version $version';
  }

  @override
  String get settingsDeleteAccount => 'Delete account';

  @override
  String get settingsDeleteAccountSubtitle =>
      'Schedule deletion with a 30-day recovery window.';

  @override
  String get settingsSignOutConfirm => 'Sign out of TUKUBI on this device?';

  @override
  String get deleteAccountTitle => 'Delete account';

  @override
  String get deleteAccountWarning =>
      'Requesting deletion places your account in a 30-day grace period. You can cancel anytime before permanent removal.';

  @override
  String get deleteAccountReasonLabel => 'Reason (optional)';

  @override
  String get deleteAccountReasonHint => 'Tell us why you are leaving';

  @override
  String get deleteAccountRequestButton => 'Schedule account deletion';

  @override
  String get deleteAccountPendingTitle => 'Deletion scheduled';

  @override
  String get deleteAccountPendingBody =>
      'Your account is currently scheduled for deletion. You can cancel this request now.';

  @override
  String get deleteAccountCancelButton => 'Cancel deletion request';

  @override
  String get deleteAccountCancelled =>
      'Deletion request cancelled. Your account is active again.';

  @override
  String get stateErrorTitle => 'Something went wrong';

  @override
  String get stateEmptyTitle => 'Nothing here yet';

  @override
  String get stateLoadingLabel => 'Loading';
}
