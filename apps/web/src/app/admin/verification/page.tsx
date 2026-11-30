import React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowLeft, BadgeCheck, Users } from 'lucide-react';
import { createServiceSupabaseClient, getAuthorizedUser } from '../../../lib/supabase/server';
import AccessDenied from '../../../components/access-denied';
import VerificationQueueClient, {
  type AdminDirectoryBusiness,
  type AdminDirectoryProfile,
  type AdminVerificationRequestRow,
} from '../../../components/admin/verification-queue-client';

export const dynamic = 'force-dynamic';

export default async function AdminVerificationPage() {
  const auth = await getAuthorizedUser(['admin', 'management', 'superadmin']);
  if (!auth.isLoggedIn) {
    redirect('/login?next=/admin/verification');
  }
  if (!auth.isAuthorized) {
    return (
      <AccessDenied
        user={auth.user}
        requiredRole="admin"
        currentRole={auth.role}
        resourceName="Verification & Blue Star Console"
      />
    );
  }

  const supabase = await createServiceSupabaseClient();
  if (!supabase) {
    return (
      <div className="min-h-screen bg-transparent text-brand-sandstone flex items-center justify-center p-4">
        <p className="text-sm text-brand-sandstone/60">
          Service temporarily unavailable. Please try again.
        </p>
      </div>
    );
  }

  const [
    requestsRes,
    recentProfilesRes,
    recentBusinessesRes,
    verifiedProfilesCountRes,
    verifiedBusinessesCountRes,
  ] = await Promise.all([
    supabase
      .from('verification_requests')
      .select(
        'id, requester_id, target_type, target_id, category, full_legal_name, evidence_links, statement, status, trigger_reason, reviewed_by, reviewed_at, decision_note, created_at'
      )
      .order('created_at', { ascending: false })
      .limit(200),
    supabase
      .from('profiles')
      .select(
        'id, username, display_name, is_verified, is_official, verification_source, verification_category, status'
      )
      .order('created_at', { ascending: false })
      .limit(50),
    supabase
      .from('businesses')
      .select('id, name, slug, is_verified, verification_source')
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(30),
    supabase
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .eq('is_verified', true),
    supabase
      .from('businesses')
      .select('id', { count: 'exact', head: true })
      .eq('is_verified', true)
      .is('deleted_at', null),
  ]);

  const rawRequests = (requestsRes.data ?? []) as any[];

  // 2-step lookup map (immune to PostgREST FK join hints)
  const profileIds = Array.from(
    new Set(
      rawRequests
        .flatMap((r) => [
          r.requester_id,
          r.reviewed_by,
          r.target_type === 'profile' ? r.target_id : null,
        ])
        .filter((id): id is string => typeof id === 'string' && id.length > 0)
    )
  );

  const businessIds = Array.from(
    new Set(
      rawRequests
        .filter((r) => r.target_type === 'business' && typeof r.target_id === 'string')
        .map((r) => r.target_id as string)
    )
  );

  const [hydratedProfilesRes, hydratedBusinessesRes] = await Promise.all([
    profileIds.length > 0
      ? supabase
          .from('profiles')
          .select('id, username, display_name, is_verified, is_official, verification_source')
          .in('id', profileIds)
      : Promise.resolve({ data: [] }),
    businessIds.length > 0
      ? supabase
          .from('businesses')
          .select('id, name, slug, is_verified, verification_source')
          .in('id', businessIds)
      : Promise.resolve({ data: [] }),
  ]);

  const profileMap = new Map<string, any>(
    ((hydratedProfilesRes.data ?? []) as any[]).map((p) => [p.id, p])
  );
  const businessMap = new Map<string, any>(
    ((hydratedBusinessesRes.data ?? []) as any[]).map((b) => [b.id, b])
  );

  const hydratedRequests: AdminVerificationRequestRow[] = rawRequests.map((r) => {
    const requester = profileMap.get(r.requester_id) ?? null;
    const reviewer = r.reviewed_by ? profileMap.get(r.reviewed_by) ?? null : null;
    const targetBusiness =
      r.target_type === 'business' ? businessMap.get(r.target_id) ?? null : null;

    return {
      id: r.id,
      requester_id: r.requester_id,
      target_type: r.target_type === 'business' ? 'business' : 'profile',
      target_id: r.target_id,
      category: r.category,
      full_legal_name: r.full_legal_name ?? null,
      evidence_links: Array.isArray(r.evidence_links) ? r.evidence_links : [],
      statement: r.statement ?? null,
      status: r.status,
      trigger_reason: r.trigger_reason,
      reviewed_by: r.reviewed_by ?? null,
      reviewed_at: r.reviewed_at ?? null,
      decision_note: r.decision_note ?? null,
      created_at: r.created_at,
      requester: requester
        ? {
            id: requester.id,
            username: requester.username,
            display_name: requester.display_name,
            is_verified: Boolean(requester.is_verified),
            is_official: Boolean(requester.is_official),
            verification_source: String(requester.verification_source || 'none'),
          }
        : null,
      targetBusiness: targetBusiness
        ? {
            id: targetBusiness.id,
            name: targetBusiness.name,
            slug: targetBusiness.slug,
            is_verified: Boolean(targetBusiness.is_verified),
            verification_source: String(targetBusiness.verification_source || 'none'),
          }
        : null,
      reviewer: reviewer
        ? {
            id: reviewer.id,
            username: reviewer.username,
            display_name: reviewer.display_name,
          }
        : null,
    };
  });

  const recentProfiles: AdminDirectoryProfile[] = ((recentProfilesRes.data ?? []) as any[]).map(
    (p) => ({
      id: p.id,
      username: p.username,
      display_name: p.display_name,
      is_verified: Boolean(p.is_verified),
      is_official: Boolean(p.is_official),
      verification_source: String(p.verification_source || 'none'),
      verification_category: p.verification_category ?? null,
      status: p.status ?? 'active',
    })
  );

  const recentBusinesses: AdminDirectoryBusiness[] = (
    (recentBusinessesRes.data ?? []) as any[]
  ).map((b) => ({
    id: b.id,
    name: b.name,
    slug: b.slug,
    is_verified: Boolean(b.is_verified),
    verification_source: String(b.verification_source || 'none'),
  }));

  const pendingCount = hydratedRequests.filter((r) => r.status === 'pending').length;
  const rereviewCount = hydratedRequests.filter(
    (r) =>
      r.status === 'pending' &&
      (r.trigger_reason === 'handle_change_rereview' ||
        r.trigger_reason === 'display_name_rereview')
  ).length;
  const verifiedProfilesCount = verifiedProfilesCountRes.count ?? 0;
  const verifiedBusinessesCount = verifiedBusinessesCountRes.count ?? 0;

  return (
    <div className="min-h-screen bg-transparent text-brand-sandstone p-4 sm:p-6 max-w-6xl mx-auto space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-3">
            <Link
              href="/admin"
              className="text-xs font-bold text-slate-400 hover:text-brand-sandstone flex items-center gap-1.5 min-h-[44px]"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Admin Console
            </Link>
            <span className="text-slate-700">/</span>
            <Link
              href="/admin/users"
              className="text-xs font-bold text-slate-400 hover:text-brand-sandstone flex items-center gap-1.5 min-h-[44px]"
            >
              <Users className="w-3.5 h-3.5" /> Users
            </Link>
          </div>
          <h1 className="text-xl sm:text-2xl font-black text-brand-sandstone flex items-center gap-2.5">
            <BadgeCheck className="w-6 h-6 text-brand-caribbeanSea" />
            Verification &amp; Blue Star Console
          </h1>
          <p className="text-xs text-brand-sandstone/60">
            Review Blue Star applications, handle/display-name anti-impersonation re-reviews, and issue audited verification decisions.
          </p>
        </div>

        <span className="text-[11px] text-rose-300 border border-rose-500/40 bg-rose-500/10 px-3 py-1 rounded-full font-semibold self-start sm:self-center">
          Restricted — all actions audited
        </span>
      </header>

      {/* Summary Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-brand-dusk/70 border border-slate-800 rounded-2xl p-4">
          <p className="text-[11px] font-semibold text-brand-sandstone/60 uppercase">Pending Queue</p>
          <p className="text-2xl font-extrabold text-brand-goldenHour mt-1">{pendingCount}</p>
        </div>
        <div className="bg-brand-dusk/70 border border-slate-800 rounded-2xl p-4">
          <p className="text-[11px] font-semibold text-brand-sandstone/60 uppercase">Handle Re-Reviews</p>
          <p className="text-2xl font-extrabold text-brand-sunriseCoral mt-1">{rereviewCount}</p>
        </div>
        <div className="bg-brand-dusk/70 border border-slate-800 rounded-2xl p-4">
          <p className="text-[11px] font-semibold text-brand-sandstone/60 uppercase">Verified Profiles</p>
          <p className="text-2xl font-extrabold text-brand-caribbeanSea mt-1">
            {verifiedProfilesCount.toLocaleString()}
          </p>
        </div>
        <div className="bg-brand-dusk/70 border border-slate-800 rounded-2xl p-4">
          <p className="text-[11px] font-semibold text-brand-sandstone/60 uppercase">Verified Businesses</p>
          <p className="text-2xl font-extrabold text-emerald-400 mt-1">
            {verifiedBusinessesCount.toLocaleString()}
          </p>
        </div>
      </div>

      <VerificationQueueClient
        initialRequests={hydratedRequests}
        recentProfiles={recentProfiles}
        recentBusinesses={recentBusinesses}
      />
    </div>
  );
}
