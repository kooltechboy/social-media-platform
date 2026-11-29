'use client';

import React, { useState } from 'react';
import { ShieldCheck, Lock, Loader2, AlertTriangle } from 'lucide-react';
import { acceptUgcTermsAction } from '../../lib/moderation/report-actions';

export interface UgcTermsGateModalProps {
  isOpen: boolean;
  version?: string;
  onAccepted?: (result: { acceptedAt?: string; version?: string }) => void;
  onClose?: () => void;
}

export function UgcTermsGateModal({
  isOpen,
  version = '2026-11-28',
  onAccepted,
  onClose,
}: UgcTermsGateModalProps) {
  const [agreed, setAgreed] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!isOpen) return null;

  async function handleAccept(e: React.FormEvent) {
    e.preventDefault();
    if (!agreed) {
      setErrorMessage('Please confirm that you agree to the TUKUBI Community Safety Guidelines.');
      return;
    }

    setIsSaving(true);
    setErrorMessage(null);
    try {
      const res = await acceptUgcTermsAction(version);
      if (!res.success) {
        setErrorMessage(res.error || 'Could not record agreement. Please try again.');
        return;
      }
      onAccepted?.({ acceptedAt: res.acceptedAt, version: res.version });
    } catch {
      setErrorMessage('Network error while saving your acceptance.');
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ugc-terms-gate-title"
    >
      <div className="bg-brand-dusk border border-brand-sunsetPurple/30 rounded-3xl p-6 max-w-lg w-full space-y-5 shadow-2xl">
        <div className="flex items-center gap-3 border-b border-slate-800 pb-4">
          <div className="p-2.5 rounded-2xl bg-brand-caribbeanSea/15 border border-brand-caribbeanSea/30">
            <ShieldCheck className="w-6 h-6 text-brand-caribbeanSea" aria-hidden="true" />
          </div>
          <div>
            <h3 id="ugc-terms-gate-title" className="text-base font-black text-brand-sandstone">
              TUKUBI Community Safety Guidelines
            </h3>
            <p className="text-[11px] text-brand-sandstone/60">
              Version {version} · Zero-Tolerance UGC Commitment
            </p>
          </div>
        </div>

        <div className="space-y-3 text-xs text-slate-300 leading-relaxed bg-brand-twilight/70 border border-slate-800 rounded-2xl p-4">
          <p className="font-bold text-brand-sandstone">
            To publish posts, comments, videos, or messages on TUKUBI, you agree to:
          </p>
          <ul className="space-y-2 list-disc list-inside text-brand-sandstone/80">
            <li>
              <strong>Zero Tolerance for Exploitation or Abuse:</strong> CSAM, non-consensual intimate media, harassment, hate speech, and scams are strictly prohibited and immediately terminated.
            </li>
            <li>
              <strong>Automated &amp; Human Safety Screening:</strong> Uploaded media and public content undergo automated safety scanning and 24-hour Trust &amp; Safety review.
            </li>
            <li>
              <strong>User Controls:</strong> You can report objectionable content or block/mute any account immediately from any post, comment, or profile.
            </li>
          </ul>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2"
          >
            <AlertTriangle className="w-4 h-4 flex-shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        <form onSubmit={handleAccept} className="space-y-4">
          <label className="flex items-start gap-3 p-3 rounded-xl bg-white/5 border border-white/10 text-xs text-brand-sandstone cursor-pointer">
            <input
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
              className="mt-0.5 accent-brand-caribbeanSea w-4 h-4"
            />
            <span>
              I agree to the TUKUBI Terms of Service and Zero-Tolerance Community Safety Guidelines, and understand violations may result in immediate account suspension.
            </span>
          </label>

          <div className="flex items-center justify-between gap-3 pt-2">
            <span className="text-[11px] text-brand-sandstone/50 flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-brand-goldenHour" />
              Recorded securely on your profile
            </span>
            <div className="flex items-center gap-2">
              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 min-h-[44px] rounded-xl text-xs font-semibold text-slate-300 hover:text-white"
                >
                  Not Now
                </button>
              )}
              <button
                type="submit"
                disabled={isSaving || !agreed}
                className="bg-gradient-to-r from-brand-caribbeanSea via-brand-sunriseCoral to-brand-goldenHour text-slate-950 font-black px-5 min-h-[44px] rounded-xl text-xs flex items-center gap-1.5 transition-opacity hover:opacity-90 disabled:opacity-40"
              >
                {isSaving ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Saving…
                  </>
                ) : (
                  'I Agree & Continue'
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

export default UgcTermsGateModal;
