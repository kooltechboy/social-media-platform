import { NextRequest, NextResponse } from 'next/server';
import {
  ProviderRegistry,
  resolvePayPalPlanId,
  PAYPAL_PLAN_ENV_MAP,
} from '@caribbean/payments';
import { getCurrentUser, createServiceSupabaseClient } from '@/lib/supabase/server';
import {
  BUSINESS_SYNCED_TIERS,
  isBusinessTierCategory,
  resolveOwnedBusinessId,
} from '@/lib/payments/subscription-sync';
import { sanitizeReturnUrl } from '@/lib/payments/return-url';
import { syncSubscriberBlueStar } from '@/lib/verification/blue-star-service';

export async function POST(request: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized. Sign in to subscribe.' }, { status: 401 });
    }

    const body = await request.json();
    const {
      planId,
      tierId,
      businessSlug,
      billingInterval = 'monthly',
      returnUrl,
      cancelUrl,
    } = body;
    const normalizedInterval: 'monthly' | 'annual' =
      billingInterval === 'annual' ? 'annual' : 'monthly';

    const supabase = await createServiceSupabaseClient();
    if (!supabase) {
      return NextResponse.json({ error: 'Service unavailable' }, { status: 503 });
    }

    const registry = new ProviderRegistry();
    const adapter = registry.get('paypal') as any;
    const defaultReturnUrl = `${request.nextUrl.origin}/financial-center/subscriptions?status=active`;
    const defaultCancelUrl = `${request.nextUrl.origin}/financial-center/subscriptions?status=cancelled`;
    const safeReturnUrl = sanitizeReturnUrl(returnUrl, defaultReturnUrl, request.nextUrl.origin);
    const safeCancelUrl = sanitizeReturnUrl(cancelUrl, defaultCancelUrl, request.nextUrl.origin);

    if (tierId) {
      // 1. TUKUBI Platform Subscription (Creator Pro, Seller Pro, Business+, Patron)
      const { data: tier, error } = await supabase
        .from('monetization_tier_configs')
        .select('*')
        .eq('id', tierId)
        .maybeSingle();

      if (error || !tier) {
        return NextResponse.json({ error: 'Tier configuration not found' }, { status: 404 });
      }

      if (tier.is_active === false) {
        return NextResponse.json({ error: 'This subscription tier is currently inactive.' }, { status: 400 });
      }

      const annualEnvVar = `PAYPAL_PLAN_${String(tier.id).toUpperCase()}_ANNUAL`;
      const envAnnualPlanId =
        typeof process !== 'undefined' ? process.env?.[annualEnvVar]?.trim() : undefined;
      const configuredAnnualPlanId = envAnnualPlanId || tier.paypal_plan_id_annual || null;

      if (normalizedInterval === 'annual' && !configuredAnnualPlanId) {
        return NextResponse.json(
          { error: 'Annual PayPal billing is not configured for this tier yet. Please select monthly billing.' },
          { status: 400 }
        );
      }

      const priceMinor =
        normalizedInterval === 'annual'
          ? Number(tier.price_minor_annual ?? 0)
          : Number(tier.price_minor_monthly ?? 0);

      if (priceMinor <= 0) {
        return NextResponse.json(
          { error: 'Free plans do not require PayPal subscription checkout.' },
          { status: 400 }
        );
      }

      let ownedBusinessId: string | null = null;
      if (businessSlug) {
        const { data: business, error: bizErr } = await supabase
          .from('businesses')
          .select('id, owner_id')
          .eq('slug', businessSlug)
          .maybeSingle();

        if (bizErr || !business) {
          return NextResponse.json({ error: 'Business page not found' }, { status: 404 });
        }
        if (business.owner_id !== user.id) {
          return NextResponse.json(
            { error: 'Forbidden: you do not own this business page.' },
            { status: 403 }
          );
        }
        ownedBusinessId = business.id;
      }

      if (adapter.createSubscription && adapter.isConfigured) {
        const envVar = PAYPAL_PLAN_ENV_MAP[tier.id];
        const hasEnvOverride = Boolean(
          envVar && typeof process !== 'undefined' && process.env?.[envVar]?.trim()
        );
        const paypalPlanId =
          normalizedInterval === 'annual' && configuredAnnualPlanId
            ? configuredAnnualPlanId
            : hasEnvOverride
              ? resolvePayPalPlanId(tier.id)
              : resolvePayPalPlanId(tier.paypal_plan_id || tier.id);

        const customId = `tukubi|${tier.id}|${user.id}|${ownedBusinessId || 'none'}`;
        const subResult = await adapter.createSubscription({
          planId: paypalPlanId,
          subscriberId: user.id,
          subscriberEmail: user.email,
          returnUrl: safeReturnUrl,
          cancelUrl: safeCancelUrl,
          customId,
        });

        if (!subResult.success) {
          return NextResponse.json({ error: subResult.errorMessage || 'Failed to initialize subscription' }, { status: 400 });
        }

        const isBizTier = isBusinessTierCategory(tier.account_category, tier.id) && Boolean(ownedBusinessId);
        const resolvedTargetType = isBizTier ? 'business' : (tier.account_category || 'user');
        const resolvedTargetId = isBizTier && ownedBusinessId ? ownedBusinessId : user.id;

        // Record pending initiation in payment_intents (NEVER clobber active commercial_subscriptions before PayPal approval)
        await supabase.from('payment_intents').insert({
          payer_id: user.id,
          product_type: 'digital_subscription',
          reference_type: 'subscription',
          reference_id: ownedBusinessId || null,
          tier_id: tier.id,
          creator_id: null,
          amount_minor: priceMinor,
          currency: String(tier.currency || 'USD').toUpperCase(),
          status: 'requires_action',
          selected_provider: 'paypal',
          provider_transaction_id: subResult.providerSubscriptionId,
          idempotency_key: `sub_init_${subResult.providerSubscriptionId}`,
          metadata: {
            subscriptionFlow: 'paypal_billing',
            tierId: tier.id,
            planId: null,
            businessId: ownedBusinessId || null,
            businessSlug: businessSlug || null,
            billingInterval: normalizedInterval,
            targetType: resolvedTargetType,
            targetId: resolvedTargetId,
          },
        });

        return NextResponse.json({
          success: true,
          approvalUrl: subResult.approvalUrl,
          providerSubscriptionId: subResult.providerSubscriptionId,
        });
      }

      // Fallback if PayPal credentials not configured in environment: return clear status
      return NextResponse.json({
        success: false,
        error: 'PayPal credentials are not configured in environment. Please configure PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET.',
        requiresConfig: true,
      }, { status: 503 });
    } else if (planId) {
      // 2. Creator Custom Fan Subscription
      const { data: plan, error } = await supabase
        .from('creator_subscription_plans')
        .select('*')
        .eq('id', planId)
        .maybeSingle();

      if (error || !plan) {
        return NextResponse.json({ error: 'Creator plan not found' }, { status: 404 });
      }

      if (plan.is_active === false) {
        return NextResponse.json({ error: 'This creator subscription plan is currently inactive.' }, { status: 400 });
      }

      const planPriceMinor = Number(plan.price_minor ?? 0);
      if (planPriceMinor <= 0) {
        return NextResponse.json(
          { error: 'Free plans do not require PayPal subscription checkout.' },
          { status: 400 }
        );
      }

      if (adapter.createSubscription && adapter.isConfigured) {
        let paypalPlanId = plan.paypal_plan_id;
        if (!paypalPlanId && adapter.createBillingPlan) {
          const planRes = await adapter.createBillingPlan({
            name: plan.name,
            description: plan.description || 'Creator Membership on TUKUBI',
            priceMinor: plan.price_minor,
            currency: plan.currency || 'USD',
            billingInterval: plan.billing_interval || 'monthly',
          });
          if (planRes.success && planRes.providerPlanId) {
            paypalPlanId = planRes.providerPlanId;
            await supabase
              .from('creator_subscription_plans')
              .update({
                paypal_plan_id: paypalPlanId,
                paypal_product_id: planRes.providerProductId || null,
              })
              .eq('id', plan.id);
          }
        }

        const subResult = await adapter.createSubscription({
          planId: paypalPlanId || plan.id,
          subscriberId: user.id,
          subscriberEmail: user.email,
          returnUrl: safeReturnUrl,
          cancelUrl: safeCancelUrl,
          customId: `creator|${plan.id}|${user.id}`,
        });

        if (!subResult.success) {
          return NextResponse.json({ error: subResult.errorMessage || 'Failed to initialize creator subscription' }, { status: 400 });
        }

        await supabase.from('payment_intents').insert({
          payer_id: user.id,
          product_type: 'digital_subscription',
          reference_type: 'subscription',
          reference_id: plan.id,
          tier_id: null,
          creator_id: plan.creator_id || null,
          amount_minor: planPriceMinor,
          currency: String(plan.currency || 'USD').toUpperCase(),
          status: 'requires_action',
          selected_provider: 'paypal',
          provider_transaction_id: subResult.providerSubscriptionId,
          idempotency_key: `sub_init_${subResult.providerSubscriptionId}`,
          metadata: {
            subscriptionFlow: 'paypal_billing',
            tierId: null,
            planId: plan.id,
            businessId: null,
            businessSlug: null,
            billingInterval: plan.billing_interval === 'annual' ? 'annual' : 'monthly',
            targetType: 'creator',
            targetId: plan.creator_id || user.id,
          },
        });

        return NextResponse.json({
          success: true,
          approvalUrl: subResult.approvalUrl,
          providerSubscriptionId: subResult.providerSubscriptionId,
        });
      }

      return NextResponse.json({
        success: false,
        error: 'PayPal credentials are not configured in environment.',
        requiresConfig: true,
      }, { status: 503 });
    }

    return NextResponse.json({ error: 'Missing tierId or planId' }, { status: 400 });
  } catch (err) {
    console.error('[subscriptions] Error:', err);
    return NextResponse.json({ error: 'Subscription initiation failed' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    let body: any;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
    }
    const { subscriptionId, reason = 'User requested cancellation' } = body || {};

    if (!subscriptionId) {
      return NextResponse.json({ error: 'Missing subscriptionId' }, { status: 400 });
    }

    const supabase = await createServiceSupabaseClient();
    if (!supabase) {
      return NextResponse.json({ error: 'Service unavailable' }, { status: 503 });
    }

    // Check in commercial_subscriptions
    const { data: commSub } = await supabase
      .from('commercial_subscriptions')
      .select('*')
      .eq('id', subscriptionId)
      .eq('subscriber_id', user.id)
      .maybeSingle();

    if (commSub) {
      if (commSub.provider_subscription_id) {
        const registry = new ProviderRegistry();
        const adapter = registry.get(commSub.payment_provider || 'paypal') as any;
        if (adapter?.cancelSubscription) {
          const cancelRes = await adapter
            .cancelSubscription(commSub.provider_subscription_id, reason)
            .catch((err: unknown) => ({
              success: false,
              errorMessage: err instanceof Error ? err.message : 'Provider cancellation failed',
            }));
          const alreadyCanceled =
            typeof cancelRes?.errorMessage === 'string' &&
            /already\s+cancel/i.test(cancelRes.errorMessage);
          if (cancelRes && cancelRes.success === false && !alreadyCanceled) {
            return NextResponse.json(
              { error: cancelRes.errorMessage || 'Failed to cancel subscription with payment provider' },
              { status: 502 }
            );
          }
        }
      }

      const nowIso = new Date().toISOString();
      await supabase
        .from('commercial_subscriptions')
        .update({ status: 'canceled', cancel_at_period_end: true, updated_at: nowIso })
        .eq('id', subscriptionId);

      let canceledBizId: string | null =
        commSub.target_type === 'business' ? commSub.target_id : null;
      if (BUSINESS_SYNCED_TIERS.has(commSub.tier_id)) {
        const bizId =
          commSub.target_type === 'business'
            ? commSub.target_id
            : await resolveOwnedBusinessId(supabase, user.id);
        canceledBizId = bizId;
        if (bizId) {
          await supabase
            .from('business_subscriptions')
            .update({ status: 'cancelled', cancel_at_period_end: true, updated_at: nowIso })
            .eq('business_id', bizId);
        }
      }

      await syncSubscriberBlueStar(supabase, {
        userId: user.id,
        businessId: canceledBizId,
        tierId: commSub.tier_id,
        status: 'canceled',
      });

      return NextResponse.json({ success: true, message: 'Subscription canceled' });
    }

    // Check in creator subscriptions
    const { data: creatorSub } = await supabase
      .from('subscriptions')
      .select('*')
      .eq('id', subscriptionId)
      .eq('subscriber_id', user.id)
      .maybeSingle();

    if (creatorSub) {
      if (creatorSub.paypal_subscription_id) {
        const registry = new ProviderRegistry();
        const adapter = registry.get('paypal') as any;
        if (adapter?.cancelSubscription) {
          const cancelRes = await adapter
            .cancelSubscription(creatorSub.paypal_subscription_id, reason)
            .catch((err: unknown) => ({
              success: false,
              errorMessage: err instanceof Error ? err.message : 'Provider cancellation failed',
            }));
          const alreadyCanceled =
            typeof cancelRes?.errorMessage === 'string' &&
            /already\s+cancel/i.test(cancelRes.errorMessage);
          if (cancelRes && cancelRes.success === false && !alreadyCanceled) {
            return NextResponse.json(
              { error: cancelRes.errorMessage || 'Failed to cancel creator membership with PayPal' },
              { status: 502 }
            );
          }
        }
      }

      await supabase
        .from('subscriptions')
        .update({ status: 'cancelled' })
        .eq('id', subscriptionId);

      return NextResponse.json({ success: true, message: 'Creator membership canceled' });
    }

    return NextResponse.json({ error: 'Subscription not found or not authorized' }, { status: 404 });
  } catch (err) {
    console.error('[subscriptions cancel] Error:', err);
    return NextResponse.json({ error: 'Failed to cancel subscription' }, { status: 500 });
  }
}
