// ignore: unused_import
import 'package:intl/intl.dart' as intl;

import 'app_localizations.dart';

// ignore_for_file: type=lint

/// The translations for Spanish Castilian (`es`).
class AppLocalizationsEs extends AppLocalizations {
  AppLocalizationsEs([String locale = 'es']) : super(locale);

  @override
  String get appName => 'TUKUBI';

  @override
  String get appTagline => 'El Caribe Conectado.';

  @override
  String get appSubTagline => 'Nacido en el Caribe. Creado para el Mundo.';

  @override
  String get navHome => 'Inicio';

  @override
  String get navExplore => 'Explorar';

  @override
  String get navCreate => 'Crear';

  @override
  String get navMessages => 'Mensajes';

  @override
  String get navProfile => 'Perfil';

  @override
  String get actionContinue => 'Continuar';

  @override
  String get actionSave => 'Guardar';

  @override
  String get actionCancel => 'Cancelar';

  @override
  String get actionRetry => 'Reintentar';

  @override
  String get actionSkip => 'Omitir por ahora';

  @override
  String get actionSignOut => 'Cerrar sesión';

  @override
  String get actionBack => 'Atrás';

  @override
  String get actionOpenSettings => 'Configuración';

  @override
  String get actionConfirm => 'Confirmar';

  @override
  String get offlineBanner =>
      'Estás sin conexión. Los cambios se sincronizarán al reconectar.';

  @override
  String get configMissingTitle => 'Configuración requerida';

  @override
  String get configMissingBody =>
      'Proporciona SUPABASE_URL y SUPABASE_ANON_KEY mediante --dart-define-from-file para iniciar TUKUBI.';

  @override
  String get authSignInTitle => 'Bienvenido de nuevo';

  @override
  String get authSignInSubtitle =>
      'Inicia sesión para conectar con el Caribe y la diáspora.';

  @override
  String get authSignUpTitle => 'Únete a TUKUBI';

  @override
  String get authSignUpSubtitle => 'Una cuenta para Web, Android e iOS.';

  @override
  String get authEmailLabel => 'Correo electrónico';

  @override
  String get authEmailHint => 'tu@ejemplo.com';

  @override
  String get authPasswordLabel => 'Contraseña';

  @override
  String get authPasswordHint => 'Mínimo 8 caracteres';

  @override
  String get authConfirmPasswordLabel => 'Confirmar contraseña';

  @override
  String get authUsernameLabel => 'Nombre de usuario';

  @override
  String get authUsernameHint => 'ej. creadorcaribe';

  @override
  String get authDisplayNameLabel => 'Nombre visible';

  @override
  String get authDisplayNameHint => 'Tu nombre público';

  @override
  String get authSignInButton => 'Iniciar sesión';

  @override
  String get authCreateAccountButton => 'Crear cuenta';

  @override
  String get authForgotPassword => '¿Olvidaste tu contraseña?';

  @override
  String get authNoAccount => '¿Nuevo en TUKUBI?';

  @override
  String get authHaveAccount => '¿Ya tienes una cuenta?';

  @override
  String get authOrContinueWith => 'o continuar con';

  @override
  String get authContinueGoogle => 'Continuar con Google';

  @override
  String get authContinueFacebook => 'Continuar con Facebook';

  @override
  String get authContinueApple => 'Continuar con Apple';

  @override
  String get authResetTitle => 'Restablecer contraseña';

  @override
  String get authResetSubtitle =>
      'Ingresa el correo asociado a tu cuenta de TUKUBI y te enviaremos un enlace.';

  @override
  String get authResetButton => 'Enviar enlace';

  @override
  String get authResetSent =>
      'Revisa tu correo para restablecer tu contraseña.';

  @override
  String get authNewPasswordTitle => 'Nueva contraseña';

  @override
  String get authNewPasswordButton => 'Actualizar contraseña';

  @override
  String get authPasswordUpdated =>
      'Contraseña actualizada. Ya puedes continuar.';

  @override
  String get authEmailVerificationSent =>
      'Revisa tu correo para confirmar tu cuenta antes de iniciar sesión.';

  @override
  String get authTermsAgreement =>
      'Acepto los Términos de Servicio, Aviso de Privacidad y Normas Comunitarias de TUKUBI.';

  @override
  String get authErrorInvalidCredentials =>
      'Correo o contraseña incorrectos. Inténtalo de nuevo.';

  @override
  String get authErrorNetwork =>
      'Error de red. Verifica tu conexión e inténtalo de nuevo.';

  @override
  String get authErrorEmailInvalid => 'Ingresa un correo electrónico válido.';

  @override
  String get authErrorPasswordShort =>
      'La contraseña debe tener al menos 8 caracteres.';

  @override
  String get authErrorPasswordMismatch => 'Las contraseñas no coinciden.';

  @override
  String get authErrorUsernameInvalid =>
      'Usa de 3 a 30 letras minúsculas, números o guiones bajos.';

  @override
  String get authErrorDisplayNameRequired =>
      'El nombre visible es obligatorio.';

  @override
  String get authErrorTermsRequired => 'Acepta los términos para continuar.';

  @override
  String get onboardingTitle => 'Haz TUKUBI tuyo';

  @override
  String get onboardingSubtitle =>
      'Comparte tus raíces caribeñas solo si lo deseas: tu identidad cultural es opcional y privada por defecto.';

  @override
  String get onboardingTerritoryLabel =>
      'Territorio caribeño o diáspora (opcional)';

  @override
  String get onboardingTerritoryNone => 'Prefiero no compartirlo';

  @override
  String get onboardingInterestsLabel => 'Elige los temas que disfrutas';

  @override
  String get onboardingPrivacyNote =>
      'Puedes cambiar u ocultar estos datos en Configuración.';

  @override
  String get onboardingFinishButton => 'Entrar a TUKUBI';

  @override
  String get homeTitle => 'Inicio';

  @override
  String get homePhaseNote =>
      'Conectado a tu cuenta real de TUKUBI. El feed completo, historias e interacciones llegan en la Fase 2.';

  @override
  String get exploreTitle => 'Explorar';

  @override
  String get explorePhaseNote =>
      'Búsqueda de personas, comunidades, páginas, eventos y creadores llega en la Fase 2.';

  @override
  String get createTitle => 'Crear';

  @override
  String get createPhaseNote =>
      'Publicaciones de texto, fotos, video y borradores sin conexión llegan en la Fase 2.';

  @override
  String get messagesTitle => 'Mensajes';

  @override
  String get messagesPhaseNote =>
      'Mensajería en tiempo real 1:1 y grupal con confirmaciones y push llega en la Fase 3.';

  @override
  String get messagesSecurityNotice =>
      'Los mensajes están cifrados en tránsito (TLS) y en reposo.';

  @override
  String get profileTitle => 'Perfil';

  @override
  String profileSignedInAs(String email) {
    return 'Conectado como $email';
  }

  @override
  String get profileEditComingSoon =>
      'La edición de perfil y pestañas de medios llegan en la Fase 2.';

  @override
  String get settingsTitle => 'Configuración';

  @override
  String get settingsAppearance => 'Apariencia';

  @override
  String get settingsThemeDark => 'Midnight Reef (Oscuro)';

  @override
  String get settingsThemeLight => 'Island Daylight (Claro)';

  @override
  String get settingsThemeSystem => 'Predeterminado del sistema';

  @override
  String get settingsLanguage => 'Idioma';

  @override
  String get settingsPrivacySafety => 'Privacidad y seguridad';

  @override
  String get settingsLegal => 'Términos, privacidad y seguridad';

  @override
  String settingsAppVersion(String version) {
    return 'Versión $version';
  }

  @override
  String get settingsDeleteAccount => 'Eliminar cuenta';

  @override
  String get settingsDeleteAccountSubtitle =>
      'Programar eliminación con un periodo de recuperación de 30 días.';

  @override
  String get settingsSignOutConfirm =>
      '¿Cerrar sesión de TUKUBI en este dispositivo?';

  @override
  String get deleteAccountTitle => 'Eliminar cuenta';

  @override
  String get deleteAccountWarning =>
      'Solicitar la eliminación inicia un periodo de gracia de 30 días. Puedes cancelar antes de la eliminación permanente.';

  @override
  String get deleteAccountReasonLabel => 'Motivo (opcional)';

  @override
  String get deleteAccountReasonHint => 'Cuéntanos por qué te vas';

  @override
  String get deleteAccountRequestButton => 'Programar eliminación';

  @override
  String get deleteAccountPendingTitle => 'Eliminación programada';

  @override
  String get deleteAccountPendingBody =>
      'Tu cuenta está programada para eliminación. Puedes cancelar esta solicitud ahora.';

  @override
  String get deleteAccountCancelButton => 'Cancelar solicitud';

  @override
  String get deleteAccountCancelled =>
      'Solicitud cancelada. Tu cuenta está activa nuevamente.';

  @override
  String get stateErrorTitle => 'Algo salió mal';

  @override
  String get stateEmptyTitle => 'Nada aquí todavía';

  @override
  String get stateLoadingLabel => 'Cargando';
}
