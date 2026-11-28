/**
 * TUKUBI — Production-Grade Service Worker
 * Version: tukubi-pwa-v1.0.0-r2
 *
 * Caching & Security Architecture:
 * - Precaches core app shell assets, brand icons, manifest, and /offline fallback
 * - Network-First for HTML navigation requests (with /offline fallback)
 * - Network-First for non-sensitive public Supabase REST reads (NEVER caches auth tokens or session payloads)
 * - Stale-While-Revalidate for static assets, fonts, and media
 * - Strict Network-Only bypass for /api/, /auth/, Supabase Auth, Authorization headers, and payment routes
 * - Rich Web Push (`push`) and safe same-origin deep-link (`notificationclick`) handlers
 * - Instant lifecycle handoff via SKIP_WAITING message + clients.claim()
 */

const CACHE_VERSION = 'tukubi-pwa-v1.0.0-r2';
const STATIC_CACHE_NAME = `tukubi-static-${CACHE_VERSION}`;
const MEDIA_CACHE_NAME = `tukubi-media-${CACHE_VERSION}`;
const DATA_CACHE_NAME = `tukubi-data-${CACHE_VERSION}`;
const ACTIVE_CACHES = new Set([STATIC_CACHE_NAME, MEDIA_CACHE_NAME, DATA_CACHE_NAME]);
const OFFLINE_FALLBACK_URL = '/offline';

// Core app shell & public static assets to precache during install
const PRECACHE_ASSETS = [
  OFFLINE_FALLBACK_URL,
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-192.png',
  '/icons/apple-touch-icon.png',
  '/icons/icon.svg',
  '/favicon.svg',
  '/brand/tukubi-emblem.png',
  '/terms',
  '/privacy',
];

/**
 * Stale-While-Revalidate strategy:
 * Serves cached response immediately when available while refreshing in the background.
 */
async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cachedResponse = await cache.match(request);

  const networkPromise = fetch(request)
    .then((networkResponse) => {
      if (
        networkResponse &&
        networkResponse.status === 200 &&
        (networkResponse.type === 'basic' || networkResponse.type === 'cors')
      ) {
        cache.put(request, networkResponse.clone()).catch(() => {});
      }
      return networkResponse;
    })
    .catch(() => null);

  if (cachedResponse) {
    return { response: cachedResponse, revalidatePromise: networkPromise };
  }

  const freshResponse = await networkPromise;
  if (freshResponse) {
    return { response: freshResponse, revalidatePromise: Promise.resolve(null) };
  }

  return {
    response: new Response('Asset unavailable offline', { status: 504, statusText: 'Gateway Timeout' }),
    revalidatePromise: Promise.resolve(null),
  };
}

/**
 * Network-First strategy for public Supabase REST calls (never stores auth-bearing responses).
 */
async function networkFirstPublicData(request, cacheName, timeoutMs = 4500) {
  const cache = await caches.open(cacheName);
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const fetchInit = controller ? { signal: controller.signal } : undefined;
    const networkResponse = await fetch(request, fetchInit);
    if (timer) clearTimeout(timer);

    // Double-check response is cache-safe (200 OK, not private/no-store)
    const cacheControl = (networkResponse.headers.get('cache-control') || '').toLowerCase();
    const isPrivate = cacheControl.includes('no-store') || cacheControl.includes('private');

    if (networkResponse && networkResponse.ok && !isPrivate) {
      cache.put(request, networkResponse.clone()).catch(() => {});
    }
    return networkResponse;
  } catch (_err) {
    if (timer) clearTimeout(timer);
    const cachedResponse = await cache.match(request);
    if (cachedResponse) {
      return cachedResponse;
    }
    throw _err;
  }
}

// Install Event: resiliently pre-cache core shell assets
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE_NAME)
      .then(async (cache) => {
        await Promise.all(
          PRECACHE_ASSETS.map((assetUrl) =>
            cache.add(assetUrl).catch((err) => {
              // Keep install resilient if an optional route returns non-200 in preview environments
              if (assetUrl === OFFLINE_FALLBACK_URL) {
                throw err;
              }
            })
          )
        );
      })
      .then(() => {
        // Auto-activate only on first install; subsequent updates prompt the user via update toast
        if (!self.registration.active) {
          return self.skipWaiting();
        }
        return undefined;
      })
      .catch((err) => {
        console.warn('[TUKUBI SW] Pre-cache warning:', err);
      })
  );
});

// Activate Event: prune old caches and claim clients immediately
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames.map((cacheName) => {
            if (cacheName.startsWith('tukubi-') && !ACTIVE_CACHES.has(cacheName)) {
              return caches.delete(cacheName);
            }
            return Promise.resolve();
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

// Message Event: allow client-initiated skipWaiting from update toast
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// Fetch Event: route requests across Network-Only, Network-First, and Stale-While-Revalidate
self.addEventListener('fetch', (event) => {
  const request = event.request;

  // 1. Only handle GET requests
  if (request.method !== 'GET') {
    return;
  }

  const url = new URL(request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return;
  }

  const hasAuthHeader = request.headers.has('authorization') || request.headers.has('x-supabase-auth');
  const isSupabaseHost =
    url.hostname.includes('supabase.co') || url.hostname.includes('supabase.in');

  // 2. Strict Security Bypass (Network-Only):
  // - Never cache Next.js internal /api/ calls
  // - Never cache /auth/ or Supabase /auth/v1/ token/session payloads
  // - Never cache payment, Stripe, PayPal, or webhook endpoints
  // - Never cache authenticated requests carrying Authorization headers
  const isSensitiveAuthApiOrPayment =
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/auth/') ||
    url.pathname.includes('/payments/') ||
    url.pathname.includes('/stripe') ||
    url.searchParams.has('nocache') ||
    (isSupabaseHost && (url.pathname.startsWith('/auth/') || hasAuthHeader));

  if (isSensitiveAuthApiOrPayment) {
    // Network-Only: fetch directly without touching CacheStorage
    return;
  }

  // 3. Supabase Requests:
  // - Public storage assets -> Stale-While-Revalidate
  // - Public unauthenticated REST reads -> Network-First (never caching auth tokens or private session data)
  if (isSupabaseHost) {
    if (url.pathname.includes('/storage/v1/object/public/')) {
      event.respondWith(
        staleWhileRevalidate(request, MEDIA_CACHE_NAME).then(({ response, revalidatePromise }) => {
          event.waitUntil(revalidatePromise);
          return response;
        })
      );
      return;
    }

    if (url.pathname.startsWith('/rest/v1/')) {
      event.respondWith(networkFirstPublicData(request, DATA_CACHE_NAME));
      return;
    }

    // All other Supabase paths (realtime, functions, private objects) stay Network-Only
    return;
  }

  // 4. HTML Navigation Requests (Page loads and deep links):
  // Network-First with /offline fallback.
  // NEVER cache authenticated HTML to avoid stale user states across sessions.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => {
        const cache = await caches.open(STATIC_CACHE_NAME);
        const cachedOffline = await cache.match(OFFLINE_FALLBACK_URL);
        if (cachedOffline) {
          return cachedOffline;
        }
        return new Response(
          '<!DOCTYPE html><html lang="en"><body style="background:#070D1A;color:#E8EDF5;font-family:sans-serif;padding:2rem;text-align:center;"><h1>TUKUBI</h1><p>You are currently offline. Please reconnect to continue.</p></body></html>',
          {
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
            status: 503,
            statusText: 'Service Unavailable',
          }
        );
      })
    );
    return;
  }

  // 5. Static Assets, Fonts & Media (Stale-While-Revalidate):
  // - Same-origin Next.js static bundles, icons, brand media, backgrounds, manifests, fonts, and CSS/JS
  // - Google Fonts stylesheets & font files
  const isFontOrigin =
    url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  const isMediaExt = /\.(?:png|jpg|jpeg|gif|svg|ico|webp|avif|wav|mp3)$/i.test(url.pathname);
  const isStaticAsset =
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname.startsWith('/brand/') ||
    url.pathname.startsWith('/backgrounds/') ||
    url.pathname === '/manifest.webmanifest' ||
    url.pathname === '/manifest.json' ||
    /\.(?:js|css|woff2|woff|ttf)$/i.test(url.pathname) ||
    isMediaExt;

  if ((isStaticAsset && url.origin === self.location.origin) || isFontOrigin) {
    const targetCache = isMediaExt ? MEDIA_CACHE_NAME : STATIC_CACHE_NAME;
    event.respondWith(
      staleWhileRevalidate(request, targetCache).then(({ response, revalidatePromise }) => {
        event.waitUntil(revalidatePromise);
        return response;
      })
    );
  }
});

// 6. Web Push Notifications: background event listener for VAPID Web Push Protocol
self.addEventListener('push', (event) => {
  if (!event.data) {
    return;
  }

  let payload = {
    title: 'TUKUBI Caribbean Alert',
    body: 'You have a new update in your Caribbean feed.',
    icon: '/icons/icon-192.png',
    badge: '/favicon.svg',
    image: undefined,
    tag: 'tukubi-alert',
    renotify: false,
    actions: [],
    data: { url: '/notifications' },
  };

  try {
    const json = event.data.json();
    payload = {
      title: json.title || payload.title,
      body: json.body || payload.body,
      icon: json.icon || payload.icon,
      badge: json.badge || payload.badge,
      image: json.image || undefined,
      tag: json.tag || payload.tag,
      renotify: Boolean(json.renotify),
      actions: Array.isArray(json.actions)
        ? json.actions
        : Array.isArray(json.data && json.data.actions)
        ? json.data.actions
        : [],
      data: json.data || payload.data,
    };
  } catch (_e) {
    payload.body = event.data.text() || payload.body;
  }

  const notificationOptions = {
    body: payload.body,
    icon: payload.icon,
    badge: payload.badge,
    tag: payload.tag,
    renotify: payload.renotify,
    data: payload.data,
    vibrate: [100, 50, 100],
    requireInteraction: false,
    ...(payload.image ? { image: payload.image } : {}),
    ...(payload.actions && payload.actions.length > 0 ? { actions: payload.actions } : {}),
  };

  event.waitUntil(
    self.registration.showNotification(payload.title, notificationOptions)
  );
});

// 7. Notification Click: deep-link routing (same-origin guarded) and client focus/openWindow
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const notifData = event.notification.data || {};
  let rawTarget = notifData.url || '/';

  if (event.action && notifData.actionUrls && typeof notifData.actionUrls[event.action] === 'string') {
    rawTarget = notifData.actionUrls[event.action];
  }

  let safeTargetUrl = new URL('/', self.location.origin).href;
  try {
    const parsed = new URL(rawTarget, self.location.origin);
    if (parsed.origin === self.location.origin) {
      safeTargetUrl = parsed.href;
    }
  } catch (_e) {
    safeTargetUrl = new URL('/', self.location.origin).href;
  }

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if ('focus' in client) {
            return client.focus().then(() => {
              if ('navigate' in client) {
                return client.navigate(safeTargetUrl);
              }
              return client;
            });
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(safeTargetUrl);
        }
        return undefined;
      })
  );
});
