// Store In-App Purchase SKU Registry & Fail-Closed Receipt Verification (Apple App Store & Google Play)

import { CREATOR_TIERS, SELLER_PLANS, USER_TIERS } from './monetization';
import { PaymentPolicyEngine } from './policy-engine';

export type StoreIapPlatform = 'ios' | 'android';

export type StoreIapTierId =
  | 'user_premium'
  | 'creator_plus'
  | 'creator_pro'
  | 'seller_pro'
  | 'business_plus';

export interface StoreSkuDefinition {
  productId: string;
  tierId: StoreIapTierId;
  targetType: 'profile' | 'business';
  billingInterval: 'monthly';
  amountMinor: number;
  currency: 'USD';
}

export const STORE_APP_BUNDLE_ID = 'com.tukubi.app';

export const STORE_IAP_PRODUCTS: Record<string, StoreSkuDefinition> = {
  'com.tukubi.patron.monthly': {
    productId: 'com.tukubi.patron.monthly',
    tierId: 'user_premium',
    targetType: 'profile',
    billingInterval: 'monthly',
    amountMinor: USER_TIERS.user_premium.priceMinor,
    currency: 'USD',
  },
  'com.tukubi.creator.plus.monthly': {
    productId: 'com.tukubi.creator.plus.monthly',
    tierId: 'creator_plus',
    targetType: 'profile',
    billingInterval: 'monthly',
    amountMinor: CREATOR_TIERS.creator_plus.priceMinor,
    currency: 'USD',
  },
  'com.tukubi.creator.pro.monthly': {
    productId: 'com.tukubi.creator.pro.monthly',
    tierId: 'creator_pro',
    targetType: 'profile',
    billingInterval: 'monthly',
    amountMinor: CREATOR_TIERS.creator_pro.priceMinor,
    currency: 'USD',
  },
  'com.tukubi.seller.pro.monthly': {
    productId: 'com.tukubi.seller.pro.monthly',
    tierId: 'seller_pro',
    targetType: 'business',
    billingInterval: 'monthly',
    amountMinor: SELLER_PLANS.seller_pro.priceMinor,
    currency: 'USD',
  },
  'com.tukubi.business.plus.monthly': {
    productId: 'com.tukubi.business.plus.monthly',
    tierId: 'business_plus',
    targetType: 'business',
    billingInterval: 'monthly',
    amountMinor: SELLER_PLANS.business_plus.priceMinor,
    currency: 'USD',
  },
};

/**
 * Resolves a canonical Apple App Store / Google Play product ID to its TUKUBI subscription tier.
 */
export function resolveStoreSku(productId: string): StoreSkuDefinition | null {
  if (typeof productId !== 'string') return null;
  const normalized = productId.trim();
  if (!normalized || !Object.prototype.hasOwnProperty.call(STORE_IAP_PRODUCTS, normalized)) {
    return null;
  }
  return STORE_IAP_PRODUCTS[normalized];
}

export interface VerifyStorePurchaseInput {
  platform: StoreIapPlatform;
  productId: string;
  transactionId: string;
  receiptData?: string;
  purchaseToken?: string;
  fetchFn?: typeof fetch;
}

export interface VerifyStorePurchaseResult {
  verified: boolean;
  configured: boolean;
  platform: StoreIapPlatform;
  sku: StoreSkuDefinition | null;
  transactionId: string;
  canonicalTransactionId?: string;
  tokenFingerprint?: string;
  expiresAt?: string;
  environment?: 'production' | 'sandbox';
  reason?: string;
}

interface AppleReceiptLineItem {
  product_id?: string;
  transaction_id?: string;
  original_transaction_id?: string;
  expires_date_ms?: string | number;
  cancellation_date?: string;
  cancellation_date_ms?: string | number;
}

interface AppleVerifyReceiptResponse {
  status?: number;
  receipt?: {
    bundle_id?: string;
    in_app?: AppleReceiptLineItem[];
  };
  latest_receipt_info?: AppleReceiptLineItem[];
}

interface GoogleServiceAccount {
  client_email?: string;
  private_key?: string;
  token_uri?: string;
}

interface GoogleSubscriptionV2Response {
  packageName?: string;
  subscriptionState?: string;
  latestOrderId?: string;
  testPurchaseContext?: Record<string, unknown> | null;
  lineItems?: Array<{
    productId?: string;
    expiryTime?: string;
  }>;
}

/**
 * Computes a deterministic SHA-256 token/transaction fingerprint for replay protection
 * without storing raw purchase tokens in query indexes.
 */
export async function computeStoreTokenFingerprint(
  platform: StoreIapPlatform,
  rawTokenOrTxId: string
): Promise<string> {
  const normalized = `${platform}:${rawTokenOrTxId.trim()}`;
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    const digest = await subtle.digest(
      'SHA-256',
      new TextEncoder().encode(normalized)
    );
    const hex = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return `iap_fp_${platform}_${hex}`;
  }
  return `iap_fp_${platform}_${encodeURIComponent(rawTokenOrTxId.trim()).slice(0, 80)}`;
}

const APPLE_PRODUCTION_VERIFY_URL = 'https://buy.itunes.apple.com/verifyReceipt';
const APPLE_SANDBOX_VERIFY_URL = 'https://sandbox.itunes.apple.com/verifyReceipt';
const GOOGLE_OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_ANDROID_PUBLISHER_SCOPE = 'https://www.googleapis.com/auth/androidpublisher';

function getEnvVar(name: string): string | undefined {
  if (typeof process === 'undefined' || !process.env) return undefined;
  const val = process.env[name]?.trim();
  return val || undefined;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function encodeJsonBase64Url(obj: Record<string, unknown>): string {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(obj));
  return toBase64Url(jsonBytes);
}

function decodePkcs8Pem(pem: string): ArrayBuffer {
  const normalized = pem
    .replace(/\\n/g, '\n')
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

async function createGooglePlayJwt(serviceAccount: {
  clientEmail: string;
  privateKeyPem: string;
  tokenUri: string;
}): Promise<string | null> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;

  const nowSeconds = Math.floor(Date.now() / 1000);
  const header = encodeJsonBase64Url({ alg: 'RS256', typ: 'JWT' });
  const claims = encodeJsonBase64Url({
    iss: serviceAccount.clientEmail,
    scope: GOOGLE_ANDROID_PUBLISHER_SCOPE,
    aud: serviceAccount.tokenUri,
    iat: nowSeconds,
    exp: nowSeconds + 3600,
  });

  const signingInput = `${header}.${claims}`;
  const keyData = decodePkcs8Pem(serviceAccount.privateKeyPem);
  const cryptoKey = await subtle.importKey(
    'pkcs8',
    keyData,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await subtle.sign(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    new TextEncoder().encode(signingInput)
  );
  return `${signingInput}.${toBase64Url(new Uint8Array(signature))}`;
}

async function postAppleVerifyReceipt(
  fetchImpl: typeof fetch,
  url: string,
  receiptData: string,
  sharedSecret: string
): Promise<{ ok: boolean; statusCode: number; payload?: AppleVerifyReceiptResponse }> {
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      'receipt-data': receiptData,
      password: sharedSecret,
      'exclude-old-transactions': true,
    }),
  });
  if (!res.ok) {
    return { ok: false, statusCode: res.status };
  }
  const payload = (await res.json()) as AppleVerifyReceiptResponse;
  return { ok: true, statusCode: res.status, payload };
}

function selectMatchingAppleReceiptItem(
  payload: AppleVerifyReceiptResponse,
  productId: string,
  transactionId: string
): AppleReceiptLineItem | null {
  const latest = Array.isArray(payload.latest_receipt_info) ? payload.latest_receipt_info : [];
  const inApp = Array.isArray(payload.receipt?.in_app) ? payload.receipt.in_app : [];
  // Require strict transaction_id match (never fall back to original_transaction_id alias)
  const candidates = [...latest, ...inApp].filter(
    (item) => item?.product_id === productId && item?.transaction_id === transactionId
  );
  if (candidates.length === 0) return null;

  return candidates.reduce((best, current) => {
    const bestExp = Number(best.expires_date_ms ?? 0);
    const currExp = Number(current.expires_date_ms ?? 0);
    return currExp >= bestExp ? current : best;
  });
}

async function verifyApplePurchase(
  input: VerifyStorePurchaseInput,
  sku: StoreSkuDefinition,
  fetchImpl: typeof fetch
): Promise<VerifyStorePurchaseResult> {
  const sharedSecret = getEnvVar('APPLE_IAP_SHARED_SECRET');
  if (!sharedSecret) {
    return {
      verified: false,
      configured: false,
      platform: 'ios',
      sku,
      transactionId: input.transactionId,
      reason: 'Apple IAP verification credentials (APPLE_IAP_SHARED_SECRET) are not configured.',
    };
  }

  const receiptData = input.receiptData?.trim();
  if (!receiptData) {
    return {
      verified: false,
      configured: true,
      platform: 'ios',
      sku,
      transactionId: input.transactionId,
      reason: 'Missing Apple receiptData for iOS IAP verification.',
    };
  }

  try {
    let environment: 'production' | 'sandbox' = 'production';
    let verifyRes = await postAppleVerifyReceipt(
      fetchImpl,
      APPLE_PRODUCTION_VERIFY_URL,
      receiptData,
      sharedSecret
    );

    if (verifyRes.ok && verifyRes.payload?.status === 21007) {
      environment = 'sandbox';
      verifyRes = await postAppleVerifyReceipt(
        fetchImpl,
        APPLE_SANDBOX_VERIFY_URL,
        receiptData,
        sharedSecret
      );
    }

    if (!verifyRes.ok || !verifyRes.payload) {
      return {
        verified: false,
        configured: true,
        platform: 'ios',
        sku,
        transactionId: input.transactionId,
        reason: `Apple verifyReceipt request failed (HTTP ${verifyRes.statusCode}).`,
      };
    }

    if (verifyRes.payload.status !== 0) {
      return {
        verified: false,
        configured: true,
        platform: 'ios',
        sku,
        transactionId: input.transactionId,
        reason: `Apple receipt verification rejected (status ${String(verifyRes.payload.status)}).`,
      };
    }

    if (verifyRes.payload.receipt?.bundle_id !== STORE_APP_BUNDLE_ID) {
      return {
        verified: false,
        configured: true,
        platform: 'ios',
        sku,
        transactionId: input.transactionId,
        reason: 'Apple receipt bundle_id does not match com.tukubi.app.',
      };
    }

    const matched = selectMatchingAppleReceiptItem(
      verifyRes.payload,
      sku.productId,
      input.transactionId
    );
    if (!matched) {
      return {
        verified: false,
        configured: true,
        platform: 'ios',
        sku,
        transactionId: input.transactionId,
        reason: 'Matching Apple IAP transaction not found in verified receipt.',
      };
    }

    if (matched.cancellation_date || matched.cancellation_date_ms) {
      return {
        verified: false,
        configured: true,
        platform: 'ios',
        sku,
        transactionId: input.transactionId,
        reason: 'Apple IAP receipt was cancelled or revoked.',
      };
    }

    let expiresAt: string | undefined;
    if (matched.expires_date_ms !== undefined && matched.expires_date_ms !== null) {
      const expiresMs = Number(matched.expires_date_ms);
      if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
        return {
          verified: false,
          configured: true,
          platform: 'ios',
          sku,
          transactionId: input.transactionId,
          reason: 'Apple IAP subscription receipt has expired.',
        };
      }
      expiresAt = new Date(expiresMs).toISOString();
    }

    const canonicalTransactionId = matched.transaction_id || input.transactionId;
    const tokenFingerprint = await computeStoreTokenFingerprint('ios', canonicalTransactionId);

    return {
      verified: true,
      configured: true,
      platform: 'ios',
      sku,
      transactionId: input.transactionId,
      canonicalTransactionId,
      tokenFingerprint,
      expiresAt,
      environment,
    };
  } catch (err: unknown) {
    return {
      verified: false,
      configured: true,
      platform: 'ios',
      sku,
      transactionId: input.transactionId,
      reason:
        err instanceof Error ? err.message : 'Apple IAP verification request failed.',
    };
  }
}

async function verifyGooglePlayPurchase(
  input: VerifyStorePurchaseInput,
  sku: StoreSkuDefinition,
  fetchImpl: typeof fetch
): Promise<VerifyStorePurchaseResult> {
  const rawServiceAccount = getEnvVar('GOOGLE_PLAY_SERVICE_ACCOUNT_JSON');
  if (!rawServiceAccount) {
    return {
      verified: false,
      configured: false,
      platform: 'android',
      sku,
      transactionId: input.transactionId,
      reason:
        'Google Play verification credentials (GOOGLE_PLAY_SERVICE_ACCOUNT_JSON) are not configured.',
    };
  }

  let parsed: GoogleServiceAccount;
  try {
    parsed = JSON.parse(rawServiceAccount) as GoogleServiceAccount;
  } catch {
    return {
      verified: false,
      configured: false,
      platform: 'android',
      sku,
      transactionId: input.transactionId,
      reason: 'GOOGLE_PLAY_SERVICE_ACCOUNT_JSON is not valid JSON.',
    };
  }

  const clientEmail = typeof parsed.client_email === 'string' ? parsed.client_email.trim() : '';
  const privateKeyPem = typeof parsed.private_key === 'string' ? parsed.private_key.trim() : '';
  const tokenUri =
    typeof parsed.token_uri === 'string' && parsed.token_uri.trim()
      ? parsed.token_uri.trim()
      : GOOGLE_OAUTH_TOKEN_URL;

  if (!clientEmail || !privateKeyPem) {
    return {
      verified: false,
      configured: false,
      platform: 'android',
      sku,
      transactionId: input.transactionId,
      reason: 'GOOGLE_PLAY_SERVICE_ACCOUNT_JSON is missing client_email or private_key.',
    };
  }

  const purchaseToken = input.purchaseToken?.trim();
  if (!purchaseToken) {
    return {
      verified: false,
      configured: true,
      platform: 'android',
      sku,
      transactionId: input.transactionId,
      reason: 'Missing Android purchaseToken for Google Play IAP verification.',
    };
  }

  try {
    const assertion = await createGooglePlayJwt({ clientEmail, privateKeyPem, tokenUri });
    if (!assertion) {
      return {
        verified: false,
        configured: false,
        platform: 'android',
        sku,
        transactionId: input.transactionId,
        reason: 'WebCrypto RSA signing is unavailable for Google Play OAuth verification.',
      };
    }

    const tokenRes = await fetchImpl(tokenUri, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }).toString(),
    });
    if (!tokenRes.ok) {
      return {
        verified: false,
        configured: true,
        platform: 'android',
        sku,
        transactionId: input.transactionId,
        reason: `Google OAuth2 token exchange failed (HTTP ${tokenRes.status}).`,
      };
    }

    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    const accessToken = tokenJson.access_token?.trim();
    if (!accessToken) {
      return {
        verified: false,
        configured: true,
        platform: 'android',
        sku,
        transactionId: input.transactionId,
        reason: 'Google OAuth2 response did not include an access_token.',
      };
    }

    const playUrl = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${STORE_APP_BUNDLE_ID}/purchases/subscriptionsv2/tokens/${encodeURIComponent(
      purchaseToken
    )}`;
    const playRes = await fetchImpl(playUrl, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!playRes.ok) {
      return {
        verified: false,
        configured: true,
        platform: 'android',
        sku,
        transactionId: input.transactionId,
        reason: `Google Play subscriptionsv2 lookup failed (HTTP ${playRes.status}).`,
      };
    }

    const subData = (await playRes.json()) as GoogleSubscriptionV2Response;
    if (subData.packageName && subData.packageName !== STORE_APP_BUNDLE_ID) {
      return {
        verified: false,
        configured: true,
        platform: 'android',
        sku,
        transactionId: input.transactionId,
        reason: 'Google Play subscription packageName does not match com.tukubi.app.',
      };
    }

    const activeStates = new Set([
      'SUBSCRIPTION_STATE_ACTIVE',
      'SUBSCRIPTION_STATE_IN_GRACE_PERIOD',
    ]);
    if (!subData.subscriptionState || !activeStates.has(subData.subscriptionState)) {
      return {
        verified: false,
        configured: true,
        platform: 'android',
        sku,
        transactionId: input.transactionId,
        reason: `Google Play subscription is not active (${subData.subscriptionState || 'unknown'}).`,
      };
    }

    const lineItem = Array.isArray(subData.lineItems)
      ? subData.lineItems.find((item) => item.productId === sku.productId)
      : undefined;
    if (!lineItem) {
      return {
        verified: false,
        configured: true,
        platform: 'android',
        sku,
        transactionId: input.transactionId,
        reason: 'Matching Google Play SKU not found in subscription lineItems.',
      };
    }

    let expiresAt: string | undefined;
    if (lineItem.expiryTime) {
      const expiryMs = Date.parse(lineItem.expiryTime);
      if (!Number.isFinite(expiryMs) || expiryMs <= Date.now()) {
        return {
          verified: false,
          configured: true,
          platform: 'android',
          sku,
          transactionId: input.transactionId,
          reason: 'Google Play subscription has expired.',
        };
      }
      expiresAt = new Date(expiryMs).toISOString();
    }

    const canonicalTransactionId = subData.latestOrderId?.trim() || input.transactionId;
    if (subData.latestOrderId && subData.latestOrderId.trim() !== input.transactionId) {
      return {
        verified: false,
        configured: true,
        platform: 'android',
        sku,
        transactionId: input.transactionId,
        reason: 'Google Play latestOrderId does not match transactionId.',
      };
    }

    const tokenFingerprint = await computeStoreTokenFingerprint('android', purchaseToken);
    const environment: 'production' | 'sandbox' = subData.testPurchaseContext
      ? 'sandbox'
      : 'production';

    return {
      verified: true,
      configured: true,
      platform: 'android',
      sku,
      transactionId: input.transactionId,
      canonicalTransactionId,
      tokenFingerprint,
      expiresAt,
      environment,
    };
  } catch (err: unknown) {
    return {
      verified: false,
      configured: true,
      platform: 'android',
      sku,
      transactionId: input.transactionId,
      reason:
        err instanceof Error ? err.message : 'Google Play IAP verification failed.',
    };
  }
}

/**
 * Verifies a mobile Apple App Store or Google Play digital subscription purchase fail-closed.
 */
export async function verifyStorePurchase(
  input: VerifyStorePurchaseInput
): Promise<VerifyStorePurchaseResult> {
  const sku = resolveStoreSku(input.productId);
  if (!sku) {
    return {
      verified: false,
      configured: true,
      platform: input.platform,
      sku: null,
      transactionId: input.transactionId,
      reason: `Unknown store SKU: ${input.productId}`,
    };
  }

  const policyDecision = new PaymentPolicyEngine().decide({
    countryIso: '*',
    platform: input.platform,
    productType: 'digital_subscription',
    amountMinor: sku.amountMinor,
    currency: sku.currency,
  });
  const expectedProvider = input.platform === 'ios' ? 'apple_pay' : 'google_pay';
  if (
    !policyDecision.compliant ||
    !policyDecision.permittedProviders.includes(expectedProvider)
  ) {
    return {
      verified: false,
      configured: true,
      platform: input.platform,
      sku,
      transactionId: input.transactionId,
      reason: policyDecision.reason || 'Store payment route is not compliant.',
    };
  }

  const fetchImpl = input.fetchFn || (typeof fetch === 'function' ? fetch : null);
  if (!fetchImpl) {
    return {
      verified: false,
      configured: false,
      platform: input.platform,
      sku,
      transactionId: input.transactionId,
      reason: 'HTTP fetch runtime unavailable for store verification.',
    };
  }

  if (input.platform === 'ios') {
    return verifyApplePurchase(input, sku, fetchImpl);
  }
  return verifyGooglePlayPurchase(input, sku, fetchImpl);
}
