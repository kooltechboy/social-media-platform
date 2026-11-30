import React, { useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { TOKENS } from '../theme/tokens';
import { Ionicons } from './Icon';
import { UGC_TERMS_VERSION } from '../lib/safety';
import { openExternalStoreUrl, STORE_LEGAL_URLS } from '../lib/account';

export interface UgcTermsModalProps {
  visible: boolean;
  onAccept: () => Promise<{ success: boolean; error?: string | null } | void> | void;
  onCancel: () => void;
}

const SAFETY_PILLARS: Array<{ title: string; body: string }> = [
  {
    title: 'Zero-Tolerance Policy',
    body: 'TUKUBI maintains a strict zero-tolerance policy for objectionable content, abusive behavior, hate speech, harassment, scams, self-harm promotion, and child exploitation (CSAE/CSAM).',
  },
  {
    title: 'Report & Instant Block',
    body: 'You can report any post, reel, comment, message, or profile via the ••• menu. Blocking a member immediately removes their content from your feeds and severs connections.',
  },
  {
    title: '24-Hour Moderation Review',
    body: 'Our Trust & Safety team reviews reported content within 24 hours, removes policy violations, and suspends or terminates offending accounts.',
  },
];

export function UgcTermsModal({ visible, onAccept, onCancel }: UgcTermsModalProps) {
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleConfirm = async () => {
    if (submitting) return;
    setErrorMessage(null);
    setSubmitting(true);
    try {
      const result = await onAccept();
      if (result && result.success === false) {
        setErrorMessage(result.error || 'Could not record your acceptance. Please try again.');
      }
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Could not record your acceptance. Please try again.';
      setErrorMessage(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onCancel}
    >
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.headerRow}>
            <View style={styles.iconBadge}>
              <Ionicons name="shield-checkmark-outline" size={22} color={TOKENS.teal} />
            </View>
            <View style={styles.headerMeta}>
              <Text style={styles.title}>Community Safety Guidelines</Text>
              <Text style={styles.versionTag}>Version {UGC_TERMS_VERSION}</Text>
            </View>
            <TouchableOpacity
              style={styles.closeBtn}
              onPress={onCancel}
              disabled={submitting}
              accessibilityRole="button"
              accessibilityLabel="Close Community Safety Guidelines"
            >
              <Ionicons name="close" size={20} color={TOKENS.textMuted} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.scrollArea}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            <Text style={styles.lead}>
              Before publishing on TUKUBI, please review and agree to our zero-tolerance user-generated content standards:
            </Text>

            {SAFETY_PILLARS.map((pillar) => (
              <View key={pillar.title} style={styles.pillarCard}>
                <View style={styles.pillarHeader}>
                  <Ionicons name="checkmark-circle" size={16} color={TOKENS.teal} />
                  <Text style={styles.pillarTitle}>{pillar.title}</Text>
                </View>
                <Text style={styles.pillarBody}>{pillar.body}</Text>
              </View>
            ))}

            <View style={styles.legalLinksRow}>
              <TouchableOpacity
                style={styles.legalLinkPill}
                onPress={() => openExternalStoreUrl(STORE_LEGAL_URLS.privacy)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Read Privacy Policy"
              >
                <Text style={styles.legalLinkPillText}>Privacy Policy</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.legalLinkPill}
                onPress={() => openExternalStoreUrl(STORE_LEGAL_URLS.terms)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Read Terms of Service"
              >
                <Text style={styles.legalLinkPillText}>Terms of Service</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.legalLinkPill}
                onPress={() => openExternalStoreUrl(STORE_LEGAL_URLS.safety)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Read Child Safety Standards"
              >
                <Text style={styles.legalLinkPillText}>Child Safety Standards</Text>
              </TouchableOpacity>
            </View>

            {errorMessage ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle-outline" size={16} color={TOKENS.danger} />
                <Text style={styles.errorText}>{errorMessage}</Text>
              </View>
            ) : null}
          </ScrollView>

          <View style={styles.footerActions}>
            <TouchableOpacity
              style={styles.cancelBtn}
              onPress={onCancel}
              disabled={submitting}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Decline and close"
            >
              <Text style={styles.cancelBtnText}>Not Now</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.acceptBtn, submitting && styles.acceptBtnDisabled]}
              onPress={handleConfirm}
              disabled={submitting}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Accept Community Safety Guidelines and Continue"
            >
              {submitting ? (
                <ActivityIndicator size="small" color={TOKENS.actionText} />
              ) : (
                <Text style={styles.acceptBtnText}>I Agree &amp; Continue</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: TOKENS.scrim,
    justifyContent: 'center',
    padding: 18,
  },
  card: {
    backgroundColor: TOKENS.surface,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: TOKENS.borderStrong,
    maxHeight: '86%',
    overflow: 'hidden',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: TOKENS.border,
    gap: 12,
  },
  iconBadge: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: TOKENS.tealSoft,
    borderWidth: 1,
    borderColor: TOKENS.borderActive,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerMeta: {
    flex: 1,
  },
  title: {
    color: TOKENS.textPrimary,
    fontSize: 16,
    fontWeight: '800',
  },
  versionTag: {
    color: TOKENS.textMuted,
    fontSize: 12,
    marginTop: 2,
  },
  closeBtn: {
    minWidth: 44,
    minHeight: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: TOKENS.raised,
  },
  scrollArea: {
    maxHeight: 380,
  },
  scrollContent: {
    padding: 18,
    gap: 12,
  },
  lead: {
    color: TOKENS.textSecondary,
    fontSize: 13.5,
    lineHeight: 20,
  },
  pillarCard: {
    backgroundColor: TOKENS.raised,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: TOKENS.border,
    padding: 12,
    gap: 6,
  },
  pillarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  pillarTitle: {
    color: TOKENS.textPrimary,
    fontSize: 13.5,
    fontWeight: '700',
  },
  pillarBody: {
    color: TOKENS.textMuted,
    fontSize: 12.5,
    lineHeight: 18,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(244, 63, 94, 0.12)',
    borderWidth: 1,
    borderColor: TOKENS.danger,
    borderRadius: 12,
    padding: 10,
  },
  errorText: {
    flex: 1,
    color: TOKENS.danger,
    fontSize: 12.5,
    fontWeight: '600',
  },
  footerActions: {
    flexDirection: 'row',
    gap: 10,
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: TOKENS.border,
    backgroundColor: TOKENS.surface,
  },
  cancelBtn: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: TOKENS.borderStrong,
    backgroundColor: TOKENS.raised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    color: TOKENS.textSecondary,
    fontSize: 13.5,
    fontWeight: '700',
  },
  acceptBtn: {
    flex: 1,
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: TOKENS.teal,
    alignItems: 'center',
    justifyContent: 'center',
  },
  acceptBtnDisabled: {
    opacity: 0.6,
  },
  acceptBtnText: {
    color: TOKENS.actionText,
    fontSize: 13.5,
    fontWeight: '800',
  },
  legalLinksRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  legalLinkPill: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: TOKENS.border,
    backgroundColor: TOKENS.raised,
    justifyContent: 'center',
    alignItems: 'center',
  },
  legalLinkPillText: {
    color: TOKENS.action,
    fontSize: 12,
    fontWeight: '700',
  },
});
