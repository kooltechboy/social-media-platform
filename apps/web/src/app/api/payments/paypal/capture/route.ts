import { NextRequest, NextResponse } from 'next/server';
import { ProviderRegistry, TransactionLedgerService, type TransactionType } from '@caribbean/payments';
import { createServiceSupabaseClient, getCurrentUser } from '@/lib/supabase/server';
import {
  activateCreatorFanSubscription,
  activatePlatformSubscription,
  resolveCreatorTierCode,
} from '@/lib/payments/subscription-sync';

export async function POST(request: NextRequest) {
  try {
    const { token, intentId } = await request.json(); // token is the PayPal order ID
    if (!token || !intentId) {
      return NextResponse.json({ error: 'Missing token or intentId' }, { status: 400 });
    }

    const supabase = await createServiceSupabaseClient();
    if (!supabase) throw new Error('Supabase client unavailable');

    // 1. Retrieve payment intent FIRST to enforce idempotency and order-to-intent binding
    const { data: intent, error: intentErr } = await supabase
      .from('payment_intents')
      .select('*')
      .eq('id', intentId)
      .single();

    if (intentErr || !intent) {
      return NextResponse.json({ error: 'Payment intent record not found' }, { status: 404 });
    }

    // Verify caller ownership when session is available
    const user = await getCurrentUser().catch(() => null);
    const intentPayerId = intent.payer_id || intent.user_id;
    if (user && intentPayerId && intentPayerId !== user.id) {
      return NextResponse.json({ error: 'Forbidden: payment intent belongs to another user' }, { status: 403 });
    }

    // Idempotency guard: if already succeeded, return early without double-crediting
    if (intent.status === 'succeeded') {
      return NextResponse.json({
        success: true,
        duplicate: true,
        captureId: intent.provider_transaction_id || token,
        status: 'succeeded',
      });
    }

    // Order-to-intent binding check: prevent swapping a cheap PayPal order token onto a high-value intentId
    const expectedOrderId = intent.provider_transaction_id || intent.metadata?.paypalOrderId;
    if (expectedOrderId && expectedOrderId !== token) {
      return NextResponse.json(
        { error: 'PayPal order token does not match payment intent' },
        { status: 400 }
      );
    }

    const registry = new ProviderRegistry();
    const adapter = registry.get('paypal') as any;

    // 2. Authoritatively capture order from PayPal
    const captureResult = await adapter.captureOrder(token);

    if (captureResult.status !== 'COMPLETED') {
      return NextResponse.json({ error: 'PayPal order capture was not completed' }, { status: 400 });
    }

    // Verify captured amount & currency when present in PayPal capture response
    const captureUnit = captureResult.purchase_units?.[0]?.payments?.captures?.[0];
    if (captureUnit?.amount?.value && intent.amount_minor) {
      const capturedMinor = Math.round(parseFloat(captureUnit.amount.value) * 100);
      if (capturedMinor !== Number(intent.amount_minor)) {
        return NextResponse.json(
          { error: 'Captured PayPal amount does not match payment intent amount' },
          { status: 400 }
        );
      }
    }
    if (
      captureUnit?.amount?.currency_code &&
      intent.currency &&
      String(captureUnit.amount.currency_code).toUpperCase() !== String(intent.currency).toUpperCase()
    ) {
      return NextResponse.json(
        { error: 'Captured PayPal currency does not match payment intent currency' },
        { status: 400 }
      );
    }

    const authoritativeCaptureId = captureUnit?.id || captureResult.id || token;

    // 3. Determine transaction type
    const productType = intent.product_type || intent.metadata?.productType;
    const referenceType =
      intent.reference_type || (productType === 'business_ad' ? 'ad_campaign' : null);
    const referenceId = intent.reference_id || intent.metadata?.campaignId || null;

    let txType: TransactionType = 'MARKETPLACE_PURCHASE';
    if (productType === 'digital_subscription') {
      txType = intent.creator_id ? 'CREATOR_SUBSCRIPTION' : 'TUKUBI_SUBSCRIPTION';
    } else if (productType === 'creator_tip') {
      txType = 'CREATOR_TIP';
    } else if (productType === 'physical_goods' || productType === 'store_product') {
      txType = 'MARKETPLACE_PURCHASE';
    } else if (productType === 'business_ad' || referenceType === 'ad_campaign') {
      txType = 'AD_PAYMENT';
    }

    // 4. Record & Settle in Immutable Transaction Ledger (canonical intent-scoped idempotency key)
    const sellerTierCode = intent.creator_id
      ? await resolveCreatorTierCode(supabase, intent.creator_id)
      : undefined;

    const ledgerService = new TransactionLedgerService();
    const tx = await ledgerService.recordTransaction(supabase, {
      idempotencyKey: `settle_intent_${intent.id}`,
      transactionType: txType,
      payerId: intentPayerId,
      recipientId: intent.merchant_id || intent.creator_id || null,
      creatorId: intent.creator_id,
      merchantId: intent.merchant_id,
      orderId: referenceType === 'order' ? referenceId : null,
      paymentIntentId: intent.id,
      provider: 'paypal',
      providerTransactionId: authoritativeCaptureId,
      grossAmountMinor: intent.amount_minor,
      currency: intent.currency || 'USD',
      metadata: {
        paypalOrderId: token,
        paypalCaptureId: authoritativeCaptureId,
        payerEmail: captureResult.payer?.email_address,
        sellerTierCode,
      },
      initialStatus: 'PENDING',
    });

    await ledgerService.settleTransaction(supabase, tx.id, {
      providerTransactionId: authoritativeCaptureId,
      sellerCategory: intent.creator_id
        ? 'creator'
        : intent.merchant_id
        ? 'merchant'
        : productType === 'business_ad'
        ? 'business'
        : 'user',
      sellerTierCode,
      productType: intent.creator_id ? 'creator_tip' : productType,
    });

    // 5. Update Intent status
    await supabase
      .from('payment_intents')
      .update({
        status: 'succeeded',
        provider_transaction_id: authoritativeCaptureId,
      })
      .eq('id', intent.id);

    // 6. Fulfill Order, Subscription, or Ad Campaign
    const resolvedTierId =
      intent.tier_id ||
      intent.metadata?.tierId ||
      (referenceType === 'subscription' && !intent.creator_id ? referenceId : null);
    const resolvedPlanId =
      intent.metadata?.planId ||
      (referenceType === 'subscription' && intent.creator_id ? referenceId : null);

    if (referenceType === 'order' && referenceId) {
      await supabase
        .from('orders')
        .update({ status: 'paid' })
        .eq('id', referenceId);
    } else if (referenceType === 'ad_campaign' && referenceId) {
      // Fulfill Ad Campaign Prepaid Funding (increment existing funded balance for top-ups)
      const { data: campaign } = await supabase
        .from('campaigns')
        .select('id, status, moderation_status, budget_total_minor, funded_amount_minor')
        .eq('id', referenceId)
        .maybeSingle();

      if (campaign) {
        const isApproved = campaign.moderation_status === 'approved';
        const nextFundedMinor =
          Number(campaign.funded_amount_minor || 0) + Number(intent.amount_minor || 0);
        await supabase
          .from('campaigns')
          .update({
            funded_amount_minor: nextFundedMinor,
            status: isApproved ? 'active' : 'draft',
          })
          .eq('id', campaign.id);
      }
    } else if (referenceType === 'subscription' && (resolvedTierId || resolvedPlanId)) {
      if (intent.creator_id && resolvedPlanId) {
        await activateCreatorFanSubscription(supabase, {
          planId: resolvedPlanId,
          userId: intentPayerId,
          providerSubscriptionId: authoritativeCaptureId,
          provider: 'paypal',
          paymentIntentId: intent.id,
          skipLedger: true,
        });
      } else if (resolvedTierId) {
        let resolvedBusinessId: string | null = null;
        if (intent.metadata?.businessSlug) {
          const { data: biz } = await supabase
            .from('businesses')
            .select('id, owner_id')
            .eq('slug', intent.metadata.businessSlug)
            .maybeSingle();
          if (biz && biz.owner_id === intentPayerId) {
            resolvedBusinessId = biz.id;
          }
        }

        await activatePlatformSubscription(supabase, {
          tierId: resolvedTierId,
          userId: intentPayerId,
          providerSubscriptionId: authoritativeCaptureId,
          provider: 'paypal',
          businessId: resolvedBusinessId,
          billingInterval: intent.metadata?.isAnnual ? 'annual' : 'monthly',
          paymentIntentId: intent.id,
          skipLedger: true,
        });
      }
    }

    return NextResponse.json({
      success: true,
      captureId: authoritativeCaptureId,
      transactionId: tx.id,
      status: 'succeeded',
    });
  } catch (error) {
    console.error('[paypal capture] Error:', error);
    return NextResponse.json({ error: 'Capture processing failed' }, { status: 500 });
  }
}
