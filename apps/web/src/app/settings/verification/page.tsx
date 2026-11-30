import React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowLeft, BadgeCheck } from 'lucide-react';
import { createServiceSupabaseClient, getCurrentUser } from '../../../lib/supabase/server';
import { isQualifyingBlueStarTier } from '../../../lib/verification/blue-star-service';
import VerificationCenterClient, {
  type ActiveSubscriptionSummary,
  type OwnedBusinessSummary,
  type UserVerificationRequestItem,
  type VerificationProfileSummary,
} from '../../../components/verification/verification-center-client';

export const dynamic = 'force-dynamic';

export default async function VerificationSettingsPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect('/login?next=/settings/verification');
  }

  const supabase = await createServiceSupabaseClient();
  if (!supabase) {
    return (
      <div className="min-h-screen bg-transparent text-brand-sandstone flex items-center justify-center p-6">
        <p className="text-sm text-brand-sandstone/70">
          Verification service is temporarily unavailable. Please try again shortly.
        </p>
      </div>
    );
  }

  const [profileRes, businessesRes, subsRes, requestsRes] = await Promise.all([
    supabase
      .from('profiles')
      .select(
        'id, username, display_name, is_verified, is_official, verification_source, verification_category, verified_at, status'
      )
      .eq('id', user.id)
      .maybeSingle(),
    supabase
      .from('businesses')
      .select('id, name, slug, is_verified, verification_source, verified_at')
      .eq('owner_id', user.id)
      .is('deleted_at', null)
      .order('created_at', { ascending: true }),
    supabase
      .from('commercial_subscriptions')
      .select('id, tier_id, status, current_period_end')
      .eq('subscriber_id', user.id)
      .eq('status', 'active'),
    supabase
      .from('verification_requests')
      .select(
        'id, target_type, target_id, category, full_legal_name, evidence_links, statement, status, trigger_reason, decision_note, reviewed_at, created_at'
      )
      .eq('requester_id', user.id)
      .order('created_at', { ascending: false })
      .limit(30),
  ]);

  if (!profileRes.data) {
    redirect('/login?next=/settings/verification');
  }

  const profileRow = profileRes.data as any;
  const profile: VerificationProfileSummary = {
    id: profileRow.id,
    username: profileRow.username || user.username,
    display_name: profileRow.display_name || user.displayName,
    is_verified: Boolean(profileRow.is_verified),
    is_official: Boolean(profileRow.is_official),
    verification_source: String(profileRow.verification_source || 'none'),
    verification_category: profileRow.verification_category ?? null,
    verified_at: profileRow.verified_at ?? null,
    status: profileRow.status ?? 'active',
  };

  const ownedBusinesses: OwnedBusinessSummary[] = ((businessesRes.data ?? []) as any[]).map(
    (b) => ({
      id: b.id,
      name: b.name,
      slug: b.slug,
      is_verified: Boolean(b.is_verified),
      verification_source: String(b.verification_source || 'none'),
      verified_at: b.verified_at ?? null,
    })
  );

  const qualifyingSub = ((subsRes.data ?? []) as any[]).find((s) =>
    isQualifyingBlueStarTier(s?.tier_id)
  );
  const activeSubscription: ActiveSubscriptionSummary | null = qualifyingSub
    ? {
        id: qualifyingSub.id,
        tier_id: qualifyingSub.tier_id,
        status: qualifyingSub.status,
        current_period_end: qualifyingSub.current_period_end ?? null,
      }
    : null;

  const requests: UserVerificationRequestItem[] = ((requestsRes.data ?? []) as any[]).map((r) => ({
    id: r.id,
    target_type: r.target_type === 'business' ? 'business' : 'profile',
    target_id: r.target_id,
    category: r.category,
    full_legal_name: r.full_legal_name ?? null,
    evidence_links: Array.isArray(r.evidence_links) ? r.evidence_links : [],
    statement: r.statement ?? null,
    status: r.status,
    trigger_reason: r.trigger_reason,
    decision_note: r.decision_note ?? null,
    reviewed_at: r.reviewed_at ?? null,
    created_at: r.created_at,
  }));

  return (
    <div className="min-h-screen bg-transparent text-brand-sandstone pb-12">
      <header className="sticky shell-sticky-below-header z-30 surface-header backdrop-blur-xl border-b border-white/15 px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4 shadow-xl">
        <Link
          href="/settings"
          className="flex items-center gap-2 text-brand-sandstone/70 hover:text-white text-xs sm:text-sm font-bold transition-colors min-h-[44px] px-2"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Settings
        </Link>
        <div className="flex items-center gap-2 text-xs sm:text-sm font-black text-white">
          <BadgeCheck className="w-4 h-4 text-brand-caribbeanSea" />
          <span>Verified / Blue Star Account</span>
        </div>
      </header>

      <main className="max-w-4xl mx-auto p-4 sm:p-6 space-y-6">
        <section className="space-y-1.5">
          <h1 className="text-xl sm:text-2xl font-black text-white">
            Verified / Blue Star Account Center
          </h1>
          <p className="text-xs sm:text-sm text-brand-sandstone/70 leading-relaxed">
            Manage your Blue Star verification status, activate instantly via a qualifying TUKUBI membership, or apply for merit-based verification.
          </p>
        </section>

        <VerificationCenterClient
          profile={profile}
          ownedBusinesses={ownedBusinesses}
          activeSubscription={activeSubscription}
          requests={requests}
        />
      </main>
    </div>
  );
}
