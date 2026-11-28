/**
 * TUKUBI Web Push Subscription Manager (VAPID + Supabase)
 * Handles VAPID key conversion, PushManager subscription lifecycle,
 * and persisting/deleting PushSubscription JSON records in Supabase (`user_push_subscriptions`).
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  detectDeviceBrowserFamily,
  requestNotificationPermission,
  type PermissionStatusState,
} from './permissions';

export interface SerializedPushSubscription {
  endpoint: string;
  expirationTime: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
}

export interface StoredPushSubscriptionRow {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  subscription: SerializedPushSubscription;
  platform: string | null;
  user_agent: string | null;
  is_active: boolean;
  last_used_at: string;
  created_at: string;
  updated_at: string;
}

export interface EnablePushResult {
  ok: boolean;
  permission: PermissionStatusState;
  subscription?: SerializedPushSubscription;
  error?: string;
}

/**
 * Converts a URL-safe base64 VAPID public key into an ArrayBuffer-backed Uint8Array
 * compatible with `PushManager.subscribe({ applicationServerKey })`.
 */
export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const cleaned = base64String.trim();
  const padding = '='.repeat((4 - (cleaned.length % 4)) % 4);
  const base64 = (cleaned + padding).replace(/-/g, '+').replace(/_/g, '/');

  let rawData: string;
  if (typeof window !== 'undefined' && typeof window.atob === 'function') {
    rawData = window.atob(base64);
  } else {
    rawData = Buffer.from(base64, 'base64').toString('binary');
  }

  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function arrayBufferToBase64Url(buffer: ArrayBuffer | null): string {
  if (!buffer) return '';
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 =
    typeof window !== 'undefined' && typeof window.btoa === 'function'
      ? window.btoa(binary)
      : Buffer.from(binary, 'binary').toString('base64');
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Extracts a clean, JSON-serializable PushSubscription payload ready for Supabase storage.
 */
export function serializePushSubscription(
  subscription: PushSubscription
): SerializedPushSubscription {
  const json = typeof subscription.toJSON === 'function' ? subscription.toJSON() : {};
  const p256dh =
    json.keys?.p256dh ||
    (typeof subscription.getKey === 'function'
      ? arrayBufferToBase64Url(subscription.getKey('p256dh'))
      : '');
  const auth =
    json.keys?.auth ||
    (typeof subscription.getKey === 'function'
      ? arrayBufferToBase64Url(subscription.getKey('auth'))
      : '');

  if (!subscription.endpoint || !p256dh || !auth) {
    throw new Error('PushSubscription is missing required endpoint or encryption keys.');
  }

  return {
    endpoint: subscription.endpoint,
    expirationTime: subscription.expirationTime ?? json.expirationTime ?? null,
    keys: {
      p256dh,
      auth,
    },
  };
}

/**
 * Resolves the active Service Worker registration without hanging if none is active yet.
 */
async function getReadyServiceWorkerRegistration(
  timeoutMs = 5000
): Promise<ServiceWorkerRegistration | null> {
  if (
    typeof window === 'undefined' ||
    typeof navigator === 'undefined' ||
    !('serviceWorker' in navigator)
  ) {
    return null;
  }

  const existing = await navigator.serviceWorker.getRegistration('/');
  if (existing?.active) {
    return existing;
  }

  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
  ]);
}

/**
 * Retrieves the current browser PushSubscription if one exists.
 */
export async function getExistingPushSubscription(): Promise<PushSubscription | null> {
  if (typeof window === 'undefined' || !('PushManager' in window)) {
    return null;
  }

  try {
    const registration = await getReadyServiceWorkerRegistration(2500);
    if (!registration?.pushManager) return null;
    return await registration.pushManager.getSubscription();
  } catch {
    return null;
  }
}

/**
 * Subscribes the browser to Web Push using the configured VAPID public key.
 * Must be triggered from a user gesture when requesting Notification permission.
 */
export async function subscribeToWebPush(
  vapidPublicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
): Promise<EnablePushResult> {
  if (typeof window === 'undefined' || !('Notification' in window) || !('PushManager' in window)) {
    return {
      ok: false,
      permission: 'unsupported',
      error: 'Web Push notifications are not supported in this browser.',
    };
  }

  const permission = await requestNotificationPermission();
  if (permission !== 'granted') {
    return {
      ok: false,
      permission,
      error:
        permission === 'denied'
          ? 'Notification permission was denied in browser settings.'
          : 'Notification permission prompt was dismissed.',
    };
  }

  if (!vapidPublicKey || !vapidPublicKey.trim()) {
    return {
      ok: false,
      permission,
      error: 'NEXT_PUBLIC_VAPID_PUBLIC_KEY is not configured for Web Push.',
    };
  }

  let registration = await getReadyServiceWorkerRegistration();
  if (!registration && 'serviceWorker' in navigator) {
    try {
      registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      registration = (await getReadyServiceWorkerRegistration()) || registration;
    } catch {
      registration = null;
    }
  }

  if (!registration?.pushManager) {
    return {
      ok: false,
      permission,
      error: 'Service Worker is not active yet. Enable or reload the app in production mode.',
    };
  }

  try {
    const existing = await registration.pushManager.getSubscription();
    if (existing) {
      return {
        ok: true,
        permission,
        subscription: serializePushSubscription(existing),
      };
    }

    const applicationServerKey = urlBase64ToUint8Array(vapidPublicKey);
    const created = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey,
    });

    return {
      ok: true,
      permission,
      subscription: serializePushSubscription(created),
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to subscribe to Web Push.';
    return {
      ok: false,
      permission,
      error: message,
    };
  }
}

/**
 * Persists a serialized PushSubscription into Supabase (`public.user_push_subscriptions`).
 */
export async function savePushSubscription(
  supabase: SupabaseClient,
  userId: string,
  subscription: PushSubscription | SerializedPushSubscription,
  metadata?: { platform?: string; userAgent?: string }
): Promise<{ ok: boolean; error?: string }> {
  if (!userId) {
    return { ok: false, error: 'Authenticated userId is required to save push subscription.' };
  }

  const serialized =
    'toJSON' in subscription
      ? serializePushSubscription(subscription)
      : subscription;

  if (!serialized.endpoint || !serialized.keys?.p256dh || !serialized.keys?.auth) {
    return { ok: false, error: 'Invalid PushSubscription payload.' };
  }

  const now = new Date().toISOString();
  const resolvedPlatform = metadata?.platform || detectDeviceBrowserFamily();
  const resolvedUa =
    metadata?.userAgent ||
    (typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 500) : null);

  const { error } = await supabase.from('user_push_subscriptions').upsert(
    {
      user_id: userId,
      endpoint: serialized.endpoint,
      p256dh: serialized.keys.p256dh,
      auth: serialized.keys.auth,
      subscription: serialized,
      platform: resolvedPlatform,
      user_agent: resolvedUa,
      is_active: true,
      last_used_at: now,
    },
    { onConflict: 'user_id,endpoint' }
  );

  if (error) {
    return { ok: false, error: error.message };
  }

  return { ok: true };
}

/**
 * Deletes a user's PushSubscription from Supabase (`user_push_subscriptions`)
 * and unsubscribes the browser PushManager subscription if present.
 */
export async function deletePushSubscription(
  supabase: SupabaseClient,
  userId: string,
  endpoint?: string
): Promise<{ ok: boolean; error?: string }> {
  if (!userId) {
    return { ok: false, error: 'Authenticated userId is required to delete push subscription.' };
  }

  let targetEndpoint = endpoint;

  if (typeof window !== 'undefined' && 'PushManager' in window) {
    const existing = await getExistingPushSubscription();
    if (existing) {
      if (!targetEndpoint) {
        targetEndpoint = existing.endpoint;
      }
      if (!endpoint || existing.endpoint === endpoint) {
        try {
          await existing.unsubscribe();
        } catch {
          // Proceed to remove server record even if browser unsubscribe fails
        }
      }
    }
  }

  let query = supabase.from('user_push_subscriptions').delete().eq('user_id', userId);
  if (targetEndpoint) {
    query = query.eq('endpoint', targetEndpoint);
  }

  const { error } = await query;
  if (error) {
    return { ok: false, error: error.message };
  }

  return { ok: true };
}

/**
 * Lists active Web Push subscriptions stored for the authenticated user.
 */
export async function listUserPushSubscriptions(
  supabase: SupabaseClient,
  userId: string
): Promise<{ subscriptions: StoredPushSubscriptionRow[]; error?: string }> {
  if (!userId) {
    return { subscriptions: [], error: 'Authenticated userId is required.' };
  }

  const { data, error } = await supabase
    .from('user_push_subscriptions')
    .select('*')
    .eq('user_id', userId)
    .eq('is_active', true)
    .order('updated_at', { ascending: false });

  if (error) {
    return { subscriptions: [], error: error.message };
  }

  return { subscriptions: (data ?? []) as StoredPushSubscriptionRow[] };
}
