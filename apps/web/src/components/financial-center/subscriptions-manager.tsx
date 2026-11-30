'use client';

import React, { useState } from 'react';
import {
  Repeat,
  Sparkles,
  UserCheck,
  AlertCircle,
  ExternalLink,
  Loader2,
  XCircle,
  CheckCircle2,
  ArrowUpRight,
} from 'lucide-react';
import { Money } from '@caribbean/payments';
import Link from 'next/link';
import { startPayPalSubscriptionCheckout } from '../../lib/payments/client-subscription-checkout';

export interface PlatformSubscriptionItem {
  id: string;
  tierId: string;
  tierName: string;
  tierDescription?: string;
  targetType: string;
  billingInterval: string;
  priceMinor: number;
  currency: string;
  status: string;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  paymentProvider: string;
}

export interface CreatorSubscriptionItem {
  id: string;
  tier: string;
  planName?: string;
  planDescription?: string;
  creatorName: string;
  creatorUsername: string;
  creatorAvatarUrl?: string;
  priceMinor: number;
  currency: string;
  billingSource: string;
  status: string;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
}

export interface AvailablePlatformTier {
  id: string;
  name: string;
  description: string;
  accountCategory: string;
  priceMinorMonthly: number;
  priceMinorAnnual?: number;
  currency: string;
  highlights?: string[];
}

export const CANONICAL_PAID_PLATFORM_TIERS: AvailablePlatformTier[] = [
  {
    id: 'user_premium',
    name: 'TUKUBI Patron',
    description: 'Verified patron badge, exclusive community access, priority customer support.',
    accountCategory: 'user',
    priceMinorMonthly: 499,
    priceMinorAnnual: 4990,
    currency: 'USD',
    highlights: ['Patron Badge', 'Priority Support'],
  },
  {
    id: 'creator_plus',
    name: 'Creator Plus',
    description: 'Reduced 5% platform fee, custom live gifts, HD broadcast, and podcast hosting.',
    accountCategory: 'creator',
    priceMinorMonthly: 999,
    priceMinorAnnual: 9990,
    currency: 'USD',
    highlights: ['5% Tip Fee', 'HD Broadcast & Podcasts'],
  },
  {
    id: 'creator_pro',
    name: 'Creator Pro',
    description: '0% platform fee on tips and fan memberships, priority discovery, dedicated support.',
    accountCategory: 'creator',
    priceMinorMonthly: 2499,
    priceMinorAnnual: 24990,
    currency: 'USD',
    highlights: ['0% Tip Fee', 'Priority Discovery'],
  },
  {
    id: 'seller_pro',
    name: 'Seller Pro',
    description: 'Unlimited marketplace listings, 0% sales commission, AI business assistant & analytics.',
    accountCategory: 'merchant',
    priceMinorMonthly: 1499,
    priceMinorAnnual: 14990,
    currency: 'USD',
    highlights: ['0% Commission', 'Unlimited Listings'],
  },
  {
    id: 'business_plus',
    name: 'Business+',
    description: 'Everything in Seller Pro plus advanced CRM, AI sales automation, and 5 staff seats.',
    accountCategory: 'business',
    priceMinorMonthly: 3999,
    priceMinorAnnual: 39990,
    currency: 'USD',
    highlights: ['CRM & 5 Seats', 'Diaspora Search Priority'],
  },
];

interface SubscriptionsManagerProps {
  platformSubscriptions: PlatformSubscriptionItem[];
  creatorSubscriptions: CreatorSubscriptionItem[];
  availableTiers?: AvailablePlatformTier[];
  defaultBusinessSlug?: string | null;
}

export default function SubscriptionsManager({
  platformSubscriptions: initialPlatformSubs,
  creatorSubscriptions: initialCreatorSubs,
  availableTiers,
  defaultBusinessSlug = null,
}: SubscriptionsManagerProps) {
  const [platformSubs, setPlatformSubs] = useState<PlatformSubscriptionItem[]>(initialPlatformSubs);
  const [creatorSubs, setCreatorSubs] = useState<CreatorSubscriptionItem[]>(initialCreatorSubs);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [cancelingId, setCancelingId] = useState<string | null>(null);
  const [upgradingTierId, setUpgradingTierId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const catalogTiers =
    availableTiers && availableTiers.length > 0
      ? availableTiers
      : CANONICAL_PAID_PLATFORM_TIERS;

  async function handleCancel(subscriptionId: string, isPlatform: boolean) {
    setCancelingId(subscriptionId);
    setErrorMsg(null);

    try {
      const res = await fetch('/api/payments/subscriptions', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscriptionId }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to cancel subscription');
      }

      if (isPlatform) {
        setPlatformSubs((prev) =>
          prev.map((sub) => (sub.id === subscriptionId ? { ...sub, status: 'canceled', cancelAtPeriodEnd: true } : sub))
        );
      } else {
        setCreatorSubs((prev) =>
          prev.map((sub) => (sub.id === subscriptionId ? { ...sub, status: 'cancelled', cancelAtPeriodEnd: true } : sub))
        );
      }
      setConfirmCancelId(null);
    } catch (err: any) {
      setErrorMsg(err.message || 'An error occurred while canceling');
    } finally {
      setCancelingId(null);
    }
  }

  async function handleUpgradeTier(tier: AvailablePlatformTier) {
    setUpgradingTierId(tier.id);
    setErrorMsg(null);

    const isBusinessCategory =
      tier.accountCategory === 'merchant' || tier.accountCategory === 'business';
    const result = await startPayPalSubscriptionCheckout({
      tierId: tier.id,
      billingInterval: 'monthly',
      businessSlug: isBusinessCategory && defaultBusinessSlug ? defaultBusinessSlug : undefined,
    });

    if (!result.ok) {
      setErrorMsg(result.error);
      setUpgradingTierId(null);
      return;
    }

    window.location.assign(result.approvalUrl);
  }

  return (
    <div className="space-y-10 animate-fadeIn">
      {errorMsg && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Model A: TUKUBI Platform Subscriptions */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/10 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-brand-goldenHour" />
              <h2 className="text-lg font-black text-white">TUKUBI Platform Memberships</h2>
            </div>
            <p className="text-xs text-brand-sandstone/70 mt-0.5">
              Creator Pro, Seller Pro, and professional digital business tiers powering your Caribbean brand.
            </p>
          </div>
          <Link
            href="#explore-tukubi-memberships"
            className="min-h-[44px] text-xs font-bold text-brand-goldenHour hover:underline flex items-center gap-1 self-start sm:self-auto"
          >
            <span>Explore TUKUBI Plans</span>
            <ExternalLink className="w-3 h-3" />
          </Link>
        </div>

        {platformSubs.length === 0 ? (
          <div className="p-8 rounded-2xl bg-white/[0.02] border border-white/10 text-center space-y-2">
            <Sparkles className="w-6 h-6 text-brand-sandstone/40 mx-auto" />
            <h3 className="text-sm font-bold text-white">No Active Platform Subscriptions</h3>
            <p className="text-xs text-brand-sandstone/60 max-w-sm mx-auto">
              You are currently on the baseline standard tier. Upgrade to Creator Pro or Seller Pro to unlock zero-commission marketplace tools, advanced analytics, and custom branding.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {platformSubs.map((sub) => {
              const money = new Money(sub.priceMinor, sub.currency || 'USD');
              const isCanceling = cancelingId === sub.id;
              const isConfirming = confirmCancelId === sub.id;
              const isActive = sub.status === 'active';

              return (
                <div
                  key={sub.id}
                  className="p-5 rounded-2xl bg-white/[0.03] border border-white/15 space-y-3 relative overflow-hidden"
                >
                  <div className="flex justify-between items-start">
                    <div>
                      <span className="text-[10px] font-mono tracking-wider uppercase text-brand-goldenHour bg-brand-goldenHour/10 px-2 py-0.5 rounded border border-brand-goldenHour/20">
                        Platform Tier
                      </span>
                      <h3 className="text-base font-black text-white mt-1.5">{sub.tierName}</h3>
                      {sub.tierDescription && (
                        <p className="text-xs text-brand-sandstone/70 mt-0.5">{sub.tierDescription}</p>
                      )}
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${
                        isActive
                          ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                          : 'bg-rose-500/10 text-rose-300 border-rose-500/30'
                      }`}
                    >
                      {sub.status}
                    </span>
                  </div>

                  <div className="text-2xl font-black text-white">
                    {money.format()}
                    <span className="text-xs text-brand-sandstone/60 font-normal">
                      {' '}/ {sub.billingInterval}
                    </span>
                  </div>

                  <div className="pt-3 border-t border-white/10 text-[11px] text-brand-sandstone/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <span>
                        {sub.cancelAtPeriodEnd ? 'Expires' : 'Renews'}:{' '}
                        {new Date(sub.currentPeriodEnd).toLocaleDateString()}
                      </span>
                      <span className="mx-2">•</span>
                      <span className="capitalize">Rail: {sub.paymentProvider}</span>
                    </div>

                    {isActive && !sub.cancelAtPeriodEnd && (
                      isConfirming ? (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleCancel(sub.id, true)}
                            disabled={isCanceling}
                            className="min-h-[44px] px-3 rounded-xl bg-rose-500/20 border border-rose-500/40 text-xs text-rose-200 hover:bg-rose-500/30 transition-colors flex items-center gap-1 font-bold disabled:opacity-50 cursor-pointer"
                          >
                            {isCanceling ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                <span>Canceling...</span>
                              </>
                            ) : (
                              <span>Confirm</span>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmCancelId(null)}
                            disabled={isCanceling}
                            className="min-h-[44px] px-3 rounded-xl bg-white/5 border border-white/10 text-xs text-brand-sandstone hover:bg-white/10 transition-colors font-semibold cursor-pointer"
                          >
                            Keep
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmCancelId(sub.id)}
                          className="min-h-[44px] px-2 text-xs text-rose-400 hover:text-rose-300 transition-colors flex items-center gap-1 font-semibold cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Cancel Subscription</span>
                        </button>
                      )
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Self-Serve Platform Plan Explorer & Upgrade Drawer */}
      <section id="explore-tukubi-memberships" className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/10 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-brand-sunriseCoral" />
              <h2 className="text-lg font-black text-white">Explore &amp; Upgrade TUKUBI Memberships</h2>
            </div>
            <p className="text-xs text-brand-sandstone/70 mt-0.5">
              Instant self-serve PayPal billing for Patron, Creator, Seller, and Business+ tiers.
            </p>
          </div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-brand-caribbeanTeal">
            PayPal Verified Billing
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {catalogTiers.map((tier) => {
            const monthlyMoney = new Money(tier.priceMinorMonthly, tier.currency || 'USD');
            const isSubscribed = platformSubs.some(
              (sub) => sub.tierId === tier.id && sub.status === 'active'
            );
            const isUpgrading = upgradingTierId === tier.id;

            return (
              <div
                key={tier.id}
                className={`p-5 rounded-2xl border flex flex-col justify-between gap-4 transition-all ${
                  isSubscribed
                    ? 'bg-emerald-500/5 border-emerald-500/40'
                    : 'bg-brand-dusk/60 border-white/10 hover:border-brand-sunriseCoral/40'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono tracking-wider uppercase text-brand-goldenHour bg-brand-goldenHour/10 px-2 py-0.5 rounded border border-brand-goldenHour/20">
                      {tier.accountCategory}
                    </span>
                    {isSubscribed && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                        <CheckCircle2 className="w-3 h-3" /> Active Plan
                      </span>
                    )}
                  </div>

                  <div>
                    <h3 className="text-base font-black text-white">{tier.name}</h3>
                    <p className="text-xs text-brand-sandstone/70 mt-1 leading-relaxed">
                      {tier.description}
                    </p>
                  </div>

                  <div className="text-2xl font-black text-white">
                    {monthlyMoney.format()}
                    <span className="text-xs text-brand-sandstone/60 font-normal"> / month</span>
                  </div>

                  {tier.highlights && tier.highlights.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {tier.highlights.map((highlight) => (
                        <span
                          key={highlight}
                          className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-white/[0.04] border border-white/10 text-brand-sandstone/80"
                        >
                          {highlight}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={isSubscribed || upgradingTierId !== null}
                  onClick={() => handleUpgradeTier(tier)}
                  aria-label={
                    isSubscribed ? `${tier.name} active plan` : `Upgrade to ${tier.name} via PayPal`
                  }
                  className={`w-full min-h-[44px] px-4 py-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-2 transition-all ${
                    isSubscribed
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 cursor-default'
                      : 'bg-gradient-to-r from-brand-sunriseCoral to-brand-goldenHour text-slate-950 hover:opacity-95 shadow-md shadow-brand-sunriseCoral/15 cursor-pointer disabled:opacity-60'
                  }`}
                >
                  {isUpgrading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Connecting to PayPal...</span>
                    </>
                  ) : isSubscribed ? (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Active Plan</span>
                    </>
                  ) : (
                    <>
                      <span>Upgrade via PayPal</span>
                      <ArrowUpRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Model B: Creator Fan Memberships */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/10 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-brand-sunriseCoral" />
              <h2 className="text-lg font-black text-white">Creator Fan Memberships</h2>
            </div>
            <p className="text-xs text-brand-sandstone/70 mt-0.5">
              Your direct patronages supporting Caribbean creators, cultural artists, and community channels.
            </p>
          </div>
          <Link
            href="/creators"
            className="min-h-[44px] text-xs font-bold text-brand-sunriseCoral hover:underline flex items-center gap-1 self-start sm:self-auto"
          >
            <span>Discover Creators</span>
            <ExternalLink className="w-3 h-3" />
          </Link>
        </div>

        {creatorSubs.length === 0 ? (
          <div className="p-8 rounded-2xl bg-white/[0.02] border border-white/10 text-center space-y-2">
            <Repeat className="w-6 h-6 text-brand-sandstone/40 mx-auto" />
            <h3 className="text-sm font-bold text-white">No Creator Memberships Yet</h3>
            <p className="text-xs text-brand-sandstone/60 max-w-sm mx-auto">
              Join custom creator membership tiers across the Caribbean to unlock exclusive content, member badges, and community access.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {creatorSubs.map((sub) => {
              const money = new Money(sub.priceMinor, sub.currency || 'USD');
              const isCanceling = cancelingId === sub.id;
              const isConfirming = confirmCancelId === sub.id;
              const isActive = sub.status === 'active';

              return (
                <div
                  key={sub.id}
                  className="p-5 rounded-2xl bg-white/[0.03] border border-white/15 space-y-3 relative overflow-hidden"
                >
                  <div className="flex justify-between items-start">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-brand-sunriseCoral to-brand-goldenHour flex items-center justify-center text-white font-black text-sm">
                        {sub.creatorName.slice(0, 2).toUpperCase()}
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-white">{sub.creatorName}</h3>
                        <p className="text-xs text-brand-sandstone/70">@{sub.creatorUsername}</p>
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${
                        isActive
                          ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                          : 'bg-rose-500/10 text-rose-300 border-rose-500/30'
                      }`}
                    >
                      {sub.status}
                    </span>
                  </div>

                  <div className="space-y-1">
                    <span className="text-xs font-bold text-brand-sunriseCoral">
                      {sub.planName || `${sub.tier.toUpperCase()} Tier`}
                    </span>
                    {sub.planDescription && (
                      <p className="text-xs text-brand-sandstone/60 line-clamp-2">{sub.planDescription}</p>
                    )}
                  </div>

                  <div className="text-2xl font-black text-white">
                    {money.format()}
                    <span className="text-xs text-brand-sandstone/60 font-normal"> / month</span>
                  </div>

                  <div className="pt-3 border-t border-white/10 text-[11px] text-brand-sandstone/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <span>
                        {sub.cancelAtPeriodEnd ? 'Expires' : 'Renews'}:{' '}
                        {new Date(sub.currentPeriodEnd).toLocaleDateString()}
                      </span>
                      <span className="mx-2">•</span>
                      <span className="capitalize">Rail: {sub.billingSource.replace('_', ' ')}</span>
                    </div>

                    {isActive && !sub.cancelAtPeriodEnd && (
                      isConfirming ? (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleCancel(sub.id, false)}
                            disabled={isCanceling}
                            className="min-h-[44px] px-3 rounded-xl bg-rose-500/20 border border-rose-500/40 text-xs text-rose-200 hover:bg-rose-500/30 transition-colors flex items-center gap-1 font-bold disabled:opacity-50 cursor-pointer"
                          >
                            {isCanceling ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                <span>Canceling...</span>
                              </>
                            ) : (
                              <span>Confirm</span>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmCancelId(null)}
                            disabled={isCanceling}
                            className="min-h-[44px] px-3 rounded-xl bg-white/5 border border-white/10 text-xs text-brand-sandstone hover:bg-white/10 transition-colors font-semibold cursor-pointer"
                          >
                            Keep
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmCancelId(sub.id)}
                          className="min-h-[44px] px-2 text-xs text-rose-400 hover:text-rose-300 transition-colors flex items-center gap-1 font-semibold cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Cancel Membership</span>
                        </button>
                      )
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
