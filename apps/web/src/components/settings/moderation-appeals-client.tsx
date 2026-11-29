'use client';

import React, { useState } from 'react';
import { ShieldCheck, AlertTriangle, CheckCircle2, Clock, Loader2, Send } from 'lucide-react';
import type { UserModerationCaseSummary } from '../../lib/moderation/user-cases';

interface Props {
  initialCases: UserModerationCaseSummary[];
}

const APPEAL_BADGE: Record<string, { label: string; cls: string }> = {
  none: {
    label: 'Eligible for Appeal',
    cls: 'bg-brand-goldenHour/15 text-brand-goldenHour border-brand-goldenHour/30',
  },
  submitted: {
    label: 'Appeal Submitted',
    cls: 'bg-brand-caribbeanSea/15 text-brand-caribbeanSea border-brand-caribbeanSea/30',
  },
  under_review: {
    label: 'Under Review',
    cls: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  },
  overturned: {
    label: 'Appeal Approved — Restored',
    cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  },
  upheld: {
    label: 'Appeal Upheld',
    cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  },
};

export default function ModerationAppealsClient({ initialCases }: Props) {
  const [cases, setCases] = useState<UserModerationCaseSummary[]>(initialCases);
  const [activeCaseId, setActiveCaseId] = useState<string | null>(null);
  const [rationaleByCase, setRationaleByCase] = useState<Record<string, string>>({});
  const [submittingCaseId, setSubmittingCaseId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  async function handleSubmitAppeal(e: React.FormEvent, caseId: string) {
    e.preventDefault();
    const rationale = (rationaleByCase[caseId] || '').trim();
    if (rationale.length < 5) {
      setErrorMsg('Please enter at least 5 characters explaining why this content should be restored.');
      return;
    }

    setSubmittingCaseId(caseId);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const res = await fetch('/api/v1/moderation/appeals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ caseId, rationale }),
      });
      const payload = await res.json().catch(() => ({}));

      if (!res.ok) {
        setErrorMsg(payload.error || 'Could not submit your appeal. Please try again.');
        return;
      }

      setCases((prev) =>
        prev.map((c) =>
          c.id === caseId
            ? {
                ...c,
                appeal_status: 'submitted',
                status: 'appealed',
                appeal_rationale: rationale,
                appeal_submitted_at: new Date().toISOString(),
              }
            : c
        )
      );
      setActiveCaseId(null);
      setSuccessMsg('Your appeal has been submitted for independent second-moderator review.');
    } catch {
      setErrorMsg('Network error while submitting your appeal.');
    } finally {
      setSubmittingCaseId(null);
    }
  }

  return (
    <div className="space-y-5">
      {errorMsg && (
        <div
          role="alert"
          className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs sm:text-sm flex items-center gap-2.5"
        >
          <AlertTriangle className="w-4 h-4 flex-shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs sm:text-sm flex items-center gap-2.5"
        >
          <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {cases.length === 0 ? (
        <div className="surface-card rounded-3xl p-8 sm:p-10 text-center space-y-3 border border-white/10">
          <ShieldCheck className="w-10 h-10 text-brand-caribbeanSea mx-auto" aria-hidden="true" />
          <h2 className="text-base sm:text-lg font-black text-white">No Active Moderation Notices</h2>
          <p className="text-xs sm:text-sm text-brand-sandstone/70 max-w-md mx-auto leading-relaxed">
            Your account is in good standing. Any flagged or restricted content eligible for review will appear here.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {cases.map((item) => {
            const badge = APPEAL_BADGE[item.appeal_status] ?? {
              label: item.appeal_status,
              cls: 'bg-white/10 text-brand-sandstone border-white/15',
            };
            const isOpen = activeCaseId === item.id;
            const canAppeal = item.appeal_status === 'none';

            return (
              <div
                key={item.id}
                className="surface-card rounded-2xl p-5 border border-white/10 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-black uppercase tracking-wider text-brand-caribbeanSea">
                        {item.target_type.replace('_', ' ')}
                      </span>
                      <span className="text-xs text-brand-sandstone/40 font-mono">
                        #{item.id.slice(0, 8)}
                      </span>
                    </div>
                    <p className="text-xs text-brand-sandstone/70 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Recorded {new Date(item.created_at).toLocaleString()}</span>
                      <span>·</span>
                      <span className="capitalize">Case status: {item.status}</span>
                    </p>
                  </div>

                  <span
                    className={`text-[11px] font-bold px-3 py-1 rounded-full border ${badge.cls}`}
                  >
                    {badge.label}
                  </span>
                </div>

                {item.appeal_rationale && item.appeal_status !== 'none' && (
                  <div className="bg-brand-twilight/60 border border-slate-800 rounded-xl p-3 text-xs text-brand-sandstone/80">
                    <span className="font-bold text-brand-sandstone block mb-1">
                      Submitted Appeal Note:
                    </span>
                    {item.appeal_rationale}
                  </div>
                )}

                {canAppeal && !isOpen && (
                  <div>
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMsg(null);
                        setActiveCaseId(item.id);
                      }}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-brand-caribbeanSea/15 hover:bg-brand-caribbeanSea/25 border border-brand-caribbeanSea/40 text-brand-caribbeanSea text-xs font-black transition-colors"
                    >
                      Submit Appeal
                    </button>
                  </div>
                )}

                {canAppeal && isOpen && (
                  <form
                    onSubmit={(e) => handleSubmitAppeal(e, item.id)}
                    className="space-y-3 pt-2 border-t border-slate-800"
                  >
                    <label
                      htmlFor={`appeal-rationale-${item.id}`}
                      className="block text-xs font-bold text-brand-sandstone"
                    >
                      Why should this moderation decision be overturned?
                    </label>
                    <textarea
                      id={`appeal-rationale-${item.id}`}
                      value={rationaleByCase[item.id] ?? ''}
                      onChange={(e) =>
                        setRationaleByCase((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                      rows={3}
                      maxLength={1500}
                      placeholder="Provide context, Caribbean dialect nuance, or why this follows TUKUBI guidelines..."
                      className="w-full bg-brand-twilight border border-slate-700 rounded-xl p-3 text-xs text-brand-sandstone placeholder:text-slate-500 focus:outline-none focus:border-brand-caribbeanSea resize-none"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveCaseId(null)}
                        className="min-h-[44px] px-4 rounded-xl text-xs font-semibold text-slate-300 hover:text-white"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={submittingCaseId === item.id}
                        className="min-h-[44px] px-5 rounded-xl bg-gradient-to-r from-brand-caribbeanSea to-brand-sunriseCoral text-slate-950 font-black text-xs flex items-center gap-1.5 disabled:opacity-50"
                      >
                        {submittingCaseId === item.id ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            Submitting…
                          </>
                        ) : (
                          <>
                            <Send className="w-3.5 h-3.5" />
                            Send Appeal
                          </>
                        )}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
