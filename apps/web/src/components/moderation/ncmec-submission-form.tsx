'use client';

import React, { useState, useTransition } from 'react';
import { CheckCircle2, Loader2, ShieldAlert } from 'lucide-react';
import {
  recordNcmecSubmissionAction,
  type NcmecStatus,
} from '../../lib/moderation/report-actions';

interface Props {
  incidentId: string;
  currentStatus: NcmecStatus;
  currentReportId: string | null;
  legalHoldExpired: boolean;
}

export default function NcmecSubmissionForm({
  incidentId,
  currentStatus,
  currentReportId,
  legalHoldExpired,
}: Props) {
  const [status, setStatus] = useState<NcmecStatus>(currentStatus);
  const [reportId, setReportId] = useState(currentReportId || '');
  const [notes, setNotes] = useState('');
  const [feedback, setFeedback] = useState<{ error?: string | null; success?: string | null }>({});
  const [pending, startTransition] = useTransition();

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFeedback({});
    startTransition(async () => {
      const res = await recordNcmecSubmissionAction({
        incidentId,
        ncmecStatus: status,
        ncmecReportId: reportId.trim() || undefined,
        notes: notes.trim() || undefined,
      });
      if (!res.success) {
        setFeedback({ error: res.error || 'Failed to update NCMEC filing record.' });
      } else {
        setFeedback({ success: `Incident updated to '${status}'.` });
        setNotes('');
      }
    });
  }

  return (
    <form onSubmit={handleSubmit} className="pt-3 border-t border-slate-800 space-y-2.5">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as NcmecStatus)}
          aria-label="NCMEC Filing Status"
          className="bg-brand-twilight border border-slate-700 rounded-xl px-3 py-2 text-xs text-brand-sandstone focus:outline-none focus:border-brand-caribbeanSea min-h-[40px]"
        >
          <option value="pending_submission">pending_submission</option>
          <option value="submitted">submitted</option>
          <option value="false_positive_cleared">false_positive_cleared</option>
          <option value="closed_expired" disabled={!legalHoldExpired}>
            closed_expired{!legalHoldExpired ? ' (Hold Active)' : ''}
          </option>
        </select>

        <input
          type="text"
          value={reportId}
          onChange={(e) => setReportId(e.target.value)}
          placeholder="NCMEC CyberTipline Report ID"
          maxLength={120}
          className="bg-brand-twilight border border-slate-700 rounded-xl px-3 py-2 text-xs text-brand-sandstone placeholder:text-slate-500 focus:outline-none focus:border-brand-caribbeanSea min-h-[40px]"
        />

        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Officer audit note (optional)"
          maxLength={300}
          className="bg-brand-twilight border border-slate-700 rounded-xl px-3 py-2 text-xs text-brand-sandstone placeholder:text-slate-500 focus:outline-none focus:border-brand-caribbeanSea min-h-[40px]"
        />
      </div>

      <div className="flex items-center justify-between gap-3">
        <div className="text-[11px]">
          {feedback.error && (
            <span className="text-rose-400 flex items-center gap-1">
              <ShieldAlert className="w-3.5 h-3.5" /> {feedback.error}
            </span>
          )}
          {feedback.success && (
            <span className="text-emerald-400 flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" /> {feedback.success}
            </span>
          )}
        </div>
        <button
          type="submit"
          disabled={pending}
          className="px-4 min-h-[40px] rounded-xl bg-rose-500 hover:bg-rose-400 text-slate-950 font-black text-xs flex items-center gap-1.5 disabled:opacity-50 transition-colors"
        >
          {pending ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Recording…
            </>
          ) : (
            'Record NCMEC Update'
          )}
        </button>
      </div>
    </form>
  );
}
