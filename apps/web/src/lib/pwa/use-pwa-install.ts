'use client';

import { useState, useEffect, useCallback, useRef } from 'react';

// Window BeforeInstallPromptEvent interface for TypeScript
export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

export interface PwaPlatformInfo {
  isIOS: boolean;
  isAndroid: boolean;
  isDesktop: boolean;
  isSafari: boolean;
  isChrome: boolean;
  isEdge: boolean;
  isFirefox: boolean;
  isBrave: boolean;
}

export type InstallOutcome = 'accepted' | 'dismissed' | 'unsupported' | 'ios-instructions';

export const DISMISSAL_STORAGE_KEY = 'tukubi_pwa_dismissed_at';
export const INSTALLED_STORAGE_KEY = 'tukubi_pwa_installed';
export const DISMISSAL_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

// Browser-safe PWA event telemetry
export function trackPwaEvent(
  eventName: string,
  properties: Record<string, string | number | boolean | null> = {}
) {
  try {
    if (typeof window !== 'undefined') {
      if (process.env.NODE_ENV !== 'production') {
        console.info(`[TUKUBI PWA Telemetry] ${eventName}`, properties);
      }

      window.dispatchEvent(
        new CustomEvent('tukubi_pwa_event', {
          detail: { eventName, properties, timestamp: new Date().toISOString() },
        })
      );
    }
  } catch {
    // Fail silently without disrupting UI
  }
}

export function detectPwaPlatform(): PwaPlatformInfo {
  if (typeof window === 'undefined') {
    return {
      isIOS: false,
      isAndroid: false,
      isDesktop: true,
      isSafari: false,
      isChrome: false,
      isEdge: false,
      isFirefox: false,
      isBrave: false,
    };
  }

  const ua = window.navigator.userAgent || '';
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const isDesktop = !isIOS && !isAndroid;

  const isEdge = /Edg\//i.test(ua);
  const isFirefox = /Firefox|FxiOS/i.test(ua);
  const isBrave = Boolean((window.navigator as unknown as { brave?: unknown }).brave);
  const isChrome = (/Chrome|CriOS/i.test(ua) || isBrave) && !isEdge;
  const isSafari = /Safari/i.test(ua) && !isChrome && !isEdge && !isFirefox;

  return {
    isIOS,
    isAndroid,
    isDesktop,
    isSafari,
    isChrome,
    isEdge,
    isFirefox,
    isBrave,
  };
}

export function checkIsStandalone(): boolean {
  if (typeof window === 'undefined') return false;

  const isStandaloneMedia =
    typeof window.matchMedia === 'function' &&
    (window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: window-controls-overlay)').matches);
  const isNavigatorStandalone =
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  const isAndroidReferrer =
    typeof document !== 'undefined' && document.referrer.includes('android-app://');

  return Boolean(isStandaloneMedia || isNavigatorStandalone || isAndroidReferrer);
}

function safeReadLocalStorage(key: string): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeWriteLocalStorage(key: string, value: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota or private-mode access errors
  }
}

function safeRemoveLocalStorage(key: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.removeItem(key);
  } catch {
    // Ignore
  }
}

export function usePwaInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isInstallable, setIsInstallable] = useState(false);
  const [platform, setPlatform] = useState<PwaPlatformInfo>({
    isIOS: false,
    isAndroid: false,
    isDesktop: true,
    isSafari: false,
    isChrome: false,
    isEdge: false,
    isFirefox: false,
    isBrave: false,
  });
  const [showIosModal, setShowIosModal] = useState(false);
  const [isDismissed, setIsDismissed] = useState(false);
  const [isReady, setIsReady] = useState(false);

  // Service Worker lifecycle & update toast state
  const [swRegistration, setSwRegistration] = useState<ServiceWorkerRegistration | null>(null);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const isReloadingRef = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const detectedPlatform = detectPwaPlatform();
    setPlatform(detectedPlatform);

    const standaloneActive = checkIsStandalone();
    setIsStandalone(standaloneActive);

    const persistedInstalled = safeReadLocalStorage(INSTALLED_STORAGE_KEY) === 'true';
    const installed = standaloneActive || persistedInstalled;
    setIsInstalled(installed);

    if (standaloneActive && !persistedInstalled) {
      safeWriteLocalStorage(INSTALLED_STORAGE_KEY, 'true');
    }

    if (installed) {
      trackPwaEvent('pwa_already_installed', {
        standalone: standaloneActive,
        platform: detectedPlatform.isIOS ? 'ios' : detectedPlatform.isAndroid ? 'android' : 'desktop',
      });
    }

    // Check 7-day dismissal cooldown
    const dismissedAt = safeReadLocalStorage(DISMISSAL_STORAGE_KEY);
    if (dismissedAt) {
      const parsedTime = parseInt(dismissedAt, 10);
      if (!Number.isNaN(parsedTime) && Date.now() - parsedTime < DISMISSAL_COOLDOWN_MS) {
        setIsDismissed(true);
      } else {
        safeRemoveLocalStorage(DISMISSAL_STORAGE_KEY);
      }
    }

    // Listen for live display-mode changes (e.g., user installs & switches to standalone)
    const mediaQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(display-mode: standalone)')
        : null;
    const handleDisplayModeChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        setIsStandalone(true);
        setIsInstalled(true);
        setIsInstallable(false);
        safeWriteLocalStorage(INSTALLED_STORAGE_KEY, 'true');
      }
    };
    mediaQuery?.addEventListener?.('change', handleDisplayModeChange);

    // Native beforeinstallprompt handler (Chromium: Chrome, Edge, Brave, Android)
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      const promptEvent = e as BeforeInstallPromptEvent;
      setDeferredPrompt(promptEvent);
      setIsInstallable(true);

      trackPwaEvent('pwa_install_prompt_available', {
        platform: detectedPlatform.isAndroid ? 'android' : 'desktop',
      });
    };

    // Native appinstalled handler
    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setIsInstalled(true);
      setIsInstallable(false);
      safeWriteLocalStorage(INSTALLED_STORAGE_KEY, 'true');
      safeRemoveLocalStorage(DISMISSAL_STORAGE_KEY);

      trackPwaEvent('pwa_install_completed', {
        platform: detectedPlatform.isIOS ? 'ios' : detectedPlatform.isAndroid ? 'android' : 'desktop',
      });
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    // iOS / iPadOS Safari is installable via Add to Home Screen if not already standalone
    if (detectedPlatform.isIOS && detectedPlatform.isSafari && !installed) {
      setIsInstallable(true);
    }

    // Register Service Worker and watch for waiting updates
    let cleanupControllerChange: (() => void) | undefined;
    let loadListenerAttached = false;

    const registerSw = () => {
      if (
        !('serviceWorker' in navigator) ||
        (process.env.NODE_ENV !== 'production' && process.env.NEXT_PUBLIC_ENABLE_SW !== 'true')
      ) {
        return;
      }

      const handleControllerChange = () => {
        if (isReloadingRef.current) return;
        isReloadingRef.current = true;
        window.location.reload();
      };

      navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);
      cleanupControllerChange = () => {
        navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      };

      navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .then((registration) => {
          setSwRegistration(registration);

          // If a new SW is already waiting to activate, surface the update toast
          if (registration.waiting) {
            setUpdateAvailable(true);
          }

          registration.addEventListener('updatefound', () => {
            const installingWorker = registration.installing;
            if (!installingWorker) return;

            installingWorker.addEventListener('statechange', () => {
              if (
                installingWorker.state === 'installed' &&
                navigator.serviceWorker.controller
              ) {
                setUpdateAvailable(true);
              }
            });
          });
        })
        .catch((err) => {
          console.warn('[TUKUBI SW] Registration failed:', err);
        });
    };

    if (typeof document !== 'undefined' && document.readyState === 'complete') {
      registerSw();
    } else {
      window.addEventListener('load', registerSw, { once: true });
      loadListenerAttached = true;
    }

    setIsReady(true);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      mediaQuery?.removeEventListener?.('change', handleDisplayModeChange);
      if (loadListenerAttached) {
        window.removeEventListener('load', registerSw);
      }
      cleanupControllerChange?.();
    };
  }, []);

  // Dismiss install prompt and activate 7-day cooldown
  const dismissPrompt = useCallback(() => {
    setIsDismissed(true);
    safeWriteLocalStorage(DISMISSAL_STORAGE_KEY, Date.now().toString());
    trackPwaEvent('pwa_install_dismissed', {
      cooldownDays: 7,
    });
  }, []);

  // Trigger installation prompt or iOS guidance
  const promptInstall = useCallback(async (): Promise<InstallOutcome> => {
    trackPwaEvent('pwa_install_clicked', {
      platform: platform.isIOS ? 'ios' : platform.isAndroid ? 'android' : 'desktop',
      hasNativePrompt: Boolean(deferredPrompt),
    });

    // 1. Native Chromium Install Prompt (Chrome, Edge, Brave, Android)
    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          setIsInstalled(true);
          setIsInstallable(false);
          setDeferredPrompt(null);
          safeWriteLocalStorage(INSTALLED_STORAGE_KEY, 'true');
          safeRemoveLocalStorage(DISMISSAL_STORAGE_KEY);
          trackPwaEvent('pwa_install_completed', { method: 'native_prompt' });
          return 'accepted';
        } else {
          dismissPrompt();
          return 'dismissed';
        }
      } catch (err) {
        console.error('[TUKUBI PWA] Prompt execution error:', err);
        return 'dismissed';
      }
    }

    // 2. iOS / iPadOS Safari Add to Home Screen Instructions
    if (platform.isIOS) {
      setShowIosModal(true);
      trackPwaEvent('pwa_ios_install_instructions_shown');
      return 'ios-instructions';
    }

    // 3. Fallback for unsupported browsers
    return 'unsupported';
  }, [deferredPrompt, platform, dismissPrompt]);

  // Apply waiting Service Worker update (skipWaiting -> controllerchange -> reload)
  const applyUpdate = useCallback(() => {
    if (!swRegistration?.waiting) {
      if (typeof window !== 'undefined') {
        window.location.reload();
      }
      return;
    }
    setIsUpdating(true);
    swRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
  }, [swRegistration]);

  const dismissUpdate = useCallback(() => {
    setUpdateAvailable(false);
  }, []);

  const closeIosModal = useCallback(() => {
    setShowIosModal(false);
  }, []);

  return {
    isReady,
    isStandalone,
    isInstalled,
    isInstallable,
    isDismissed,
    platform,
    hasNativePrompt: Boolean(deferredPrompt),
    showIosModal,
    updateAvailable,
    isUpdating,
    swRegistration,
    promptInstall,
    dismissPrompt,
    closeIosModal,
    applyUpdate,
    dismissUpdate,
  };
}
