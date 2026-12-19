import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../../../app/config/app_config.dart';
import '../../../core/errors/app_exception.dart';
import '../../../core/logging/app_logger.dart';
import '../../../core/network/supabase_providers.dart';

class ProfileSummary {
  const ProfileSummary({
    required this.id,
    this.username,
    this.displayName,
    this.avatarUrl,
    this.isVerified = false,
    this.status = 'active',
    this.languagePreference,
  });

  final String id;
  final String? username;
  final String? displayName;
  final String? avatarUrl;
  final bool isVerified;
  final String status;
  final String? languagePreference;

  factory ProfileSummary.fromJson(Map<String, dynamic> json) {
    return ProfileSummary(
      id: json['id'] as String,
      username: json['username'] as String?,
      displayName: json['display_name'] as String?,
      avatarUrl: json['avatar_url'] as String?,
      isVerified: json['is_verified'] == true,
      status: (json['status'] as String?) ?? 'active',
      languagePreference: json['language_preference'] as String?,
    );
  }
}

class DeletionRequestSummary {
  const DeletionRequestSummary({
    required this.id,
    required this.status,
    required this.scheduledDeletionAt,
    this.reason,
  });

  final String id;
  final String status;
  final DateTime? scheduledDeletionAt;
  final String? reason;

  factory DeletionRequestSummary.fromJson(Map<String, dynamic> json) {
    final rawDate = json['scheduled_deletion_at'] as String?;
    return DeletionRequestSummary(
      id: json['id'] as String,
      status: (json['status'] as String?) ?? 'scheduled',
      scheduledDeletionAt: rawDate != null ? DateTime.tryParse(rawDate) : null,
      reason: json['reason'] as String?,
    );
  }
}

class SignUpResult {
  const SignUpResult({
    required this.requiresEmailConfirmation,
    required this.userId,
  });

  final bool requiresEmailConfirmation;
  final String? userId;
}

class AuthRepository {
  AuthRepository(this._client);

  final SupabaseClient _client;

  Future<AuthResponse> signInWithPassword({
    required String email,
    required String password,
  }) async {
    try {
      return await _client.auth.signInWithPassword(
        email: email.trim().toLowerCase(),
        password: password,
      );
    } catch (e, st) {
      AppLogger.warn('AuthRepo', 'signInWithPassword failed', error: e);
      throw mapToAppException(e)..letLog(st);
    }
  }

  Future<SignUpResult> signUp({
    required String email,
    required String password,
    required String username,
    required String displayName,
  }) async {
    try {
      final response = await _client.auth.signUp(
        email: email.trim().toLowerCase(),
        password: password,
        emailRedirectTo: AppConfig.oauthRedirectUrl,
        data: <String, dynamic>{
          'username': username.trim().toLowerCase(),
          'display_name': displayName.trim(),
        },
      );

      final requiresConfirmation = response.session == null;

      if (!requiresConfirmation && response.user != null) {
        await recordLegalConsent('terms_of_service', '2026.1');
        await recordLegalConsent('privacy_notice', '2026.1');
      }

      return SignUpResult(
        requiresEmailConfirmation: requiresConfirmation,
        userId: response.user?.id,
      );
    } catch (e) {
      AppLogger.warn('AuthRepo', 'signUp failed', error: e);
      throw mapToAppException(e);
    }
  }

  Future<bool> signInWithOAuth(OAuthProvider provider) async {
    try {
      // Only attach Google-specific queryParams for Google (avoids web bug).
      final queryParams = provider == OAuthProvider.google
          ? const <String, String>{
              'access_type': 'offline',
              'prompt': 'consent',
            }
          : null;
      return await _client.auth.signInWithOAuth(
        provider,
        redirectTo: AppConfig.oauthRedirectUrl,
        queryParams: queryParams,
      );
    } catch (e) {
      AppLogger.warn('AuthRepo', 'signInWithOAuth failed', error: e);
      throw mapToAppException(e);
    }
  }

  Future<void> sendPasswordResetEmail(String email) async {
    try {
      await _client.auth.resetPasswordForEmail(
        email.trim().toLowerCase(),
        redirectTo: 'tukubi://reset-password',
      );
    } catch (e) {
      AppLogger.warn('AuthRepo', 'sendPasswordResetEmail failed', error: e);
      throw mapToAppException(e);
    }
  }

  Future<void> updatePassword(String newPassword) async {
    try {
      await _client.auth.updateUser(UserAttributes(password: newPassword));
    } catch (e) {
      AppLogger.warn('AuthRepo', 'updatePassword failed', error: e);
      throw mapToAppException(e);
    }
  }

  Future<void> signOut() async {
    try {
      await _client.auth.signOut();
    } catch (e) {
      AppLogger.warn('AuthRepo', 'signOut failed', error: e);
      throw mapToAppException(e);
    }
  }

  Future<void> recordLegalConsent(
    String documentType,
    String version, {
    String jurisdiction = 'DO',
  }) async {
    try {
      await _client.rpc(
        'record_legal_consent',
        params: <String, dynamic>{
          'p_document_type': documentType,
          'p_version': version,
          'p_consented': true,
          'p_jurisdiction': jurisdiction,
        },
      );
    } catch (e) {
      // Non-fatal during bootstrap if session isn't fully propagated yet.
      AppLogger.warn('AuthRepo', 'recordLegalConsent failed', error: e);
    }
  }

  Future<ProfileSummary?> fetchCurrentProfile() async {
    final user = _client.auth.currentUser;
    if (user == null) return null;
    try {
      final data = await _client
          .from('profiles')
          .select(
            'id, username, display_name, avatar_url, is_verified, status, language_preference',
          )
          .eq('id', user.id)
          .maybeSingle();
      if (data == null) return null;
      return ProfileSummary.fromJson(data);
    } catch (e) {
      AppLogger.warn('AuthRepo', 'fetchCurrentProfile failed', error: e);
      throw mapToAppException(e);
    }
  }

  Future<DeletionRequestSummary?> fetchActiveDeletionRequest() async {
    final user = _client.auth.currentUser;
    if (user == null) return null;
    try {
      final data = await _client
          .from('account_deletion_requests')
          .select('id, status, scheduled_deletion_at, reason')
          .eq('user_id', user.id)
          .eq('status', 'scheduled')
          .order('requested_at', ascending: false)
          .limit(1)
          .maybeSingle();
      if (data == null) return null;
      return DeletionRequestSummary.fromJson(data);
    } catch (e) {
      AppLogger.warn('AuthRepo', 'fetchActiveDeletionRequest failed', error: e);
      throw mapToAppException(e);
    }
  }

  Future<String> requestAccountDeletion({String? reason}) async {
    try {
      final result = await _client.rpc(
        'request_account_deletion',
        params: <String, dynamic>{'p_reason': reason?.trim()},
      );
      return result.toString();
    } catch (e) {
      AppLogger.warn('AuthRepo', 'requestAccountDeletion failed', error: e);
      throw mapToAppException(e);
    }
  }

  Future<bool> cancelAccountDeletion(
    String requestId, {
    String reason = 'Cancelled by user on mobile',
  }) async {
    try {
      final result = await _client.rpc(
        'cancel_account_deletion',
        params: <String, dynamic>{
          'p_request_id': requestId,
          'p_cancellation_reason': reason,
        },
      );
      return result == true;
    } catch (e) {
      AppLogger.warn('AuthRepo', 'cancelAccountDeletion failed', error: e);
      throw mapToAppException(e);
    }
  }
}

extension _LogHelper on AppException {
  void letLog(StackTrace _) {}
}

final authRepositoryProvider = Provider<AuthRepository?>((ref) {
  final client = ref.watch(supabaseClientProvider);
  if (client == null) return null;
  return AuthRepository(client);
});

final currentProfileProvider = FutureProvider<ProfileSummary?>((ref) async {
  final user = ref.watch(currentUserProvider);
  if (user == null) return null;
  final repo = ref.watch(authRepositoryProvider);
  if (repo == null) return null;
  return repo.fetchCurrentProfile();
});

final activeDeletionRequestProvider =
    FutureProvider<DeletionRequestSummary?>((ref) async {
      final user = ref.watch(currentUserProvider);
      if (user == null) return null;
      final repo = ref.watch(authRepositoryProvider);
      if (repo == null) return null;
      return repo.fetchActiveDeletionRequest();
    });
