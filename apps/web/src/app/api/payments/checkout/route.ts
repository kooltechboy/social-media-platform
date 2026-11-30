import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import {
  PaymentPolicyEngine,
  PaymentIntentService,
  ProviderRegistry,
  isStripeFeatureEnabled,
  type ProductType,
} from '@caribbean/payments';
import { getCurrentUser, createServiceSupabaseClient } from '@/lib/supabase/server';
import {
  mergeIntentIdIntoReturnUrl,
  sanitizeReturnUrl,
} from '@/lib/payments/return-url';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: NextRequest) {
  try {
    // 1. Auth check
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized. Sign in to checkout.' }, { status: 401 });
    }

    // 2. Parse request body
    const body = await request.json();
    const {
      productType,
      productId,
      tierId,
      planId,
      campaignId,
      quantity: rawQuantity,
      platform = 'web',
      provider: requestedProvider,
      isAnnual = false,
      tipAmountMinor,
      creatorId: rawCreatorId,
      sellerId: rawSellerId,
      returnUrl,
      cancelUrl,
    } = body;

    const supabase = await createServiceSupabaseClient();
    if (!supabase) {
      return NextResponse.json({ error: 'Database service unavailable' }, { status: 503 });
    }

    // 3. Authoritative Server-Side Price & Recipient Resolution (Zero Client Trust)
    let grossAmountMinor = 0;
    let resolvedCurrency = 'USD';
    let resolvedSellerId: string | null = null;
    let resolvedCreatorId: string | null = null;
    let resolvedProductType: ProductType = (productType as ProductType) || 'physical_goods';
    let itemDescription = 'TUKUBI Order';
    const quantity = Number.isInteger(rawQuantity) && rawQuantity > 0 ? rawQuantity : 1;

    if (productId) {
      // Marketplace or Store Product
      const { data: product, error: prodErr } = await supabase
        .from('products')
        .select('id, title, price_minor, currency, product_kind, seller_id, is_active')
        .eq('id', productId)
        .maybeSingle();

      if (prodErr || !product) {
        return NextResponse.json({ error: 'Product not found' }, { status: 404 });
      }
      if (!product.is_active) {
        return NextResponse.json({ error: 'Product is no longer available for purchase' }, { status: 400 });
      }

      grossAmountMinor = product.price_minor * quantity;
      resolvedCurrency = product.currency.toUpperCase();
      resolvedSellerId = product.seller_id;
      const productKind = String(product.product_kind || 'physical');
      resolvedProductType =
        productKind === 'digital' && platform !== 'web'
          ? 'digital_subscription'
          : 'physical_goods';
      itemDescription = `${product.title} (x${quantity})`;
    } else if (tierId) {
      // TUKUBI Platform Plan Subscription (Model A: TUKUBI Revenue)
      const { data: tier, error: tierErr } = await supabase
        .from('monetization_tier_configs')
        .select('id, name, price_minor_monthly, price_minor_annual, currency, is_active')
        .eq('id', tierId)
        .maybeSingle();

      if (tierErr || !tier) {
        return NextResponse.json({ error: 'Subscription plan not found' }, { status: 404 });
      }
      if (tier.is_active === false) {
        return NextResponse.json({ error: 'Subscription tier is currently inactive.' }, { status: 400 });
      }

      grossAmountMinor = isAnnual ? tier.price_minor_annual : tier.price_minor_monthly;
      resolvedCurrency = tier.currency.toUpperCase();
      resolvedProductType = 'digital_subscription';
      itemDescription = `TUKUBI ${tier.name} (${isAnnual ? 'Annual' : 'Monthly'})`;
    } else if (planId) {
      // Creator Custom Fan Subscription (Model B: Creator Revenue)
      const { data: plan, error: planErr } = await supabase
        .from('creator_subscription_plans')
        .select('id, creator_id, name, price_minor, currency, billing_interval, is_active')
        .eq('id', planId)
        .maybeSingle();

      if (planErr || !plan) {
        return NextResponse.json({ error: 'Creator subscription plan not found' }, { status: 404 });
      }
      if (plan.is_active === false) {
        return NextResponse.json({ error: 'Creator subscription plan is currently inactive.' }, { status: 400 });
      }

      grossAmountMinor = plan.price_minor;
      resolvedCurrency = plan.currency.toUpperCase();
      resolvedCreatorId = plan.creator_id;
      resolvedProductType = 'digital_subscription';
      itemDescription = `Creator Plan: ${plan.name}`;
    } else if (productType === 'creator_tip') {
      // Direct Fan Tip
      let targetCreatorId = typeof rawCreatorId === 'string' ? rawCreatorId.trim() : '';
      if (!targetCreatorId && typeof body.creatorHandle === 'string' && body.creatorHandle.trim()) {
        const cleanHandle = body.creatorHandle.replace(/^@/, '').trim();
        if (cleanHandle) {
          const { data: profile } = await supabase
            .from('profiles')
            .select('id')
            .ilike('username', cleanHandle)
            .maybeSingle();
          if (profile?.id) {
            targetCreatorId = profile.id;
          }
        }
      }
      if (!targetCreatorId) {
        return NextResponse.json({ error: 'Creator ID is required for creator tips.' }, { status: 400 });
      }
      if (targetCreatorId === user.id) {
        return NextResponse.json({ error: 'You cannot tip yourself.' }, { status: 400 });
      }
      const tip = Number(tipAmountMinor);
      if (!Number.isSafeInteger(tip) || tip < 100) {
        return NextResponse.json({ error: 'Tip must be at least $1.00 (100 minor units)' }, { status: 400 });
      }
      grossAmountMinor = tip;
      resolvedCurrency = (body.currency || 'USD').toUpperCase();
      resolvedCreatorId = targetCreatorId;
      resolvedProductType = 'creator_tip';
      itemDescription = 'Creator Fan Tip';
    } else if (campaignId || productType === 'business_ad') {
      // TUKUBI Advertising Campaign Funding
      const targetCampId = campaignId || body.referenceId;
      if (!targetCampId) {
        return NextResponse.json({ error: 'Campaign ID is required for advertising checkout.' }, { status: 400 });
      }

      const { data: campaign, error: campErr } = await supabase
        .from('campaigns')
        .select('id, name, budget_total_minor, currency, advertiser_id, advertisers!inner(profile_id)')
        .eq('id', targetCampId)
        .maybeSingle();

      if (campErr || !campaign) {
        return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
      }

      const advProfileId = (campaign.advertisers as any)?.profile_id;
      if (advProfileId !== user.id) {
        return NextResponse.json({ error: 'Forbidden. You do not own this advertising campaign.' }, { status: 403 });
      }

      grossAmountMinor = campaign.budget_total_minor;
      if (grossAmountMinor < 1000) {
        return NextResponse.json({ error: 'Minimum ad campaign budget is $10.00 (1000 minor units)' }, { status: 400 });
      }

      resolvedCurrency = (campaign.currency || 'USD').toUpperCase();
      resolvedProductType = 'business_ad';
      itemDescription = `TUKUBI Ad Campaign: ${campaign.name}`;
    } else {
      return NextResponse.json({ error: 'Invalid checkout target. Missing productId, tierId, planId, or campaignId.' }, { status: 400 });
    }

    if (grossAmountMinor <= 0) {
      return NextResponse.json({ error: 'Free items do not require financial checkout.' }, { status: 400 });
    }

    // 4. Run Policy Routing Engine (PayPal primary, Stripe gated on ENABLE_STRIPE=true)
    if (requestedProvider === 'stripe' && !isStripeFeatureEnabled()) {
      return NextResponse.json(
        { error: 'Stripe checkout is currently disabled. Please complete payment with PayPal.' },
        { status: 422 }
      );
    }

    const policy = new PaymentPolicyEngine();
    const policyDecision = policy.decide({
      countryIso: 'US', // default or resolved from user profile
      platform: platform as any,
      productType: resolvedProductType,
      amountMinor: grossAmountMinor,
    });

    const stripeEnabled = isStripeFeatureEnabled();
    const permittedProviders = policyDecision.permittedProviders.filter(
      (p) => p !== 'stripe' || stripeEnabled
    );

    if (!policyDecision.compliant || permittedProviders.length === 0) {
      return NextResponse.json({ error: policyDecision.reason || 'Payment method not permitted for this item' }, { status: 422 });
    }

    const selectedProvider = requestedProvider && permittedProviders.includes(requestedProvider)
      ? requestedProvider
      : permittedProviders[0];

    // 5. Create Payment Intent
    const intentService = new PaymentIntentService();
    const idempotencyKey = body.idempotencyKey || `chk_${Date.now()}_${user.id}_${Math.random().toString(36).slice(2, 8)}`;
    const seenKeys = new Set<string>();

    const intent = intentService.create({
      currency: resolvedCurrency,
      amountMinor: grossAmountMinor,
      payerId: user.id,
      productType: resolvedProductType,
      idempotencyKey,
      selectedProvider,
      selectedMethodKind: selectedProvider === 'paypal' ? 'paypal' : (policyDecision.selectedMethodKinds[0] || 'card'),
      seenIdempotencyKeys: seenKeys,
      merchantId: resolvedSellerId || undefined,
      creatorId: resolvedCreatorId || undefined,
    });

    const dbIntentId = randomUUID();
    const rawReferenceId = productId || planId || campaignId || body.referenceId || null;
    const safeReferenceId =
      typeof rawReferenceId === 'string' && UUID_REGEX.test(rawReferenceId) ? rawReferenceId : null;

    let createdOrderId: string | null = null;
    if (productId) {
      const { data: createdOrder, error: orderErr } = await supabase
        .from('orders')
        .insert({
          buyer_id: user.id,
          seller_id: resolvedSellerId,
          status: 'pending_payment',
          subtotal_minor: grossAmountMinor,
          platform_fee_minor: 0,
          total_minor: grossAmountMinor,
          currency: resolvedCurrency,
          idempotency_key: `ord_${idempotencyKey}`,
          shipping_address: body.shippingAddress || null,
        })
        .select('id')
        .single();

      if (orderErr || !createdOrder) {
        console.error('[checkout] Pending order creation error:', orderErr);
        return NextResponse.json({ error: 'Failed to create pending order' }, { status: 500 });
      }
      createdOrderId = createdOrder.id;

      const { error: orderItemErr } = await supabase.from('order_items').insert({
        order_id: createdOrderId,
        product_id: productId,
        quantity,
        unit_price_minor: Math.round(grossAmountMinor / quantity),
        line_total_minor: grossAmountMinor,
      });

      if (orderItemErr) {
        await supabase.from('orders').delete().eq('id', createdOrderId);
        console.error('[checkout] Order item creation error:', orderItemErr);
        return NextResponse.json({ error: 'Failed to create order items' }, { status: 500 });
      }
    }

    const intentMetadata = {
      productType: resolvedProductType,
      tierId: tierId || null,
      planId: planId || null,
      campaignId: campaignId || body.referenceId || null,
      businessSlug: body.businessSlug || null,
      isAnnual: Boolean(isAnnual),
      orderId: createdOrderId,
    };

    const { data: dbIntent, error: intentError } = await supabase
      .from('payment_intents')
      .insert({
        id: dbIntentId,
        payer_id: intent.payerId,
        product_type: intent.productType,
        reference_type: productId ? 'order' : (tierId || planId ? 'subscription' : (campaignId || productType === 'business_ad' ? 'ad_campaign' : 'tip')),
        reference_id: createdOrderId || safeReferenceId,
        tier_id: tierId || null,
        metadata: intentMetadata,
        amount_minor: intent.amountMinor,
        currency: intent.currency,
        status: 'requires_payment',
        selected_provider: selectedProvider,
        merchant_id: resolvedSellerId,
        creator_id: resolvedCreatorId,
        idempotency_key: intent.idempotencyKey,
      })
      .select()
      .single();

    if (intentError) {
      if (createdOrderId) {
        await supabase.from('orders').delete().eq('id', createdOrderId);
      }
      console.error('[checkout] Payment intent creation error:', intentError);
      return NextResponse.json({ error: 'Failed to initiate payment intent' }, { status: 500 });
    }

    const persistedIntentId = dbIntent?.id || dbIntentId;

    // 6. Invoke Payment Provider Adapter
    const registry = new ProviderRegistry();
    const adapter = registry.get(selectedProvider);

    const isAd = Boolean(campaignId || productType === 'business_ad');
    const adReturnUrl = `${request.nextUrl.origin}/ads?checkout=success&intentId=${persistedIntentId}&campaignId=${campaignId || body.referenceId}`;
    const adCancelUrl = `${request.nextUrl.origin}/ads?checkout=cancelled&campaignId=${campaignId || body.referenceId}`;
    const defaultReturnUrl = isAd
      ? adReturnUrl
      : `${request.nextUrl.origin}/financial-center/transactions?status=success&intentId=${persistedIntentId}`;
    const defaultCancelUrl = isAd
      ? adCancelUrl
      : `${request.nextUrl.origin}/financial-center?status=cancelled`;

    const safeReturnUrl = sanitizeReturnUrl(returnUrl, defaultReturnUrl, request.nextUrl.origin);
    const resolvedReturnUrl = mergeIntentIdIntoReturnUrl(safeReturnUrl, persistedIntentId);
    const resolvedCancelUrl = sanitizeReturnUrl(cancelUrl, defaultCancelUrl, request.nextUrl.origin);

    const chargeResult = await adapter.charge({
      amountMinor: grossAmountMinor,
      currency: resolvedCurrency,
      idempotencyKey: persistedIntentId,
      customerEmail: user.email || undefined,
      returnUrl: resolvedReturnUrl,
      cancelUrl: resolvedCancelUrl,
      metadata: {
        intentId: persistedIntentId,
        payerId: user.id,
        itemDescription,
      },
    });

    if (!chargeResult.success) {
      await supabase.from('payment_intents').update({ status: 'failed' }).eq('id', persistedIntentId);
      if (createdOrderId) {
        await supabase.from('orders').delete().eq('id', createdOrderId);
      }
      return NextResponse.json({ error: chargeResult.errorMessage || 'Provider transaction initiation failed' }, { status: 400 });
    }

    // Update intent with provider transaction ID
    if (chargeResult.providerTransactionId) {
      await supabase
        .from('payment_intents')
        .update({
          provider_transaction_id: chargeResult.providerTransactionId,
          status: chargeResult.status === 'succeeded' ? 'succeeded' : 'requires_action',
        })
        .eq('id', persistedIntentId);
    }

    // 7. Return provider approval URL / client secret to frontend
    let clientSecret = null;
    if (selectedProvider === 'stripe' && chargeResult.rawResponse) {
      clientSecret = (chargeResult.rawResponse as any).client_secret;
    }

    return NextResponse.json({
      success: true,
      intentId: persistedIntentId,
      provider: selectedProvider,
      transactionId: chargeResult.providerTransactionId,
      status: chargeResult.status,
      redirectUrl: chargeResult.redirectUrl,
      clientSecret,
    });
  } catch (error) {
    console.error('[checkout] Unhandled error:', error);
    return NextResponse.json({ error: 'Checkout request failed' }, { status: 500 });
  }
}
