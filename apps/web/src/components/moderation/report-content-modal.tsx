'use client';

import React, { useEffect, useRef, useState } from 'react';
import { X, AlertTriangle, CheckCircle2, Loader2, ShieldAlert } from 'lucide-react';
import { REPORT_REASONS, type ReportReason, type ReportTargetType } from '@caribbean/trust-safety';
import { reportContentAction } from '../../lib/moderation/report-actions';

export interface ReportContentModalProps {
  isOpen: boolean;
  targetType: ReportTargetType;
  targetId: string;
  targetLabel?: string;
  onClose: () => void;
  onSubmitted?: (result: {
    reportId?: string;
    caseId?: string;
    autoHidden?: boolean;
    duplicate?: boolean;
  }) => void;
}

const REASON_COPY: Record<ReportReason, { label: string; description: string }> = {
  spam: {
    label: 'Spam or Unwanted Commercial Flood',
    description: 'Repetitive links, engagement farming, or deceptive promotion.',
  },
  harassment: {
    label: 'Harassment, Bullying or Threats',
    description: 'Targeted abuse, intimidation, or threats of violence.',
  },
  hate_speech: {
    label: 'Hate Speech or Discrimination',
    description: 'Slurs, dehumanization, or attacks based on protected identity.',
  },
  scam_fraud: {
    label: 'Scam, Phishing or Financial Fraud',
    description: 'Deceptive links, fake giveaways, or credential theft attempts.',
  },
  misinformation: {
    label: 'Harmful Misinformation',
    description: 'Demonstrably false claims that pose public or civic harm.',
  },
  impersonation: {
    label: 'Impersonation or Fake Identity',
    description: 'Pretending to be another creator, business, or public official.',
  },
  self_harm: {
    label: 'Suicide or Self-Harm Encouragement',
    description: 'Content promoting, instructing, or encouraging self-injury.',
  },
  child_safety: {
    label: 'Child Safety or Exploitation (Zero Tolerance)',
    description: 'Any suspected exploitation or endangerment of minors.',
  },
  copyright: {
    label: 'Copyright or Intellectual Property',
    description: 'Unauthorized use of original Caribbean music, video, or art.',
  },
  other: {
    label: 'Other Community Guideline Violation',
    description: 'Safety concerns not covered by the categories above.',
  },
};

export function ReportContentModal({
  isOpen,
  targetType,
  targetId,
  targetLabel,
  onClose,
  onSubmitted,
}: ReportContentModalProps) {
  const [reason, setReason] = useState<ReportReason>('spam');
  const [details, setDetails] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedState, setSubmittedState] = useState<{
    duplicate?: boolean;
    autoHidden?: boolean;
  } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMessage(null);
    setSubmittedState(null);
    setReason('spam');
    setDetails('');
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  if (!isOpen) return null;

  const displayLabel = targetLabel || targetType.charAt(0).toUpperCase() + targetType.slice(1);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const res = await reportContentAction({
        targetType,
        targetId,
        reason,
        details: details.trim() || undefined,
      });

      if (!res.success) {
        setErrorMessage(res.error || 'Unable to submit report. Please try again.');
        return;
      }

      setSubmittedState({ duplicate: res.duplicate, autoHidden: res.autoHidden });
      onSubmitted?.({
        reportId: res.reportId,
        caseId: res.caseId,
        autoHidden: res.autoHidden,
        duplicate: res.duplicate,
      });
    } catch {
      setErrorMessage('Network error while submitting report.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-content-modal-title"
    >
      <div className="bg-brand-dusk border border-slate-800 rounded-3xl p-6 max-w-lg w-full space-y-4 shadow-2xl max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-5 h-5 text-brand-goldenHour" aria-hidden="true" />
            <h3 id="report-content-modal-title" className="text-base font-black text-brand-sandstone">
              Report {displayLabel}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close report modal"
            className="min-w-[44px] min-h-[44px] rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-slate-300 hover:text-white transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {submittedState ? (
          <div className="py-8 text-center space-y-3">
            <CheckCircle2 className="w-12 h-12 text-brand-caribbeanSea mx-auto" aria-hidden="true" />
            <h4 className="text-base font-bold text-brand-sandstone">
              {submittedState.duplicate ? 'Report Already on File' : 'Report Received'}
            </h4>
            <p className="text-xs text-brand-sandstone/70 max-w-sm mx-auto leading-relaxed">
              {submittedState.autoHidden
                ? 'This content has been automatically shielded from public feeds pending immediate Trust & Safety review.'
                : 'Our Trust & Safety team will review this report promptly under Tukubi community standards.'}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-2 px-6 min-h-[44px] rounded-xl bg-brand-caribbeanSea text-slate-950 font-black text-xs hover:opacity-90 transition-opacity"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 overflow-y-auto pr-1">
            <p className="text-xs text-brand-sandstone/70">
              Select the reason that best describes the safety concern. Critical reports are escalated within our 24-hour SLA.
            </p>

            {errorMessage && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2"
              >
                <ShieldAlert className="w-4 h-4 flex-shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            <fieldset className="space-y-2 max-h-60 overflow-y-auto pr-1">
              <legend className="sr-only">Report Reason</legend>
              {REPORT_REASONS.map((item) => {
                const copy = REASON_COPY[item];
                const isSelected = reason === item;
                return (
                  <label
                    key={item}
                    className={`flex items-start gap-3 p-3 rounded-xl border text-xs cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-brand-caribbeanSea/15 border-brand-caribbeanSea text-brand-sandstone'
                        : 'bg-brand-twilight/60 border-slate-800 text-slate-300 hover:bg-brand-twilight'
                    }`}
                  >
                    <input
                      type="radio"
                      name="report_reason"
                      value={item}
                      checked={isSelected}
                      onChange={() => setReason(item)}
                      className="mt-0.5 accent-brand-caribbeanSea"
                    />
                    <span className="space-y-0.5">
                      <span className="block font-bold">{copy.label}</span>
                      <span className="block text-[11px] text-brand-sandstone/60">{copy.description}</span>
                    </span>
                  </label>
                );
              })}
            </fieldset>

            <div>
              <label
                htmlFor="report-details-input"
                className="text-[11px] font-bold text-brand-sandstone/80 block mb-1.5"
              >
                Additional Context (Optional)
              </label>
              <textarea
                id="report-details-input"
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder="Share timestamps, context, or why this violates community safety..."
                rows={3}
                maxLength={2000}
                className="w-full bg-brand-twilight border border-slate-700 rounded-xl p-3 text-xs text-brand-sandstone placeholder:text-slate-500 focus:outline-none focus:border-brand-caribbeanSea resize-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={onClose}
                className="px-4 min-h-[44px] rounded-xl text-xs font-semibold text-slate-300 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="bg-gradient-to-r from-brand-sunriseCoral to-brand-goldenHour text-slate-950 font-black px-5 min-h-[44px] rounded-xl text-xs flex items-center gap-1.5 transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Submitting…
                  </>
                ) : (
                  'Submit Report'
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

export default ReportContentModal;
