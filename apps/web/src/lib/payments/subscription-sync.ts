import {
  CommissionEngine,
  PAYPAL_PLAN_ENV_MAP,
  TransactionLedgerService,
  resolvePayPalPlanId,
  type AccountCategory,
} from '@caribbean/payments';
import { syncSubscriberBlueStar } from '../verification/blue-star-service';

export type ParsedSubscriptionCustomId =
  | {
      kind: 'platform';
      tierId: string;
      userId: string;
      businessId: string | null;
    }
  | {
      kind: 'creator';
      planId: string;
      userId: string;
    };

export const BUSINESS_SYNCED_TIERS = new Set([
  'seller_pro',
  'business_plus',
  'enterprise',
]);

/**
 * Parses PayPal subscription custom_id strings across both canonical pipe-delimited
 * (`tukubi|<tierId>|<userId>|<businessId|none>`, `creator|<planId>|<userId>`) and
 * legacy underscore-delimited (`tukubi_<tierId>_<userId>`, `creator_<planId>_<userId>`) formats.
 */
export function parseSubscriptionCustomId(
  customId?: string | null
): ParsedSubscriptionCustomId | null {
  if (!customId || typeof customId !== 'string') return null;
  const trimmed = customId.trim();
  if (!trimmed) return null;

  if (trimmed.includes('|')) {
    const parts = trimmed.split('|');
    if (parts[0] === 'tukubi' && parts.length >= 3) {
      const tierId = parts[1]?.trim();
      const userId = parts[2]?.trim();
      const rawBiz = parts[3]?.trim();
      if (!tierId || !userId) return null;
      return {
        kind: 'platform',
        tierId,
        userId,
        businessId: rawBiz && rawBiz !== 'none' ? rawBiz : null,
      };
    }
    if (parts[0] === 'creator' && parts.length >= 3) {
      const planId = parts[1]?.trim();
      const userId = parts[2]?.trim();
      if (!planId || !userId) return null;
      return {
        kind: 'creator',
        planId,
        userId,
      };
    }
    return null;
  }

  if (trimmed.startsWith('tukubi_')) {
    const parts = trimmed.split('_');
    if (parts.length < 3) return null;
    const userId = parts[parts.length - 1]?.trim();
    const tierId = parts.slice(1, -1).join('_').trim();
    if (!tierId || !userId) return null;
    return {
      kind: 'platform',
      tierId,
      userId,
      businessId: null,
    };
  }

  if (trimmed.startsWith('creator_')) {
    const parts = trimmed.split('_');
    if (parts.length < 3) return null;
    const userId = parts[parts.length - 1]?.trim();
    const planId = parts.slice(1, -1).join('_').trim();
    if (!planId || !userId) return null;
    return {
      kind: 'creator',
      planId,
      userId,
    };
  }

  return null;
}

/**
 * Resolves a creator's active platform tier code ('free' | 'plus' | 'pro')
 * from commercial_subscriptions so CommissionEngine applies real tier rates.
 */
export async function resolveCreatorTierCode(
  supabase: any,
  creatorProfileId: string
): Promise<'free' | 'plus' | 'pro'> {
  if (!supabase || !creatorProfileId) return 'free';

  try {
    const { data: sub } = await supabase
      .from('commercial_subscriptions')
      .select('tier_id')
      .eq('target_type', 'creator')
      .eq('subscriber_id', creatorProfileId)
      .eq('status', 'active')
      .maybeSingle();

    if (sub?.tier_id === 'creator_pro') return 'pro';
    if (sub?.tier_id === 'creator_plus') return 'plus';
  } catch {
    // Default safely to 'free' tier commission rate (10%) on query error
  }

  return 'free';
}

export async function resolveOwnedBusinessId(
  supabase: any,
  userId: string,
  preferredBusinessId?: string | null
): Promise<string | null> {
  if (!supabase || !userId) return null;

  if (preferredBusinessId) {
    const ownedBase = supabase
      .from('businesses')
      .select('id, deleted_at')
      .eq('id', preferredBusinessId)
      .eq('owner_id', userId);
    const ownedQuery = typeof ownedBase.is === 'function' ? ownedBase.is('deleted_at', null) : ownedBase;
    const { data: ownedBiz } = await ownedQuery.maybeSingle();

    if (!ownedBiz?.id || ownedBiz.deleted_at) return null;
    return ownedBiz.id;
  }

  const bizBase = supabase
    .from('businesses')
    .select('id, deleted_at')
    .eq('owner_id', userId);
  const bizQuery = typeof bizBase.is === 'function' ? bizBase.is('deleted_at', null) : bizBase;
  const { data: biz } = await bizQuery
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (!biz?.id || biz.deleted_at) return null;
  return biz.id;
}

export function isBusinessTierCategory(
  configuredCategory?: string | null,
  tierId?: string
): boolean {
  return (
    configuredCategory === 'merchant' ||
    configuredCategory === 'business' ||
    (tierId ? BUSINESS_SYNCED_TIERS.has(tierId) : false)
  );
}

function inferTargetCategory(tierId: string, configuredCategory?: string | null): AccountCategory {
  if (
    configuredCategory === 'user' ||
    configuredCategory === 'creator' ||
    configuredCategory === 'merchant' ||
    configuredCategory === 'business'
  ) {
    return configuredCategory;
  }
  if (tierId.startsWith('seller_')) return 'merchant';
  if (tierId.startsWith('business_') || tierId === 'enterprise') return 'business';
  if (tierId.startsWith('creator_')) return 'creator';
  return 'user';
}

async function findExistingTransaction(supabase: any, idempotencyKey: string): Promise<string | null> {
  try {
    const { data } = await supabase
      .from('payment_transactions')
      .select('id')
      .eq('idempotency_key', idempotencyKey)
      .maybeSingle();
    return data?.id || null;
  } catch {
    return null;
  }
}

export interface ActivatePlatformSubscriptionParams {
  tierId: string;
  userId: string;
  providerSubscriptionId: string;
  providerPlanId?: string | null;
  provider?: string;
  businessId?: string | null;
  billingInterval?: 'monthly' | 'annual';
  periodStart?: string;
  periodEnd?: string;
  idempotencyKey?: string;
  paymentIntentId?: string | null;
  skipLedger?: boolean;
}

export async function activatePlatformSubscription(
  supabase: any,
  params: ActivatePlatformSubscriptionParams
): Promise<{
  activated: boolean;
  tierId: string;
  businessId: string | null;
  transactionId?: string | null;
  error?: string;
}> {
  const { data: tier } = await supabase
    .from('monetization_tier_configs')
    .select('*')
    .eq('id', params.tierId)
    .maybeSingle();

  let inferredBillingInterval: 'monthly' | 'annual' | undefined = params.billingInterval;

  if (params.providerPlanId) {
    const envVar = PAYPAL_PLAN_ENV_MAP[params.tierId];
    const hasEnvOverride = Boolean(
      envVar && typeof process !== 'undefined' && process.env?.[envVar]?.trim()
    );
    const expectedMonthlyPlanId = hasEnvOverride
      ? resolvePayPalPlanId(params.tierId)
      : resolvePayPalPlanId(tier?.paypal_plan_id || params.tierId);

    const annualEnvVar = `PAYPAL_PLAN_${params.tierId.toUpperCase()}_ANNUAL`;
    const annualEnvValue =
      typeof process !== 'undefined' ? process.env?.[annualEnvVar]?.trim() : undefined;
    const expectedAnnualPlanId =
      annualEnvValue ||
      (tier?.paypal_plan_id_annual ? resolvePayPalPlanId(tier.paypal_plan_id_annual) : null);

    const matchesMonthly = params.providerPlanId === expectedMonthlyPlanId;
    const matchesAnnual = Boolean(expectedAnnualPlanId && params.providerPlanId === expectedAnnualPlanId);

    if (!matchesMonthly && !matchesAnnual) {
      return {
        activated: false,
        tierId: params.tierId,
        businessId: null,
        error: `PayPal plan_id mismatch: expected ${expectedMonthlyPlanId}${expectedAnnualPlanId ? ` or ${expectedAnnualPlanId}` : ''}, got ${params.providerPlanId}`,
      };
    }

    if (matchesAnnual && !matchesMonthly) {
      inferredBillingInterval = 'annual';
    }
  }

  const isBizTier = isBusinessTierCategory(tier?.account_category, params.tierId);
  let resolvedBusinessId: string | null = null;
  if (isBizTier) {
    resolvedBusinessId = await resolveOwnedBusinessId(supabase, params.userId, params.businessId);
    if (params.businessId && !resolvedBusinessId) {
      return {
        activated: false,
        tierId: params.tierId,
        businessId: null,
        error: 'Business ownership verification failed for subscription activation',
      };
    }
  }

  const billingInterval: 'monthly' | 'annual' =
    inferredBillingInterval === 'annual' ? 'annual' : 'monthly';
  const durationDays = billingInterval === 'annual' ? 365 : 30;
  const nowIso = new Date().toISOString();
  const periodStart = params.periodStart || nowIso;
  const periodEnd =
    params.periodEnd || new Date(Date.now() + durationDays * 86400000).toISOString();
  const useBusinessTarget = isBizTier && Boolean(resolvedBusinessId);
  const targetType = useBusinessTarget
    ? 'business'
    : inferTargetCategory(params.tierId, tier?.account_category);
  const targetId = useBusinessTarget && resolvedBusinessId ? resolvedBusinessId : params.userId;
  const priceMinor = Number(
    billingInterval === 'annual'
      ? tier?.price_minor_annual ?? tier?.price_minor_monthly ?? 0
      : tier?.price_minor_monthly ?? 0
  );
  const currency = String(tier?.currency || 'USD').toUpperCase();
  const provider = params.provider || 'paypal';

  const { error: commErr } = await supabase
    .from('commercial_subscriptions')
    .upsert(
      {
        subscriber_id: params.userId,
        target_type: targetType,
        target_id: targetId,
        tier_id: params.tierId,
        billing_interval: billingInterval,
        price_minor: priceMinor,
        currency,
        status: 'active',
        payment_provider: provider,
        provider_subscription_id: params.providerSubscriptionId,
        last_payment_intent_id: params.paymentIntentId || null,
        current_period_start: periodStart,
        current_period_end: periodEnd,
        cancel_at_period_end: false,
        updated_at: nowIso,
      },
      { onConflict: 'target_type,target_id' }
    );

  if (commErr) {
    return {
      activated: false,
      tierId: params.tierId,
      businessId: null,
      error: commErr.message || 'Failed to activate commercial subscription',
    };
  }

  if (BUSINESS_SYNCED_TIERS.has(params.tierId) && resolvedBusinessId) {
    await supabase
      .from('business_subscriptions')
      .upsert(
        {
          business_id: resolvedBusinessId,
          plan_id: params.tierId,
          status: 'active',
          current_period_start: periodStart,
          current_period_end: periodEnd,
          cancel_at_period_end: false,
          payment_intent_id: params.paymentIntentId || null,
          updated_at: nowIso,
        },
        { onConflict: 'business_id' }
      );
  }

  let transactionId: string | null = null;
  if (!params.skipLedger && priceMinor > 0) {
    const idempotencyKey = params.idempotencyKey || `sub_act_${params.providerSubscriptionId}`;
    const existingId = await findExistingTransaction(supabase, idempotencyKey);
    if (existingId) {
      transactionId = existingId;
    } else {
      const ledgerService = new TransactionLedgerService();
      const tx = await ledgerService.recordTransaction(supabase, {
        idempotencyKey,
        transactionType: 'TUKUBI_SUBSCRIPTION',
        payerId: params.userId,
        paymentIntentId: params.paymentIntentId || null,
        provider,
        providerTransactionId: params.providerSubscriptionId,
        grossAmountMinor: priceMinor,
        currency,
        metadata: {
          tierId: params.tierId,
          billingInterval,
          businessId: resolvedBusinessId,
        },
        initialStatus: 'PENDING',
      });
      await ledgerService.settleTransaction(supabase, tx.id, {
        providerTransactionId: params.providerSubscriptionId,
        sellerCategory: 'business',
      });
      transactionId = tx.id;
    }
  }

  await syncSubscriberBlueStar(supabase, {
    userId: params.userId,
    businessId: resolvedBusinessId,
    tierId: params.tierId,
    status: 'active',
  });

  return {
    activated: true,
    tierId: params.tierId,
    businessId: resolvedBusinessId,
    transactionId,
  };
}

export interface ActivateCreatorFanSubscriptionParams {
  planId: string;
  userId: string;
  providerSubscriptionId: string;
  providerPlanId?: string | null;
  provider?: string;
  billingSource?: 'paypal' | 'stripe' | 'user_wallet' | 'apple_iap' | 'google_play' | 'card';
  periodEnd?: string;
  idempotencyKey?: string;
  paymentIntentId?: string | null;
  skipLedger?: boolean;
}

export async function activateCreatorFanSubscription(
  supabase: any,
  params: ActivateCreatorFanSubscriptionParams
): Promise<{
  activated: boolean;
  planId: string;
  creatorAccountId?: string;
  transactionId?: string | null;
  error?: string;
}> {
  const { data: plan, error: planErr } = await supabase
    .from('creator_subscription_plans')
    .select('*')
    .eq('id', params.planId)
    .maybeSingle();

  if (planErr || !plan) {
    return {
      activated: false,
      planId: params.planId,
      error: 'Creator subscription plan not found',
    };
  }

  if (
    params.providerPlanId &&
    plan.paypal_plan_id &&
    params.providerPlanId !== plan.paypal_plan_id
  ) {
    return {
      activated: false,
      planId: params.planId,
      error: `PayPal plan_id mismatch for creator plan ${plan.id}`,
    };
  }

  const { data: creatorAcc, error: creatorErr } = await supabase
    .from('creator_accounts')
    .select('id, profile_id')
    .eq('profile_id', plan.creator_id)
    .maybeSingle();

  if (creatorErr || !creatorAcc) {
    return {
      activated: false,
      planId: params.planId,
      error: 'Creator account not found',
    };
  }

  const durationDays = plan.billing_interval === 'annual' ? 365 : 30;
  const periodEnd =
    params.periodEnd || new Date(Date.now() + durationDays * 86400000).toISOString();
  const currency = String(plan.currency || 'USD').toUpperCase();
  const grossMinor = Number(plan.price_minor || 0);
  const provider = params.provider || 'paypal';
  const billingSource = params.billingSource || 'paypal';
  const boundedTier = String(plan.name || 'plus').trim().slice(0, 80) || 'plus';

  const { error: subErr } = await supabase
    .from('subscriptions')
    .upsert(
      {
        creator_account_id: creatorAcc.id,
        subscriber_id: params.userId,
        tier: boundedTier,
        price_minor: grossMinor,
        currency,
        billing_source: billingSource,
        status: 'active',
        creator_subscription_plan_id: plan.id,
        paypal_subscription_id: params.providerSubscriptionId,
        current_period_end: periodEnd,
      },
      { onConflict: 'creator_account_id,subscriber_id' }
    );

  if (subErr) {
    return {
      activated: false,
      planId: params.planId,
      error: subErr.message || 'Failed to activate creator fan subscription',
    };
  }

  let transactionId: string | null = null;
  if (!params.skipLedger && grossMinor > 0) {
    const idempotencyKey = params.idempotencyKey || `sub_act_${params.providerSubscriptionId}`;
    const existingId = await findExistingTransaction(supabase, idempotencyKey);
    if (existingId) {
      transactionId = existingId;
    } else {
      const creatorTierCode = await resolveCreatorTierCode(supabase, plan.creator_id);
      const commissionEngine = new CommissionEngine();
      const calc = commissionEngine.calculate({
        grossMinor,
        currency,
        sellerCategory: 'creator',
        sellerTierCode: creatorTierCode,
        productType: 'creator_tip',
        processingCostBps: 0,
        processingCostFixedMinor: 0,
      });

      const ledgerService = new TransactionLedgerService();
      const tx = await ledgerService.recordTransaction(supabase, {
        idempotencyKey,
        transactionType: 'CREATOR_SUBSCRIPTION',
        payerId: params.userId,
        recipientId: plan.creator_id,
        creatorId: plan.creator_id,
        paymentIntentId: params.paymentIntentId || null,
        provider,
        providerTransactionId: params.providerSubscriptionId,
        grossAmountMinor: grossMinor,
        platformFeeMinor: calc.commissionMinor,
        processingFeeMinor: 0,
        netAmountMinor: grossMinor - calc.commissionMinor,
        currency,
        metadata: {
          planId: plan.id,
          planName: plan.name,
          creatorTierCode,
        },
        initialStatus: 'PENDING',
      });

      await ledgerService.settleTransaction(supabase, tx.id, {
        providerTransactionId: params.providerSubscriptionId,
        sellerCategory: 'creator',
        sellerTierCode: creatorTierCode,
        productType: 'creator_tip',
      });
      transactionId = tx.id;
    }
  }

  return {
    activated: true,
    planId: params.planId,
    creatorAccountId: creatorAcc.id,
    transactionId,
  };
}

/**
 * Shared subscription fulfillment helper invoked by both /api/payments/paypal/capture
 * and PAYMENT.CAPTURE.COMPLETED webhooks when a captured payment_intent represents a subscription.
 */
export async function fulfillCapturedSubscriptionIntent(
  supabase: any,
  intent: Record<string, any>,
  options: { captureId: string }
): Promise<{ fulfilled: boolean }> {
  const referenceType =
    intent.reference_type ||
    (intent.product_type === 'digital_subscription' ? 'subscription' : null);

  if (referenceType !== 'subscription') {
    return { fulfilled: false };
  }

  const intentPayerId = intent.payer_id || intent.user_id;
  if (!intentPayerId) {
    return { fulfilled: false };
  }

  const resolvedTierId =
    intent.tier_id ||
    intent.metadata?.tierId ||
    (!intent.creator_id ? intent.reference_id : null);
  const resolvedPlanId =
    intent.metadata?.planId ||
    (intent.creator_id ? intent.reference_id : null);

  if (intent.creator_id && resolvedPlanId) {
    const res = await activateCreatorFanSubscription(supabase, {
      planId: resolvedPlanId,
      userId: intentPayerId,
      providerSubscriptionId: options.captureId,
      provider: 'paypal',
      paymentIntentId: intent.id,
      skipLedger: true,
    });
    return { fulfilled: res.activated };
  }

  if (resolvedTierId) {
    let resolvedBusinessId: string | null =
      typeof intent.metadata?.businessId === 'string' && intent.metadata.businessId.trim()
        ? intent.metadata.businessId.trim()
        : null;
    if (!resolvedBusinessId && intent.metadata?.businessSlug) {
      const { data: biz } = await supabase
        .from('businesses')
        .select('id, owner_id')
        .eq('slug', intent.metadata.businessSlug)
        .maybeSingle();
      if (biz && biz.owner_id === intentPayerId) {
        resolvedBusinessId = biz.id;
      }
    }

    const res = await activatePlatformSubscription(supabase, {
      tierId: resolvedTierId,
      userId: intentPayerId,
      providerSubscriptionId: options.captureId,
      provider: 'paypal',
      businessId: resolvedBusinessId,
      billingInterval: intent.metadata?.isAnnual ? 'annual' : 'monthly',
      paymentIntentId: intent.id,
      skipLedger: true,
    });
    return { fulfilled: res.activated };
  }

  return { fulfilled: false };
}
