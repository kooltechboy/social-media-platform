'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  Smartphone,
  Globe,
  Download,
  CheckCircle2,
  Copy,
  Check,
  ShieldCheck,
  ArrowLeft,
  Share,
  PlusSquare,
} from 'lucide-react';
import { usePwa } from './pwa-provider';

export interface MobileReleaseMeta {
  latest_version: string;
  latest_build_number: number;
  download_url: string | null;
  sha256_checksum: string | null;
  release_notes: string | null;
}

interface DownloadAppChooserProps {
  androidRelease: MobileReleaseMeta | null;
}

export function DownloadAppChooser({ androidRelease }: DownloadAppChooserProps) {
  const pwa = usePwa();
  const [copiedHash, setCopiedHash] = useState(false);
  const [installingPwa, setInstallingPwa] = useState(false);
  const [showManualPwaHelp, setShowManualPwaHelp] = useState(false);

  const apkUrl =
    androidRelease?.download_url || '/downloads/tukubi-android-latest.apk';
  const versionLabel = androidRelease
    ? `v${androidRelease.latest_version} (build ${androidRelease.latest_build_number})`
    : 'v1.0.0';
  const isIos = pwa.platform.isIOS;

  const handleInstallPwa = async () => {
    setInstallingPwa(true);
    try {
      const outcome = await pwa.promptInstall();
      if (outcome === 'unsupported') {
        setShowManualPwaHelp(true);
      }
    } finally {
      setInstallingPwa(false);
    }
  };

  const copyChecksum = async () => {
    if (!androidRelease?.sha256_checksum) return;
    try {
      await navigator.clipboard.writeText(androidRelease.sha256_checksum);
      setCopiedHash(true);
      setTimeout(() => setCopiedHash(false), 2000);
    } catch {
      // Clipboard unavailable in restricted contexts
    }
  };

  return (
    <main className="min-h-screen bg-[#070D1A] text-[#E8EDF5] px-4 py-8 sm:py-14">
      <div className="max-w-3xl mx-auto space-y-8">
        {/* Top Bar */}
        <div className="flex items-center justify-between gap-4">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-sm text-[#A7B3C5] hover:text-white transition-colors min-h-[44px]"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Back to TUKUBI</span>
          </Link>
          <div className="flex items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/brand/tukubi-emblem.png"
              alt="TUKUBI"
              className="w-8 h-8 object-contain"
            />
            <span className="font-bold tracking-tight text-white text-base">
              TUKUBI
            </span>
          </div>
        </div>

        {/* Hero Heading */}
        <header className="text-center space-y-3">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#00C2A8]">
            The Caribbean Connected
          </p>
          <h1 className="text-3xl sm:text-4xl font-bold text-white tracking-tight">
            Choose How to Install TUKUBI
          </h1>
          <p className="text-sm sm:text-base text-[#A7B3C5] max-w-xl mx-auto leading-relaxed">
            Pick the native <strong className="text-white">Android APK</strong> or install the instant{' '}
            <strong className="text-white">Web App (PWA)</strong> right to your home screen. Same account, same community, same live platform.
          </p>
        </header>

        {/* Two Equal Install Choice Cards */}
        <section
          aria-label="Installation options"
          className="grid grid-cols-1 md:grid-cols-2 gap-5"
        >
          {/* OPTION 1: ANDROID APK */}
          <article className="bg-[#0D1628] border border-[#00C2A8]/35 rounded-2xl p-6 flex flex-col justify-between gap-5 shadow-xl shadow-black/40">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="w-12 h-12 rounded-2xl bg-[#00C2A8]/15 border border-[#00C2A8]/30 flex items-center justify-center text-[#00C2A8]">
                  <Smartphone className="w-6 h-6" aria-hidden="true" />
                </div>
                <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-[#00C2A8]/15 text-[#00C2A8] border border-[#00C2A8]/30">
                  {versionLabel}
                </span>
              </div>

              <div className="space-y-1.5">
                <h2 className="text-xl font-bold text-white">Android App (APK)</h2>
                <p className="text-sm text-[#A7B3C5] leading-relaxed">
                  Direct native Flutter build for Android phones. Best for Reels, smooth 60fps scrolling, offline drafts, and direct updates.
                </p>
              </div>

              <ul className="space-y-2 text-xs text-[#C3CCDA]">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#00C2A8] shrink-0" aria-hidden="true" />
                  <span>Full native Android experience (com.tukubi.app)</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#00C2A8] shrink-0" aria-hidden="true" />
                  <span>Direct download — no app store required</span>
                </li>
                <li className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#0EA5E9] shrink-0" aria-hidden="true" />
                  <span>Signed release binary with SHA-256 verification</span>
                </li>
              </ul>

              {androidRelease?.sha256_checksum && (
                <div className="rounded-xl bg-[#070D1A] border border-white/10 p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-[#94A3B8]">
                      SHA-256 Checksum
                    </span>
                    <button
                      type="button"
                      onClick={copyChecksum}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0EA5E9] hover:text-white cursor-pointer"
                    >
                      {copiedHash ? (
                        <>
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                  <code className="block text-[10.5px] font-mono text-[#CBD5E1] break-all">
                    {androidRelease.sha256_checksum}
                  </code>
                </div>
              )}
            </div>

            <div className="space-y-2.5">
              <a
                href={apkUrl}
                download="tukubi-android-latest.apk"
                className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-5 py-3 rounded-xl font-bold text-sm bg-[#00C2A8] hover:bg-[#00D4B8] text-[#04101F] transition-all cursor-pointer"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                <span>Download Android APK</span>
              </a>
              <p className="text-[11px] text-[#94A3B8] text-center leading-snug">
                On Android, open the downloaded file and allow installation from your browser when prompted.
              </p>
            </div>
          </article>

          {/* OPTION 2: INSTANT WEB APP (PWA) */}
          <article className="bg-[#0D1628] border border-[#0EA5E9]/35 rounded-2xl p-6 flex flex-col justify-between gap-5 shadow-xl shadow-black/40">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="w-12 h-12 rounded-2xl bg-[#0EA5E9]/15 border border-[#0EA5E9]/30 flex items-center justify-center text-[#0EA5E9]">
                  <Globe className="w-6 h-6" aria-hidden="true" />
                </div>
                <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-[#0EA5E9]/15 text-[#0EA5E9] border border-[#0EA5E9]/30">
                  iOS · Android · Desktop
                </span>
              </div>

              <div className="space-y-1.5">
                <h2 className="text-xl font-bold text-white">Instant Web App (PWA)</h2>
                <p className="text-sm text-[#A7B3C5] leading-relaxed">
                  Install TUKUBI straight from your browser in seconds. Lightweight, always up to date, and works great on iPhone and low-storage devices.
                </p>
              </div>

              <ul className="space-y-2 text-xs text-[#C3CCDA]">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#0EA5E9] shrink-0" aria-hidden="true" />
                  <span>One-tap Home Screen icon &amp; full-screen mode</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#0EA5E9] shrink-0" aria-hidden="true" />
                  <span>Uses minimal storage &amp; updates automatically</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#0EA5E9] shrink-0" aria-hidden="true" />
                  <span>Recommended option for iPhone &amp; iPad today</span>
                </li>
              </ul>

              {isIos && (
                <div className="rounded-xl bg-[#15213A]/85 border border-white/10 p-3 space-y-1.5 text-xs text-[#E8EDF5]">
                  <div className="flex items-center gap-2">
                    <Share className="w-4 h-4 text-[#0EA5E9] shrink-0" aria-hidden="true" />
                    <span>
                      1. Tap <strong>Share</strong> in Safari
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <PlusSquare className="w-4 h-4 text-[#00C2A8] shrink-0" aria-hidden="true" />
                    <span>
                      2. Choose <strong>Add to Home Screen</strong>
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-2.5">
              {pwa.isInstalled || pwa.isStandalone ? (
                <div className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-5 py-3 rounded-xl font-bold text-sm bg-[#10B981]/15 border border-[#10B981]/35 text-[#10B981]">
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  <span>PWA Already Installed</span>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={installingPwa}
                  onClick={handleInstallPwa}
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-5 py-3 rounded-xl font-bold text-sm bg-[#0EA5E9] hover:bg-[#38BDF8] text-[#04101F] transition-all cursor-pointer disabled:opacity-60"
                >
                  <Globe className="w-4 h-4" aria-hidden="true" />
                  <span>
                    {installingPwa
                      ? 'Opening Installer…'
                      : isIos
                      ? 'Show iOS Install Steps'
                      : 'Install Web App (PWA)'}
                  </span>
                </button>
              )}
              <p className="text-[11px] text-[#94A3B8] text-center leading-snug">
                No file download needed. Launch directly from your Home Screen.
              </p>
              {showManualPwaHelp && !isIos && (
                <div
                  role="status"
                  className="rounded-xl bg-[#15213A]/85 border border-[#0EA5E9]/30 p-3 text-[11.5px] text-[#E8EDF5] leading-relaxed"
                >
                  Open your browser menu (<strong>&#8942;</strong> or <strong>Share</strong>) and tap{' '}
                  <strong>Install app</strong> or <strong>Add to Home Screen</strong> to install TUKUBI immediately.
                </div>
              )}
            </div>
          </article>
        </section>

        {androidRelease?.release_notes && (
          <p className="text-center text-xs text-[#94A3B8]">
            Latest release notes: {androidRelease.release_notes}
          </p>
        )}
      </div>
    </main>
  );
}
