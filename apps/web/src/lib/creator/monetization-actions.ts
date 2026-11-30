'use server';

import { revalidatePath } from 'next/cache';

function safeRevalidatePath(path: string) {
  try {
    revalidatePath(path);
  } catch {
    // No-op outside Next.js request/static generation store (e.g. Vitest unit runs)
  }
}
import {
  createServiceSupabaseClient,
  createSupabaseServerClient,
  getCurrentUser,
} from '../supabase/server';
import {
  CommissionEngine,
  PayPalAdapter,
  TransactionLedgerService,
  sumLedgerMinorUnits,
} from '@caribbean/payments';
import {
  activateCreatorFanSubscription,
  resolveCreatorTierCode,
} from '../payments/subscription-sync';

export interface CreatorActionResponse {
  success: boolean;
  error?: string | null;
  planId?: string;
  payoutId?: string;
  transactionId?: string;
  subscriptionId?: string;
}

export interface TipCreatorInput {
  creatorId?: string;
  creatorHandle?: string;
  amountMinor: number;
  currency?: string;
  message?: string;
  isAnonymous?: boolean;
  idempotencyKey?: string;
  paymentIntentId?: string;
}

export interface SubscribeToPlanInput {
  planId: string;
  idempotencyKey?: string;
  paymentIntentId?: string;
}

export async function tipCreatorAction(input: TipCreatorInput): Promise<CreatorActionResponse> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Sign in to tip creators.' };

  const { amountMinor, currency = 'USD', message = '', isAnonymous = false } = input;

  if (!Number.isInteger(amountMinor) || amountMinor < 100) {
    return { success: false, error: 'Minimum tip amount is $1.00 (100 cents).' };
  }

  if (amountMinor > 100_000_000) {
    return { success: false, error: 'Tip amount exceeds allowable limit.' };
  }

  if (!input.paymentIntentId) {
    return {
      success: false,
      error: 'Payment verification required. Please complete PayPal checkout first.',
    };
  }

  const supabase = await createServiceSupabaseClient();
  if (!supabase) return { success: false, error: 'Database service unavailable.' };

  // 1. Resolve Creator Profile ID
  let targetCreatorId = input.creatorId;
  if (!targetCreatorId && input.creatorHandle) {
    const cleanHandle = input.creatorHandle.replace(/^@/, '').trim();
    const { data: profile } = await supabase
      .from('profiles')
      .select('id')
      .ilike('username', cleanHandle)
      .maybeSingle();

    if (profile) {
      targetCreatorId = profile.id;
    }
  }

  if (!targetCreatorId) {
    return { success: false, error: 'Creator not found.' };
  }

  if (targetCreatorId === user.id) {
    return { success: false, error: 'You cannot tip yourself.' };
  }

  // 2. Authoritative payment verification against payment_intents (zero synthetic credits)
  const { data: intent } = await supabase
    .from('payment_intents')
    .select('id, payer_id, creator_id, product_type, amount_minor, currency, status, selected_provider, provider_transaction_id')
    .eq('id', input.paymentIntentId)
    .maybeSingle();

  if (!intent || intent.payer_id !== user.id || intent.status !== 'succeeded') {
    return {
      success: false,
      error: 'Payment verification required: payment intent is missing or not completed.',
    };
  }

  if (intent.product_type !== 'creator_tip') {
    return {
      success: false,
      error: 'Payment verification failed: payment intent product type is not creator_tip.',
    };
  }

  if (!intent.creator_id || intent.creator_id !== targetCreatorId) {
    return {
      success: false,
      error: 'Payment verification failed: creator does not match completed payment.',
    };
  }

  if (String(intent.currency || '').toUpperCase() !== currency.toUpperCase()) {
    return {
      success: false,
      error: 'Payment verification failed: tip currency does not match completed payment.',
    };
  }

  if (Number(intent.amount_minor) !== amountMinor) {
    return {
      success: false,
      error: 'Payment verification failed: tip amount does not match completed payment.',
    };
  }

  // Idempotency: if capture already settled this intent, return existing transaction
  const { data: existingTx } = await supabase
    .from('payment_transactions')
    .select('id')
    .eq('payment_intent_id', intent.id)
    .maybeSingle();

  if (existingTx) {
    safeRevalidatePath('/creator-studio/monetization');
    safeRevalidatePath('/financial-center');
    return {
      success: true,
      transactionId: existingTx.id,
    };
  }

  // 3. Tier-driven commission calculation via CommissionEngine
  const creatorTierCode = await resolveCreatorTierCode(supabase, targetCreatorId);
  const commissionEngine = new CommissionEngine();
  const calc = commissionEngine.calculate({
    grossMinor: amountMinor,
    currency: currency.toUpperCase(),
    sellerCategory: 'creator',
    sellerTierCode: creatorTierCode,
    productType: 'creator_tip',
    processingCostBps: 0,
    processingCostFixedMinor: 0,
  });

  const platformFeeMinor = calc.commissionMinor;
  const netAmountMinor = amountMinor - platformFeeMinor;
  const idempotencyKey = input.idempotencyKey || `settle_intent_${intent.id}`;

  const ledgerService = new TransactionLedgerService();
  const transaction = await ledgerService.recordTransaction(supabase, {
    idempotencyKey,
    transactionType: 'CREATOR_TIP',
    payerId: user.id,
    recipientId: targetCreatorId,
    creatorId: targetCreatorId,
    paymentIntentId: intent.id,
    provider: intent.selected_provider || 'paypal',
    providerTransactionId: intent.provider_transaction_id || intent.id,
    grossAmountMinor: amountMinor,
    platformFeeMinor,
    processingFeeMinor: 0,
    netAmountMinor,
    currency: currency.toUpperCase(),
    metadata: {
      message: message.trim() || null,
      is_anonymous: Boolean(isAnonymous),
      creatorTierCode,
    },
    initialStatus: 'PENDING',
  });

  await ledgerService.settleTransaction(supabase, transaction.id, {
    providerTransactionId: intent.provider_transaction_id || intent.id,
    sellerCategory: 'creator',
    sellerTierCode: creatorTierCode,
    productType: 'creator_tip',
  });

  safeRevalidatePath('/creator-studio/monetization');
  safeRevalidatePath('/financial-center');

  return {
    success: true,
    transactionId: transaction.id,
  };
}

export async function subscribeToCreatorPlanAction(input: SubscribeToPlanInput): Promise<CreatorActionResponse> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Sign in to subscribe to creator memberships.' };

  const { planId } = input;
  if (!planId) return { success: false, error: 'Subscription plan ID is required.' };

  if (!input.paymentIntentId) {
    return {
      success: false,
      error: 'Payment verification required. Please complete PayPal checkout first.',
    };
  }

  const supabase = await createServiceSupabaseClient();
  if (!supabase) return { success: false, error: 'Database service unavailable.' };

  // 1. Fetch active subscription plan
  const { data: plan, error: planErr } = await supabase
    .from('creator_subscription_plans')
    .select('id, creator_id, name, price_minor, currency, billing_interval, is_active')
    .eq('id', planId)
    .maybeSingle();

  if (planErr || !plan) {
    return { success: false, error: 'Subscription plan not found.' };
  }

  if (!plan.is_active) {
    return { success: false, error: 'This subscription tier is currently paused or inactive.' };
  }

  if (plan.creator_id === user.id) {
    return { success: false, error: 'You cannot subscribe to your own creator plan.' };
  }

  // 2. Verify completed payment_intent
  const { data: intent } = await supabase
    .from('payment_intents')
    .select('id, payer_id, creator_id, product_type, reference_id, metadata, amount_minor, currency, status, selected_provider, provider_transaction_id')
    .eq('id', input.paymentIntentId)
    .maybeSingle();

  if (!intent || intent.payer_id !== user.id || intent.status !== 'succeeded') {
    return {
      success: false,
      error: 'Payment verification required: payment intent is missing or not completed.',
    };
  }

  if (intent.product_type !== 'digital_subscription') {
    return {
      success: false,
      error: 'Payment verification failed: payment intent product type is not digital_subscription.',
    };
  }

  if (!intent.creator_id || intent.creator_id !== plan.creator_id) {
    return {
      success: false,
      error: 'Payment verification failed: creator does not match completed payment.',
    };
  }

  const intentPlanId = intent.reference_id || intent.metadata?.planId;
  if (intentPlanId !== plan.id) {
    return {
      success: false,
      error: 'Payment verification failed: subscription plan does not match completed payment.',
    };
  }

  if (Number(intent.amount_minor) < Number(plan.price_minor)) {
    return {
      success: false,
      error: 'Payment verification failed: payment amount is below plan price.',
    };
  }

  if (
    String(intent.currency || '').toUpperCase() !==
    String(plan.currency || 'USD').toUpperCase()
  ) {
    return {
      success: false,
      error: 'Payment verification failed: currency does not match plan currency.',
    };
  }

  const providerSubRef = intent.provider_transaction_id || intent.id;
  const { data: existingSubForIntent } = await supabase
    .from('subscriptions')
    .select('id, subscriber_id, creator_subscription_plan_id')
    .eq('paypal_subscription_id', providerSubRef)
    .maybeSingle();

  if (
    existingSubForIntent &&
    (existingSubForIntent.subscriber_id !== user.id ||
      existingSubForIntent.creator_subscription_plan_id !== plan.id)
  ) {
    return {
      success: false,
      error: 'Payment verification failed: payment intent has already been redeemed for another subscription.',
    };
  }

  const { data: existingTx } = await supabase
    .from('payment_transactions')
    .select('id, payer_id, recipient_id, metadata')
    .eq('payment_intent_id', intent.id)
    .maybeSingle();

  if (
    existingTx &&
    (existingTx.payer_id !== user.id ||
      existingTx.recipient_id !== plan.creator_id ||
      (existingTx.metadata?.planId && existingTx.metadata.planId !== plan.id))
  ) {
    return {
      success: false,
      error: 'Payment verification failed: payment intent has already been settled for another target.',
    };
  }

  const actRes = await activateCreatorFanSubscription(supabase, {
    planId: plan.id,
    userId: user.id,
    providerSubscriptionId: intent.provider_transaction_id || intent.id,
    provider: intent.selected_provider || 'paypal',
    idempotencyKey: input.idempotencyKey || `settle_intent_${intent.id}`,
    paymentIntentId: intent.id,
    skipLedger: Boolean(existingTx),
  });

  if (!actRes.activated) {
    return { success: false, error: actRes.error || 'Failed to activate fan subscription.' };
  }

  const { data: subscriptionRow } = await supabase
    .from('subscriptions')
    .select('id')
    .eq('subscriber_id', user.id)
    .eq('creator_subscription_plan_id', plan.id)
    .maybeSingle();

  safeRevalidatePath('/creator-studio/monetization');
  safeRevalidatePath('/financial-center/subscriptions');

  return {
    success: true,
    subscriptionId: subscriptionRow?.id,
    transactionId: existingTx?.id || actRes.transactionId || undefined,
  };
}

export async function cancelCreatorSubscriptionAction(subscriptionId: string): Promise<CreatorActionResponse> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Sign in to cancel subscriptions.' };

  const supabase = await createServiceSupabaseClient();
  if (!supabase) return { success: false, error: 'Database service unavailable.' };

  const { data: sub, error: fetchErr } = await supabase
    .from('subscriptions')
    .select('id, subscriber_id, paypal_subscription_id, status')
    .eq('id', subscriptionId)
    .eq('subscriber_id', user.id)
    .maybeSingle();

  if (fetchErr || !sub) {
    return { success: false, error: fetchErr?.message || 'Subscription not found or unauthorized.' };
  }

  if (sub.paypal_subscription_id) {
    const adapter = new PayPalAdapter();
    if (adapter.isConfigured) {
      await adapter
        .cancelSubscription(sub.paypal_subscription_id, 'Subscriber requested cancellation on TUKUBI')
        .catch(() => ({}));
    }
  }

  const { error } = await supabase
    .from('subscriptions')
    .update({ status: 'cancelled' })
    .eq('id', subscriptionId)
    .eq('subscriber_id', user.id);

  if (error) {
    return { success: false, error: error.message };
  }

  safeRevalidatePath('/financial-center/subscriptions');
  return { success: true };
}

export async function createCreatorPlanAction(formData: FormData): Promise<CreatorActionResponse> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Sign in to create subscription plans.' };

  const name = String(formData.get('name') ?? '').trim();
  const description = String(formData.get('description') ?? '').trim();
  const priceRaw = String(formData.get('price') ?? '0').trim();
  const billingInterval = String(formData.get('billingInterval') ?? 'monthly').trim();
  const benefitsRaw = String(formData.get('benefits') ?? '').trim();

  if (!name) return { success: false, error: 'Plan name is required.' };

  const priceFloat = parseFloat(priceRaw);
  if (isNaN(priceFloat) || priceFloat <= 0) {
    return { success: false, error: 'Price must be greater than $0.00' };
  }
  const priceMinor = Math.round(priceFloat * 100);

  if (!['monthly', 'annual'].includes(billingInterval)) {
    return { success: false, error: 'Billing interval must be monthly or annual.' };
  }

  const benefits = benefitsRaw
    ? benefitsRaw.split('\n').map((b) => b.trim()).filter(Boolean)
    : [];

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, error: 'Service unavailable.' };

  // 1. Verify or auto-enable creator monetization
  const { data: creatorAcc } = await supabase
    .from('creator_accounts')
    .select('id, is_verified, monetization_enabled')
    .eq('profile_id', user.id)
    .maybeSingle();

  if (!creatorAcc) {
    return { success: false, error: 'Creator account not found. Please activate Creator Hub first.' };
  }

  if (!creatorAcc.monetization_enabled) {
    await supabase
      .from('creator_accounts')
      .update({ monetization_enabled: true })
      .eq('id', creatorAcc.id);
  }

  // 2. Insert creator plan
  const { data: newPlan, error: insertErr } = await supabase
    .from('creator_subscription_plans')
    .insert({
      creator_id: user.id,
      name,
      description: description || null,
      price_minor: priceMinor,
      currency: 'USD',
      billing_interval: billingInterval,
      benefits,
      is_active: true,
    })
    .select('id')
    .single();

  if (insertErr || !newPlan) {
    return { success: false, error: insertErr?.message || 'Failed to create plan.' };
  }

  revalidatePath('/creator-studio/monetization');
  revalidatePath('/creator-studio');
  revalidatePath('/creator-hub');

  return { success: true, planId: newPlan.id };
}

export async function toggleCreatorPlanStatusAction(planId: string, isActive: boolean): Promise<CreatorActionResponse> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Unauthorized.' };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, error: 'Service unavailable.' };

  const { error } = await supabase
    .from('creator_subscription_plans')
    .update({ is_active: isActive, updated_at: new Date().toISOString() })
    .eq('id', planId)
    .eq('creator_id', user.id);

  if (error) return { success: false, error: error.message };

  revalidatePath('/creator-studio/monetization');
  return { success: true };
}

export async function requestCreatorPayoutAction(formData: FormData): Promise<CreatorActionResponse> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Sign in to request a payout.' };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, error: 'Service unavailable.' };

  // 1. Fetch creator account & KYC verification status
  const { data: creatorAcc } = await supabase
    .from('creator_accounts')
    .select('id, kyc_status, is_verified, payout_threshold_minor')
    .eq('profile_id', user.id)
    .maybeSingle();

  if (!creatorAcc) {
    return { success: false, error: 'Creator account not found.' };
  }

  if (creatorAcc.kyc_status !== 'verified') {
    return {
      success: false,
      error: 'Identity verification (KYC) required before requesting payouts. Please complete verification in Settings.',
    };
  }

  // 2. Fetch verified pending ledger balance
  const { data: ledgerAcc } = await supabase
    .from('ledger_accounts')
    .select('id, currency')
    .eq('owner_id', user.id)
    .eq('account_type', 'creator_pending')
    .maybeSingle();

  if (!ledgerAcc) {
    return { success: false, error: 'No creator earnings ledger found.' };
  }

  const { data: entries } = await supabase
    .from('ledger_entries')
    .select('amount, entry_type')
    .eq('account_id', ledgerAcc.id);

  const availableMinor = sumLedgerMinorUnits(entries ?? []);
  const thresholdMinor = creatorAcc.payout_threshold_minor || 5000;

  // 3. Subtract any already queued/processing payouts before validating threshold & reserving
  const serviceSupabase = (await createServiceSupabaseClient()) || supabase;
  const { data: pendingPayouts } = await serviceSupabase
    .from('payouts')
    .select('amount_minor')
    .eq('creator_account_id', creatorAcc.id)
    .in('state', ['queued', 'processing']);

  const pendingPayoutsMinor = (pendingPayouts ?? []).reduce(
    (sum: number, row: any) => sum + Number(row.amount_minor || 0),
    0
  );
  const withdrawableMinor = Math.max(0, availableMinor - pendingPayoutsMinor);

  if (withdrawableMinor < thresholdMinor) {
    return {
      success: false,
      error: `Available balance ($${(withdrawableMinor / 100).toFixed(2)}) is below the minimum threshold ($${(thresholdMinor / 100).toFixed(2)}).`,
    };
  }

  // 4. Queue payout via service client (public.payouts is service-role-only under RLS)
  const idempotencyKey = `payout_${user.id}_${Date.now()}`;
  const { data: payout, error: payoutErr } = await serviceSupabase
    .from('payouts')
    .insert({
      creator_account_id: creatorAcc.id,
      amount_minor: withdrawableMinor,
      currency: ledgerAcc.currency || 'USD',
      provider: 'paypal',
      state: 'queued',
      idempotency_key: idempotencyKey,
    })
    .select('id')
    .single();

  if (payoutErr) {
    return { success: false, error: payoutErr.message };
  }

  revalidatePath('/creator-studio/monetization');
  revalidatePath('/financial-center/creator');

  return { success: true, payoutId: payout.id };
}
