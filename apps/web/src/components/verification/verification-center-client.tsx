'use client';

import React, { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  BadgeCheck,
  Building2,
  CheckCircle2,
  Clock,
  Crown,
  ExternalLink,
  Loader2,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  User,
} from 'lucide-react';
import {
  submitVerificationRequestAction,
  type VerificationCategory,
} from '../../lib/verification/actions';

export interface VerificationProfileSummary {
  id: string;
  username: string;
  display_name: string;
  is_verified: boolean;
  is_official: boolean;
  verification_source: string;
  verification_category: string | null;
  verified_at: string | null;
  status?: string | null;
}

export interface OwnedBusinessSummary {
  id: string;
  name: string;
  slug: string;
  is_verified: boolean;
  verification_source: string;
  verified_at: string | null;
}

export interface ActiveSubscriptionSummary {
  id: string;
  tier_id: string;
  status: string;
  current_period_end: string | null;
}

export interface UserVerificationRequestItem {
  id: string;
  target_type: 'profile' | 'business';
  target_id: string;
  category: string;
  full_legal_name: string | null;
  evidence_links: string[];
  statement: string | null;
  status: string;
  trigger_reason: string;
  decision_note: string | null;
  reviewed_at: string | null;
  created_at: string;
}

interface VerificationCenterClientProps {
  profile: VerificationProfileSummary;
  ownedBusinesses: OwnedBusinessSummary[];
  activeSubscription: ActiveSubscriptionSummary | null;
  requests: UserVerificationRequestItem[];
}

const CATEGORY_OPTIONS: Array<{ value: VerificationCategory; label: string }> = [
  { value: 'creator', label: 'Creator & Cultural Artist' },
  { value: 'business', label: 'Business & Brand' },
  { value: 'public_figure', label: 'Public Figure' },
  { value: 'community_leader', label: 'Community & Diaspora Leader' },
  { value: 'journalist_media', label: 'Journalist & Media Outlet' },
  { value: 'other', label: 'Other Notable Account' },
];

const TIER_DISPLAY_NAMES: Record<string, string> = {
  user_premium: 'TUKUBI Plus',
  creator_plus: 'Creator Plus',
  creator_pro: 'Creator Pro',
  seller_pro: 'Seller Pro',
  business_plus: 'Business Plus',
  enterprise: 'Enterprise',
};

function getSafeHttpsUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function formatTriggerReason(reason: string): string {
  if (reason === 'handle_change_rereview') return 'Handle Change Re-Review';
  if (reason === 'display_name_rereview') return 'Display Name Re-Review';
  return 'Applicant Request';
}

function formatStatusLabel(status: string): string {
  if (status === 'resubmission_required') return 'Resubmission Required';
  return status.charAt(0).toUpperCase() + status.slice(1);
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

export default function VerificationCenterClient({
  profile,
  ownedBusinesses,
  activeSubscription,
  requests,
}: VerificationCenterClientProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [targetType, setTargetType] = useState<'profile' | 'business'>('profile');
  const [businessId, setBusinessId] = useState<string>(ownedBusinesses[0]?.id ?? '');
  const [category, setCategory] = useState<VerificationCategory>('creator');
  const [fullLegalName, setFullLegalName] = useState<string>(profile.display_name || '');
  const [statement, setStatement] = useState<string>('');
  const [evidenceLinks, setEvidenceLinks] = useState<string[]>(['']);
  const [feedback, setFeedback] = useState<{ error: string | null; success: string | null }>({
    error: null,
    success: null,
  });

  const isOfficial = profile.is_official || profile.verification_source === 'official';
  const isSubscriptionVerified =
    !isOfficial && profile.is_verified && profile.verification_source === 'subscription';
  const isCriteriaVerified =
    !isOfficial &&
    profile.is_verified &&
    (profile.verification_source === 'application' || profile.verification_source === 'admin');

  const selectedBusiness = ownedBusinesses.find((b) => b.id === businessId) ?? null;
  const selectedTargetId = targetType === 'profile' ? profile.id : businessId;

  const hasPendingForTarget = requests.some(
    (req) =>
      req.target_type === targetType &&
      req.target_id === selectedTargetId &&
      req.status === 'pending'
  );
  const isSelectedTargetVerified =
    targetType === 'profile'
      ? profile.is_verified || profile.is_official
      : Boolean(selectedBusiness?.is_verified);

  const pendingProfileRereview = requests.find(
    (req) =>
      req.target_type === 'profile' &&
      req.target_id === profile.id &&
      req.status === 'pending' &&
      (req.trigger_reason === 'handle_change_rereview' ||
        req.trigger_reason === 'display_name_rereview')
  );

  const businessNameById = new Map(ownedBusinesses.map((b) => [b.id, b.name]));

  const handleEvidenceChange = (index: number, value: string) => {
    setEvidenceLinks((prev) => prev.map((item, idx) => (idx === index ? value : item)));
  };

  const handleAddEvidenceField = () => {
    if (evidenceLinks.length >= 5) return;
    setEvidenceLinks((prev) => [...prev, '']);
  };

  const handleRemoveEvidenceField = (index: number) => {
    setEvidenceLinks((prev) => (prev.length <= 1 ? [''] : prev.filter((_, idx) => idx !== index)));
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFeedback({ error: null, success: null });

    const nonEmptyLinks = evidenceLinks.map((u) => u.trim()).filter(Boolean);
    for (const url of nonEmptyLinks) {
      if (!getSafeHttpsUrl(url)) {
        setFeedback({
          error: 'Every evidence URL must start with https:// and be a valid web link.',
          success: null,
        });
        return;
      }
    }

    startTransition(async () => {
      const res = await submitVerificationRequestAction({
        targetType,
        businessId: targetType === 'business' ? businessId : null,
        category,
        fullLegalName,
        statement,
        evidenceLinks: nonEmptyLinks,
      });

      if (res.success) {
        setFeedback({
          error: null,
          success: res.message || 'Verification request submitted for review.',
        });
        setStatement('');
        setEvidenceLinks(['']);
        router.refresh();
      } else {
        setFeedback({
          error: res.error || 'Unable to submit verification request.',
          success: null,
        });
      }
    });
  };

  return (
    <div className="space-y-6">
      {/* 1. Live Blue Star / Official Status Banner */}
      <section
        aria-label="Current verification status"
        className={`surface-card rounded-3xl p-6 sm:p-7 border ${
          isOfficial
            ? 'border-brand-goldenHour/40 bg-brand-goldenHour/5'
            : profile.is_verified
              ? 'border-brand-caribbeanSea/40 bg-brand-caribbeanSea/5'
              : 'border-white/15'
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              {isOfficial ? (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black bg-brand-goldenHour/20 border border-brand-goldenHour/40 text-brand-goldenHour">
                  <Crown className="w-3.5 h-3.5" /> Official Gold Account
                </span>
              ) : isSubscriptionVerified ? (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black bg-brand-caribbeanSea/20 border border-brand-caribbeanSea/40 text-brand-caribbeanSea">
                  <BadgeCheck className="w-3.5 h-3.5" /> Blue Star Active · Subscription
                </span>
              ) : isCriteriaVerified ? (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black bg-brand-caribbeanSea/20 border border-brand-caribbeanSea/40 text-brand-caribbeanSea">
                  <BadgeCheck className="w-3.5 h-3.5" /> Blue Star Active · Criteria Approved
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-slate-800 border border-slate-700 text-brand-sandstone/75">
                  <Clock className="w-3.5 h-3.5 text-brand-goldenHour" /> Not Yet Verified
                </span>
              )}

              <span className="text-xs font-mono text-brand-sandstone/60">
                @{profile.username}
              </span>
            </div>

            <h2 className="text-lg sm:text-xl font-black text-white">
              {isOfficial
                ? 'Official TUKUBI / Civic Verification'
                : isSubscriptionVerified
                  ? 'Subscription Blue Star Active'
                  : isCriteriaVerified
                    ? 'Verified Blue Star Account'
                    : 'Get Verified with the Caribbean Blue Star'}
            </h2>

            <p className="text-xs sm:text-sm text-brand-sandstone/75 max-w-2xl leading-relaxed">
              {isOfficial
                ? 'Your account carries the Golden Hour Official badge reserved for verified platform and civic authorities.'
                : isSubscriptionVerified
                  ? `Active via ${
                      TIER_DISPLAY_NAMES[activeSubscription?.tier_id || ''] ||
                      activeSubscription?.tier_id ||
                      'your paid TUKUBI plan'
                    }. Your Blue Star remains active while your qualifying subscription stays in good standing.`
                  : isCriteriaVerified
                    ? `Your ${profile.verification_category || 'verified'} badge was approved through merit review. Note: changing your @username or display name automatically pauses verification for anti-impersonation re-review.`
                    : 'Verify your identity or business via an active paid TUKUBI membership or by submitting a free merit criteria application below.'}
            </p>
          </div>

          {profile.verified_at && (profile.is_verified || isOfficial) && (
            <div className="text-xs text-brand-sandstone/60 bg-brand-dusk/70 border border-slate-800 rounded-2xl px-4 py-3 shrink-0">
              <span className="block text-[10px] uppercase tracking-wider font-bold text-brand-sandstone/50">
                Verified Since
              </span>
              <span className="font-bold text-brand-sandstone">
                {new Date(profile.verified_at).toLocaleDateString()}
              </span>
            </div>
          )}
        </div>

        {pendingProfileRereview && (
          <div className="mt-4 p-4 rounded-2xl bg-brand-goldenHour/10 border border-brand-goldenHour/35 text-xs sm:text-sm text-brand-goldenHour flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Identity Re-Review In Progress</p>
              <p className="text-brand-sandstone/80 mt-0.5">
                {pendingProfileRereview.statement ||
                  'Your Blue Star is paused pending anti-impersonation review after an identity change.'}
              </p>
            </div>
          </div>
        )}
      </section>

      {/* 2. Paid Plan Fast-Track Card */}
      <section className="surface-card rounded-3xl p-6 border border-white/15 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-brand-sunriseCoral">
            <Sparkles className="w-3.5 h-3.5" /> Instant Blue Star Fast-Track
          </div>
          <h3 className="text-base sm:text-lg font-black text-white">
            Activate Automatically with a Paid TUKUBI Plan
          </h3>
          <p className="text-xs sm:text-sm text-brand-sandstone/70 max-w-2xl">
            Subscribers on TUKUBI Plus, Creator Plus, Creator Pro, Seller Pro, Business Plus, or Enterprise receive instant Blue Star activation while subscribed in good standing.
          </p>
        </div>

        <Link
          href="/financial-center/subscriptions"
          className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-gradient-to-r from-brand-sunriseCoral via-brand-goldenHour to-brand-caribbeanSea text-slate-950 font-black text-xs sm:text-sm hover:brightness-110 transition-all shrink-0 min-h-[44px]"
        >
          <span>{activeSubscription ? 'Manage Subscription' : 'Explore Qualifying Plans'}</span>
          <ExternalLink className="w-4 h-4" />
        </Link>
      </section>

      {/* 3. Free Criteria Application Form */}
      <section className="surface-card rounded-3xl p-6 sm:p-8 border border-white/15 space-y-5">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-brand-caribbeanSea">
            <ShieldCheck className="w-3.5 h-3.5" /> Free Merit &amp; Criteria Review
          </div>
          <h3 className="text-lg font-black text-white">Apply for Blue Star Verification</h3>
          <p className="text-xs sm:text-sm text-brand-sandstone/70">
            For notable creators, public figures, journalists, community leaders, and registered Caribbean businesses.
          </p>
        </div>

        {feedback.error && (
          <div
            role="alert"
            className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/35 text-rose-300 text-xs sm:text-sm flex items-center gap-2.5"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{feedback.error}</span>
          </div>
        )}

        {feedback.success && (
          <div
            role="status"
            aria-live="polite"
            className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/35 text-emerald-300 text-xs sm:text-sm flex items-center gap-2.5"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{feedback.success}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Target Selector */}
          <div className="space-y-2">
            <span className="block text-xs font-bold uppercase tracking-wider text-brand-sandstone/70">
              Account to Verify
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  setTargetType('profile');
                  setFeedback({ error: null, success: null });
                }}
                className={`flex items-center gap-3 px-4 py-3 rounded-2xl border text-left transition-all cursor-pointer min-h-[44px] ${
                  targetType === 'profile'
                    ? 'bg-brand-caribbeanSea/15 border-brand-caribbeanSea text-white'
                    : 'bg-brand-dusk/60 border-slate-800 text-brand-sandstone/75 hover:border-slate-700'
                }`}
              >
                <User className="w-4 h-4 text-brand-caribbeanSea shrink-0" />
                <div className="min-w-0">
                  <span className="block text-xs sm:text-sm font-black truncate">
                    Personal / Creator Profile
                  </span>
                  <span className="block text-[11px] text-brand-sandstone/60 truncate">
                    @{profile.username}
                  </span>
                </div>
              </button>

              <button
                type="button"
                disabled={ownedBusinesses.length === 0}
                onClick={() => {
                  setTargetType('business');
                  setCategory('business');
                  setFeedback({ error: null, success: null });
                }}
                className={`flex items-center gap-3 px-4 py-3 rounded-2xl border text-left transition-all min-h-[44px] ${
                  ownedBusinesses.length === 0
                    ? 'bg-slate-900/40 border-slate-800/60 text-brand-sandstone/40 cursor-not-allowed'
                    : targetType === 'business'
                      ? 'bg-brand-caribbeanSea/15 border-brand-caribbeanSea text-white cursor-pointer'
                      : 'bg-brand-dusk/60 border-slate-800 text-brand-sandstone/75 hover:border-slate-700 cursor-pointer'
                }`}
              >
                <Building2 className="w-4 h-4 text-brand-goldenHour shrink-0" />
                <div className="min-w-0">
                  <span className="block text-xs sm:text-sm font-black truncate">
                    Owned Business Page
                  </span>
                  <span className="block text-[11px] text-brand-sandstone/60 truncate">
                    {ownedBusinesses.length > 0
                      ? `${ownedBusinesses.length} page${ownedBusinesses.length === 1 ? '' : 's'} available`
                      : 'No business pages owned'}
                  </span>
                </div>
              </button>
            </div>
          </div>

          {targetType === 'business' && ownedBusinesses.length > 0 && (
            <div>
              <label
                htmlFor="verificationBusinessId"
                className="block text-xs font-bold text-brand-sandstone/80 mb-1.5"
              >
                Select Business Page
              </label>
              <select
                id="verificationBusinessId"
                value={businessId}
                onChange={(e) => setBusinessId(e.target.value)}
                className="w-full bg-[#131D33] border border-slate-700 rounded-xl px-4 py-2.5 text-sm text-brand-sandstone focus:outline-none focus:border-brand-caribbeanSea min-h-[44px]"
              >
                {ownedBusinesses.map((biz) => (
                  <option key={biz.id} value={biz.id}>
                    {biz.name} (@{biz.slug}){biz.is_verified ? ' — Already Verified' : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          {isSelectedTargetVerified && (
            <div className="p-3.5 rounded-xl bg-brand-caribbeanSea/10 border border-brand-caribbeanSea/30 text-xs text-brand-caribbeanSea">
              This {targetType === 'profile' ? 'profile' : 'business page'} already has active verification.
            </div>
          )}

          {!isSelectedTargetVerified && hasPendingForTarget && (
            <div className="p-3.5 rounded-xl bg-brand-goldenHour/10 border border-brand-goldenHour/30 text-xs text-brand-goldenHour">
              You already have an open pending verification request for this{' '}
              {targetType === 'profile' ? 'profile' : 'business page'}.
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="verificationCategory"
                className="block text-xs font-bold text-brand-sandstone/80 mb-1.5"
              >
                Verification Category
              </label>
              <select
                id="verificationCategory"
                value={category}
                onChange={(e) => setCategory(e.target.value as VerificationCategory)}
                className="w-full bg-[#131D33] border border-slate-700 rounded-xl px-4 py-2.5 text-sm text-brand-sandstone focus:outline-none focus:border-brand-caribbeanSea min-h-[44px]"
              >
                {CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="verificationLegalName"
                className="block text-xs font-bold text-brand-sandstone/80 mb-1.5"
              >
                Full Legal or Registered Business Name
              </label>
              <input
                id="verificationLegalName"
                type="text"
                required
                minLength={2}
                maxLength={120}
                value={fullLegalName}
                onChange={(e) => setFullLegalName(e.target.value)}
                placeholder="e.g. Maya Simone or Kingston Vibes Ltd."
                className="w-full bg-[#131D33] border border-slate-700 rounded-xl px-4 py-2.5 text-sm text-brand-sandstone focus:outline-none focus:border-brand-caribbeanSea min-h-[44px]"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="verificationStatement"
                className="block text-xs font-bold text-brand-sandstone/80"
              >
                Notability &amp; Community Impact Statement
              </label>
              <span className="text-[11px] text-brand-sandstone/50">
                {statement.trim().length}/1000 (min 20)
              </span>
            </div>
            <textarea
              id="verificationStatement"
              required
              minLength={20}
              maxLength={1000}
              rows={4}
              value={statement}
              onChange={(e) => setStatement(e.target.value)}
              placeholder="Describe your public presence, notable creative work, news coverage, or registered Caribbean business operations..."
              className="w-full bg-[#131D33] border border-slate-700 rounded-xl px-4 py-3 text-sm text-brand-sandstone focus:outline-none focus:border-brand-caribbeanSea min-h-[112px]"
            />
          </div>

          {/* HTTPS Evidence URLs */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-xs font-bold text-brand-sandstone/80">
                Public Evidence Links (up to 5)
              </label>
              {evidenceLinks.length < 5 && (
                <button
                  type="button"
                  onClick={handleAddEvidenceField}
                  className="inline-flex items-center gap-1 text-xs font-bold text-brand-caribbeanSea hover:text-sky-300 px-3 py-1.5 rounded-lg border border-brand-caribbeanSea/30 min-h-[44px] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Link
                </button>
              )}
            </div>
            <p className="text-[11px] text-brand-sandstone/60">
              Only secure <code className="text-brand-caribbeanSea">https://</code> URLs are accepted (official website, news articles, verified press kits, or official registry entries).
            </p>

            <div className="space-y-2">
              {evidenceLinks.map((linkValue, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="url"
                    aria-label={`Evidence link ${idx + 1}`}
                    value={linkValue}
                    onChange={(e) => handleEvidenceChange(idx, e.target.value)}
                    placeholder="https://example.com/official-profile-or-press"
                    className="flex-1 bg-[#131D33] border border-slate-700 rounded-xl px-4 py-2.5 text-sm text-brand-sandstone focus:outline-none focus:border-brand-caribbeanSea min-h-[44px]"
                  />
                  {evidenceLinks.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveEvidenceField(idx)}
                      aria-label={`Remove evidence link ${idx + 1}`}
                      className="px-3 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-rose-300 hover:bg-rose-500/10 min-h-[44px] min-w-[44px] flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={isPending || isSelectedTargetVerified || hasPendingForTarget}
              className="px-6 py-3 rounded-xl bg-brand-caribbeanSea text-slate-950 font-black text-xs sm:text-sm hover:brightness-110 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 min-h-[44px] cursor-pointer"
            >
              {isPending ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Submitting…</span>
                </>
              ) : (
                <>
                  <BadgeCheck className="w-4 h-4" />
                  <span>Submit Verification Request</span>
                </>
              )}
            </button>
          </div>
        </form>
      </section>

      {/* 4. Submission & Re-Review History */}
      <section className="surface-card rounded-3xl p-6 sm:p-8 border border-white/15 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base sm:text-lg font-black text-white">
            Verification &amp; Re-Review History
          </h3>
          <span className="text-xs text-brand-sandstone/50">
            {requests.length} record{requests.length === 1 ? '' : 's'}
          </span>
        </div>

        {requests.length === 0 ? (
          <div className="p-6 rounded-2xl bg-brand-dusk/50 border border-slate-800 text-center text-xs sm:text-sm text-brand-sandstone/60">
            No verification requests submitted yet. Choose a paid plan above or submit an application when you are ready.
          </div>
        ) : (
          <div className="space-y-3">
            {requests.map((req) => {
              const targetLabel =
                req.target_type === 'business'
                  ? businessNameById.get(req.target_id) || 'Business Page'
                  : `@${profile.username}`;
              return (
                <div
                  key={req.id}
                  className="p-4 rounded-2xl bg-brand-dusk/60 border border-slate-800 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-[11px] font-black px-2.5 py-0.5 rounded-full border ${getStatusPillClass(req.status)}`}
                      >
                        {formatStatusLabel(req.status)}
                      </span>
                      <span className="text-xs font-bold text-white">{targetLabel}</span>
                      <span className="text-[11px] text-brand-sandstone/60 px-2 py-0.5 rounded-full bg-slate-900 border border-slate-800">
                        {formatTriggerReason(req.trigger_reason)}
                      </span>
                    </div>
                    <span className="text-[11px] text-brand-sandstone/50">
                      {new Date(req.created_at).toLocaleDateString()}
                    </span>
                  </div>

                  {req.statement && (
                    <p className="text-xs text-brand-sandstone/75 leading-relaxed">
                      {req.statement}
                    </p>
                  )}

                  {Array.isArray(req.evidence_links) && req.evidence_links.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {req.evidence_links.map((link, i) => {
                        const safeUrl = getSafeHttpsUrl(link);
                        if (!safeUrl) return null;
                        return (
                          <a
                            key={i}
                            href={safeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-brand-caribbeanSea hover:underline px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 min-h-[44px]"
                          >
                            <span className="truncate max-w-[220px]">{safeUrl}</span>
                            <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                        );
                      })}
                    </div>
                  )}

                  {req.decision_note && (
                    <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 text-xs text-brand-sandstone/80">
                      <span className="font-bold text-brand-sandstone">Reviewer Note: </span>
                      {req.decision_note}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
