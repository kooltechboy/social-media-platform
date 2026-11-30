/**
 * Sanitizes client-supplied returnUrl / cancelUrl against the current request origin
 * and configured NEXT_PUBLIC_APP_URL to prevent open-redirect / phishing URL injection.
 */
export function sanitizeReturnUrl(
  rawUrl: unknown,
  fallbackUrl: string,
  requestOrigin: string
): string {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return fallbackUrl;
  }

  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return fallbackUrl;
  }

  const allowedOrigins = new Set<string>();
  try {
    allowedOrigins.add(new URL(requestOrigin).origin);
  } catch {
    // ignore malformed requestOrigin
  }

  const appUrl =
    typeof process !== 'undefined' ? process.env?.NEXT_PUBLIC_APP_URL?.trim() : undefined;
  if (appUrl) {
    try {
      allowedOrigins.add(new URL(appUrl).origin);
    } catch {
      // ignore malformed NEXT_PUBLIC_APP_URL
    }
  }

  try {
    const parsed =
      trimmed.startsWith('/') && !trimmed.startsWith('//')
        ? new URL(trimmed, requestOrigin)
        : new URL(trimmed);

    if (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      allowedOrigins.has(parsed.origin)
    ) {
      return parsed.toString();
    }
  } catch {
    return fallbackUrl;
  }

  return fallbackUrl;
}

/**
 * Ensures intentId is always attached to a checkout returnUrl without clobbering
 * existing query parameters.
 */
export function mergeIntentIdIntoReturnUrl(returnUrl: string, intentId: string): string {
  const url = new URL(returnUrl);
  url.searchParams.set('intentId', intentId);
  return url.toString();
}
