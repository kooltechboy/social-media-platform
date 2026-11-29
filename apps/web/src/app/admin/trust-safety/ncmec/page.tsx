import React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ShieldAlert, Lock, Clock, FileWarning, ArrowLeft } from 'lucide-react';
import { createServiceSupabaseClient, getAuthorizedUser } from '../../../../lib/supabase/server';
import AccessDenied from '../../../../components/access-denied';
import { AdminFooter } from '../../../../components/admin/admin-footer';
import NcmecSubmissionForm from '../../../../components/moderation/ncmec-submission-form';
import type { NcmecStatus } from '../../../../lib/moderation/report-actions';

export const dynamic = 'force-dynamic';

interface CsamIncidentRow {
  id: string;
  media_asset_id: string | null;
  moderation_case_id: string | null;
  subject_profile_id: string | null;
  quarantine_bucket: string;
  quarantine_path: string;
  sha256_hex: string;
  perceptual_hash: string | null;
  detector_provider: string;
  detector_reference_id: string | null;
  confidence_score: number | string;
  incident_metadata: Record<string, unknown> | null;
  legal_hold_until: string;
  ncmec_status: NcmecStatus;
  ncmec_report_id: string | null;
  submitted_by: string | null;
  submitted_at: string | null;
  created_at: string;
}

const STATUS_BADGE: Record<NcmecStatus, string> = {
  pending_submission: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
  submitted: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
  false_positive_cleared: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
  closed_expired: 'bg-slate-700/40 text-slate-300 border-slate-600/40',
};

function computeLegalHoldCountdown(legalHoldUntilIso: string): {
  expired: boolean;
  label: string;
} {
  const diffMs = new Date(legalHoldUntilIso).getTime() - Date.now();
  if (Number.isNaN(diffMs) || diffMs <= 0) {
    return { expired: true, label: 'Legal hold window elapsed' };
  }
  const days = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
  return { expired: false, label: `${days} day${days === 1 ? '' : 's'} remaining (18 U.S.C. § 2258A)` };
}

export default async function NcmecOfficerConsolePage() {
  const auth = await getAuthorizedUser(['superadmin', 'super_admin']);
  if (!auth.isLoggedIn) {
    redirect('/login?next=/admin/trust-safety/ncmec');
  }
  if (!auth.isAuthorized || !['superadmin', 'super_admin'].includes(auth.role)) {
    return (
      <AccessDenied
        user={auth.user}
        requiredRole="superadmin"
        currentRole={auth.role}
        resourceName="the NCMEC CyberTipline Safety Officer Console"
      />
    );
  }

  const supabase = await createServiceSupabaseClient();
  if (!supabase) {
    return (
      <div className="min-h-screen bg-transparent text-brand-sandstone flex items-center justify-center p-4">
        <p className="text-sm text-brand-sandstone/60">Service temporarily unavailable. Please try again.</p>
      </div>
    );
  }

  const { data } = await supabase
    .from('csam_incident_reports')
    .select(
      'id, media_asset_id, moderation_case_id, subject_profile_id, quarantine_bucket, quarantine_path, sha256_hex, perceptual_hash, detector_provider, detector_reference_id, confidence_score, incident_metadata, legal_hold_until, ncmec_status, ncmec_report_id, submitted_by, submitted_at, created_at'
    )
    .order('created_at', { ascending: false })
    .limit(100);

  const incidents = (data ?? []) as CsamIncidentRow[];
  const pendingCount = incidents.filter((row) => row.ncmec_status === 'pending_submission').length;
  const submittedCount = incidents.filter((row) => row.ncmec_status === 'submitted').length;

  return (
    <div className="min-h-screen bg-transparent text-brand-sandstone flex flex-col justify-between">
      <main className="max-w-6xl mx-auto w-full p-6 space-y-6">
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="space-y-1">
            <Link
              href="/admin/trust-safety"
              className="inline-flex items-center gap-1.5 text-xs text-brand-sandstone/60 hover:text-brand-sandstone"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Trust &amp; Safety Overview
            </Link>
            <h1 className="text-xl font-black text-brand-sandstone flex items-center gap-2">
              <ShieldAlert className="w-6 h-6 text-rose-400" />
              NCMEC CyberTipline Officer Console
            </h1>
            <p className="text-xs text-brand-sandstone/60">
              Restricted strictly to designated Superadmin Safety Officers. Raw media rendering is permanently disabled.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs font-bold self-start sm:self-auto">
            <Lock className="w-3.5 h-3.5" /> 18 U.S.C. § 2258A · 90-Day Legal Hold
          </span>
        </header>

        <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-rose-500/10 border border-rose-500/30 rounded-2xl p-4">
            <p className="text-[11px] uppercase font-bold text-rose-300">Pending CyberTipline Filing</p>
            <p className="text-2xl font-black text-rose-400 mt-1">{pendingCount}</p>
          </div>
          <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-4">
            <p className="text-[11px] uppercase font-bold text-emerald-300">Submitted to NCMEC</p>
            <p className="text-2xl font-black text-emerald-400 mt-1">{submittedCount}</p>
          </div>
          <div className="bg-brand-dusk/70 border border-slate-800 rounded-2xl p-4">
            <p className="text-[11px] uppercase font-bold text-brand-sandstone/60">Total Preserved Incidents</p>
            <p className="text-2xl font-black text-brand-caribbeanSea mt-1">{incidents.length}</p>
          </div>
        </section>

        <div className="bg-rose-950/30 border border-rose-500/30 rounded-2xl p-4 text-xs text-rose-200 flex items-start gap-3">
          <FileWarning className="w-5 h-5 text-rose-400 flex-shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold">Zero-Visual-Exposure Policy Active</p>
            <p className="text-rose-200/80">
              In compliance with federal preservation mandates, only cryptographic SHA-256 / perceptual hashes, detector telemetry, and immutable subject metadata are surfaced below. Quarantined evidence cannot be purged before the 90-day preservation expiry.
            </p>
          </div>
        </div>

        <section className="space-y-4">
          {incidents.length === 0 ? (
            <div className="bg-brand-dusk/70 border border-slate-800 rounded-2xl p-10 text-center text-xs text-brand-sandstone/50">
              No CSAM statutory incident reports recorded.
            </div>
          ) : (
            incidents.map((incident) => {
              const countdown = computeLegalHoldCountdown(incident.legal_hold_until);
              const metaSubject =
                typeof incident.incident_metadata?.subject_profile_id === 'string'
                  ? incident.incident_metadata.subject_profile_id
                  : null;
              const subjectProfileId = incident.subject_profile_id || metaSubject || 'Unlinked';
              const confidencePct = Math.round(Number(incident.confidence_score) * 100);

              return (
                <article
                  key={incident.id}
                  className="bg-brand-dusk/80 border border-slate-800 rounded-2xl p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <p className="text-xs font-mono text-brand-sandstone font-bold">
                        Incident #{incident.id.slice(0, 12)}
                      </p>
                      <p className="text-[11px] text-brand-sandstone/50">
                        Detected {new Date(incident.created_at).toLocaleString()}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-brand-twilight border border-slate-700 text-[11px] text-amber-300 font-semibold">
                        <Clock className="w-3 h-3" /> {countdown.label}
                      </span>
                      <span
                        className={`px-2.5 py-1 rounded-full border text-[11px] font-bold uppercase ${
                          STATUS_BADGE[incident.ncmec_status]
                        }`}
                      >
                        {incident.ncmec_status}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                    <div className="bg-brand-twilight rounded-xl p-3 border border-slate-800">
                      <p className="text-[10px] uppercase text-brand-sandstone/50 font-bold">Subject Profile ID</p>
                      <p className="font-mono text-slate-200 mt-0.5 break-all">{subjectProfileId}</p>
                    </div>
                    <div className="bg-brand-twilight rounded-xl p-3 border border-slate-800">
                      <p className="text-[10px] uppercase text-brand-sandstone/50 font-bold">Detector &amp; Confidence</p>
                      <p className="text-slate-200 font-semibold mt-0.5">
                        {incident.detector_provider} ({confidencePct}%)
                      </p>
                    </div>
                    <div className="bg-brand-twilight rounded-xl p-3 border border-slate-800">
                      <p className="text-[10px] uppercase text-brand-sandstone/50 font-bold">SHA-256 Digest</p>
                      <p className="font-mono text-[11px] text-slate-300 mt-0.5 break-all">{incident.sha256_hex}</p>
                    </div>
                    <div className="bg-brand-twilight rounded-xl p-3 border border-slate-800">
                      <p className="text-[10px] uppercase text-brand-sandstone/50 font-bold">Quarantine Object Path</p>
                      <p className="font-mono text-[11px] text-slate-300 mt-0.5 break-all">
                        {incident.quarantine_bucket}/{incident.quarantine_path}
                      </p>
                    </div>
                  </div>

                  {incident.ncmec_report_id && (
                    <p className="text-xs text-emerald-300 font-semibold">
                      CyberTipline Report ID: <span className="font-mono">{incident.ncmec_report_id}</span>
                      {incident.submitted_at
                        ? ` · Filed ${new Date(incident.submitted_at).toLocaleString()}`
                        : ''}
                    </p>
                  )}

                  <NcmecSubmissionForm
                    incidentId={incident.id}
                    currentStatus={incident.ncmec_status}
                    currentReportId={incident.ncmec_report_id}
                    legalHoldExpired={countdown.expired}
                  />
                </article>
              );
            })
          )}
        </section>
      </main>
      <AdminFooter systemRole="Superadmin Safety Officer" />
    </div>
  );
}
