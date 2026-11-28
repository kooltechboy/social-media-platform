/**
 * TUKUBI PWA Native Hardware Permissions & Device APIs
 * SSR-safe wrappers around Permissions API, Geolocation, Camera/MediaDevices,
 * Web Notifications, Web Share (with clipboard fallback), and Haptic Vibration.
 */

export type PermissionNameType = 'geolocation' | 'camera' | 'microphone' | 'notifications';
export type PermissionStatusState = 'granted' | 'prompt' | 'denied' | 'unsupported';
export type CameraFacingMode = 'user' | 'environment';
export type HapticPreset = 'light' | 'medium' | 'heavy' | 'success' | 'warning' | 'error';

export interface DeviceCapabilitySupport {
  permissionsApi: boolean;
  geolocation: boolean;
  camera: boolean;
  microphone: boolean;
  notifications: boolean;
  pushManager: boolean;
  serviceWorker: boolean;
  share: boolean;
  clipboard: boolean;
  vibrate: boolean;
  standalone: boolean;
}

export interface GeolocationCoordinatesSnapshot {
  latitude: number;
  longitude: number;
  accuracy: number;
  altitude: number | null;
  altitudeAccuracy: number | null;
  heading: number | null;
  speed: number | null;
}

export interface GeolocationPositionResult {
  ok: true;
  coords: GeolocationCoordinatesSnapshot;
  timestamp: number;
}

export interface GeolocationErrorResult {
  ok: false;
  code: 'PERMISSION_DENIED' | 'POSITION_UNAVAILABLE' | 'TIMEOUT' | 'UNSUPPORTED';
  message: string;
  recoverySteps: string[];
}

export type GeolocationResult = GeolocationPositionResult | GeolocationErrorResult;

export interface GeolocationOptionsConfig {
  enableHighAccuracy?: boolean;
  timeout?: number;
  maximumAge?: number;
}

export interface CameraStreamOptions {
  facingMode?: CameraFacingMode;
  audio?: boolean | MediaTrackConstraints;
  videoDeviceId?: string;
  width?: number;
  height?: number;
}

export interface CameraStreamResult {
  ok: true;
  stream: MediaStream;
  facingMode: CameraFacingMode;
}

export interface CameraErrorResult {
  ok: false;
  code: 'PERMISSION_DENIED' | 'NOT_FOUND' | 'IN_USE' | 'UNSUPPORTED' | 'UNKNOWN';
  message: string;
  recoverySteps: string[];
}

export type CameraResult = CameraStreamResult | CameraErrorResult;

export interface CapturedPhotoResult {
  blob: Blob;
  file: File;
  dataUrl: string;
  width: number;
  height: number;
}

export interface SharePayload {
  title?: string;
  text?: string;
  url?: string;
  files?: File[];
}

export interface ShareResult {
  ok: boolean;
  method: 'web-share' | 'clipboard' | 'unsupported';
  cancelled?: boolean;
  error?: string;
}

const HAPTIC_PATTERNS: Record<HapticPreset, number | number[]> = {
  light: 12,
  medium: 25,
  heavy: 45,
  success: [15, 40, 25],
  warning: [30, 50, 30],
  error: [50, 40, 50, 40, 50],
};

function hasWindow(): boolean {
  return typeof window !== 'undefined';
}

function hasNavigator(): boolean {
  return typeof navigator !== 'undefined';
}

export function isRunningStandalone(): boolean {
  if (!hasWindow()) return false;
  const displayStandalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  const iosStandalone =
    hasNavigator() && (navigator as unknown as { standalone?: boolean }).standalone === true;
  return Boolean(displayStandalone || iosStandalone);
}

export function detectDeviceBrowserFamily(): 'ios-safari' | 'android-chrome' | 'desktop' {
  if (!hasNavigator()) return 'desktop';
  const ua = navigator.userAgent || '';
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (isIOS) return 'ios-safari';
  if (/Android/i.test(ua)) return 'android-chrome';
  return 'desktop';
}

/**
 * Inspects available hardware and PWA capabilities safely (SSR-safe).
 */
export function getDeviceCapabilitySupport(): DeviceCapabilitySupport {
  if (!hasWindow() || !hasNavigator()) {
    return {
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
  }

  const hasMediaDevices = Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function');

  return {
    permissionsApi: Boolean(navigator.permissions && typeof navigator.permissions.query === 'function'),
    geolocation: Boolean(navigator.geolocation && typeof navigator.geolocation.getCurrentPosition === 'function'),
    camera: hasMediaDevices,
    microphone: hasMediaDevices,
    notifications: 'Notification' in window,
    pushManager: 'PushManager' in window,
    serviceWorker: 'serviceWorker' in navigator,
    share: typeof navigator.share === 'function',
    clipboard: Boolean(navigator.clipboard && typeof navigator.clipboard.writeText === 'function'),
    vibrate: typeof navigator.vibrate === 'function',
    standalone: isRunningStandalone(),
  };
}

/**
 * Provides clear user recovery steps when a browser/OS permission is denied or blocked.
 */
export function getPermissionRecoveryInstructions(
  capability: PermissionNameType,
  browserFamily: 'ios-safari' | 'android-chrome' | 'desktop' = detectDeviceBrowserFamily()
): string[] {
  const labelMap: Record<PermissionNameType, string> = {
    geolocation: 'Location',
    camera: 'Camera',
    microphone: 'Microphone',
    notifications: 'Notifications',
  };
  const label = labelMap[capability];

  if (browserFamily === 'ios-safari') {
    if (capability === 'notifications') {
      return [
        'On iPhone or iPad, first add TUKUBI to your Home Screen via Safari Share → "Add to Home Screen".',
        'Open the installed TUKUBI app from your Home Screen.',
        'If previously denied, go to iOS Settings → Notifications → TUKUBI and turn on Allow Notifications.',
      ];
    }
    return [
      `Open iOS Settings → Privacy & Security → ${capability === 'geolocation' ? 'Location Services → Safari Websites' : label}.`,
      `Allow ${label} access while using the app or website.`,
      'Return to TUKUBI and tap the retry button.',
    ];
  }

  if (browserFamily === 'android-chrome') {
    return [
      'Tap the lock or tune icon next to the TUKUBI address bar (or open Android App Info if installed).',
      `Open Permissions → ${label} and select "Allow".`,
      'Reload or tap retry in TUKUBI to activate.',
    ];
  }

  return [
    'Click the lock or site-settings icon to the left of the browser address bar.',
    `Change ${label} from "Block" to "Allow".`,
    'Refresh the page or click retry to apply the updated permission.',
  ];
}

function mapNotificationPermission(perm: NotificationPermission): PermissionStatusState {
  if (perm === 'granted') return 'granted';
  if (perm === 'denied') return 'denied';
  return 'prompt';
}

/**
 * Safely queries `navigator.permissions` without crashing on unsupported browsers (Safari/Firefox).
 */
export async function queryPermissionState(
  name: PermissionNameType
): Promise<PermissionStatusState> {
  if (!hasWindow() || !hasNavigator()) return 'unsupported';

  const support = getDeviceCapabilitySupport();
  if (name === 'geolocation' && !support.geolocation) return 'unsupported';
  if (name === 'camera' && !support.camera) return 'unsupported';
  if (name === 'microphone' && !support.microphone) return 'unsupported';
  if (name === 'notifications') {
    if (!support.notifications) return 'unsupported';
    return mapNotificationPermission(window.Notification.permission);
  }

  if (!support.permissionsApi) {
    return 'prompt';
  }

  try {
    const status = await navigator.permissions.query({
      name: name as PermissionName,
    });
    if (status.state === 'granted' || status.state === 'denied' || status.state === 'prompt') {
      return status.state;
    }
    return 'prompt';
  } catch {
    // Safari and Firefox throw TypeError for certain PermissionName values (e.g., 'camera'/'microphone')
    return 'prompt';
  }
}

export async function queryAllPermissionStates(): Promise<
  Record<PermissionNameType, PermissionStatusState>
> {
  const [geolocation, camera, microphone, notifications] = await Promise.all([
    queryPermissionState('geolocation'),
    queryPermissionState('camera'),
    queryPermissionState('microphone'),
    queryPermissionState('notifications'),
  ]);

  return { geolocation, camera, microphone, notifications };
}

/**
 * Subscribes to live `PermissionStatus.onchange` updates where supported.
 */
export async function subscribePermissionChange(
  name: PermissionNameType,
  onChange: (nextState: PermissionStatusState) => void
): Promise<() => void> {
  if (!hasNavigator() || !navigator.permissions?.query) {
    return () => {};
  }

  try {
    const status = await navigator.permissions.query({ name: name as PermissionName });
    const handler = () => {
      onChange(status.state);
    };
    status.addEventListener?.('change', handler);
    return () => {
      status.removeEventListener?.('change', handler);
    };
  } catch {
    return () => {};
  }
}

// ============================================================================
// 1. GPS & High-Accuracy Geolocation
// ============================================================================

function toGeolocationError(err: { code?: number; message?: string }): GeolocationErrorResult {
  if (err.code === 1) {
    return {
      ok: false,
      code: 'PERMISSION_DENIED',
      message: 'Location access was denied or blocked by browser settings.',
      recoverySteps: getPermissionRecoveryInstructions('geolocation'),
    };
  }
  if (err.code === 2) {
    return {
      ok: false,
      code: 'POSITION_UNAVAILABLE',
      message: 'Location signal is currently unavailable. Verify GPS/location services are enabled.',
      recoverySteps: getPermissionRecoveryInstructions('geolocation'),
    };
  }
  if (err.code === 3) {
    return {
      ok: false,
      code: 'TIMEOUT',
      message: 'Location request timed out before acquiring a high-accuracy fix.',
      recoverySteps: [
        'Move to an area with clearer GPS/Wi-Fi signal and try again.',
        'Ensure Location Services are enabled on your device.',
      ],
    };
  }
  return {
    ok: false,
    code: 'POSITION_UNAVAILABLE',
    message: err.message || 'Unable to retrieve your current location.',
    recoverySteps: getPermissionRecoveryInstructions('geolocation'),
  };
}

function snapshotPosition(pos: GeolocationPosition): GeolocationPositionResult {
  return {
    ok: true,
    coords: {
      latitude: pos.coords.latitude,
      longitude: pos.coords.longitude,
      accuracy: pos.coords.accuracy,
      altitude: pos.coords.altitude,
      altitudeAccuracy: pos.coords.altitudeAccuracy,
      heading: pos.coords.heading,
      speed: pos.coords.speed,
    },
    timestamp: pos.timestamp,
  };
}

/**
 * High-accuracy one-shot geolocation wrapper (must be triggered by explicit user gesture).
 */
export function getCurrentPosition(
  options: GeolocationOptionsConfig = {}
): Promise<GeolocationResult> {
  if (!hasNavigator() || !navigator.geolocation) {
    return Promise.resolve({
      ok: false,
      code: 'UNSUPPORTED',
      message: 'Geolocation is not supported in this browser or context.',
      recoverySteps: [
        'Ensure TUKUBI is opened over HTTPS in a modern browser.',
      ],
    });
  }

  const resolvedOptions: PositionOptions = {
    enableHighAccuracy: options.enableHighAccuracy ?? true,
    timeout: options.timeout ?? 12000,
    maximumAge: options.maximumAge ?? 0,
  };

  return new Promise((resolve) => {
    let settled = false;
    // Extra safety timeout guard in case a WebView never invokes the native error callback
    const safetyTimer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(toGeolocationError({ code: 3 }));
      }
    }, resolvedOptions.timeout! + 1500);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (settled) return;
        settled = true;
        clearTimeout(safetyTimer);
        resolve(snapshotPosition(position));
      },
      (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(safetyTimer);
        resolve(toGeolocationError(error));
      },
      resolvedOptions
    );
  });
}

/**
 * Continuous high-accuracy geolocation watcher returning a clean teardown function.
 */
export function watchPosition(
  onUpdate: (result: GeolocationPositionResult) => void,
  onError?: (error: GeolocationErrorResult) => void,
  options: GeolocationOptionsConfig = {}
): () => void {
  if (!hasNavigator() || !navigator.geolocation) {
    onError?.({
      ok: false,
      code: 'UNSUPPORTED',
      message: 'Geolocation is not supported in this browser.',
      recoverySteps: ['Open TUKUBI over HTTPS on a location-capable device.'],
    });
    return () => {};
  }

  const watchId = navigator.geolocation.watchPosition(
    (position) => {
      onUpdate(snapshotPosition(position));
    },
    (error) => {
      onError?.(toGeolocationError(error));
    },
    {
      enableHighAccuracy: options.enableHighAccuracy ?? true,
      timeout: options.timeout ?? 15000,
      maximumAge: options.maximumAge ?? 5000,
    }
  );

  let cleaned = false;
  return () => {
    if (cleaned) return;
    cleaned = true;
    try {
      navigator.geolocation.clearWatch(watchId);
    } catch {
      // Ignore cleanup errors
    }
  };
}

// ============================================================================
// 2. Camera & Media Capture
// ============================================================================

/**
 * Stops every track on a MediaStream to guarantee hardware locks are released.
 */
export function stopMediaStream(stream: MediaStream | null | undefined): void {
  if (!stream) return;
  try {
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // Ignore individual track stop errors
      }
    });
  } catch {
    // Ignore stream inspection errors
  }
}

function classifyCameraError(err: unknown): CameraErrorResult {
  const error = err as { name?: string; message?: string };
  const name = error?.name || '';

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return {
      ok: false,
      code: 'PERMISSION_DENIED',
      message: 'Camera access was denied. Enable camera permissions to capture photos, QR codes, or video.',
      recoverySteps: getPermissionRecoveryInstructions('camera'),
    };
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
    return {
      ok: false,
      code: 'NOT_FOUND',
      message: 'No matching camera device was found on this device.',
      recoverySteps: [
        'Ensure a camera is connected and not disabled in device privacy settings.',
        'Switch camera lens or upload media from your device library.',
      ],
    };
  }
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
    return {
      ok: false,
      code: 'IN_USE',
      message: 'The camera hardware is currently in use by another app or browser tab.',
      recoverySteps: [
        'Close other video call or camera apps and retry.',
      ],
    };
  }

  return {
    ok: false,
    code: 'UNKNOWN',
    message: error?.message || 'Unable to access camera hardware.',
    recoverySteps: getPermissionRecoveryInstructions('camera'),
  };
}

/**
 * Acquires a camera MediaStream supporting rear ('environment') and front ('user') switching.
 */
export async function requestCameraStream(
  options: CameraStreamOptions = {}
): Promise<CameraResult> {
  const facingMode: CameraFacingMode = options.facingMode ?? 'environment';

  if (!hasNavigator() || !navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    return {
      ok: false,
      code: 'UNSUPPORTED',
      message: 'Camera capture requires HTTPS and a browser supporting MediaDevices.',
      recoverySteps: ['Open TUKUBI over HTTPS in Safari, Chrome, Edge, or Brave.'],
    };
  }

  const videoConstraints: MediaTrackConstraints = options.videoDeviceId
    ? { deviceId: { exact: options.videoDeviceId } }
    : {
        facingMode: { ideal: facingMode },
        width: { ideal: options.width ?? 1280 },
        height: { ideal: options.height ?? 720 },
      };

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: videoConstraints,
      audio: options.audio ?? false,
    });
    return { ok: true, stream, facingMode };
  } catch (err) {
    return classifyCameraError(err);
  }
}

/**
 * Releases any active camera stream before switching between front ('user') and rear ('environment') lenses.
 */
export async function switchCameraStream(
  currentStream: MediaStream | null | undefined,
  nextFacingMode: CameraFacingMode,
  options: Omit<CameraStreamOptions, 'facingMode'> = {}
): Promise<CameraResult> {
  stopMediaStream(currentStream);
  return requestCameraStream({ ...options, facingMode: nextFacingMode });
}

/**
 * Captures a still JPEG/PNG frame from an active HTMLVideoElement for photo or QR scanning.
 */
export async function capturePhotoFromVideo(
  videoElement: HTMLVideoElement,
  options: { mimeType?: 'image/jpeg' | 'image/png'; quality?: number; mirror?: boolean } = {}
): Promise<CapturedPhotoResult | null> {
  if (!hasWindow() || typeof document === 'undefined') return null;

  const width = videoElement.videoWidth || 1280;
  const height = videoElement.videoHeight || 720;
  if (width <= 0 || height <= 0) return null;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  if (options.mirror) {
    ctx.translate(width, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(videoElement, 0, 0, width, height);

  const mimeType = options.mimeType ?? 'image/jpeg';
  const quality = options.quality ?? 0.92;
  const dataUrl = canvas.toDataURL(mimeType, quality);

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((result) => resolve(result), mimeType, quality);
  });
  if (!blob) return null;

  const ext = mimeType === 'image/png' ? 'png' : 'jpg';
  const file = new File([blob], `tukubi-capture-${Date.now()}.${ext}`, { type: mimeType });

  return { blob, file, dataUrl, width, height };
}

// ============================================================================
// 3. Notifications Permission (Strictly User-Gesture Driven)
// ============================================================================

export async function requestNotificationPermission(): Promise<PermissionStatusState> {
  if (!hasWindow() || !('Notification' in window)) {
    return 'unsupported';
  }

  try {
    const result = await window.Notification.requestPermission();
    return mapNotificationPermission(result);
  } catch {
    return 'denied';
  }
}

// ============================================================================
// 4. Web Share API with Clipboard Fallback
// ============================================================================

export async function shareContent(payload: SharePayload): Promise<ShareResult> {
  if (!hasWindow() || !hasNavigator()) {
    return { ok: false, method: 'unsupported', error: 'Sharing is unavailable during SSR.' };
  }

  const shareUrl = payload.url || window.location.href;
  const shareText = payload.text || payload.title || '';

  if (typeof navigator.share === 'function') {
    const canShareFiles =
      !payload.files ||
      payload.files.length === 0 ||
      (typeof navigator.canShare === 'function' && navigator.canShare({ files: payload.files }));

    if (canShareFiles) {
      try {
        await navigator.share({
          title: payload.title,
          text: payload.text,
          url: shareUrl,
          ...(payload.files && payload.files.length > 0 ? { files: payload.files } : {}),
        });
        return { ok: true, method: 'web-share' };
      } catch (err) {
        const error = err as { name?: string; message?: string };
        if (error?.name === 'AbortError') {
          return { ok: false, method: 'web-share', cancelled: true };
        }
        // Fall through to clipboard fallback on non-abort errors (e.g., NotAllowedError on desktop)
      }
    }
  }

  const clipboardText = [shareText, shareUrl].filter(Boolean).join(' — ');

  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(clipboardText || shareUrl);
      return { ok: true, method: 'clipboard' };
    } catch {
      // Fall through to execCommand fallback
    }
  }

  if (typeof document !== 'undefined') {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = clipboardText || shareUrl;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const copied = document.execCommand('copy');
      document.body.removeChild(textarea);
      if (copied) {
        return { ok: true, method: 'clipboard' };
      }
    } catch {
      // Ignore fallback error
    }
  }

  return {
    ok: false,
    method: 'unsupported',
    error: 'Neither Web Share nor Clipboard access is available in this browser.',
  };
}

// ============================================================================
// 5. Vibration / Haptic Feedback Utility
// ============================================================================

export function triggerHaptic(pattern: HapticPreset | number | number[] = 'light'): boolean {
  if (!hasWindow() || !hasNavigator() || typeof navigator.vibrate !== 'function') {
    return false;
  }

  // Respect user reduced-motion preferences
  if (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return false;
  }

  const resolvedPattern = typeof pattern === 'string' ? HAPTIC_PATTERNS[pattern] : pattern;
  try {
    return Boolean(navigator.vibrate(resolvedPattern));
  } catch {
    return false;
  }
}
