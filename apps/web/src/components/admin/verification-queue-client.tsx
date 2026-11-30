'use client';

import React, { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  BadgeCheck,
  Building2,
  CheckCircle2,
  ExternalLink,
  Loader2,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  User,
  XCircle,
} from 'lucide-react';
import {
  adminSetBlueStarStatusAction,
  reviewVerificationRequestAction,
  type VerificationCategory,
  type VerificationDecision,
} from '../../lib/verification/actions';

export interface AdminVerificationRequestRow {
  id: string;
  requester_id: string;
  target_type: 'profile' | 'business';
  target_id: string;
  category: string;
  full_legal_name: string | null;
  evidence_links: string[];
  statement: string | null;
  status: string;
  trigger_reason: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  decision_note: string | null;
  created_at: string;
  requester: {
    id: string;
    username: string;
    display_name: string;
    is_verified: boolean;
    is_official: boolean;
    verification_source: string;
  } | null;
  targetBusiness: {
    id: string;
    name: string;
    slug: string;
    is_verified: boolean;
    verification_source: string;
  } | null;
  reviewer: {
    id: string;
    username: string;
    display_name: string;
  } | null;
}

export interface AdminDirectoryProfile {
  id: string;
  username: string;
  display_name: string;
  is_verified: boolean;
  is_official: boolean;
  verification_source: string;
  verification_category: string | null;
  status: string | null;
}

export interface AdminDirectoryBusiness {
  id: string;
  name: string;
  slug: string;
  is_verified: boolean;
  verification_source: string;
}

interface VerificationQueueClientProps {
  initialRequests: AdminVerificationRequestRow[];
  recentProfiles: AdminDirectoryProfile[];
  recentBusinesses: AdminDirectoryBusiness[];
}

type QueueTab = 'pending' | 'rereviews' | 'all' | 'approved' | 'rejected_revoked';

const CATEGORY_OPTIONS: Array<{ value: VerificationCategory; label: string }> = [
  { value: 'creator', label: 'Creator' },
  { value: 'business', label: 'Business' },
  { value: 'public_figure', label: 'Public Figure' },
  { value: 'community_leader', label: 'Community Leader' },
  { value: 'journalist_media', label: 'Journalist / Media' },
  { value: 'other', label: 'Other' },
];

function parseSafeHttpsUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function formatTriggerLabel(reason: string): string {
  if (reason === 'handle_change_rereview') return 'Handle Change Re-Review';
  if (reason === 'display_name_rereview') return 'Display Name Re-Review';
  return 'Applicant Request';
}

function getStatusPillClass(status: string): string {
  switch (status) {
    case 'approved':
      return 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300';
    case 'pending':
      return 'bg-brand-goldenHour/15 border-brand-goldenHour/40 text-brand-goldenHour';
    case 'resubmission_required':
      return 'bg-orange-500/15 border-orange-500/40 text-orange-300';
    case 'rejected':
    case 'revoked':
      return 'bg-rose-500/15 border-rose-500/40 text-rose-300';
    default:
      return 'bg-slate-800 border-slate-700 text-slate-300';
  }
}

export default function VerificationQueueClient({
  initialRequests,
  recentProfiles,
  recentBusinesses,
}: VerificationQueueClientProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [requests, setRequests] = useState<AdminVerificationRequestRow[]>(initialRequests);
  const [activeTab, setActiveTab] = useState<QueueTab>('pending');
  const [queueSearch, setQueueSearch] = useState<string>('');
  const [notesByRequestId, setNotesByRequestId] = useState<Record<string, string>>({});
  const [activeRequestId, setActiveRequestId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ error: string | null; success: string | null }>({
    error: null,
    success: null,
  });

  // Direct Grant / Revoke state
  const [directTargetType, setDirectTargetType] = useState<'profile' | 'business'>('profile');
  const [directTargetId, setDirectTargetId] = useState<string>('');
  const [directCategory, setDirectCategory] = useState<VerificationCategory>('creator');
  const [directReason, setDirectReason] = useState<string>('');
  const [lookupQuery, setLookupQuery] = useState<string>('');
  const [directFeedback, setDirectFeedback] = useState<{ error: string | null; success: string | null }>({
    error: null,
    success: null,
  });

  const tabCounts = useMemo(() => {
    const pending = requests.filter((r) => r.status === 'pending').length;
    const rereviews = requests.filter(
      (r) =>
        r.status === 'pending' &&
        (r.trigger_reason === 'handle_change_rereview' ||
          r.trigger_reason === 'display_name_rereview')
    ).length;
    const approved = requests.filter((r) => r.status === 'approved').length;
    const rejectedRevoked = requests.filter(
      (r) =>
        r.status === 'rejected' ||
        r.status === 'resubmission_required' ||
        r.status === 'revoked'
    ).length;
    return { pending, rereviews, all: requests.length, approved, rejectedRevoked };
  }, [requests]);

  const filteredRequests = useMemo(() => {
    const q = queueSearch.trim().toLowerCase();
    return requests.filter((req) => {
      if (activeTab === 'pending' && req.status !== 'pending') return false;
      if (
        activeTab === 'rereviews' &&
        !(
          req.status === 'pending' &&
          (req.trigger_reason === 'handle_change_rereview' ||
            req.trigger_reason === 'display_name_rereview')
        )
      ) {
        return false;
      }
      if (activeTab === 'approved' && req.status !== 'approved') return false;
      if (
        activeTab === 'rejected_revoked' &&
        req.status !== 'rejected' &&
        req.status !== 'resubmission_required' &&
        req.status !== 'revoked'
      ) {
        return false;
      }

      if (!q) return true;
      const haystack = [
        req.requester?.username,
        req.requester?.display_name,
        req.targetBusiness?.name,
        req.targetBusiness?.slug,
        req.full_legal_name,
        req.category,
        req.statement,
        req.target_id,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [requests, activeTab, queueSearch]);

  const filteredDirectoryProfiles = useMemo(() => {
    const q = lookupQuery.trim().toLowerCase();
    if (!q) return recentProfiles.slice(0, 8);
    return recentProfiles
      .filter(
        (p) =>
          p.username.toLowerCase().includes(q) ||
          p.display_name.toLowerCase().includes(q) ||
          p.id.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [recentProfiles, lookupQuery]);

  const filteredDirectoryBusinesses = useMemo(() => {
    const q = lookupQuery.trim().toLowerCase();
    if (!q) return recentBusinesses.slice(0, 8);
    return recentBusinesses
      .filter(
        (b) =>
          b.name.toLowerCase().includes(q) ||
          b.slug.toLowerCase().includes(q) ||
          b.id.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [recentBusinesses, lookupQuery]);

  const handleDecision = (requestId: string, decision: VerificationDecision) => {
    const note = (notesByRequestId[requestId] || '').trim();
    if (
      (decision === 'rejected' || decision === 'resubmission_required' || decision === 'revoked') &&
      note.length < 5
    ) {
      setFeedback({
        error: 'Please enter a decision note (at least 5 characters) before rejecting, requesting resubmission, or revoking.',
        success: null,
      });
      return;
    }

    setFeedback({ error: null, success: null });
    setActiveRequestId(requestId);

    startTransition(async () => {
      const res = await reviewVerificationRequestAction({
        requestId,
        decision,
        decisionNote: note,
      });

      setActiveRequestId(null);
      if (res.success) {
        setRequests((prev) =>
          prev.map((row) =>
            row.id === requestId
              ? {
                  ...row,
                  status: decision,
                  decision_note: note || row.decision_note,
                  reviewed_at: new Date().toISOString(),
                }
              : row
          )
        );
        setFeedback({ error: null, success: res.message || 'Verification request updated.' });
        router.refresh();
      } else {
        setFeedback({ error: res.error || 'Failed to process review decision.', success: null });
      }
    });
  };

  const handleDirectAction = (grant: boolean) => {
    setDirectFeedback({ error: null, success: null });
    const trimmedId = directTargetId.trim();
    const trimmedReason = directReason.trim();

    if (!trimmedId) {
      setDirectFeedback({ error: 'Select or enter a target Profile or Business ID.', success: null });
      return;
    }
    if (trimmedReason.length < 5) {
      setDirectFeedback({ error: 'Enter an audit reason of at least 5 characters.', success: null });
      return;
    }

    startTransition(async () => {
      const res = await adminSetBlueStarStatusAction({
        targetType: directTargetType,
        targetId: trimmedId,
        grant,
        category: grant ? directCategory : null,
        reason: trimmedReason,
      });

      if (res.success) {
        setDirectFeedback({ error: null, success: res.message || 'Blue Star status updated.' });
        setDirectReason('');
        router.refresh();
      } else {
        setDirectFeedback({ error: res.error || 'Failed to update Blue Star status.', success: null });
      }
    });
  };

  const tabs: Array<{ id: QueueTab; label: string; count: number }> = [
    { id: 'pending', label: 'Pending', count: tabCounts.pending },
    { id: 'rereviews', label: 'Handle Re-Reviews', count: tabCounts.rereviews },
    { id: 'all', label: 'All', count: tabCounts.all },
    { id: 'approved', label: 'Approved', count: tabCounts.approved },
    { id: 'rejected_revoked', label: 'Rejected / Revoked', count: tabCounts.rejectedRevoked },
  ];

  return (
    <div className="space-y-8">
      {/* 1. Direct Grant / Revoke Panel */}
      <section className="bg-brand-dusk/70 border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm sm:text-base font-extrabold text-brand-sandstone flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-brand-caribbeanSea" />
              Direct Blue Star Grant / Revoke
            </h2>
            <p className="text-xs text-brand-sandstone/60">
              Directly grant or revoke Blue Star verification for any profile or business with a mandatory audit note. Official Gold accounts are protected from revocation.
            </p>
          </div>
        </div>

        {directFeedback.error && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/35 text-rose-300 text-xs flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{directFeedback.error}</span>
          </div>
        )}
        {directFeedback.success && (
          <div
            role="status"
            aria-live="polite"
            className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/35 text-emerald-300 text-xs flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{directFeedback.success}</span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Directory Lookup */}
          <div className="bg-brand-twilight/80 border border-slate-800 rounded-xl p-4 space-y-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setDirectTargetType('profile');
                  setDirectTargetId('');
                }}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold min-h-[44px] flex items-center gap-1.5 cursor-pointer ${
                  directTargetType === 'profile'
                    ? 'bg-brand-caribbeanSea text-slate-950 font-black'
                    : 'bg-brand-dusk text-brand-sandstone/75 border border-slate-700'
                }`}
              >
                <User className="w-3.5 h-3.5" /> Profiles
              </button>
              <button
                type="button"
                onClick={() => {
                  setDirectTargetType('business');
                  setDirectTargetId('');
                }}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold min-h-[44px] flex items-center gap-1.5 cursor-pointer ${
                  directTargetType === 'business'
                    ? 'bg-brand-caribbeanSea text-slate-950 font-black'
                    : 'bg-brand-dusk text-brand-sandstone/75 border border-slate-700'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" /> Businesses
              </button>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-brand-sandstone/50 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                aria-label="Search recent profiles or businesses"
                value={lookupQuery}
                onChange={(e) => setLookupQuery(e.target.value)}
                placeholder={
                  directTargetType === 'profile'
                    ? 'Filter loaded profiles by @username, name, or UUID…'
                    : 'Filter loaded businesses by name, slug, or UUID…'
                }
                className="w-full bg-brand-dusk border border-slate-700 rounded-xl pl-9 pr-3 py-2 text-xs text-brand-sandstone focus:outline-none focus:border-brand-caribbeanSea min-h-[44px]"
              />
            </div>

            <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
              {directTargetType === 'profile' ? (
                filteredDirectoryProfiles.length === 0 ? (
                  <p className="text-xs text-brand-sandstone/50 py-2">No matching profiles loaded.</p>
                ) : (
                  filteredDirectoryProfiles.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setDirectTargetId(p.id)}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-left text-xs min-h-[44px] cursor-pointer transition-colors ${
                        directTargetId === p.id
                          ? 'bg-brand-caribbeanSea/15 border-brand-caribbeanSea text-white'
                          : 'bg-brand-dusk/60 border-slate-800 text-brand-sandstone/80 hover:border-slate-700'
                      }`}
                    >
                      <div className="min-w-0">
                        <span className="font-bold block truncate">{p.display_name}</span>
                        <span className="text-[11px] text-brand-sandstone/50 block truncate">
                          @{p.username} · {p.id.slice(0, 8)}…
                        </span>
                      </div>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                          p.is_official
                            ? 'bg-brand-goldenHour/20 text-brand-goldenHour'
                            : p.is_verified
                              ? 'bg-brand-caribbeanSea/20 text-brand-caribbeanSea'
                              : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {p.is_official ? 'Official' : p.is_verified ? p.verification_source : 'Unverified'}
                      </span>
                    </button>
                  ))
                )
              ) : filteredDirectoryBusinesses.length === 0 ? (
                <p className="text-xs text-brand-sandstone/50 py-2">No matching businesses loaded.</p>
              ) : (
                filteredDirectoryBusinesses.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setDirectTargetId(b.id)}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-left text-xs min-h-[44px] cursor-pointer transition-colors ${
                      directTargetId === b.id
                        ? 'bg-brand-caribbeanSea/15 border-brand-caribbeanSea text-white'
                        : 'bg-brand-dusk/60 border-slate-800 text-brand-sandstone/80 hover:border-slate-700'
                    }`}
                  >
                    <div className="min-w-0">
                      <span className="font-bold block truncate">{b.name}</span>
                      <span className="text-[11px] text-brand-sandstone/50 block truncate">
                        @{b.slug} · {b.id.slice(0, 8)}…
                      </span>
                    </div>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                        b.is_verified
                          ? 'bg-brand-caribbeanSea/20 text-brand-caribbeanSea'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {b.is_verified ? b.verification_source : 'Unverified'}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Direct Action Form */}
          <div className="bg-brand-twilight/80 border border-slate-800 rounded-xl p-4 space-y-3">
            <div>
              <label
                htmlFor="directTargetIdInput"
                className="block text-[11px] font-bold uppercase tracking-wider text-brand-sandstone/60 mb-1"
              >
                Target {directTargetType === 'profile' ? 'Profile' : 'Business'} UUID
              </label>
              <input
                id="directTargetIdInput"
                type="text"
                value={directTargetId}
                onChange={(e) => setDirectTargetId(e.target.value)}
                placeholder="Select from list or paste UUID…"
                className="w-full bg-brand-dusk border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-brand-sandstone focus:outline-none focus:border-brand-caribbeanSea min-h-[44px]"
              />
            </div>

            {directTargetType === 'profile' && (
              <div>
                <label
                  htmlFor="directCategorySelect"
                  className="block text-[11px] font-bold uppercase tracking-wider text-brand-sandstone/60 mb-1"
                >
                  Category (for Grants)
                </label>
                <select
                  id="directCategorySelect"
                  value={directCategory}
                  onChange={(e) => setDirectCategory(e.target.value as VerificationCategory)}
                  className="w-full bg-brand-dusk border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-brand-sandstone focus:outline-none focus:border-brand-caribbeanSea min-h-[44px]"
                >
                  {CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label
                htmlFor="directAuditReason"
                className="block text-[11px] font-bold uppercase tracking-wider text-brand-sandstone/60 mb-1"
              >
                Mandatory Audit Reason (min 5 chars)
              </label>
              <textarea
                id="directAuditReason"
                rows={2}
                value={directReason}
                onChange={(e) => setDirectReason(e.target.value)}
                placeholder="Document verification evidence or policy revocation reason…"
                className="w-full bg-brand-dusk border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-brand-sandstone focus:outline-none focus:border-brand-caribbeanSea min-h-[68px]"
              />
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={isPending}
                onClick={() => handleDirectAction(true)}
                className="flex-1 px-4 py-2.5 rounded-xl bg-brand-caribbeanSea text-slate-950 font-black text-xs hover:brightness-110 disabled:opacity-50 flex items-center justify-center gap-1.5 min-h-[44px] cursor-pointer"
              >
                {isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <BadgeCheck className="w-3.5 h-3.5" />}
                <span>Grant Blue Star</span>
              </button>
              <button
                type="button"
                disabled={isPending}
                onClick={() => handleDirectAction(false)}
                className="flex-1 px-4 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 font-bold text-xs hover:bg-rose-500/25 disabled:opacity-50 flex items-center justify-center gap-1.5 min-h-[44px] cursor-pointer"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                <span>Revoke Blue Star</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Verification Requests Queue */}
      <section className="space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Verification request filters">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 min-h-[44px] cursor-pointer ${
                  activeTab === tab.id
                    ? 'bg-brand-caribbeanSea text-slate-950 font-black'
                    : 'bg-brand-dusk/70 border border-slate-800 text-brand-sandstone/75 hover:text-white'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] ${
                    activeTab === tab.id ? 'bg-slate-950/20 text-slate-950' : 'bg-slate-800 text-brand-sandstone/70'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            ))}
          </div>

          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 text-brand-sandstone/50 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              aria-label="Filter verification requests"
              value={queueSearch}
              onChange={(e) => setQueueSearch(e.target.value)}
              placeholder="Search applicant, business, category…"
              className="w-full bg-brand-dusk border border-slate-700 rounded-xl pl-9 pr-3 py-2 text-xs text-brand-sandstone focus:outline-none focus:border-brand-caribbeanSea min-h-[44px]"
            />
          </div>
        </div>

        {feedback.error && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/35 text-rose-300 text-xs flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{feedback.error}</span>
          </div>
        )}
        {feedback.success && (
          <div
            role="status"
            aria-live="polite"
            className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/35 text-emerald-300 text-xs flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{feedback.success}</span>
          </div>
        )}

        {filteredRequests.length === 0 ? (
          <div className="bg-brand-dusk/70 border border-slate-800 rounded-2xl p-8 text-center text-xs sm:text-sm text-brand-sandstone/60">
            No verification requests match this filter.
          </div>
        ) : (
          <div className="space-y-4">
            {filteredRequests.map((req) => {
              const isWorking = isPending && activeRequestId === req.id;
              const noteValue = notesByRequestId[req.id] ?? '';
              return (
                <article
                  key={req.id}
                  className="bg-brand-dusk/70 border border-slate-800 rounded-2xl p-5 space-y-4"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`text-[11px] font-black px-2.5 py-0.5 rounded-full border ${getStatusPillClass(req.status)}`}
                        >
                          {req.status.replace('_', ' ').toUpperCase()}
                        </span>
                        <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-brand-sandstone/80">
                          {req.target_type === 'business' ? 'Business Page' : 'Profile'}
                        </span>
                        <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-brand-sunsetPurple/20 border border-brand-sunsetPurple/40 text-purple-200">
                          {formatTriggerLabel(req.trigger_reason)}
                        </span>
                        <span className="text-[11px] text-brand-caribbeanSea font-bold">
                          {req.category}
                        </span>
                      </div>

                      <h3 className="text-sm sm:text-base font-extrabold text-white">
                        {req.target_type === 'business'
                          ? `${req.targetBusiness?.name || 'Business'} (@${req.targetBusiness?.slug || req.target_id.slice(0, 8)})`
                          : `${req.requester?.display_name || 'Member'} (@${req.requester?.username || req.requester_id.slice(0, 8)})`}
                      </h3>

                      <p className="text-xs text-brand-sandstone/60">
                        Legal / Registered Name:{' '}
                        <strong className="text-brand-sandstone">
                          {req.full_legal_name || 'Not specified'}
                        </strong>{' '}
                        · Requested by @{req.requester?.username || req.requester_id.slice(0, 8)} ·{' '}
                        {new Date(req.created_at).toLocaleString()}
                      </p>
                    </div>
                  </div>

                  {req.statement && (
                    <div className="p-3.5 rounded-xl bg-brand-twilight/70 border border-slate-800 text-xs text-brand-sandstone/85 leading-relaxed">
                      {req.statement}
                    </div>
                  )}

                  {Array.isArray(req.evidence_links) && req.evidence_links.length > 0 && (
                    <div className="space-y-1.5">
                      <span className="block text-[11px] font-bold uppercase tracking-wider text-brand-sandstone/60">
                        Submitted Evidence Links
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {req.evidence_links.map((rawUrl, idx) => {
                          const safeUrl = parseSafeHttpsUrl(rawUrl);
                          if (!safeUrl) {
                            return (
                              <span
                                key={idx}
                                className="inline-flex items-center gap-1 text-[11px] px-2.5 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300"
                              >
                                Blocked non-HTTPS link
                              </span>
                            );
                          }
                          return (
                            <a
                              key={idx}
                              href={safeUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 text-xs text-brand-caribbeanSea hover:underline px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 min-h-[44px]"
                            >
                              <span className="truncate max-w-[260px]">{safeUrl}</span>
                              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                            </a>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {req.decision_note && (
                    <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 text-xs text-brand-sandstone/80">
                      <span className="font-bold text-white">Previous Decision Note: </span>
                      {req.decision_note}
                      {req.reviewer && (
                        <span className="text-brand-sandstone/50">
                          {' '}
                          (by @{req.reviewer.username})
                        </span>
                      )}
                    </div>
                  )}

                  {(req.status === 'pending' || req.status === 'approved') && (
                    <div className="pt-2 border-t border-slate-800 space-y-3">
                      <div>
                        <label
                          htmlFor={`decision-note-${req.id}`}
                          className="block text-[11px] font-bold uppercase tracking-wider text-brand-sandstone/60 mb-1"
                        >
                          Reviewer Decision Note (required for Reject / Resubmission / Revoke)
                        </label>
                        <textarea
                          id={`decision-note-${req.id}`}
                          rows={2}
                          value={noteValue}
                          onChange={(e) =>
                            setNotesByRequestId((prev) => ({ ...prev, [req.id]: e.target.value }))
                          }
                          placeholder="Document verification check outcome or what the applicant needs to fix…"
                          className="w-full bg-brand-twilight border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-brand-sandstone focus:outline-none focus:border-brand-caribbeanSea min-h-[60px]"
                        />
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {req.status === 'pending' && (
                          <>
                            <button
                              type="button"
                              disabled={isWorking}
                              onClick={() => handleDecision(req.id, 'approved')}
                              className="px-4 py-2 rounded-xl bg-brand-caribbeanSea text-slate-950 font-black text-xs hover:brightness-110 disabled:opacity-50 flex items-center gap-1.5 min-h-[44px] cursor-pointer"
                            >
                              {isWorking ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              )}
                              <span>Approve</span>
                            </button>
                            <button
                              type="button"
                              disabled={isWorking}
                              onClick={() => handleDecision(req.id, 'resubmission_required')}
                              className="px-4 py-2 rounded-xl bg-brand-goldenHour/15 border border-brand-goldenHour/40 text-brand-goldenHour font-bold text-xs hover:bg-brand-goldenHour/25 disabled:opacity-50 flex items-center gap-1.5 min-h-[44px] cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Request Resubmission</span>
                            </button>
                            <button
                              type="button"
                              disabled={isWorking}
                              onClick={() => handleDecision(req.id, 'rejected')}
                              className="px-4 py-2 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 font-bold text-xs hover:bg-rose-500/25 disabled:opacity-50 flex items-center gap-1.5 min-h-[44px] cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Reject</span>
                            </button>
                          </>
                        )}

                        {req.status === 'approved' && (
                          <button
                            type="button"
                            disabled={isWorking}
                            onClick={() => handleDecision(req.id, 'revoked')}
                            className="px-4 py-2 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 font-bold text-xs hover:bg-rose-500/25 disabled:opacity-50 flex items-center gap-1.5 min-h-[44px] cursor-pointer"
                          >
                            {isWorking ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <ShieldAlert className="w-3.5 h-3.5" />
                            )}
                            <span>Revoke</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
