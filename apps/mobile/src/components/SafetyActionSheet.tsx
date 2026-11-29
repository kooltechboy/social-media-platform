import React, { useState, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  TextInput,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { TOKENS } from '../theme/tokens';
import { Ionicons } from './Icon';
import { supabase, getCurrentUserId } from '../lib/supabase';
import {
  MOBILE_REPORT_REASONS,
  MOBILE_REPORT_REASON_META,
  type MobileReportReason,
  type MobileReportTargetType,
  submitMobileReport,
  blockMobileUser,
} from '../lib/safety';

export interface SafetyActionSheetProps {
  visible: boolean;
  onClose: () => void;
  targetType: MobileReportTargetType;
  targetId: string;
  targetAuthorId?: string | null;
  targetAuthorName?: string | null;
  currentUserId?: string | null;
  onReported?: (result: {
    targetType: MobileReportTargetType;
    targetId: string;
    targetAuthorId?: string | null;
    autoHidden?: boolean;
  }) => void;
  onBlocked?: (blockedUserId: string) => void;
}

type SheetStep = 'menu' | 'report' | 'confirm_block';

export function SafetyActionSheet({
  visible,
  onClose,
  targetType,
  targetId,
  targetAuthorId,
  targetAuthorName,
  currentUserId,
  onReported,
  onBlocked,
}: SafetyActionSheetProps) {
  const [step, setStep] = useState<SheetStep>('menu');
  const [selectedReason, setSelectedReason] = useState<MobileReportReason>('spam');
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setStep('menu');
      setSelectedReason('spam');
      setDetails('');
      setSubmitting(false);
      setErrorMessage(null);
    }
  }, [visible, targetId, targetType]);

  const canBlockAuthor = Boolean(
    targetAuthorId && (!currentUserId || targetAuthorId !== currentUserId)
  );
  const authorDisplay = targetAuthorName?.trim() || 'this user';

  const resolveActorId = async (): Promise<string | null> => {
    if (currentUserId) return currentUserId;
    return getCurrentUserId();
  };

  const handleSubmitReport = async () => {
    if (submitting) return;
    setErrorMessage(null);

    const actorId = await resolveActorId();
    if (!actorId) {
      setErrorMessage('Please sign in to report content.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await submitMobileReport(supabase, {
        targetType,
        targetId,
        reason: selectedReason,
        details,
      });

      if (!result.success) {
        setErrorMessage(result.error || 'Could not submit report. Please try again.');
        return;
      }

      onReported?.({
        targetType,
        targetId,
        targetAuthorId,
        autoHidden: result.autoHidden,
      });
      onClose();
      setTimeout(() => {
        Alert.alert(
          'Report Submitted',
          result.duplicate
            ? 'Your report is already on file with our Trust & Safety team.'
            : 'Thank you. Our Trust & Safety team will review this within 24 hours.'
        );
      }, 150);
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmBlock = async () => {
    if (submitting || !targetAuthorId) return;
    setErrorMessage(null);

    const actorId = await resolveActorId();
    if (!actorId) {
      setErrorMessage('Please sign in to block users.');
      return;
    }

    if (actorId === targetAuthorId) {
      setErrorMessage('You cannot block your own account.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await blockMobileUser(supabase, actorId, targetAuthorId);
      if (!result.success) {
        setErrorMessage(result.error || 'Could not block user. Please try again.');
        return;
      }

      onBlocked?.(targetAuthorId);
      onClose();
      setTimeout(() => {
        Alert.alert(
          'User Blocked',
          `You will no longer see posts, reels, or messages from ${authorDisplay}.`
        );
      }, 150);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <TouchableOpacity
          style={styles.backdropDismiss}
          activeOpacity={1}
          onPress={submitting ? undefined : onClose}
          accessibilityRole="button"
          accessibilityLabel="Dismiss safety sheet"
        />

        <View style={styles.sheet}>
          <View style={styles.handle} />

          <View style={styles.headerRow}>
            {step !== 'menu' ? (
              <TouchableOpacity
                style={styles.iconBtn}
                onPress={() => {
                  setErrorMessage(null);
                  setStep('menu');
                }}
                disabled={submitting}
                accessibilityRole="button"
                accessibilityLabel="Back to safety options"
              >
                <Ionicons name="chevron-back" size={20} color={TOKENS.textPrimary} />
              </TouchableOpacity>
            ) : (
              <View style={styles.headerBadge}>
                <Ionicons name="shield-checkmark-outline" size={18} color={TOKENS.teal} />
              </View>
            )}

            <Text style={styles.headerTitle} numberOfLines={1}>
              {step === 'menu'
                ? 'Safety & Moderation'
                : step === 'report'
                ? 'Report Content'
                : `Block ${authorDisplay}?`}
            </Text>

            <TouchableOpacity
              style={styles.iconBtn}
              onPress={onClose}
              disabled={submitting}
              accessibilityRole="button"
              accessibilityLabel="Close safety menu"
            >
              <Ionicons name="close" size={20} color={TOKENS.textMuted} />
            </TouchableOpacity>
          </View>

          {errorMessage ? (
            <View style={styles.errorBanner}>
              <Ionicons name="alert-circle-outline" size={16} color={TOKENS.danger} />
              <Text style={styles.errorText}>{errorMessage}</Text>
            </View>
          ) : null}

          {step === 'menu' && (
            <View style={styles.menuList}>
              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => {
                  setErrorMessage(null);
                  setStep('report');
                }}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Report Content"
              >
                <View style={[styles.menuIconWrap, { backgroundColor: TOKENS.amberSoft }]}>
                  <Ionicons name="flag-outline" size={19} color={TOKENS.accent} />
                </View>
                <View style={styles.menuMeta}>
                  <Text style={styles.menuTitle}>Report Content</Text>
                  <Text style={styles.menuSubtitle}>
                    Flag objectionable content or policy violations for 24h safety review.
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={TOKENS.textMuted} />
              </TouchableOpacity>

              {canBlockAuthor ? (
                <TouchableOpacity
                  style={styles.menuItem}
                  onPress={() => {
                    setErrorMessage(null);
                    setStep('confirm_block');
                  }}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel="Block User"
                >
                  <View style={[styles.menuIconWrap, { backgroundColor: 'rgba(244, 63, 94, 0.14)' }]}>
                    <Ionicons name="ban-outline" size={19} color={TOKENS.danger} />
                  </View>
                  <View style={styles.menuMeta}>
                    <Text style={[styles.menuTitle, { color: TOKENS.danger }]}>Block User</Text>
                    <Text style={styles.menuSubtitle}>
                      Hide all content from {authorDisplay} and sever connections immediately.
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={TOKENS.textMuted} />
                </TouchableOpacity>
              ) : null}

              <TouchableOpacity
                style={styles.cancelRowBtn}
                onPress={onClose}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Cancel"
              >
                <Text style={styles.cancelRowText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          )}

          {step === 'report' && (
            <ScrollView
              style={styles.reportScroll}
              contentContainerStyle={styles.reportScrollContent}
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.sectionLabel}>Why are you reporting this?</Text>

              {MOBILE_REPORT_REASONS.map((reasonKey) => {
                const meta = MOBILE_REPORT_REASON_META[reasonKey];
                const isSelected = selectedReason === reasonKey;
                return (
                  <TouchableOpacity
                    key={reasonKey}
                    style={[styles.reasonRow, isSelected && styles.reasonRowSelected]}
                    onPress={() => setSelectedReason(reasonKey)}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    accessibilityLabel={meta.label}
                  >
                    <View style={styles.reasonMeta}>
                      <Text style={styles.reasonTitle}>{meta.label}</Text>
                      <Text style={styles.reasonDesc}>{meta.description}</Text>
                    </View>
                    <Ionicons
                      name={isSelected ? 'radio-button-on' : 'radio-button-off'}
                      size={20}
                      color={isSelected ? TOKENS.teal : TOKENS.textMuted}
                    />
                  </TouchableOpacity>
                );
              })}

              <Text style={styles.sectionLabel}>Additional Details (Optional)</Text>
              <TextInput
                style={styles.detailsInput}
                value={details}
                onChangeText={setDetails}
                placeholder="Share extra context for our safety moderators..."
                placeholderTextColor={TOKENS.textDim}
                multiline
                maxLength={2000}
                accessibilityLabel="Additional report details"
              />

              <TouchableOpacity
                style={[styles.submitReportBtn, submitting && styles.disabledBtn]}
                onPress={handleSubmitReport}
                disabled={submitting}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel="Submit Report"
              >
                {submitting ? (
                  <ActivityIndicator size="small" color={TOKENS.actionText} />
                ) : (
                  <Text style={styles.submitReportText}>Submit Report</Text>
                )}
              </TouchableOpacity>
            </ScrollView>
          )}

          {step === 'confirm_block' && (
            <View style={styles.confirmBox}>
              <Text style={styles.confirmBody}>
                Blocking {authorDisplay} will immediately remove their posts, comments, reels, and messages from your experience and remove any existing follow or friend connection.
              </Text>

              <View style={styles.confirmActions}>
                <TouchableOpacity
                  style={styles.cancelConfirmBtn}
                  onPress={() => setStep('menu')}
                  disabled={submitting}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel="Keep viewing user"
                >
                  <Text style={styles.cancelConfirmText}>Cancel</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.blockConfirmBtn, submitting && styles.disabledBtn]}
                  onPress={handleConfirmBlock}
                  disabled={submitting}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityLabel={`Confirm blocking ${authorDisplay}`}
                >
                  {submitting ? (
                    <ActivityIndicator size="small" color={TOKENS.textPrimary} />
                  ) : (
                    <Text style={styles.blockConfirmText}>Block User</Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: TOKENS.scrim,
    justifyContent: 'flex-end',
  },
  backdropDismiss: {
    flex: 1,
  },
  sheet: {
    backgroundColor: TOKENS.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: TOKENS.borderStrong,
    maxHeight: '85%',
    paddingBottom: 22,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: TOKENS.borderStrong,
    marginTop: 10,
    marginBottom: 8,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: TOKENS.border,
    gap: 10,
  },
  headerBadge: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: TOKENS.tealSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtn: {
    minWidth: 44,
    minHeight: 44,
    borderRadius: 22,
    backgroundColor: TOKENS.raised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    flex: 1,
    color: TOKENS.textPrimary,
    fontSize: 16,
    fontWeight: '800',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginTop: 12,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: TOKENS.danger,
    backgroundColor: 'rgba(244, 63, 94, 0.12)',
  },
  errorText: {
    flex: 1,
    color: TOKENS.danger,
    fontSize: 12.5,
    fontWeight: '600',
  },
  menuList: {
    padding: 16,
    gap: 10,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    padding: 12,
    borderRadius: 16,
    backgroundColor: TOKENS.raised,
    borderWidth: 1,
    borderColor: TOKENS.border,
    gap: 12,
  },
  menuIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuMeta: {
    flex: 1,
  },
  menuTitle: {
    color: TOKENS.textPrimary,
    fontSize: 14.5,
    fontWeight: '700',
  },
  menuSubtitle: {
    color: TOKENS.textMuted,
    fontSize: 12,
    marginTop: 2,
    lineHeight: 17,
  },
  cancelRowBtn: {
    minHeight: 44,
    minWidth: 44,
    borderRadius: 14,
    backgroundColor: TOKENS.canvasElevated,
    borderWidth: 1,
    borderColor: TOKENS.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  cancelRowText: {
    color: TOKENS.textSecondary,
    fontSize: 14,
    fontWeight: '700',
  },
  reportScroll: {
    maxHeight: 480,
  },
  reportScrollContent: {
    padding: 16,
    gap: 8,
  },
  sectionLabel: {
    color: TOKENS.textSecondary,
    fontSize: 12.5,
    fontWeight: '700',
    marginTop: 4,
    marginBottom: 4,
  },
  reasonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    padding: 12,
    borderRadius: 14,
    backgroundColor: TOKENS.raised,
    borderWidth: 1,
    borderColor: TOKENS.border,
    gap: 12,
  },
  reasonRowSelected: {
    borderColor: TOKENS.teal,
    backgroundColor: TOKENS.tealSoft,
  },
  reasonMeta: {
    flex: 1,
  },
  reasonTitle: {
    color: TOKENS.textPrimary,
    fontSize: 13.5,
    fontWeight: '700',
  },
  reasonDesc: {
    color: TOKENS.textMuted,
    fontSize: 11.5,
    marginTop: 2,
    lineHeight: 16,
  },
  detailsInput: {
    backgroundColor: TOKENS.raised,
    borderWidth: 1,
    borderColor: TOKENS.borderStrong,
    borderRadius: 14,
    padding: 12,
    minHeight: 84,
    color: TOKENS.textPrimary,
    fontSize: 13.5,
    textAlignVertical: 'top',
  },
  submitReportBtn: {
    minHeight: 44,
    minWidth: 44,
    borderRadius: 14,
    backgroundColor: TOKENS.teal,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  submitReportText: {
    color: TOKENS.actionText,
    fontSize: 14,
    fontWeight: '800',
  },
  confirmBox: {
    padding: 18,
    gap: 16,
  },
  confirmBody: {
    color: TOKENS.textSecondary,
    fontSize: 13.5,
    lineHeight: 20,
  },
  confirmActions: {
    flexDirection: 'row',
    gap: 10,
  },
  cancelConfirmBtn: {
    flex: 1,
    minHeight: 44,
    minWidth: 44,
    borderRadius: 14,
    backgroundColor: TOKENS.raised,
    borderWidth: 1,
    borderColor: TOKENS.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelConfirmText: {
    color: TOKENS.textSecondary,
    fontSize: 14,
    fontWeight: '700',
  },
  blockConfirmBtn: {
    flex: 1,
    minHeight: 44,
    minWidth: 44,
    borderRadius: 14,
    backgroundColor: TOKENS.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  blockConfirmText: {
    color: TOKENS.textPrimary,
    fontSize: 14,
    fontWeight: '800',
  },
  disabledBtn: {
    opacity: 0.6,
  },
});
