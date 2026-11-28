import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  getDeviceCapabilitySupport,
  queryPermissionState,
  queryAllPermissionStates,
  getCurrentPosition,
  watchPosition,
  requestCameraStream,
  switchCameraStream,
  stopMediaStream,
  shareContent,
  triggerHaptic,
  getPermissionRecoveryInstructions,
} from '../../apps/web/src/lib/pwa/permissions';
import {
  urlBase64ToUint8Array,
  serializePushSubscription,
  savePushSubscription,
  deletePushSubscription,
  listUserPushSubscriptions,
} from '../../apps/web/src/lib/pwa/pushSubscription';

describe('TUKUBI PWA Hardware Capabilities, Permissions & Web Push Suite', () => {
  const root = path.resolve(__dirname, '../..');
  const webRoot = path.join(root, 'apps/web');

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // ===========================================================================
  // 1. SSR Safety & Capability Detection
  // ===========================================================================
  describe('1. SSR & Hydration Safety', () => {
    it('returns safe false capability defaults when window/navigator are undefined', () => {
      vi.stubGlobal('window', undefined);
      vi.stubGlobal('navigator', undefined);

      const support = getDeviceCapabilitySupport();
      expect(support.geolocation).toBe(false);
      expect(support.camera).toBe(false);
      expect(support.notifications).toBe(false);
      expect(support.share).toBe(false);
      expect(support.vibrate).toBe(false);
      expect(support.standalone).toBe(false);
    });

    it('gracefully returns unsupported permissions state during SSR', async () => {
      vi.stubGlobal('window', undefined);
      vi.stubGlobal('navigator', undefined);

      expect(await queryPermissionState('geolocation')).toBe('unsupported');
      expect(await queryPermissionState('notifications')).toBe('unsupported');
    });
  });

  // ===========================================================================
  // 2. Permissions API Queries & Safari Fallback
  // ===========================================================================
  describe('2. Permissions Query & Recovery Instructions', () => {
    it('handles navigator.permissions.query states and catches Safari camera TypeError gracefully', async () => {
      const mockQuery = vi.fn(async ({ name }: { name: string }) => {
        if (name === 'geolocation') return { state: 'granted' };
        throw new TypeError(`Unsupported permission name: ${name}`);
      });

      vi.stubGlobal('window', {
        Notification: { permission: 'default' },
        PushManager: function PushManager() {},
        matchMedia: vi.fn().mockReturnValue({ matches: false }),
      });
      vi.stubGlobal('navigator', {
        permissions: { query: mockQuery },
        geolocation: { getCurrentPosition: vi.fn() },
        mediaDevices: { getUserMedia: vi.fn() },
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) Safari/604.1',
        platform: 'iPhone',
        maxTouchPoints: 5,
      });

      const states = await queryAllPermissionStates();
      expect(states.geolocation).toBe('granted');
      expect(states.camera).toBe('prompt'); // caught TypeError safely
      expect(states.notifications).toBe('prompt'); // mapped from 'default'
    });

    it('provides actionable recovery instructions tailored by platform', () => {
      const iosSteps = getPermissionRecoveryInstructions('notifications', 'ios-safari');
      expect(iosSteps.some((s) => s.includes('Add to Home Screen'))).toBe(true);

      const androidSteps = getPermissionRecoveryInstructions('geolocation', 'android-chrome');
      expect(androidSteps.some((s) => s.includes('Location'))).toBe(true);
    });
  });

  // ===========================================================================
  // 3. Geolocation Wrapper & Watch Teardown
  // ===========================================================================
  describe('3. High-Accuracy Geolocation & Unmount Cleanup', () => {
    it('calls getCurrentPosition with enableHighAccuracy: true and resolves coordinates', async () => {
      const mockGetCurrent = vi.fn((success) => {
        success({
          coords: {
            latitude: 18.0179,
            longitude: -76.8099,
            accuracy: 12,
            altitude: null,
            altitudeAccuracy: null,
            heading: null,
            speed: null,
          },
          timestamp: 1700000000000,
        });
      });

      vi.stubGlobal('navigator', {
        geolocation: { getCurrentPosition: mockGetCurrent },
      });

      const result = await getCurrentPosition();
      expect(mockGetCurrent).toHaveBeenCalledWith(
        expect.any(Function),
        expect.any(Function),
        expect.objectContaining({ enableHighAccuracy: true })
      );
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.coords.latitude).toBeCloseTo(18.0179, 4);
        expect(result.coords.longitude).toBeCloseTo(-76.8099, 4);
      }
    });

    it('returns recovery instructions when geolocation permission is denied', async () => {
      const mockGetCurrent = vi.fn((_success, error) => {
        error({ code: 1, message: 'User denied Geolocation' });
      });

      vi.stubGlobal('navigator', {
        userAgent: 'Chrome',
        geolocation: { getCurrentPosition: mockGetCurrent },
      });

      const result = await getCurrentPosition();
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.code).toBe('PERMISSION_DENIED');
        expect(result.recoverySteps.length).toBeGreaterThan(0);
      }
    });

    it('clears watchPosition cleanly on teardown', () => {
      const mockClearWatch = vi.fn();
      const mockWatch = vi.fn((onSuccess) => {
        onSuccess({
          coords: {
            latitude: 10.6549,
            longitude: -61.5019,
            accuracy: 8,
            altitude: null,
            altitudeAccuracy: null,
            heading: null,
            speed: null,
          },
          timestamp: 1700000001000,
        });
        return 42;
      });

      vi.stubGlobal('navigator', {
        geolocation: { watchPosition: mockWatch, clearWatch: mockClearWatch },
      });

      const updates: number[] = [];
      const stop = watchPosition((pos) => updates.push(pos.coords.latitude));
      expect(updates).toHaveLength(1);

      stop();
      stop(); // idempotent second call
      expect(mockClearWatch).toHaveBeenCalledTimes(1);
      expect(mockClearWatch).toHaveBeenCalledWith(42);
    });
  });

  // ===========================================================================
  // 4. Camera Capture, FacingMode Switching & Hardware Lock Cleanup
  // ===========================================================================
  describe('4. Camera & Media Stream Lifecycle', () => {
    it('stops all tracks before switching camera facingMode', async () => {
      const stopFirst = vi.fn();
      const firstStream = {
        getTracks: () => [{ stop: stopFirst }],
      } as unknown as MediaStream;

      const secondStream = {
        getTracks: () => [{ stop: vi.fn() }],
      } as unknown as MediaStream;

      const getUserMedia = vi.fn(async () => secondStream);
      vi.stubGlobal('navigator', {
        mediaDevices: { getUserMedia },
      });

      const switched = await switchCameraStream(firstStream, 'user');
      expect(stopFirst).toHaveBeenCalledTimes(1);
      expect(getUserMedia).toHaveBeenCalledWith({
        video: expect.objectContaining({ facingMode: { ideal: 'user' } }),
        audio: false,
      });
      expect(switched.ok).toBe(true);

      stopMediaStream(secondStream);
    });

    it('returns classified error when camera permission is denied', async () => {
      const deniedError = new Error('Permission denied');
      deniedError.name = 'NotAllowedError';
      vi.stubGlobal('navigator', {
        userAgent: 'Chrome',
        mediaDevices: {
          getUserMedia: vi.fn().mockRejectedValue(deniedError),
        },
      });

      const res = await requestCameraStream({ facingMode: 'environment' });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe('PERMISSION_DENIED');
        expect(res.recoverySteps.length).toBeGreaterThan(0);
      }
    });
  });

  // ===========================================================================
  // 5. Web Share API + Clipboard Fallback & Vibration
  // ===========================================================================
  describe('5. Web Share Fallback & Haptic Feedback', () => {
    it('uses navigator.share when supported and handles AbortError gracefully', async () => {
      const shareMock = vi.fn().mockResolvedValue(undefined);
      vi.stubGlobal('window', { location: { href: 'https://www.tukubi.com/explore' } });
      vi.stubGlobal('navigator', { share: shareMock });

      const res = await shareContent({ title: 'TUKUBI', url: 'https://www.tukubi.com' });
      expect(res).toEqual({ ok: true, method: 'web-share' });

      const abortErr = new Error('Share canceled');
      abortErr.name = 'AbortError';
      shareMock.mockRejectedValueOnce(abortErr);
      const cancelRes = await shareContent({ title: 'TUKUBI' });
      expect(cancelRes).toEqual({ ok: false, method: 'web-share', cancelled: true });
    });

    it('falls back to clipboard.writeText when navigator.share is unavailable', async () => {
      const writeText = vi.fn().mockResolvedValue(undefined);
      vi.stubGlobal('window', { location: { href: 'https://www.tukubi.com' } });
      vi.stubGlobal('navigator', { clipboard: { writeText } });

      const res = await shareContent({ title: 'TUKUBI', url: 'https://www.tukubi.com/reels' });
      expect(res).toEqual({ ok: true, method: 'clipboard' });
      expect(writeText).toHaveBeenCalledWith('TUKUBI — https://www.tukubi.com/reels');
    });

    it('triggers navigator.vibrate and respects prefers-reduced-motion', () => {
      const vibrate = vi.fn().mockReturnValue(true);
      vi.stubGlobal('window', {
        matchMedia: vi.fn().mockReturnValue({ matches: false }),
      });
      vi.stubGlobal('navigator', { vibrate });

      expect(triggerHaptic('success')).toBe(true);
      expect(vibrate).toHaveBeenCalledWith([15, 40, 25]);

      vi.stubGlobal('window', {
        matchMedia: vi.fn().mockReturnValue({ matches: true }),
      });
      expect(triggerHaptic('medium')).toBe(false);
    });
  });

  // ===========================================================================
  // 6. Web Push VAPID Conversion & Supabase Subscription Helper
  // ===========================================================================
  describe('6. Web Push VAPID & Supabase Persistence', () => {
    it('decodes URL-safe base64 VAPID key into a Uint8Array', () => {
      const p256Bytes = new Uint8Array(65);
      p256Bytes[0] = 0x04;
      for (let i = 1; i < 65; i += 1) p256Bytes[i] = i;
      const sampleBase64Url = Buffer.from(p256Bytes).toString('base64url');
      const bytes = urlBase64ToUint8Array(sampleBase64Url);
      expect(bytes).toBeInstanceOf(Uint8Array);
      expect(bytes.length).toBe(65); // Uncompressed P-256 public key
      expect(bytes[0]).toBe(0x04);
      expect(bytes[64]).toBe(64);
    });

    it('serializes a PushSubscription and upserts/deletes/lists in Supabase', async () => {
      const fakeSubscription = {
        endpoint: 'https://fcm.googleapis.com/fcm/send/sample-token',
        expirationTime: null,
        toJSON: () => ({
          endpoint: 'https://fcm.googleapis.com/fcm/send/sample-token',
          expirationTime: null,
          keys: {
            p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
            auth: 'tBHItJI5svbpez7KI4CCXg',
          },
        }),
      } as unknown as PushSubscription;

      const serialized = serializePushSubscription(fakeSubscription);
      expect(serialized.endpoint).toBe('https://fcm.googleapis.com/fcm/send/sample-token');
      expect(serialized.keys.p256dh).toBeTruthy();
      expect(serialized.keys.auth).toBeTruthy();

      const upsertMock = vi.fn().mockResolvedValue({ error: null });
      const eqDeleteEndpointMock = vi.fn().mockResolvedValue({ error: null });
      const eqDeleteUserMock = vi.fn().mockReturnValue({ eq: eqDeleteEndpointMock });
      const deleteMock = vi.fn().mockReturnValue({ eq: eqDeleteUserMock });
      const orderMock = vi.fn().mockResolvedValue({ data: [{ id: 'sub-1', endpoint: serialized.endpoint }], error: null });
      const eqActiveMock = vi.fn().mockReturnValue({ order: orderMock });
      const eqSelectUserMock = vi.fn().mockReturnValue({ eq: eqActiveMock });
      const selectMock = vi.fn().mockReturnValue({ eq: eqSelectUserMock });

      const fakeSupabase = {
        from: vi.fn(() => ({
          upsert: upsertMock,
          delete: deleteMock,
          select: selectMock,
        })),
      } as any;

      const saveRes = await savePushSubscription(fakeSupabase, 'user-123', fakeSubscription);
      expect(saveRes).toEqual({ ok: true });
      expect(upsertMock).toHaveBeenCalledWith(
        expect.objectContaining({
          user_id: 'user-123',
          endpoint: serialized.endpoint,
          p256dh: serialized.keys.p256dh,
          auth: serialized.keys.auth,
          is_active: true,
        }),
        { onConflict: 'user_id,endpoint' }
      );

      const listRes = await listUserPushSubscriptions(fakeSupabase, 'user-123');
      expect(listRes.subscriptions).toHaveLength(1);

      const delRes = await deletePushSubscription(fakeSupabase, 'user-123', serialized.endpoint);
      expect(delRes).toEqual({ ok: true });
      expect(eqDeleteEndpointMock).toHaveBeenCalledWith('endpoint', serialized.endpoint);
    });
  });

  // ===========================================================================
  // 7. Infrastructure, Migration, Safe Areas & Store Coexistence
  // ===========================================================================
  describe('7. Production PWA Configuration & RLS Verification', () => {
    it('verifies layout.tsx includes viewportFit cover and black-translucent Apple status bar', () => {
      const layoutContent = fs.readFileSync(path.join(webRoot, 'src/app/layout.tsx'), 'utf-8');
      expect(layoutContent).toContain("viewportFit: 'cover'");
      expect(layoutContent).toContain("statusBarStyle: 'black-translucent'");
      expect(layoutContent).toContain('capable: true');
    });

    it('verifies next.config.js permits geolocation for self alongside camera and microphone', () => {
      const nextConfig = fs.readFileSync(path.join(webRoot, 'next.config.js'), 'utf-8');
      expect(nextConfig).toContain('camera=(self), microphone=(self), geolocation=(self)');
    });

    it('verifies globals.css defines env(safe-area-inset-*) utilities', () => {
      const css = fs.readFileSync(path.join(webRoot, 'src/app/globals.css'), 'utf-8');
      expect(css).toContain('env(safe-area-inset-top');
      expect(css).toContain('env(safe-area-inset-bottom');
      expect(css).toContain('.h-safe-b');
    });

    it('verifies sw.js implements NetworkFirst, StaleWhileRevalidate, push, and notificationclick', () => {
      const sw = fs.readFileSync(path.join(webRoot, 'public/sw.js'), 'utf-8');
      expect(sw).toContain('networkFirstPublicData');
      expect(sw).toContain('staleWhileRevalidate');
      expect(sw).toContain("self.addEventListener('push'");
      expect(sw).toContain("self.addEventListener('notificationclick'");
      expect(sw).toContain('self.clients.openWindow');
    });

    it('verifies PWAInstallPrompt.tsx covers Chromium CTA, iOS Safari guide, and store coexistence', () => {
      const promptPath = path.join(webRoot, 'src/components/pwa/PWAInstallPrompt.tsx');
      expect(fs.existsSync(promptPath)).toBe(true);
      const content = fs.readFileSync(promptPath, 'utf-8');
      expect(content).toContain('Install Tukubi App');
      expect(content).toContain('Add to Home Screen');
      expect(content).toContain('Google Play');
      expect(content).toContain('Apple App Store');
    });

    it('verifies migration 00123_user_push_subscriptions.sql enforces RLS and owner policies', () => {
      const migPath = path.join(root, 'supabase/migrations/00123_user_push_subscriptions.sql');
      expect(fs.existsSync(migPath)).toBe(true);
      const sql = fs.readFileSync(migPath, 'utf-8');
      expect(sql).toContain('ENABLE ROW LEVEL SECURITY');
      expect(sql).toContain('auth.uid() = user_id');
      expect(sql).toContain('UNIQUE (user_id, endpoint)');
      expect(sql).toContain('SET search_path = public, pg_temp');
    });
  });
});
