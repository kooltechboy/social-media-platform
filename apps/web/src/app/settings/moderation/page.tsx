import React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { createServiceSupabaseClient, getCurrentUser } from '../../../lib/supabase/server';
import { fetchUserModerationCases } from '../../../lib/moderation/user-cases';
import ModerationAppealsClient from '../../../components/settings/moderation-appeals-client';

export const dynamic = 'force-dynamic';

export default async function ModerationSettingsPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect('/login?next=/settings/moderation');
  }

  const serviceClient = await createServiceSupabaseClient();
  if (!serviceClient) {
    return (
      <div className="min-h-screen bg-transparent text-brand-sandstone flex items-center justify-center p-6">
        <p className="text-sm text-brand-sandstone/70">
          Trust &amp; Safety service is temporarily unavailable. Please try again shortly.
        </p>
      </div>
    );
  }

  const { cases, error } = await fetchUserModerationCases(serviceClient, user.id);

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
          <ShieldCheck className="w-4 h-4 text-brand-caribbeanSea" />
          <span>Moderation &amp; Appeals</span>
        </div>
      </header>

      <main className="max-w-3xl mx-auto p-4 sm:p-6 space-y-6">
        <section className="space-y-1.5">
          <h1 className="text-xl sm:text-2xl font-black text-white">
            Content Moderation &amp; Appeals
          </h1>
          <p className="text-xs sm:text-sm text-brand-sandstone/70 leading-relaxed">
            Review moderation decisions on your content and submit an appeal for independent review by a separate Trust &amp; Safety moderator.
          </p>
        </section>

        {error ? (
          <div
            role="alert"
            className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs sm:text-sm"
          >
            {error}
          </div>
        ) : (
          <ModerationAppealsClient initialCases={cases} />
        )}
      </main>
    </div>
  );
}
