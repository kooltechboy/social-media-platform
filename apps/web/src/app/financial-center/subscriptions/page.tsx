import React from 'react';
import { createSupabaseServerClient, getCurrentUser } from '../../../lib/supabase/server';
import SubscriptionsManager, {
  CANONICAL_PAID_PLATFORM_TIERS,
  type AvailablePlatformTier,
  type PlatformSubscriptionItem,
  type CreatorSubscriptionItem,
} from '../../../components/financial-center/subscriptions-manager';
import PaypalReturnSync from '../../../components/financial-center/paypal-return-sync';

export const dynamic = 'force-dynamic';

export default async function SubscriptionsPage({
  searchParams,
}: {
  searchParams?: Promise<{ status?: string; subscription_id?: string }>;
}) {
  const params = searchParams ? await searchParams : {};
  const user = await getCurrentUser();
  if (!user) return null;

  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;

  // 1. Fetch Model A Platform Subscriptions, active tier configs, Model B Creator Subs, and first owned business
  const [platformSubsRes, tierConfigsRes, creatorSubsRes, ownedBusinessRes] = await Promise.all([
    supabase
      .from('commercial_subscriptions')
      .select('id, tier_id, target_type, billing_interval, price_minor, currency, status, current_period_end, cancel_at_period_end, payment_provider')
      .eq('subscriber_id', user.id),
    supabase
      .from('monetization_tier_configs')
      .select('id, account_category, name, description, price_minor_monthly, price_minor_annual, currency, is_active')
      .eq('is_active', true)
      .order('price_minor_monthly', { ascending: true }),
    supabase
      .from('subscriptions')
      .select(`
        id,
        tier,
        price_minor,
        currency,
        billing_source,
        status,
        current_period_end,
        cancel_at_period_end,
        creator_accounts (
          profiles (
            username,
            display_name,
            avatar_url
          )
        ),
        creator_subscription_plans (
          name,
          description
        )
      `)
      .eq('subscriber_id', user.id),
    supabase
      .from('businesses')
      .select('slug')
      .eq('owner_id', user.id)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle(),
  ]);

  const tierMap = new Map((tierConfigsRes.data ?? []).map((t: any) => [t.id, t]));
  const canonicalHighlightsMap = new Map(
    CANONICAL_PAID_PLATFORM_TIERS.map((t) => [t.id, t.highlights])
  );

  const availableTiers: AvailablePlatformTier[] = (tierConfigsRes.data ?? [])
    .filter((t: any) => Number(t.price_minor_monthly || 0) > 0)
    .map((t: any) => ({
      id: t.id,
      name: t.name,
      description: t.description || '',
      accountCategory: t.account_category || 'user',
      priceMinorMonthly: Number(t.price_minor_monthly || 0),
      priceMinorAnnual: Number(t.price_minor_annual || 0),
      currency: t.currency || 'USD',
      highlights: canonicalHighlightsMap.get(t.id),
    }));

  const platformSubscriptions: PlatformSubscriptionItem[] = (platformSubsRes.data ?? []).map((s: any) => {
    const tier = tierMap.get(s.tier_id);
    return {
      id: s.id,
      tierId: s.tier_id,
      tierName: tier?.name || s.tier_id.replace(/_/g, ' ').toUpperCase(),
      tierDescription: tier?.description || undefined,
      targetType: s.target_type,
      billingInterval: s.billing_interval,
      priceMinor: Number(s.price_minor || 0),
      currency: s.currency || 'USD',
      status: s.status,
      currentPeriodEnd: s.current_period_end,
      cancelAtPeriodEnd: Boolean(s.cancel_at_period_end),
      paymentProvider: s.payment_provider || 'paypal',
    };
  });

  const creatorSubscriptions: CreatorSubscriptionItem[] = (creatorSubsRes.data ?? []).map((s: any) => {
    const profile = (s.creator_accounts as any)?.profiles;
    const plan = (s.creator_subscription_plans as any);
    return {
      id: s.id,
      tier: s.tier,
      planName: plan?.name,
      planDescription: plan?.description,
      creatorName: profile?.display_name || 'Caribbean Creator',
      creatorUsername: profile?.username || 'creator',
      creatorAvatarUrl: profile?.avatar_url,
      priceMinor: Number(s.price_minor || 0),
      currency: s.currency || 'USD',
      billingSource: s.billing_source || 'paypal',
      status: s.status,
      currentPeriodEnd: s.current_period_end,
      cancelAtPeriodEnd: Boolean(s.cancel_at_period_end),
    };
  });

  const defaultBusinessSlug = ownedBusinessRes.data?.slug ?? null;

  return (
    <div className="space-y-6">
      <PaypalReturnSync
        mode="subscription"
        subscriptionId={params.subscription_id}
        returnStatus={params.status}
      />
      <SubscriptionsManager
        platformSubscriptions={platformSubscriptions}
        creatorSubscriptions={creatorSubscriptions}
        availableTiers={availableTiers}
        defaultBusinessSlug={defaultBusinessSlug}
      />
    </div>
  );
}
