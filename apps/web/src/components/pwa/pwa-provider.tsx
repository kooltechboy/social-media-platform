'use client';

import React, { createContext, useContext } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { usePwaInstall, type PwaPlatformInfo, type InstallOutcome } from '../../lib/pwa/use-pwa-install';
import { PWAInstallPrompt } from './PWAInstallPrompt';
import { IosInstallModal } from './ios-install-modal';

interface PwaContextValue {
  isReady: boolean;
  isStandalone: boolean;
  isInstalled: boolean;
  isInstallable: boolean;
  isDismissed: boolean;
  platform: PwaPlatformInfo;
  hasNativePrompt: boolean;
  updateAvailable: boolean;
  isUpdating: boolean;
  swRegistration: ServiceWorkerRegistration | null;
  promptInstall: () => Promise<InstallOutcome>;
  dismissPrompt: () => void;
  applyUpdate: () => void;
  dismissUpdate: () => void;
}

const PwaContext = createContext<PwaContextValue | null>(null);

export function usePwa() {
  const ctx = useContext(PwaContext);
  if (!ctx) {
    throw new Error('usePwa must be used within a PwaProvider');
  }
  return ctx;
}

export function PwaProvider({ children }: { children: React.ReactNode }) {
  const pwa = usePwaInstall();

  const contextValue: PwaContextValue = {
    isReady: pwa.isReady,
    isStandalone: pwa.isStandalone,
    isInstalled: pwa.isInstalled,
    isInstallable: pwa.isInstallable,
    isDismissed: pwa.isDismissed,
    platform: pwa.platform,
    hasNativePrompt: pwa.hasNativePrompt,
    updateAvailable: pwa.updateAvailable,
    isUpdating: pwa.isUpdating,
    swRegistration: pwa.swRegistration,
    promptInstall: pwa.promptInstall,
    dismissPrompt: pwa.dismissPrompt,
    applyUpdate: pwa.applyUpdate,
    dismissUpdate: pwa.dismissUpdate,
  };

  return (
    <PwaContext.Provider value={contextValue}>
      {children}

      {/* Service Worker Instant Update Toast Prompt */}
      {pwa.updateAvailable && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-[max(1rem,env(safe-area-inset-top,0px))] right-3 sm:right-6 z-50 max-w-sm w-[calc(100vw-1.5rem)] sm:w-full animate-fadeIn"
        >
          <div className="bg-[#0D1628]/95 backdrop-blur-xl border border-[#00C2A8]/35 rounded-2xl p-3.5 sm:p-4 shadow-2xl shadow-black/80 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#00C2A8]/15 border border-[#00C2A8]/30 flex items-center justify-center shrink-0 text-[#00C2A8]">
                <RefreshCw
                  className={`w-4 h-4 ${pwa.isUpdating ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#F8FAFC] truncate">
                  TUKUBI Update Ready
                </p>
                <p className="text-[11px] text-[#94A3B8] truncate">
                  Refresh to load the latest features.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={pwa.isUpdating}
                onClick={pwa.applyUpdate}
                className="px-3 py-2 rounded-xl tk-btn-primary text-xs font-bold min-h-[38px] cursor-pointer disabled:opacity-50"
              >
                {pwa.isUpdating ? 'Updating…' : 'Update'}
              </button>
              <button
                type="button"
                onClick={pwa.dismissUpdate}
                aria-label="Dismiss update notification"
                className="p-2 rounded-xl text-[#94A3B8] hover:text-white hover:bg-white/[0.08] min-w-[38px] min-h-[38px] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cross-Platform Install Prompt with Native Store Coexistence */}
      <PWAInstallPrompt
        isInstallable={pwa.isInstallable}
        isInstalled={pwa.isInstalled}
        isStandalone={pwa.isStandalone}
        isDismissed={pwa.isDismissed}
        hasNativePrompt={pwa.hasNativePrompt}
        platform={pwa.platform}
        onInstall={pwa.promptInstall}
        onDismiss={pwa.dismissPrompt}
        onOpenIosGuide={() => {
          void pwa.promptInstall();
        }}
      />

      {/* iOS Step-by-Step Guidance Sheet */}
      <IosInstallModal
        isOpen={pwa.showIosModal}
        onClose={pwa.closeIosModal}
      />
    </PwaContext.Provider>
  );
}
