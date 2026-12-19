// ignore: unused_import
import 'package:intl/intl.dart' as intl;

import 'app_localizations.dart';

// ignore_for_file: type=lint

/// The translations for French (`fr`).
class AppLocalizationsFr extends AppLocalizations {
  AppLocalizationsFr([String locale = 'fr']) : super(locale);

  @override
  String get appName => 'TUKUBI';

  @override
  String get appTagline => 'La Caraïbe Connectée.';

  @override
  String get appSubTagline => 'Né dans la Caraïbe. Conçu pour le Monde.';

  @override
  String get navHome => 'Accueil';

  @override
  String get navExplore => 'Explorer';

  @override
  String get navCreate => 'Créer';

  @override
  String get navMessages => 'Messages';

  @override
  String get navProfile => 'Profil';

  @override
  String get actionContinue => 'Continuer';

  @override
  String get actionSave => 'Enregistrer';

  @override
  String get actionCancel => 'Annuler';

  @override
  String get actionRetry => 'Réessayer';

  @override
  String get actionSkip => 'Passer pour l’instant';

  @override
  String get actionSignOut => 'Se déconnecter';

  @override
  String get actionBack => 'Retour';

  @override
  String get actionOpenSettings => 'Paramètres';

  @override
  String get actionConfirm => 'Confirmer';

  @override
  String get offlineBanner =>
      'Vous êtes hors ligne. Les modifications seront synchronisées à la reconnexion.';

  @override
  String get configMissingTitle => 'Configuration requise';

  @override
  String get configMissingBody =>
      'Fournissez SUPABASE_URL et SUPABASE_ANON_KEY via --dart-define-from-file pour lancer TUKUBI.';

  @override
  String get authSignInTitle => 'Bon retour';

  @override
  String get authSignInSubtitle =>
      'Connectez-vous pour échanger avec la Caraïbe et la diaspora.';

  @override
  String get authSignUpTitle => 'Rejoindre TUKUBI';

  @override
  String get authSignUpSubtitle =>
      'Un seul compte pour le Web, Android et iOS.';

  @override
  String get authEmailLabel => 'Adresse e-mail';

  @override
  String get authEmailHint => 'vous@exemple.com';

  @override
  String get authPasswordLabel => 'Mot de passe';

  @override
  String get authPasswordHint => '8 caractères minimum';

  @override
  String get authConfirmPasswordLabel => 'Confirmer le mot de passe';

  @override
  String get authUsernameLabel => 'Nom d’utilisateur';

  @override
  String get authUsernameHint => 'ex. createurcaraibe';

  @override
  String get authDisplayNameLabel => 'Nom affiché';

  @override
  String get authDisplayNameHint => 'Votre nom public';

  @override
  String get authSignInButton => 'Se connecter';

  @override
  String get authCreateAccountButton => 'Créer un compte';

  @override
  String get authForgotPassword => 'Mot de passe oublié ?';

  @override
  String get authNoAccount => 'Nouveau sur TUKUBI ?';

  @override
  String get authHaveAccount => 'Vous avez déjà un compte ?';

  @override
  String get authOrContinueWith => 'ou continuer avec';

  @override
  String get authContinueGoogle => 'Continuer avec Google';

  @override
  String get authContinueFacebook => 'Continuer avec Facebook';

  @override
  String get authContinueApple => 'Continuer avec Apple';

  @override
  String get authResetTitle => 'Réinitialiser le mot de passe';

  @override
  String get authResetSubtitle =>
      'Saisissez l’adresse e-mail de votre compte TUKUBI pour recevoir un lien.';

  @override
  String get authResetButton => 'Envoyer le lien';

  @override
  String get authResetSent =>
      'Consultez votre e-mail pour réinitialiser votre mot de passe.';

  @override
  String get authNewPasswordTitle => 'Nouveau mot de passe';

  @override
  String get authNewPasswordButton => 'Mettre à jour';

  @override
  String get authPasswordUpdated =>
      'Mot de passe mis à jour. Vous pouvez continuer.';

  @override
  String get authEmailVerificationSent =>
      'Consultez votre e-mail pour confirmer votre compte avant de vous connecter.';

  @override
  String get authTermsAgreement =>
      'J’accepte les Conditions d’utilisation, la Politique de confidentialité et les Règles communautaires de TUKUBI.';

  @override
  String get authErrorInvalidCredentials => 'E-mail ou mot de passe incorrect.';

  @override
  String get authErrorNetwork =>
      'Erreur réseau. Vérifiez votre connexion et réessayez.';

  @override
  String get authErrorEmailInvalid => 'Saisissez une adresse e-mail valide.';

  @override
  String get authErrorPasswordShort =>
      'Le mot de passe doit contenir au moins 8 caractères.';

  @override
  String get authErrorPasswordMismatch =>
      'Les mots de passe ne correspondent pas.';

  @override
  String get authErrorUsernameInvalid =>
      'Utilisez 3 à 30 lettres minuscules, chiffres ou underscores.';

  @override
  String get authErrorDisplayNameRequired => 'Le nom affiché est requis.';

  @override
  String get authErrorTermsRequired =>
      'Veuillez accepter les conditions pour continuer.';

  @override
  String get onboardingTitle => 'Personnalisez TUKUBI';

  @override
  String get onboardingSubtitle =>
      'Partagez vos racines caribéennes si vous le souhaitez — l’identité culturelle est facultative et privée par défaut.';

  @override
  String get onboardingTerritoryLabel =>
      'Territoire caribéen ou diaspora (facultatif)';

  @override
  String get onboardingTerritoryNone => 'Je préfère ne pas préciser';

  @override
  String get onboardingInterestsLabel => 'Choisissez vos centres d’intérêt';

  @override
  String get onboardingPrivacyNote =>
      'Vous pouvez modifier ou masquer ces informations à tout moment dans les Paramètres.';

  @override
  String get onboardingFinishButton => 'Entrer sur TUKUBI';

  @override
  String get homeTitle => 'Accueil';

  @override
  String get homePhaseNote =>
      'Connecté à votre compte TUKUBI réel. Le fil complet, les stories et les réactions arrivent en Phase 2.';

  @override
  String get exploreTitle => 'Explorer';

  @override
  String get explorePhaseNote =>
      'La recherche de membres, communautés, pages, événements et créateurs arrive en Phase 2.';

  @override
  String get createTitle => 'Créer';

  @override
  String get createPhaseNote =>
      'L’éditeur texte, photos, vidéo et brouillons hors ligne arrive en Phase 2.';

  @override
  String get messagesTitle => 'Messages';

  @override
  String get messagesPhaseNote =>
      'La messagerie temps réel 1:1 et groupe avec notifications push arrive en Phase 3.';

  @override
  String get messagesSecurityNotice =>
      'Les messages sont chiffrés en transit (TLS) et au repos.';

  @override
  String get profileTitle => 'Profil';

  @override
  String profileSignedInAs(String email) {
    return 'Connecté en tant que $email';
  }

  @override
  String get profileEditComingSoon =>
      'La modification du profil et les médias arrivent en Phase 2.';

  @override
  String get settingsTitle => 'Paramètres';

  @override
  String get settingsAppearance => 'Apparence';

  @override
  String get settingsThemeDark => 'Midnight Reef (Sombre)';

  @override
  String get settingsThemeLight => 'Island Daylight (Clair)';

  @override
  String get settingsThemeSystem => 'Système';

  @override
  String get settingsLanguage => 'Langue';

  @override
  String get settingsPrivacySafety => 'Confidentialité et sécurité';

  @override
  String get settingsLegal => 'Conditions, confidentialité et sécurité';

  @override
  String settingsAppVersion(String version) {
    return 'Version $version';
  }

  @override
  String get settingsDeleteAccount => 'Supprimer le compte';

  @override
  String get settingsDeleteAccountSubtitle =>
      'Planifier la suppression avec un délai de grâce de 30 jours.';

  @override
  String get settingsSignOutConfirm =>
      'Se déconnecter de TUKUBI sur cet appareil ?';

  @override
  String get deleteAccountTitle => 'Supprimer le compte';

  @override
  String get deleteAccountWarning =>
      'Votre compte sera placé en délai de grâce de 30 jours. Vous pouvez annuler avant la suppression définitive.';

  @override
  String get deleteAccountReasonLabel => 'Raison (facultatif)';

  @override
  String get deleteAccountReasonHint => 'Dites-nous pourquoi vous partez';

  @override
  String get deleteAccountRequestButton => 'Planifier la suppression';

  @override
  String get deleteAccountPendingTitle => 'Suppression planifiée';

  @override
  String get deleteAccountPendingBody =>
      'Votre compte est actuellement planifié pour suppression. Vous pouvez annuler cette demande.';

  @override
  String get deleteAccountCancelButton => 'Annuler la demande';

  @override
  String get deleteAccountCancelled =>
      'Demande annulée. Votre compte est de nouveau actif.';

  @override
  String get stateErrorTitle => 'Une erreur est survenue';

  @override
  String get stateEmptyTitle => 'Rien ici pour le moment';

  @override
  String get stateLoadingLabel => 'Chargement';
}
