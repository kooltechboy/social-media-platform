export interface SubscriptionCheckoutParams {
  tierId: string;
  businessSlug?: string | null;
  billingInterval?: 'monthly' | 'annual';
  origin?: string;
  returnPath?: string;
  cancelPath?: string;
}

export type SubscriptionCheckoutResult =
  | { ok: true; approvalUrl: string; providerSubscriptionId?: string }
  | { ok: false; error: string };

/**
 * Initiates a self-serve PayPal platform subscription checkout via
 * POST /api/payments/subscriptions and validates the approval redirect URL.
 */
export async function startPayPalSubscriptionCheckout(
  params: SubscriptionCheckoutParams,
  fetchImpl: typeof fetch = fetch
): Promise<SubscriptionCheckoutResult> {
  const origin =
    params.origin ?? (typeof window !== 'undefined' ? window.location.origin : '');
  const returnPath = params.returnPath ?? '/financial-center/subscriptions?status=active';
  const cancelPath = params.cancelPath ?? '/financial-center/subscriptions?status=cancelled';

  const body: Record<string, unknown> = {
    tierId: params.tierId,
    returnUrl: `${origin}${returnPath}`,
    cancelUrl: `${origin}${cancelPath}`,
  };

  if (params.businessSlug) {
    body.businessSlug = params.businessSlug;
  }
  if (params.billingInterval) {
    body.billingInterval = params.billingInterval;
  }

  try {
    const res = await fetchImpl('/api/payments/subscriptions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success || !data?.approvalUrl) {
      return {
        ok: false,
        error:
          (typeof data?.error === 'string' && data.error) ||
          'Unable to initialize PayPal subscription checkout.',
      };
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(String(data.approvalUrl));
    } catch {
      return {
        ok: false,
        error: 'Invalid PayPal approval URL.',
      };
    }

    const hostname = parsedUrl.hostname.toLowerCase();
    const isAllowedPayPalHost =
      hostname === 'paypal.com' || hostname.endsWith('.paypal.com');
    if (parsedUrl.protocol !== 'https:' || !isAllowedPayPalHost) {
      return {
        ok: false,
        error: 'Invalid PayPal approval URL.',
      };
    }

    return {
      ok: true,
      approvalUrl: parsedUrl.toString(),
      providerSubscriptionId:
        typeof data.providerSubscriptionId === 'string'
          ? data.providerSubscriptionId
          : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Network error while initializing PayPal checkout.',
    };
  }
}
