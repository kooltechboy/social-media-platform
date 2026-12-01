'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Search, Globe, ShieldCheck, ArrowRight, Check } from 'lucide-react';
import { GatewayShell } from '../../components/gateway/GatewayShell';
import { GatewayCard } from '../../components/gateway/GatewayCard';
import { CARIBBEAN_TERRITORIES } from '../../lib/constants/caribbean-territories';
import { DIASPORA_CITY_HUBS } from '../../lib/constants/diaspora-hubs';
import { updateOnboardingIdentity } from '../../lib/social/onboarding-actions';
import { useTranslation, LOCALES, LOCALE_DETAILS, Locale } from '@caribbean/localization';
import FounderOnboardingModal from '../../components/recognition/founder-onboarding-modal';

export default function OnboardingPage() {
  const router = useRouter();
  const { t, setLocale, locale } = useTranslation();
  const [selectedLocale, setSelectedLocale] = useState<Locale>(locale);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [originIso, setOriginIso] = useState<string>('');
  const [diasporaId, setDiasporaId] = useState<string>('');
  const [isDiaspora, setIsDiaspora] = useState<boolean>(false);
  const [founderMoment, setFounderMoment] = useState<{
    founderNumber: number;
    formattedNumber: string;
    programName: string;
  } | null>(null);

  const filteredTerritories = CARIBBEAN_TERRITORIES.filter(
    (c) =>
      c.name.toLowerCase().includes(search.toLowerCase()) ||
      c.iso.toLowerCase().includes(search.toLowerCase())
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!originIso) return;

    setLoading(true);
    try {
      await updateOnboardingIdentity(originIso, isDiaspora ? diasporaId : null, selectedLocale);

      const res = await fetch('/api/recognition/founders/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ programSlug: 'founding_1000' }),
      });

      if (res.ok) {
        const data = await res.json();
        if (data.success && data.founder_number) {
          setFounderMoment({
            founderNumber: data.founder_number,
            formattedNumber: data.formatted_number || `#${String(data.founder_number).padStart(4, '0')}`,
            programName: data.program_name || 'TUKUBI Founding 1000',
          });
          setLoading(false);
          return;
        }
      }

      router.push('/');
      router.refresh();
    } catch (err) {
      console.error(err);
      setLoading(false);
      router.push('/');
      router.refresh();
    }
  };

  const handleModalClose = () => {
    router.push('/');
    router.refresh();
  };

  return (
    <GatewayShell
      activeIslandIso={originIso || undefined}
      onSelectIsland={(iso) => setOriginIso(iso)}
    >
      <GatewayCard>
        <div className="mb-5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#0E7490] mb-1">
            {t('onboarding.identity_title')}
          </p>
          <h2 className="font-serif text-2xl sm:text-[1.9rem] font-bold text-[#0B1B3B] tracking-tight leading-tight">
            {t('onboarding.welcome')}
          </h2>
          <p className="text-xs sm:text-sm text-[#3B5278] mt-1 font-medium">
            {t('onboarding.identity_subtitle')}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {/* Language Selection */}
          <div className="space-y-2 pb-3 border-b border-[#E2E8F0]">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-[#0B1B3B] flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-[#0E7490]" />
                <span>{t('onboarding.choose_language')}</span>
              </label>
              <span className="text-[10px] text-[#64748B] font-medium">
                {t('settings.language')}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              {LOCALES.map((code) => {
                const lang = LOCALE_DETAILS[code];
                const isSelected = selectedLocale === code;
                return (
                  <button
                    key={code}
                    type="button"
                    onClick={() => {
                      setSelectedLocale(code);
                      setLocale(code);
                    }}
                    className={`flex items-center gap-2 p-2 rounded-xl border text-left transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-[#ECFDFB] border-[#00A892] text-[#0B1B3B] font-bold shadow-sm'
                        : 'bg-[#F4F7FB] border-[#CBD5E1]/70 text-[#334155] hover:border-[#94A3B8] hover:bg-white'
                    }`}
                  >
                    <span className="text-base flex-shrink-0">{lang.flag}</span>
                    <span className="text-xs truncate leading-tight">{lang.nativeName}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Island Search */}
          <div className="relative flex items-center">
            <Search className="absolute left-3.5 w-4 h-4 text-[#64748B] pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('onboarding.search_roots')}
              className="w-full min-h-[42px] bg-[#F4F7FB] hover:bg-[#EDF2F8] focus:bg-white border border-[#CBD5E1] focus:border-[#0EA5E9] focus:ring-4 focus:ring-[#0EA5E9]/15 rounded-xl pl-10 pr-4 py-2.5 text-xs text-[#0B1B3B] placeholder-[#64748B] focus:outline-none transition-all"
            />
          </div>

          {/* Territory Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-[240px] overflow-y-auto pr-1 select-none custom-scrollbar">
            {filteredTerritories.map((c) => {
              const isSelected = originIso === c.iso;
              return (
                <button
                  key={c.iso}
                  type="button"
                  onClick={() => setOriginIso(c.iso)}
                  className={`flex items-center gap-2 p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-[#ECFDFB] border-[#00A892] shadow-sm ring-1 ring-[#00C2A8]/40'
                      : 'bg-[#F4F7FB] border-[#CBD5E1]/70 hover:border-[#94A3B8] hover:bg-white'
                  }`}
                >
                  <span className="text-2xl flex-shrink-0">{c.flag}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-[#0B1B3B] truncate leading-tight">{c.name}</p>
                    <p className="text-[10px] text-[#475569] uppercase font-semibold">{c.iso}</p>
                  </div>
                  {isSelected && <Check className="w-3.5 h-3.5 text-[#00A892] flex-shrink-0" />}
                </button>
              );
            })}
          </div>

          {/* Diaspora Toggle */}
          <div className="space-y-3 pt-3 border-t border-[#E2E8F0]">
            <label className="flex items-center gap-2.5 cursor-pointer select-none group">
              <input
                type="checkbox"
                checked={isDiaspora}
                onChange={(e) => setIsDiaspora(e.target.checked)}
                className="w-4 h-4 rounded border-[#94A3B8] bg-white text-[#00A892] accent-[#00A892] focus:ring-[#0EA5E9]"
              />
              <span className="text-xs font-bold text-[#1E3354] group-hover:text-[#0B1B3B] transition-colors flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-[#D97706]" />
                {t('onboarding.diaspora_question')}
              </span>
            </label>

            {isDiaspora && (
              <div className="grid grid-cols-2 gap-2 p-3 rounded-2xl bg-[#F4F7FB] border border-[#CBD5E1] max-h-[140px] overflow-y-auto custom-scrollbar animate-fadeIn">
                {DIASPORA_CITY_HUBS.map((hub) => {
                  const isHubSelected = diasporaId === hub.id;
                  return (
                    <button
                      key={hub.id}
                      type="button"
                      onClick={() => setDiasporaId(hub.id)}
                      className={`flex items-center gap-2 p-2 rounded-xl border text-left text-xs transition-all cursor-pointer ${
                        isHubSelected
                          ? 'bg-[#FEF3C7] border-[#F59E0B] text-[#0B1B3B] font-bold'
                          : 'bg-white border-[#E2E8F0] text-[#334155] hover:border-[#94A3B8]'
                      }`}
                    >
                      <span className="text-base">{hub.flag}</span>
                      <span className="truncate">{hub.city}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Privacy Note */}
          <div className="flex items-center gap-2 text-[11px] text-[#3B5278] bg-[#F1F5F9] px-3 py-2 rounded-xl border border-[#E2E8F0]">
            <ShieldCheck className="w-4 h-4 text-[#0E7490] flex-shrink-0" />
            <span>Caribbean identity is optional and private by default.</span>
          </div>

          {/* Submit */}
          <div className="pt-2 border-t border-[#E2E8F0]">
            <button
              type="submit"
              disabled={!originIso || loading}
              className="w-full min-h-[48px] py-3.5 px-4 rounded-xl font-extrabold text-sm tracking-wide bg-gradient-to-r from-[#FF7A59] via-[#FB8C4E] to-[#F59E0B] text-[#0B1B3B] hover:brightness-[1.04] active:scale-[0.99] transition-all shadow-[0_14px_28px_-8px_rgba(245,158,11,0.55),0_4px_12px_-4px_rgba(255,122,89,0.4)] flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {loading ? (
                <span className="w-4 h-4 border-2 border-[#0B1B3B] border-t-transparent rounded-full animate-spin" />
              ) : (
                <>
                  <span>{t('onboarding.continue').toUpperCase()}</span>
                  <ArrowRight className="w-4 h-4 stroke-[2.5]" />
                </>
              )}
            </button>
          </div>
        </form>

        {founderMoment && (
          <FounderOnboardingModal
            founderNumber={founderMoment.founderNumber}
            formattedNumber={founderMoment.formattedNumber}
            programName={founderMoment.programName}
            onClose={handleModalClose}
          />
        )}
      </GatewayCard>
    </GatewayShell>
  );
}
