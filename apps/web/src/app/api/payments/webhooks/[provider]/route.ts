import { NextRequest, NextResponse } from 'next/server';
import {
  CommissionEngine,
  ProviderRegistry,
  WebhookProcessor,
  TransactionLedgerService,
  type WebhookEvent,
} from '@caribbean/payments';
import { createServiceSupabaseClient } from '@/lib/supabase/server';
import {
  BUSINESS_SYNCED_TIERS,
  activateCreatorFanSubscription,
  activatePlatformSubscription,
  fulfillCapturedSubscriptionIntent,
  parseSubscriptionCustomId,
  resolveCreatorTierCode,
  resolveOwnedBusinessId,
} from '@/lib/payments/subscription-sync';
import { syncSubscriberBlueStar } from '@/lib/verification/blue-star-service';

export const dynamic = 'force-dynamic';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ provider: string }> }
) {
  const { provider: providerId } = await context.params;
  const registry = new ProviderRegistry();

  if (!registry.has(providerId)) {
    return NextResponse.json({ error: `Unknown provider: ${providerId}` }, { status: 400 });
  }

  const adapter = registry.get(providerId);
  const rawBody = await request.text();

  let parsedPayload: Record<string, any>;
  try {
    parsedPayload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  // Convert headers
  const headerObj: Record<string, string> = {};
  request.headers.forEach((val, key) => {
    headerObj[key.toLowerCase()] = val;
  });

  // Extract and validate event metadata
  const rawEventId = parsedPayload?.id || parsedPayload?.event_id;
  if (!rawEventId) {
    return NextResponse.json({ error: 'Missing provider event ID' }, { status: 400 });
  }
  const eventId = String(rawEventId);
  const eventType = String(parsedPayload.event_type || parsedPayload.type || 'payment.webhook');

  // Validate webhook signature presence
  const signature =
    headerObj['paypal-transmission-sig'] ||
    headerObj['stripe-signature'] ||
    headerObj['x-webhook-signature'] ||
    headerObj['signature'] ||
    '';

  if (!signature) {
    return NextResponse.json({ error: 'Missing webhook signature' }, { status: 400 });
  }

  const webhookEvent: WebhookEvent = {
    id: eventId,
    providerId,
    type: eventType,
    payload: rawBody,
    signature,
  };

  const supabase = await createServiceSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ error: 'Database service unavailable' }, { status: 503 });
  }

  // 1. Enforce Webhook Processor & Idempotency
  const processor = new WebhookProcessor(
    async (payload, sig, _secret) => {
      return adapter.verifyWebhook(payload, (providerId === 'paypal' ? headerObj : sig) as any);
    },
    {
      claim: async (claimed) => {
        const { error } = await supabase.from('payment_webhooks').insert({
          provider_id: claimed.providerId,
          event_id: claimed.id,
          event_type: claimed.type,
          payload: parsedPayload,
          signature_valid: true,
          processing_status: 'received',
        });
        if (error?.code === '23505') {
          // Allow retrying a previously failed webhook event atomically
          const { data: reclaimed } = await supabase
            .from('payment_webhooks')
            .update({ processing_status: 'received', error_message: null })
            .eq('provider_id', claimed.providerId)
            .eq('event_id', claimed.id)
            .eq('processing_status', 'failed')
            .select('id')
            .maybeSingle();
          return Boolean(reclaimed);
        }
        if (error) throw error;
        return true;
      },
    }
  );

  const outcome = await processor.process(webhookEvent);

  if (!outcome.accepted) {
    return NextResponse.json({ error: outcome.reason || 'Webhook verification failed' }, { status: 400 });
  }

  if (outcome.duplicate) {
    // Idempotent 200 return on duplicates per Stripe/PayPal webhooks best practice
    return NextResponse.json({ received: true, duplicate: true }, { status: 200 });
  }

  // 2. Authoritative Event State Machine Processing
  try {
    const resource = (parsedPayload.resource || {}) as Record<string, any>;
    const ledgerService = new TransactionLedgerService();

    if (providerId === 'paypal') {
      switch (eventType) {
        case 'CHECKOUT.ORDER.APPROVED': {
          // Order approval occurs BEFORE funds are captured. Do not settle or credit ledger/campaigns here.
          break;
        }

        case 'PAYMENT.CAPTURE.COMPLETED': {
          const rawCustomId = resource.custom_id || resource.invoice_id;
          const customId = typeof rawCustomId === 'string' ? rawCustomId.replace(/[^a-zA-Z0-9_-]/g, '') : '';
          const relatedOrderId = resource.supplementary_data?.related_ids?.order_id;
          const safeOrderId = typeof relatedOrderId === 'string' ? relatedOrderId.replace(/[^a-zA-Z0-9_-]/g, '') : '';
          const captureId = resource.id;
          const amountMinor = resource.amount?.value ? Math.round(parseFloat(resource.amount.value) * 100) : 0;
          const currency = resource.amount?.currency_code || 'USD';

          if (customId || safeOrderId) {
            const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
            const filters: string[] = [];
            if (customId) {
              filters.push(`idempotency_key.eq.${customId}`);
              if (uuidRegex.test(customId)) {
                filters.push(`id.eq.${customId}`);
                filters.push(`reference_id.eq.${customId}`);
              }
            }
            if (safeOrderId) {
              filters.push(`provider_transaction_id.eq.${safeOrderId}`);
            }

            const { data: intent } = await supabase
              .from('payment_intents')
              .select('*')
              .or(filters.join(','))
              .maybeSingle();

            // Atomic idempotency guard: only settle & fulfill if this worker transitions status -> 'succeeded'
            if (intent && intent.status !== 'succeeded') {
              const updateBuilder = supabase
                .from('payment_intents')
                .update({ status: 'succeeded', provider_transaction_id: captureId })
                .eq('id', intent.id) as any;

              if (typeof updateBuilder.neq === 'function') {
                const { data: transitioned } = await updateBuilder
                  .neq('status', 'succeeded')
                  .select('id')
                  .maybeSingle();
                if (!transitioned) {
                  break;
                }
              } else {
                await updateBuilder;
              }

              // Record in transaction ledger using canonical intent-scoped idempotency key
              const sellerTierCode = intent.creator_id
                ? await resolveCreatorTierCode(supabase, intent.creator_id)
                : undefined;

              const tx = await ledgerService.recordTransaction(supabase, {
                idempotencyKey: `settle_intent_${intent.id}`,
                transactionType: intent.product_type === 'digital_subscription'
                  ? (intent.creator_id ? 'CREATOR_SUBSCRIPTION' : 'TUKUBI_SUBSCRIPTION')
                  : (intent.product_type === 'business_ad' || intent.reference_type === 'ad_campaign' ? 'AD_PAYMENT' : 'MARKETPLACE_PURCHASE'),
                payerId: intent.payer_id,
                recipientId: intent.merchant_id || intent.creator_id,
                creatorId: intent.creator_id,
                merchantId: intent.merchant_id,
                orderId: intent.reference_type === 'order' ? intent.reference_id : null,
                paymentIntentId: intent.id,
                provider: 'paypal',
                providerTransactionId: captureId,
                grossAmountMinor: amountMinor || intent.amount_minor,
                currency,
                initialStatus: 'PENDING',
              });

              await ledgerService.settleTransaction(supabase, tx.id, {
                providerTransactionId: captureId,
                sellerCategory: intent.creator_id ? 'creator' : (intent.merchant_id ? 'merchant' : (intent.product_type === 'business_ad' ? 'business' : 'user')),
                sellerTierCode,
                productType: intent.creator_id ? 'creator_tip' : intent.product_type,
              });

              if (intent.reference_type === 'order' && intent.reference_id) {
                await supabase.from('orders').update({ status: 'paid' }).eq('id', intent.reference_id);
              } else if (intent.reference_type === 'ad_campaign' && intent.reference_id) {
                const { data: campaign } = await supabase
                  .from('campaigns')
                  .select('id, moderation_status, funded_amount_minor')
                  .eq('id', intent.reference_id)
                  .maybeSingle();

                if (campaign) {
                  const isApproved = campaign.moderation_status === 'approved';
                  const nextFundedMinor =
                    Number(campaign.funded_amount_minor || 0) + Number(amountMinor || intent.amount_minor || 0);
                  await supabase
                    .from('campaigns')
                    .update({
                      funded_amount_minor: nextFundedMinor,
                      status: isApproved ? 'active' : 'draft',
                    })
                    .eq('id', campaign.id);
                }
              } else if (
                intent.reference_type === 'subscription' ||
                intent.product_type === 'digital_subscription'
              ) {
                await fulfillCapturedSubscriptionIntent(supabase, intent, { captureId });
              }
            }
          }
          break;
        }

        case 'BILLING.SUBSCRIPTION.ACTIVATED': {
          const subId = resource.id;
          const parsed = parseSubscriptionCustomId(resource.custom_id);

          if (parsed?.kind === 'platform') {
            await activatePlatformSubscription(supabase, {
              tierId: parsed.tierId,
              userId: parsed.userId,
              providerSubscriptionId: subId,
              providerPlanId: resource.plan_id,
              provider: 'paypal',
              businessId: parsed.businessId,
              periodStart: resource.start_time,
              periodEnd: resource.billing_info?.next_billing_time,
              idempotencyKey: `sub_act_${subId}`,
            });
          } else if (parsed?.kind === 'creator') {
            await activateCreatorFanSubscription(supabase, {
              planId: parsed.planId,
              userId: parsed.userId,
              providerSubscriptionId: subId,
              providerPlanId: resource.plan_id,
              provider: 'paypal',
              periodEnd: resource.billing_info?.next_billing_time,
              idempotencyKey: `sub_act_${subId}`,
            });
          } else if (subId) {
            const nowIso = new Date().toISOString();
            const { data: commSub } = await supabase
              .from('commercial_subscriptions')
              .select('subscriber_id, tier_id, target_type, target_id')
              .eq('provider_subscription_id', subId)
              .maybeSingle();

            await supabase
              .from('commercial_subscriptions')
              .update({ status: 'active', updated_at: nowIso })
              .eq('provider_subscription_id', subId);

            await supabase
              .from('subscriptions')
              .update({ status: 'active' })
              .eq('paypal_subscription_id', subId);

            if (commSub?.subscriber_id) {
              const bizId =
                commSub.target_type === 'business'
                  ? commSub.target_id
                  : BUSINESS_SYNCED_TIERS.has(commSub.tier_id)
                    ? await resolveOwnedBusinessId(supabase, commSub.subscriber_id)
                    : null;
              if (bizId && BUSINESS_SYNCED_TIERS.has(commSub.tier_id)) {
                await supabase
                  .from('business_subscriptions')
                  .update({ status: 'active', updated_at: nowIso })
                  .eq('business_id', bizId);
              }
              await syncSubscriberBlueStar(supabase, {
                userId: commSub.subscriber_id,
                businessId: bizId,
                tierId: commSub.tier_id,
                status: 'active',
              });
            }
          }
          break;
        }

        case 'BILLING.SUBSCRIPTION.RE-ACTIVATED': {
          const subId = resource.id;
          const nowIso = new Date().toISOString();
          if (subId) {
            const { data: commSub } = await supabase
              .from('commercial_subscriptions')
              .select('subscriber_id, tier_id, target_type, target_id')
              .eq('provider_subscription_id', subId)
              .maybeSingle();

            await supabase
              .from('commercial_subscriptions')
              .update({ status: 'active', cancel_at_period_end: false, updated_at: nowIso })
              .eq('provider_subscription_id', subId);

            await supabase
              .from('subscriptions')
              .update({ status: 'active' })
              .eq('paypal_subscription_id', subId);

            if (commSub?.subscriber_id) {
              const bizId =
                commSub.target_type === 'business'
                  ? commSub.target_id
                  : BUSINESS_SYNCED_TIERS.has(commSub.tier_id)
                    ? await resolveOwnedBusinessId(supabase, commSub.subscriber_id)
                    : null;
              if (bizId && BUSINESS_SYNCED_TIERS.has(commSub.tier_id)) {
                await supabase
                  .from('business_subscriptions')
                  .update({ status: 'active', cancel_at_period_end: false, updated_at: nowIso })
                  .eq('business_id', bizId);
              }
              await syncSubscriberBlueStar(supabase, {
                userId: commSub.subscriber_id,
                businessId: bizId,
                tierId: commSub.tier_id,
                status: 'active',
              });
            }
          }
          break;
        }

        case 'PAYMENT.SALE.COMPLETED': {
          const saleId = resource.id;
          const billingAgreementId =
            resource.billing_agreement_id ||
            resource.supplementary_data?.related_ids?.subscription_id;

          if (billingAgreementId && saleId) {
            const rawAmount = resource.amount?.total || resource.amount?.value;
            const parsedSaleMinor = rawAmount ? Math.round(parseFloat(rawAmount) * 100) : 0;
            const saleCurrency = String(
              resource.amount?.currency || resource.amount?.currency_code || 'USD'
            ).toUpperCase();
            const nowMs = Date.now();
            const nowIso = new Date(nowMs).toISOString();
            const saleIdempKey = `sub_sale_${saleId}`;
            const INITIAL_BILLING_WINDOW_MS = 20 * 3600 * 1000;
            const parsedSaleTimeMs = resource.create_time
              ? new Date(resource.create_time).getTime()
              : nowMs;
            const effectiveSaleMs = Number.isFinite(parsedSaleTimeMs) ? parsedSaleTimeMs : nowMs;

            const [{ data: existingSaleTx }, { data: activationTx }] = await Promise.all([
              supabase
                .from('payment_transactions')
                .select('id')
                .eq('idempotency_key', saleIdempKey)
                .maybeSingle(),
              supabase
                .from('payment_transactions')
                .select('id, created_at')
                .eq('idempotency_key', `sub_act_${billingAgreementId}`)
                .maybeSingle(),
            ]);

            const isWithinInitialCycle = (periodStartIso?: string | null): boolean => {
              if (!activationTx) return false;
              if (activationTx.created_at) {
                const actMs = new Date(activationTx.created_at).getTime();
                if (Number.isFinite(actMs) && Math.abs(effectiveSaleMs - actMs) < INITIAL_BILLING_WINDOW_MS) {
                  return true;
                }
              }
              if (periodStartIso) {
                const startMs = new Date(periodStartIso).getTime();
                if (Number.isFinite(startMs) && Math.abs(effectiveSaleMs - startMs) < INITIAL_BILLING_WINDOW_MS) {
                  return true;
                }
              }
              return false;
            };

            // 1. Check TUKUBI Commercial Platform Subscription Renewal
            const { data: commSub } = await supabase
              .from('commercial_subscriptions')
              .select('*')
              .eq('provider_subscription_id', billingAgreementId)
              .maybeSingle();

            if (commSub) {
              const initialCommAlreadyAccounted = isWithinInitialCycle(commSub.current_period_start);
              const resolvedBizId =
                commSub.target_type === 'business'
                  ? commSub.target_id
                  : BUSINESS_SYNCED_TIERS.has(commSub.tier_id)
                    ? await resolveOwnedBusinessId(supabase, commSub.subscriber_id)
                    : null;

              if (!initialCommAlreadyAccounted) {
                const durationDays = commSub.billing_interval === 'annual' ? 365 : 30;
                const baseMs = Math.max(nowMs, new Date(commSub.current_period_end || 0).getTime());
                const nextEndIso = new Date(baseMs + durationDays * 86400000).toISOString();

                await supabase
                  .from('commercial_subscriptions')
                  .update({
                    status: 'active',
                    current_period_start: nowIso,
                    current_period_end: nextEndIso,
                    updated_at: nowIso,
                  })
                  .eq('id', commSub.id);

                if (BUSINESS_SYNCED_TIERS.has(commSub.tier_id) && resolvedBizId) {
                  await supabase
                    .from('business_subscriptions')
                    .upsert(
                      {
                        business_id: resolvedBizId,
                        plan_id: commSub.tier_id,
                        status: 'active',
                        current_period_start: nowIso,
                        current_period_end: nextEndIso,
                        updated_at: nowIso,
                      },
                      { onConflict: 'business_id' }
                    );
                }

                const grossMinor = parsedSaleMinor || Number(commSub.price_minor || 0);
                if (!existingSaleTx && grossMinor > 0) {
                  const tx = await ledgerService.recordTransaction(supabase, {
                    idempotencyKey: saleIdempKey,
                    transactionType: 'TUKUBI_SUBSCRIPTION',
                    payerId: commSub.subscriber_id,
                    provider: 'paypal',
                    providerTransactionId: saleId,
                    grossAmountMinor: grossMinor,
                    currency: saleCurrency || commSub.currency || 'USD',
                    metadata: {
                      billingAgreementId,
                      tierId: commSub.tier_id,
                      renewal: true,
                    },
                    initialStatus: 'PENDING',
                  });

                  await ledgerService.settleTransaction(supabase, tx.id, {
                    providerTransactionId: saleId,
                    sellerCategory: 'business',
                  });
                }
              } else if (commSub.status && commSub.status !== 'active') {
                await supabase
                  .from('commercial_subscriptions')
                  .update({ status: 'active', updated_at: nowIso })
                  .eq('id', commSub.id);

                if (BUSINESS_SYNCED_TIERS.has(commSub.tier_id) && resolvedBizId) {
                  await supabase
                    .from('business_subscriptions')
                    .update({ status: 'active', updated_at: nowIso })
                    .eq('business_id', resolvedBizId);
                }
              }

              if (commSub.subscriber_id) {
                await syncSubscriberBlueStar(supabase, {
                  userId: commSub.subscriber_id,
                  businessId: resolvedBizId,
                  tierId: commSub.tier_id,
                  status: 'active',
                });
              }
            }

            // 2. Check Creator Fan Subscription Renewal
            const { data: creatorSub } = await supabase
              .from('subscriptions')
              .select('*')
              .eq('paypal_subscription_id', billingAgreementId)
              .maybeSingle();

            if (creatorSub) {
              const initialCreatorAlreadyAccounted = isWithinInitialCycle(creatorSub.created_at);
              if (!initialCreatorAlreadyAccounted) {
                const [{ data: plan }, { data: creatorAcc }] = await Promise.all([
                  creatorSub.creator_subscription_plan_id
                    ? supabase
                        .from('creator_subscription_plans')
                        .select('id, creator_id, name, billing_interval, price_minor, currency')
                        .eq('id', creatorSub.creator_subscription_plan_id)
                        .maybeSingle()
                    : Promise.resolve({ data: null }),
                  supabase
                    .from('creator_accounts')
                    .select('id, profile_id')
                    .eq('id', creatorSub.creator_account_id)
                    .maybeSingle(),
                ]);

                const durationDays = plan?.billing_interval === 'annual' ? 365 : 30;
                const baseMs = Math.max(nowMs, new Date(creatorSub.current_period_end || 0).getTime());
                const nextEndIso = new Date(baseMs + durationDays * 86400000).toISOString();

                await supabase
                  .from('subscriptions')
                  .update({
                    status: 'active',
                    current_period_end: nextEndIso,
                  })
                  .eq('id', creatorSub.id);

                const creatorProfileId = plan?.creator_id || creatorAcc?.profile_id;
                const grossMinor =
                  parsedSaleMinor || Number(plan?.price_minor ?? creatorSub.price_minor ?? 0);

                if (!existingSaleTx && !commSub && creatorProfileId && grossMinor > 0) {
                  const creatorTierCode = await resolveCreatorTierCode(supabase, creatorProfileId);
                  const commissionEngine = new CommissionEngine();
                  const calc = commissionEngine.calculate({
                    grossMinor,
                    currency: saleCurrency || creatorSub.currency || 'USD',
                    sellerCategory: 'creator',
                    sellerTierCode: creatorTierCode,
                    productType: 'creator_tip',
                    processingCostBps: 0,
                    processingCostFixedMinor: 0,
                  });

                  const tx = await ledgerService.recordTransaction(supabase, {
                    idempotencyKey: saleIdempKey,
                    transactionType: 'CREATOR_SUBSCRIPTION',
                    payerId: creatorSub.subscriber_id,
                    recipientId: creatorProfileId,
                    creatorId: creatorProfileId,
                    provider: 'paypal',
                    providerTransactionId: saleId,
                    grossAmountMinor: grossMinor,
                    platformFeeMinor: calc.commissionMinor,
                    processingFeeMinor: 0,
                    netAmountMinor: grossMinor - calc.commissionMinor,
                    currency: saleCurrency || creatorSub.currency || 'USD',
                    metadata: {
                      billingAgreementId,
                      planId: plan?.id || creatorSub.creator_subscription_plan_id,
                      creatorTierCode,
                      renewal: true,
                    },
                    initialStatus: 'PENDING',
                  });

                  await ledgerService.settleTransaction(supabase, tx.id, {
                    providerTransactionId: saleId,
                    sellerCategory: 'creator',
                    sellerTierCode: creatorTierCode,
                    productType: 'creator_tip',
                  });
                }
              }
            }
          }
          break;
        }

        case 'BILLING.SUBSCRIPTION.CANCELLED':
        case 'BILLING.SUBSCRIPTION.SUSPENDED':
        case 'BILLING.SUBSCRIPTION.EXPIRED': {
          const subId = resource.id;
          const isExpired = eventType === 'BILLING.SUBSCRIPTION.EXPIRED';
          const nowIso = new Date().toISOString();
          if (subId) {
            const { data: commSub } = await supabase
              .from('commercial_subscriptions')
              .select('subscriber_id, tier_id, target_type, target_id')
              .eq('provider_subscription_id', subId)
              .maybeSingle();

            await supabase
              .from('commercial_subscriptions')
              .update({
                status: isExpired ? 'expired' : 'canceled',
                updated_at: nowIso,
              })
              .eq('provider_subscription_id', subId);

            await supabase
              .from('subscriptions')
              .update({ status: isExpired ? 'expired' : 'cancelled' })
              .eq('paypal_subscription_id', subId);

            let resolvedBizId: string | null =
              commSub?.target_type === 'business' ? commSub.target_id : null;
            if (commSub && BUSINESS_SYNCED_TIERS.has(commSub.tier_id)) {
              const bizId =
                commSub.target_type === 'business'
                  ? commSub.target_id
                  : await resolveOwnedBusinessId(supabase, commSub.subscriber_id);
              resolvedBizId = bizId;
              if (bizId) {
                await supabase
                  .from('business_subscriptions')
                  .update({ status: 'cancelled', updated_at: nowIso })
                  .eq('business_id', bizId);
              }
            }

            if (commSub?.subscriber_id) {
              await syncSubscriberBlueStar(supabase, {
                userId: commSub.subscriber_id,
                businessId: resolvedBizId,
                tierId: commSub.tier_id,
                status: isExpired ? 'expired' : 'canceled',
              });
            }
          }
          break;
        }

        case 'BILLING.SUBSCRIPTION.PAYMENT.FAILED': {
          const subId = resource.id;
          const nowIso = new Date().toISOString();
          if (subId) {
            const { data: commSub } = await supabase
              .from('commercial_subscriptions')
              .select('subscriber_id, tier_id, target_type, target_id')
              .eq('provider_subscription_id', subId)
              .maybeSingle();

            await supabase
              .from('commercial_subscriptions')
              .update({ status: 'past_due', updated_at: nowIso })
              .eq('provider_subscription_id', subId);

            await supabase
              .from('subscriptions')
              .update({ status: 'grace' })
              .eq('paypal_subscription_id', subId);

            let resolvedBizId: string | null =
              commSub?.target_type === 'business' ? commSub.target_id : null;
            if (commSub && BUSINESS_SYNCED_TIERS.has(commSub.tier_id)) {
              const bizId =
                commSub.target_type === 'business'
                  ? commSub.target_id
                  : await resolveOwnedBusinessId(supabase, commSub.subscriber_id);
              resolvedBizId = bizId;
              if (bizId) {
                await supabase
                  .from('business_subscriptions')
                  .update({ status: 'past_due', updated_at: nowIso })
                  .eq('business_id', bizId);
              }
            }

            if (commSub?.subscriber_id) {
              await syncSubscriberBlueStar(supabase, {
                userId: commSub.subscriber_id,
                businessId: resolvedBizId,
                tierId: commSub.tier_id,
                status: 'past_due',
              });
            }
          }
          break;
        }

        case 'PAYMENT.CAPTURE.REFUNDED': {
          const refundId = resource.id;
          const originalCaptureId = resource.links?.find((l: any) => l.rel === 'up')?.href?.split('/').pop();
          const amountMinor = resource.amount?.value ? Math.round(parseFloat(resource.amount.value) * 100) : 0;

          if (originalCaptureId && amountMinor > 0) {
            const { data: origTx } = await supabase
              .from('payment_transactions')
              .select('id')
              .eq('provider_transaction_id', originalCaptureId)
              .maybeSingle();

            if (origTx) {
              await ledgerService.refundTransaction(
                supabase,
                origTx.id,
                amountMinor,
                'PayPal webhook refund notification',
                `paypal_refund_${refundId}`
              );
            }
          }
          break;
        }

        default:
          break;
      }
    }

    // Mark webhook processing status as 'processed'
    await supabase
      .from('payment_webhooks')
      .update({ processing_status: 'processed' })
      .eq('provider_id', providerId)
      .eq('event_id', eventId);

    return NextResponse.json({ received: true, processed: true }, { status: 200 });
  } catch (procErr: any) {
    console.error('[webhook execution] Error:', procErr);
    await supabase
      .from('payment_webhooks')
      .update({ processing_status: 'failed', error_message: procErr?.message })
      .eq('provider_id', providerId)
      .eq('event_id', eventId);

    return NextResponse.json({ error: 'Webhook processing error' }, { status: 500 });
  }
}
