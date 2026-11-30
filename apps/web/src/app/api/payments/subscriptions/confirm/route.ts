import { NextRequest, NextResponse } from 'next/server';
import { PayPalAdapter } from '@caribbean/payments';
import { getCurrentUser, createServiceSupabaseClient } from '@/lib/supabase/server';
import {
  activateCreatorFanSubscription,
  activatePlatformSubscription,
  parseSubscriptionCustomId,
} from '@/lib/payments/subscription-sync';

export async function POST(request: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized. Sign in to confirm subscription.' }, { status: 401 });
    }

    const body = await request.json();
    const subscriptionId = String(body?.subscriptionId || '').trim();
    if (!subscriptionId) {
      return NextResponse.json({ error: 'Missing subscriptionId' }, { status: 400 });
    }

    const supabase = await createServiceSupabaseClient();
    if (!supabase) {
      return NextResponse.json({ error: 'Database service unavailable' }, { status: 503 });
    }

    const adapter = new PayPalAdapter();
    if (!adapter.isConfigured) {
      return NextResponse.json(
        { error: 'PayPal credentials are not configured in environment.' },
        { status: 503 }
      );
    }

    const subDetails = await adapter.getSubscription(subscriptionId);
    const providerStatus = String(subDetails.status || '').toUpperCase();
    if (providerStatus === 'APPROVED' || providerStatus === 'APPROVAL_PENDING') {
      return NextResponse.json(
        {
          success: false,
          pending: true,
          status: providerStatus,
          error: 'PayPal subscription approval is still finalizing; please retry in a moment.',
        },
        { status: 202 }
      );
    }
    if (providerStatus !== 'ACTIVE') {
      return NextResponse.json(
        { error: `Subscription is not active yet (status: ${subDetails.status})` },
        { status: 400 }
      );
    }

    const raw = (subDetails.raw || {}) as Record<string, any>;
    const parsed = parseSubscriptionCustomId(raw.custom_id);

    const [{ data: existingCommSub }, { data: existingCreatorSub }, { data: pendingSubIntent }] =
      await Promise.all([
        supabase
          .from('commercial_subscriptions')
          .select('id, subscriber_id, tier_id, billing_interval, target_type, target_id')
          .eq('provider_subscription_id', subscriptionId)
          .maybeSingle(),
        supabase
          .from('subscriptions')
          .select('id, subscriber_id, creator_subscription_plan_id')
          .eq('paypal_subscription_id', subscriptionId)
          .maybeSingle(),
        supabase
          .from('payment_intents')
          .select('id, payer_id, tier_id, reference_id, metadata')
          .eq('provider_transaction_id', subscriptionId)
          .maybeSingle(),
      ]);

    const markIntentSucceeded = async () => {
      if (pendingSubIntent?.id) {
        await supabase
          .from('payment_intents')
          .update({ status: 'succeeded' })
          .eq('id', pendingSubIntent.id);
      }
    };

    if (parsed) {
      if (parsed.userId !== user.id) {
        return NextResponse.json(
          { error: 'Forbidden: subscription belongs to another user' },
          { status: 403 }
        );
      }

      if (parsed.kind === 'platform') {
        const result = await activatePlatformSubscription(supabase, {
          tierId: parsed.tierId,
          userId: user.id,
          providerSubscriptionId: subscriptionId,
          providerPlanId: raw.plan_id,
          provider: 'paypal',
          businessId: parsed.businessId || pendingSubIntent?.metadata?.businessId || null,
          billingInterval:
            existingCommSub?.billing_interval ||
            pendingSubIntent?.metadata?.billingInterval ||
            'monthly',
          periodEnd: subDetails.currentPeriodEnd,
          idempotencyKey: `sub_act_${subscriptionId}`,
          paymentIntentId: pendingSubIntent?.id || null,
        });

        if (!result.activated) {
          return NextResponse.json(
            { error: result.error || 'Failed to activate subscription' },
            { status: 400 }
          );
        }

        await markIntentSucceeded();
        return NextResponse.json({
          success: true,
          status: 'active',
          tierId: parsed.tierId,
          providerSubscriptionId: subscriptionId,
        });
      }

      const creatorResult = await activateCreatorFanSubscription(supabase, {
        planId: parsed.planId,
        userId: user.id,
        providerSubscriptionId: subscriptionId,
        providerPlanId: raw.plan_id,
        provider: 'paypal',
        periodEnd: subDetails.currentPeriodEnd,
        idempotencyKey: `sub_act_${subscriptionId}`,
        paymentIntentId: pendingSubIntent?.id || null,
      });

      if (!creatorResult.activated) {
        return NextResponse.json(
          { error: creatorResult.error || 'Failed to activate creator subscription' },
          { status: 400 }
        );
      }

      await markIntentSucceeded();
      return NextResponse.json({
        success: true,
        status: 'active',
        planId: parsed.planId,
        providerSubscriptionId: subscriptionId,
      });
    }

    if (pendingSubIntent) {
      if (pendingSubIntent.payer_id !== user.id) {
        return NextResponse.json(
          { error: 'Forbidden: subscription belongs to another user' },
          { status: 403 }
        );
      }

      const intentTierId = pendingSubIntent.tier_id || pendingSubIntent.metadata?.tierId;
      const intentPlanId = pendingSubIntent.metadata?.planId || (!intentTierId ? pendingSubIntent.reference_id : null);

      if (intentTierId) {
        const result = await activatePlatformSubscription(supabase, {
          tierId: intentTierId,
          userId: user.id,
          providerSubscriptionId: subscriptionId,
          providerPlanId: raw.plan_id,
          provider: 'paypal',
          businessId: pendingSubIntent.metadata?.businessId || null,
          billingInterval: pendingSubIntent.metadata?.billingInterval || 'monthly',
          periodEnd: subDetails.currentPeriodEnd,
          idempotencyKey: `sub_act_${subscriptionId}`,
          paymentIntentId: pendingSubIntent.id,
        });

        if (!result.activated) {
          return NextResponse.json(
            { error: result.error || 'Failed to activate subscription' },
            { status: 400 }
          );
        }

        await markIntentSucceeded();
        return NextResponse.json({
          success: true,
          status: 'active',
          tierId: intentTierId,
          providerSubscriptionId: subscriptionId,
        });
      }

      if (intentPlanId) {
        const creatorResult = await activateCreatorFanSubscription(supabase, {
          planId: intentPlanId,
          userId: user.id,
          providerSubscriptionId: subscriptionId,
          providerPlanId: raw.plan_id,
          provider: 'paypal',
          periodEnd: subDetails.currentPeriodEnd,
          idempotencyKey: `sub_act_${subscriptionId}`,
          paymentIntentId: pendingSubIntent.id,
        });

        if (!creatorResult.activated) {
          return NextResponse.json(
            { error: creatorResult.error || 'Failed to activate creator subscription' },
            { status: 400 }
          );
        }

        await markIntentSucceeded();
        return NextResponse.json({
          success: true,
          status: 'active',
          planId: intentPlanId,
          providerSubscriptionId: subscriptionId,
        });
      }
    }

    if (existingCommSub) {
      if (existingCommSub.subscriber_id !== user.id) {
        return NextResponse.json(
          { error: 'Forbidden: subscription belongs to another user' },
          { status: 403 }
        );
      }

      const result = await activatePlatformSubscription(supabase, {
        tierId: existingCommSub.tier_id,
        userId: user.id,
        providerSubscriptionId: subscriptionId,
        providerPlanId: raw.plan_id,
        provider: 'paypal',
        businessId: existingCommSub.target_type === 'business' ? existingCommSub.target_id : null,
        billingInterval: existingCommSub.billing_interval || 'monthly',
        periodEnd: subDetails.currentPeriodEnd,
        idempotencyKey: `sub_act_${subscriptionId}`,
      });

      if (!result.activated) {
        return NextResponse.json(
          { error: result.error || 'Failed to activate subscription' },
          { status: 400 }
        );
      }

      return NextResponse.json({
        success: true,
        status: 'active',
        tierId: existingCommSub.tier_id,
        providerSubscriptionId: subscriptionId,
      });
    }

    if (existingCreatorSub) {
      if (existingCreatorSub.subscriber_id !== user.id) {
        return NextResponse.json(
          { error: 'Forbidden: subscription belongs to another user' },
          { status: 403 }
        );
      }

      if (!existingCreatorSub.creator_subscription_plan_id) {
        await supabase
          .from('subscriptions')
          .update({
            status: 'active',
            current_period_end:
              subDetails.currentPeriodEnd || new Date(Date.now() + 30 * 86400000).toISOString(),
          })
          .eq('id', existingCreatorSub.id);

        return NextResponse.json({
          success: true,
          status: 'active',
          tierId: null,
          providerSubscriptionId: subscriptionId,
        });
      }

      const creatorResult = await activateCreatorFanSubscription(supabase, {
        planId: existingCreatorSub.creator_subscription_plan_id,
        userId: user.id,
        providerSubscriptionId: subscriptionId,
        providerPlanId: raw.plan_id,
        provider: 'paypal',
        periodEnd: subDetails.currentPeriodEnd,
        idempotencyKey: `sub_act_${subscriptionId}`,
      });

      if (!creatorResult.activated) {
        return NextResponse.json(
          { error: creatorResult.error || 'Failed to activate creator subscription' },
          { status: 400 }
        );
      }

      return NextResponse.json({
        success: true,
        status: 'active',
        planId: existingCreatorSub.creator_subscription_plan_id,
        providerSubscriptionId: subscriptionId,
      });
    }

    return NextResponse.json(
      { error: 'Subscription ownership could not be verified' },
      { status: 403 }
    );
  } catch (err) {
    console.error('[subscriptions confirm] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Subscription confirmation failed' },
      { status: 500 }
    );
  }
}
