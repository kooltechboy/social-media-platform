'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import {
  getDeviceCapabilitySupport,
  queryAllPermissionStates,
  queryPermissionState,
  subscribePermissionChange,
  getCurrentPosition,
  watchPosition,
  requestCameraStream,
  switchCameraStream,
  stopMediaStream,
  capturePhotoFromVideo,
  shareContent,
  triggerHaptic,
  getPermissionRecoveryInstructions,
  type PermissionNameType,
  type PermissionStatusState,
  type DeviceCapabilitySupport,
  type GeolocationCoordinatesSnapshot,
  type GeolocationOptionsConfig,
  type CameraFacingMode,
  type CameraStreamOptions,
  type CapturedPhotoResult,
  type SharePayload,
  type ShareResult,
  type HapticPreset,
} from '../lib/pwa/permissions';
import {
  getExistingPushSubscription,
  subscribeToWebPush,
  savePushSubscription,
  deletePushSubscription,
  serializePushSubscription,
  type SerializedPushSubscription,
} from '../lib/pwa/pushSubscription';
import { createSupabaseBrowserClient } from '../lib/supabase/browser';

const INITIAL_SUPPORT: DeviceCapabilitySupport = {
  permissionsApi: false,
  geolocation: false,
  camera: false,
  microphone: false,
  notifications: false,
  pushManager: false,
  serviceWorker: false,
  share: false,
  clipboard: false,
  vibrate: false,
  standalone: false,
};

const INITIAL_PERMISSIONS: Record<PermissionNameType, PermissionStatusState> = {
  geolocation: 'prompt',
  camera: 'prompt',
  microphone: 'prompt',
  notifications: 'prompt',
};

export interface UseDeviceCapabilitiesOptions {
  /** Optional authenticated user ID for persisting Web Push subscriptions in Supabase. */
  userId?: string | null;
}

export function useDeviceCapabilities(options: UseDeviceCapabilitiesOptions = {}) {
  const { userId } = options;

  const [isHydrated, setIsHydrated] = useState(false);
  const [support, setSupport] = useState<DeviceCapabilitySupport>(INITIAL_SUPPORT);
  const [permissions, setPermissions] = useState<Record<PermissionNameType, PermissionStatusState>>(
    INITIAL_PERMISSIONS
  );

  // Geolocation state
  const [geoPosition, setGeoPosition] = useState<GeolocationCoordinatesSnapshot | null>(null);
  const [geoTimestamp, setGeoTimestamp] = useState<number | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [geoRecoverySteps, setGeoRecoverySteps] = useState<string[]>([]);
  const [geoLoading, setGeoLoading] = useState(false);
  const [isWatchingLocation, setIsWatchingLocation] = useState(false);
  const stopWatchRef = useRef<(() => void) | null>(null);

  // Camera state
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState<CameraFacingMode>('environment');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraRecoverySteps, setCameraRecoverySteps] = useState<string[]>([]);
  const [cameraLoading, setCameraLoading] = useState(false);
  const cameraStreamRef = useRef<MediaStream | null>(null);

  // Push Notification state
  const [pushSubscription, setPushSubscription] = useState<SerializedPushSubscription | null>(null);
  const [pushLoading, setPushLoading] = useState(false);
  const [pushError, setPushError] = useState<string | null>(null);
  const [pushRecoverySteps, setPushRecoverySteps] = useState<string[]>([]);

  const refreshPermissions = useCallback(async () => {
    const next = await queryAllPermissionStates();
    setPermissions(next);
    return next;
  }, []);

  const refreshPushState = useCallback(async () => {
    const existing = await getExistingPushSubscription();
    if (existing) {
      try {
        setPushSubscription(serializePushSubscription(existing));
      } catch {
        setPushSubscription(null);
      }
    } else {
      setPushSubscription(null);
    }
    const notifPerm = await queryPermissionState('notifications');
    setPermissions((prev) => ({ ...prev, notifications: notifPerm }));
  }, []);

  // Initialize browser capabilities and permission listeners strictly inside useEffect (SSR-safe)
  useEffect(() => {
    if (typeof window === 'undefined') return;

    setSupport(getDeviceCapabilitySupport());
    setIsHydrated(true);

    let cancelled = false;
    const unsubscribers: Array<() => void> = [];

    void (async () => {
      const states = await queryAllPermissionStates();
      if (!cancelled) {
        setPermissions(states);
      }

      const existingSub = await getExistingPushSubscription();
      if (!cancelled && existingSub) {
        try {
          setPushSubscription(serializePushSubscription(existingSub));
        } catch {
          setPushSubscription(null);
        }
      }

      const names: PermissionNameType[] = ['geolocation', 'camera', 'microphone', 'notifications'];
      for (const name of names) {
        const unsub = await subscribePermissionChange(name, (nextState) => {
          if (!cancelled) {
            setPermissions((prev) => ({ ...prev, [name]: nextState }));
          }
        });
        if (cancelled) {
          unsub();
        } else {
          unsubscribers.push(unsub);
        }
      }
    })();

    return () => {
      cancelled = true;
      unsubscribers.forEach((unsub) => unsub());
    };
  }, []);

  // Clean unmount teardown for active geolocation watcher and camera hardware stream tracks
  useEffect(() => {
    return () => {
      if (stopWatchRef.current) {
        stopWatchRef.current();
        stopWatchRef.current = null;
      }
      if (cameraStreamRef.current) {
        stopMediaStream(cameraStreamRef.current);
        cameraStreamRef.current = null;
      }
    };
  }, []);

  // ============================================================================
  // Geolocation Actions (User-Gesture Driven)
  // ============================================================================

  const requestLocation = useCallback(
    async (geoOptions: GeolocationOptionsConfig = {}) => {
      setGeoLoading(true);
      setGeoError(null);
      setGeoRecoverySteps([]);

      const result = await getCurrentPosition({
        enableHighAccuracy: true,
        ...geoOptions,
      });

      setGeoLoading(false);

      if (result.ok) {
        setGeoPosition(result.coords);
        setGeoTimestamp(result.timestamp);
        setPermissions((prev) => ({ ...prev, geolocation: 'granted' }));
      } else {
        setGeoError(result.message);
        setGeoRecoverySteps(result.recoverySteps);
        if (result.code === 'PERMISSION_DENIED') {
          setPermissions((prev) => ({ ...prev, geolocation: 'denied' }));
        }
      }

      return result;
    },
    []
  );

  const stopWatchingLocation = useCallback(() => {
    if (stopWatchRef.current) {
      stopWatchRef.current();
      stopWatchRef.current = null;
    }
    setIsWatchingLocation(false);
  }, []);

  const startWatchingLocation = useCallback(
    (geoOptions: GeolocationOptionsConfig = {}) => {
      stopWatchingLocation();
      setGeoError(null);
      setGeoRecoverySteps([]);
      setIsWatchingLocation(true);

      const stop = watchPosition(
        (pos) => {
          setGeoPosition(pos.coords);
          setGeoTimestamp(pos.timestamp);
          setGeoError(null);
          setPermissions((prev) => ({ ...prev, geolocation: 'granted' }));
        },
        (err) => {
          setGeoError(err.message);
          setGeoRecoverySteps(err.recoverySteps);
          if (err.code === 'PERMISSION_DENIED') {
            setPermissions((prev) => ({ ...prev, geolocation: 'denied' }));
            stopWatchingLocation();
          }
        },
        { enableHighAccuracy: true, ...geoOptions }
      );

      stopWatchRef.current = stop;
      return stop;
    },
    [stopWatchingLocation]
  );

  // ============================================================================
  // Camera Actions (Explicit Track Cleanup & FacingMode Switching)
  // ============================================================================

  const stopCamera = useCallback(() => {
    if (cameraStreamRef.current) {
      stopMediaStream(cameraStreamRef.current);
      cameraStreamRef.current = null;
    }
    setCameraStream(null);
  }, []);

  const startCamera = useCallback(
    async (cameraOptions: CameraStreamOptions = {}) => {
      setCameraLoading(true);
      setCameraError(null);
      setCameraRecoverySteps([]);

      // Always release prior hardware stream first
      if (cameraStreamRef.current) {
        stopMediaStream(cameraStreamRef.current);
        cameraStreamRef.current = null;
        setCameraStream(null);
      }

      const targetFacing = cameraOptions.facingMode ?? facingMode;
      const result = await requestCameraStream({ ...cameraOptions, facingMode: targetFacing });

      setCameraLoading(false);

      if (result.ok) {
        cameraStreamRef.current = result.stream;
        setCameraStream(result.stream);
        setFacingMode(result.facingMode);
        setPermissions((prev) => ({ ...prev, camera: 'granted' }));
      } else {
        setCameraError(result.message);
        setCameraRecoverySteps(result.recoverySteps);
        if (result.code === 'PERMISSION_DENIED') {
          setPermissions((prev) => ({ ...prev, camera: 'denied' }));
        }
      }

      return result;
    },
    [facingMode]
  );

  const switchCamera = useCallback(
    async (
      nextFacing?: CameraFacingMode,
      cameraOptions: Omit<CameraStreamOptions, 'facingMode'> = {}
    ) => {
      const targetFacing: CameraFacingMode =
        nextFacing ?? (facingMode === 'environment' ? 'user' : 'environment');

      setCameraLoading(true);
      setCameraError(null);
      setCameraRecoverySteps([]);

      const result = await switchCameraStream(
        cameraStreamRef.current,
        targetFacing,
        cameraOptions
      );

      setCameraLoading(false);

      if (result.ok) {
        cameraStreamRef.current = result.stream;
        setCameraStream(result.stream);
        setFacingMode(result.facingMode);
        setPermissions((prev) => ({ ...prev, camera: 'granted' }));
      } else {
        cameraStreamRef.current = null;
        setCameraStream(null);
        setCameraError(result.message);
        setCameraRecoverySteps(result.recoverySteps);
      }

      return result;
    },
    [facingMode]
  );

  const capturePhoto = useCallback(
    async (
      videoElement: HTMLVideoElement,
      opts?: { mimeType?: 'image/jpeg' | 'image/png'; quality?: number; mirror?: boolean }
    ): Promise<CapturedPhotoResult | null> => {
      return capturePhotoFromVideo(videoElement, {
        mirror: opts?.mirror ?? facingMode === 'user',
        ...opts,
      });
    },
    [facingMode]
  );

  // ============================================================================
  // Web Push Notifications (User-Gesture + Supabase Sync)
  // ============================================================================

  const enablePush = useCallback(
    async (vapidPublicKey?: string) => {
      setPushLoading(true);
      setPushError(null);
      setPushRecoverySteps([]);

      const result = await subscribeToWebPush(vapidPublicKey);
      setPermissions((prev) => ({ ...prev, notifications: result.permission }));

      if (!result.ok || !result.subscription) {
        setPushLoading(false);
        setPushError(result.error || 'Could not enable push notifications.');
        if (result.permission === 'denied') {
          setPushRecoverySteps(getPermissionRecoveryInstructions('notifications'));
        }
        return result;
      }

      setPushSubscription(result.subscription);

      if (userId) {
        const supabase = createSupabaseBrowserClient();
        if (supabase) {
          const persistRes = await savePushSubscription(supabase, userId, result.subscription);
          if (!persistRes.ok) {
            setPushError(persistRes.error || 'Subscribed locally, but failed to sync to Supabase.');
          }
        }
      }

      setPushLoading(false);
      return result;
    },
    [userId]
  );

  const disablePush = useCallback(async () => {
    setPushLoading(true);
    setPushError(null);

    const endpoint = pushSubscription?.endpoint;
    const supabase = createSupabaseBrowserClient();

    if (userId && supabase) {
      const res = await deletePushSubscription(supabase, userId, endpoint);
      if (!res.ok) {
        setPushError(res.error || 'Failed to remove push subscription from Supabase.');
        setPushLoading(false);
        return res;
      }
    } else if (typeof window !== 'undefined' && 'PushManager' in window) {
      const existing = await getExistingPushSubscription();
      if (existing) {
        await existing.unsubscribe().catch(() => {});
      }
    }

    setPushSubscription(null);
    setPushLoading(false);
    return { ok: true };
  }, [pushSubscription?.endpoint, userId]);

  // ============================================================================
  // Web Share & Haptic Vibration
  // ============================================================================

  const share = useCallback(async (payload: SharePayload): Promise<ShareResult> => {
    return shareContent(payload);
  }, []);

  const vibrate = useCallback(
    (pattern: HapticPreset | number | number[] = 'light'): boolean => {
      return triggerHaptic(pattern);
    },
    []
  );

  return {
    isHydrated,
    support,
    permissions,
    refreshPermissions,
    geolocation: {
      position: geoPosition,
      timestamp: geoTimestamp,
      error: geoError,
      recoverySteps: geoRecoverySteps,
      isLoading: geoLoading,
      isWatching: isWatchingLocation,
      requestLocation,
      startWatching: startWatchingLocation,
      stopWatching: stopWatchingLocation,
    },
    camera: {
      stream: cameraStream,
      facingMode,
      isActive: Boolean(cameraStream),
      isLoading: cameraLoading,
      error: cameraError,
      recoverySteps: cameraRecoverySteps,
      startCamera,
      switchCamera,
      stopCamera,
      capturePhoto,
    },
    push: {
      permission: permissions.notifications,
      isSubscribed: Boolean(pushSubscription),
      subscription: pushSubscription,
      isLoading: pushLoading,
      error: pushError,
      recoverySteps: pushRecoverySteps,
      enablePush,
      disablePush,
      refreshPushState,
    },
    share,
    vibrate,
  };
}
