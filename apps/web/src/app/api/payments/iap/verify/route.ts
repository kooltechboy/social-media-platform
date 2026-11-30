import { NextRequest, NextResponse } from 'next/server';
import {
  computeStoreTokenFingerprint,
  resolveStoreSku,
  verifyStorePurchase,
  type StoreIapPlatform,
} from '@caribbean/payments';
import { getCurrentUser, createServiceSupabaseClient } from '@/lib/supabase/server';
import {
  activatePlatformSubscription,
  resolveOwnedBusinessId,
} from '@/lib/payments/subscription-sync';

const SAFE_TRANSACTION_ID_RE = /^[A-Za-z0-9._:-]{1,128}$/;

function extractBearerToken(request: NextRequest): string {
  const header = request.headers.get('authorization')?.trim() || '';
  if (!header.toLowerCase().startsWith('bearer ')) return '';
  return header.slice(7).trim();
}

export async function POST(request: NextRequest) {
  try {
    const bearerToken = extractBearerToken(request);
    const sessionUser = await getCurrentUser();
    const serviceSupabase = await createServiceSupabaseClient();

    let authUser: { id: string; email?: string | null } | null = sessionUser
      ? { id: sessionUser.id, email: sessionUser.email }
      : null;

    if (!authUser) {
      if (!bearerToken) {
        return NextResponse.json(
          { error: 'Unauthorized. Sign in to verify mobile purchase.' },
          { status: 401 }
        );
      }

      if (!serviceSupabase) {
        return NextResponse.json(
          { error: 'Database service unavailable.' },
          { status: 503 }
        );
      }

      const { data: tokenData, error: tokenErr } = await serviceSupabase.auth.getUser(bearerToken);
      if (tokenErr || !tokenData?.user) {
        return NextResponse.json(
          { error: 'Unauthorized. Invalid or expired bearer token.' },
          { status: 401 }
        );
      }

      authUser = {
        id: tokenData.user.id,
        email: tokenData.user.email ?? null,
      };
    }

    if (!serviceSupabase) {
      return NextResponse.json(
        { error: 'Database service unavailable.' },
        { status: 503 }
      );
    }

    let body: Record<string, unknown>;
    try {
      const parsed = await request.json();
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
      }
      body = parsed as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
    }

    const platform = body.platform;
    if (platform !== 'ios' && platform !== 'android') {
      return NextResponse.json(
        { error: 'Invalid platform. Expected "ios" or "android".' },
        { status: 400 }
      );
    }

    const productId = typeof body.productId === 'string' ? body.productId.trim() : '';
    const transactionId = typeof body.transactionId === 'string' ? body.transactionId.trim() : '';
    const receiptData = typeof body.receiptData === 'string' ? body.receiptData.trim() : '';
    const purchaseToken = typeof body.purchaseToken === 'string' ? body.purchaseToken.trim() : '';
    const requestedBusinessId =
      typeof body.businessId === 'string' && body.businessId.trim()
        ? body.businessId.trim()
        : null;

    if (!productId) {
      return NextResponse.json({ error: 'Missing productId.' }, { status: 400 });
    }
    if (!transactionId || !SAFE_TRANSACTION_ID_RE.test(transactionId)) {
      return NextResponse.json({ error: 'Invalid or missing transactionId.' }, { status: 400 });
    }
    if (platform === 'ios' && !receiptData) {
      return NextResponse.json(
        { error: 'Missing receiptData for iOS verification.' },
        { status: 400 }
      );
    }
    if (platform === 'android' && !purchaseToken) {
      return NextResponse.json(
        { error: 'Missing purchaseToken for Android verification.' },
        { status: 400 }
      );
    }

    const sku = resolveStoreSku(productId);
    if (!sku) {
      return NextResponse.json(
        { error: `Unknown store product SKU: ${productId}` },
        { status: 400 }
      );
    }

    const verifiedPlatform: StoreIapPlatform = platform;
    const rawIdempotencyKey = `iap_${verifiedPlatform}_${transactionId}`;
    const precheckTokenFingerprint = await computeStoreTokenFingerprint(
      verifiedPlatform,
      verifiedPlatform === 'android' ? purchaseToken : transactionId
    );

    const hasExistingClaim = async (keys: { idempotencyKey: string; tokenFingerprint: string }) => {
      const [{ data: existingTx, error: txLookupErr }, { data: existingFpTx, error: fpErr }, { data: existingSub, error: subErr }] =
        await Promise.all([
          serviceSupabase
            .from('payment_transactions')
            .select('id, status')
            .eq('idempotency_key', keys.idempotencyKey)
            .maybeSingle(),
          serviceSupabase
            .from('payment_transactions')
            .select('id, status')
            .eq('provider_transaction_id', keys.tokenFingerprint)
            .maybeSingle(),
          serviceSupabase
            .from('commercial_subscriptions')
            .select('id, subscriber_id, provider_subscription_id')
            .eq('provider_subscription_id', keys.tokenFingerprint)
            .maybeSingle(),
        ]);

      if (txLookupErr || fpErr || subErr) {
        return { error: 'Unable to verify transaction idempotency.' as const };
      }
      if (existingTx || existingFpTx || existingSub) {
        return {
          conflict: true as const,
          transactionId: existingTx?.id || existingFpTx?.id || existingSub?.id || null,
        };
      }
      return { conflict: false as const };
    };

    // Replay protection BEFORE contacting Apple / Google verification APIs
    const preReplay = await hasExistingClaim({
      idempotencyKey: rawIdempotencyKey,
      tokenFingerprint: precheckTokenFingerprint,
    });
    if (preReplay.error) {
      return NextResponse.json({ error: preReplay.error }, { status: 503 });
    }
    if (preReplay.conflict) {
      return NextResponse.json(
        {
          error: 'Store transaction or purchase token has already been processed.',
          transactionId: preReplay.transactionId,
          idempotencyKey: rawIdempotencyKey,
        },
        { status: 409 }
      );
    }

    // Business ownership check BEFORE external store receipt verification
    let resolvedBusinessId: string | null = null;
    if (sku.targetType === 'business') {
      resolvedBusinessId = await resolveOwnedBusinessId(
        serviceSupabase,
        authUser.id,
        requestedBusinessId
      );
      if (!resolvedBusinessId) {
        return NextResponse.json(
          {
            error: requestedBusinessId
              ? 'Forbidden: you do not own the specified business.'
              : 'An owned business is required to activate a business tier subscription.',
          },
          { status: requestedBusinessId ? 403 : 400 }
        );
      }
    }

    const verification = await verifyStorePurchase({
      platform: verifiedPlatform,
      productId: sku.productId,
      transactionId,
      receiptData: verifiedPlatform === 'ios' ? receiptData : undefined,
      purchaseToken: verifiedPlatform === 'android' ? purchaseToken : undefined,
    });

    if (!verification.configured) {
      return NextResponse.json(
        {
          error: verification.reason || 'Mobile IAP verification is not configured.',
          configured: false,
        },
        { status: 503 }
      );
    }

    if (!verification.verified) {
      return NextResponse.json(
        {
          error: verification.reason || 'Store receipt verification failed.',
          verified: false,
        },
        { status: 422 }
      );
    }

    const canonicalTxId = verification.canonicalTransactionId || transactionId;
    const idempotencyKey = `iap_${verifiedPlatform}_${canonicalTxId}`;
    const tokenFingerprint = verification.tokenFingerprint || precheckTokenFingerprint;

    if (idempotencyKey !== rawIdempotencyKey || tokenFingerprint !== precheckTokenFingerprint) {
      const postReplay = await hasExistingClaim({
        idempotencyKey,
        tokenFingerprint,
      });
      if (postReplay.error) {
        return NextResponse.json({ error: postReplay.error }, { status: 503 });
      }
      if (postReplay.conflict) {
        return NextResponse.json(
          {
            error: 'Store transaction or purchase token has already been claimed.',
            transactionId: postReplay.transactionId,
            idempotencyKey,
          },
          { status: 409 }
        );
      }
    }

    const provider = verifiedPlatform === 'ios' ? 'apple_pay' : 'google_pay';
    const isSandbox = verification.environment === 'sandbox';
    const activation = await activatePlatformSubscription(serviceSupabase, {
      tierId: sku.tierId,
      userId: authUser.id,
      providerSubscriptionId: tokenFingerprint,
      provider,
      businessId: resolvedBusinessId,
      billingInterval: sku.billingInterval,
      periodEnd: verification.expiresAt,
      idempotencyKey,
      skipLedger: isSandbox,
    });

    if (!activation.activated) {
      return NextResponse.json(
        { error: activation.error || 'Failed to activate store subscription.' },
        { status: 422 }
      );
    }

    return NextResponse.json({
      success: true,
      verified: true,
      status: 'active',
      environment: verification.environment || 'production',
      platform: verifiedPlatform,
      productId: sku.productId,
      tierId: sku.tierId,
      businessId: activation.businessId,
      transactionId: activation.transactionId ?? null,
      idempotencyKey,
      expiresAt: verification.expiresAt ?? null,
    });
  } catch (err) {
    console.error('[iap verify] Error:', err);
    return NextResponse.json(
      { error: 'Unable to verify store purchase.' },
      { status: 500 }
    );
  }
}
