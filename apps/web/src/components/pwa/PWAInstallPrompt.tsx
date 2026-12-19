'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  X,
  Sparkles,
  Download,
  Share,
  PlusSquare,
  Smartphone,
  ExternalLink,
} from 'lucide-react';
import {
  trackPwaEvent,
  type PwaPlatformInfo,
  type InstallOutcome,
} from '../../lib/pwa/use-pwa-install';

export interface PWAInstallPromptProps {
  isInstallable: boolean;
  isInstalled: boolean;
  isStandalone: boolean;
  isDismissed: boolean;
  hasNativePrompt: boolean;
  platform: PwaPlatformInfo;
  onInstall: () => Promise<InstallOutcome | unknown>;
  onDismiss: () => void;
  onOpenIosGuide?: () => void;
  /** Delay before showing prompt on initial visit (ms). Defaults to 1800ms. */
  showDelayMs?: number;
}

const IOS_STORE_URL = process.env.NEXT_PUBLIC_IOS_APP_STORE_URL?.trim() || '';
const ANDROID_STORE_URL = process.env.NEXT_PUBLIC_ANDROID_PLAY_STORE_URL?.trim() || '';

export function PWAInstallPrompt({
  isInstallable,
  isInstalled,
  isStandalone,
  isDismissed,
  hasNativePrompt,
  platform,
  onInstall,
  onDismiss,
  onOpenIosGuide,
  showDelayMs = 1800,
}: PWAInstallPromptProps) {
  const [isVisible, setIsVisible] = useState(false);
  const [isInstalling, setIsInstalling] = useState(false);
  const [showManualHint, setShowManualHint] = useState(false);

  const isIosSafari = platform.isIOS && platform.isSafari;

  const isMobileDevice = platform.isAndroid || platform.isIOS;
  const shouldOfferPrompt = isInstallable || isMobileDevice;

  useEffect(() => {
    // Suppress permanently if already installed or running in standalone display mode,
    // or temporarily if dismissed within the 7-day localStorage cooldown.
    if (!shouldOfferPrompt || isInstalled || isStandalone || isDismissed) {
      setIsVisible(false);
      return;
    }

    const timer = setTimeout(() => {
      setIsVisible(true);
      trackPwaEvent('pwa_install_prompt_shown', {
        platform: isIosSafari ? 'ios-safari' : platform.isAndroid ? 'android' : 'desktop',
      });
    }, showDelayMs);

    return () => clearTimeout(timer);
  }, [shouldOfferPrompt, isInstalled, isStandalone, isDismissed, isIosSafari, platform.isAndroid, showDelayMs]);

  if (!isVisible) return null;

  const handleInstall = async () => {
    setIsInstalling(true);
    try {
      const outcome = await onInstall();
      if (outcome === 'unsupported') {
        setShowManualHint(true);
      }
    } finally {
      setIsInstalling(false);
    }
  };

  const handleDismiss = () => {
    setIsVisible(false);
    onDismiss();
  };

  return (
    <aside
      aria-label="Install Tukubi App"
      className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] md:bottom-6 right-3 sm:right-6 z-40 max-w-sm w-[calc(100vw-1.5rem)] sm:w-full animate-slideUp pointer-events-auto"
    >
      <div className="relative bg-[#0D1628]/95 backdrop-blur-xl border border-white/[0.12] rounded-2xl p-4 sm:p-5 shadow-2xl shadow-black/80 space-y-3.5 overflow-hidden">
        {/* Subtle Caribbean Sunrise & Midnight Reef Ambient Glow */}
        <div
          aria-hidden="true"
          className="absolute -top-6 -right-6 w-36 h-36 bg-gradient-to-br from-[#00C2A8]/15 via-[#0EA5E9]/15 to-[#F4AE45]/10 rounded-full blur-2xl pointer-events-none"
        />

        {/* Header & Dismiss Action */}
        <div className="flex items-start justify-between gap-3 relative z-10">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#0B1B3B] border border-[#00C2A8]/35 flex items-center justify-center shadow-md shadow-[#00C2A8]/15 shrink-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/brand/tukubi-emblem.png"
                alt=""
                aria-hidden="true"
                className="w-6 h-6 object-contain"
              />
            </div>

            <div>
              <div className="flex items-center gap-1.5">
                <h3 className="text-sm font-bold text-[#F8FAFC] tracking-tight">
                  Install TUKUBI
                </h3>
                <span className="inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-[#00C2A8]/15 text-[#00C2A8] border border-[#00C2A8]/30">
                  <Sparkles className="w-2.5 h-2.5" aria-hidden="true" /> Instant App
                </span>
              </div>
              <p className="text-[11px] text-[#94A3B8] font-medium">
                The Caribbean Connected.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Dismiss installation prompt"
            className="min-w-[44px] min-h-[44px] -mr-2 -mt-2 rounded-full text-[#94A3B8] hover:text-white hover:bg-white/[0.08] transition-colors flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Platform-Specific Guidance & Two-Option Installer (APK or PWA) */}
        {isIosSafari && !hasNativePrompt ? (
          <div className="space-y-3 relative z-10">
            <p className="text-xs text-[#C3CCDA] leading-relaxed">
              Add TUKUBI to your iPhone or iPad Home Screen for full-screen standalone access:
            </p>

            {/* Clear iOS Safari Visual Instructions */}
            <div className="rounded-xl bg-[#15213A]/85 border border-white/[0.08] p-3 space-y-2 text-[11.5px] text-[#E8EDF5]">
              <div className="flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-lg bg-[#0EA5E9]/15 border border-[#0EA5E9]/30 text-[#0EA5E9] flex items-center justify-center shrink-0">
                  <Share className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <span>
                  1. Tap the <strong className="text-white">Share</strong> button in Safari
                </span>
              </div>
              <div className="flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-lg bg-[#00C2A8]/15 border border-[#00C2A8]/30 text-[#00C2A8] flex items-center justify-center shrink-0">
                  <PlusSquare className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <span>
                  2. Scroll down and tap <strong className="text-white">&ldquo;Add to Home Screen&rdquo;</strong>
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (onOpenIosGuide) {
                    onOpenIosGuide();
                  } else {
                    void handleInstall();
                  }
                }}
                className="flex-1 flex items-center justify-center gap-1.5 tk-btn-primary font-bold text-xs py-2.5 px-4 rounded-xl transition-all cursor-pointer min-h-[44px]"
              >
                <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Install Web App (PWA)</span>
              </button>

              <Link
                href="/download"
                className="px-3 py-2.5 text-xs font-semibold text-[#00C2A8] border border-[#00C2A8]/35 hover:bg-[#00C2A8]/10 rounded-xl transition-colors min-h-[44px] inline-flex items-center justify-center"
              >
                All Options
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-3 relative z-10">
            <p className="text-xs text-[#C3CCDA] leading-relaxed">
              Choose how to install TUKUBI on this device — grab the native <strong className="text-white">Android APK</strong> or install the instant <strong className="text-white">Web App (PWA)</strong>.
            </p>

            <div className="grid grid-cols-2 gap-2 pt-0.5">
              <Link
                href="/download"
                className="flex items-center justify-center gap-1.5 bg-[#00C2A8] hover:bg-[#00D4B8] text-[#04101F] font-bold text-xs py-2.5 px-3 rounded-xl transition-all min-h-[44px]"
              >
                <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Android APK</span>
              </Link>

              <button
                type="button"
                disabled={isInstalling}
                onClick={handleInstall}
                className="flex items-center justify-center gap-1.5 tk-btn-primary font-bold text-xs py-2.5 px-3 rounded-xl transition-all disabled:opacity-50 cursor-pointer min-h-[44px]"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{isInstalling ? 'Installing…' : 'Web App (PWA)'}</span>
              </button>
            </div>
            {showManualHint && (
              <p
                role="status"
                className="text-[11px] text-[#CBD5E1] bg-[#15213A]/85 border border-[#0EA5E9]/30 rounded-lg px-2.5 py-2 leading-snug"
              >
                Open your browser menu (<strong>&#8942;</strong> or <strong>Share</strong>) and select{' '}
                <strong>Install app</strong> / <strong>Add to Home Screen</strong>.
              </p>
            )}
          </div>
        )}

        {/* Store Coexistence Note (Preserves Google Play & Apple App Store Funnels) */}
        <div className="pt-2.5 border-t border-white/[0.08] relative z-10 flex flex-col gap-1.5">
          <p className="text-[11px] text-[#94A3B8] leading-snug">
            Full native apps remain available on{' '}
            {ANDROID_STORE_URL ? (
              <a
                href={ANDROID_STORE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#0EA5E9] hover:underline font-semibold inline-flex items-center gap-0.5"
              >
                Google Play
                <ExternalLink className="w-2.5 h-2.5" aria-hidden="true" />
              </a>
            ) : (
              <Link
                href="/about#mobile-apps"
                className="text-[#0EA5E9] hover:underline font-semibold"
              >
                Google Play
              </Link>
            )}{' '}
            and the{' '}
            {IOS_STORE_URL ? (
              <a
                href={IOS_STORE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#00C2A8] hover:underline font-semibold inline-flex items-center gap-0.5"
              >
                Apple App Store
                <ExternalLink className="w-2.5 h-2.5" aria-hidden="true" />
              </a>
            ) : (
              <Link
                href="/about#mobile-apps"
                className="text-[#00C2A8] hover:underline font-semibold"
              >
                Apple App Store
              </Link>
            )}
            .
          </p>
        </div>
      </div>
    </aside>
  );
}

export default PWAInstallPrompt;
