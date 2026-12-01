'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Search, Globe, ArrowRight, ShieldCheck, Check } from 'lucide-react';
import { GatewayShell } from '../../../components/gateway/GatewayShell';
import { GatewayCard } from '../../../components/gateway/GatewayCard';
import { StepProgress } from '../../../components/gateway/signup/StepProgress';
import { CARIBBEAN_TERRITORIES, type CaribbeanTerritory } from '../../../lib/constants/caribbean-territories';
import { DIASPORA_COUNTRIES, type DiasporaCountry } from '../../../lib/constants/diaspora-hubs';
import { getSignupSession, saveSignupSession } from '../../../lib/auth/signup-session';

export default function SignupCaribbeanPage() {
  const router = useRouter();
  const [searchIsland, setSearchIsland] = useState('');
  const [selectedTerritory, setSelectedTerritory] = useState<CaribbeanTerritory | null>(null);
  const [isDiaspora, setIsDiaspora] = useState(false);
  const [selectedDiasporaCountry, setSelectedDiasporaCountry] = useState<DiasporaCountry | null>(null);
  const [searchDiaspora, setSearchDiaspora] = useState('');

  useEffect(() => {
    const session = getSignupSession();
    if (session.originCountryIso) {
      const found = CARIBBEAN_TERRITORIES.find((t) => t.iso === session.originCountryIso);
      if (found) setSelectedTerritory(found);
    }

    if (session.isDiaspora) {
      setIsDiaspora(true);
      if (session.diasporaCountryIso) {
        const dFound = DIASPORA_COUNTRIES.find((c) => c.iso === session.diasporaCountryIso);
        if (dFound) setSelectedDiasporaCountry(dFound);
      }
    }
  }, []);

  const filteredTerritories = CARIBBEAN_TERRITORIES.filter(
    (t) =>
      t.name.toLowerCase().includes(searchIsland.toLowerCase()) ||
      t.iso.toLowerCase().includes(searchIsland.toLowerCase())
  );

  const filteredDiasporaCountries = DIASPORA_COUNTRIES.filter(
    (c) =>
      c.name.toLowerCase().includes(searchDiaspora.toLowerCase()) ||
      c.iso.toLowerCase().includes(searchDiaspora.toLowerCase())
  );

  const handleContinue = () => {
    if (!selectedTerritory) return;

    saveSignupSession({
      originCountryIso: selectedTerritory.iso,
      originCountryName: selectedTerritory.name,
      originFlag: selectedTerritory.flag,
      isDiaspora,
      diasporaCountryIso: isDiaspora ? selectedDiasporaCountry?.iso : undefined,
      diasporaCountryName: isDiaspora ? selectedDiasporaCountry?.name : undefined,
      diasporaFlag: isDiaspora ? selectedDiasporaCountry?.flag : undefined,
    });

    router.push('/signup/account');
  };

  return (
    <GatewayShell
      activeIslandIso={selectedTerritory?.iso}
      onSelectIsland={(iso) => {
        const found = CARIBBEAN_TERRITORIES.find((t) => t.iso === iso);
        if (found) setSelectedTerritory(found);
      }}
    >
      <GatewayCard>
        <StepProgress currentStep={2} totalSteps={5} backHref="/signup" />

        <div className="mb-4">
          <h2 className="font-serif text-2xl sm:text-[1.9rem] font-bold text-[#0B1B3B] tracking-tight leading-tight">
            Your Caribbean Roots
          </h2>
          <p className="text-xs sm:text-sm text-[#3B5278] mt-1 font-medium">
            Select your island connection. The desktop map illuminates your choice in real-time.
          </p>
        </div>

        {/* Search Island */}
        <div className="relative mb-3 flex items-center">
          <Search className="absolute left-3.5 w-4 h-4 text-[#64748B] pointer-events-none" />
          <input
            type="text"
            value={searchIsland}
            onChange={(e) => setSearchIsland(e.target.value)}
            placeholder="Search all 30+ islands & territories…"
            className="w-full min-h-[42px] bg-[#F4F7FB] hover:bg-[#EDF2F8] focus:bg-white border border-[#CBD5E1] focus:border-[#0EA5E9] focus:ring-4 focus:ring-[#0EA5E9]/15 rounded-xl pl-10 pr-4 py-2.5 text-xs text-[#0B1B3B] placeholder-[#64748B] focus:outline-none transition-all"
          />
        </div>

        {/* Territories Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-[220px] overflow-y-auto pr-1 select-none custom-scrollbar">
          {filteredTerritories.map((t) => {
            const isSelected = selectedTerritory?.iso === t.iso;
            return (
              <button
                key={t.iso}
                type="button"
                onClick={() => setSelectedTerritory(t)}
                className={`flex items-center gap-2 p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-[#ECFDFB] border-[#00A892] shadow-sm ring-1 ring-[#00C2A8]/40'
                    : 'bg-[#F4F7FB] border-[#CBD5E1]/70 hover:border-[#94A3B8] hover:bg-white'
                }`}
              >
                <span className="text-2xl flex-shrink-0">{t.flag}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-[#0B1B3B] truncate leading-tight">{t.name}</p>
                  <p className="text-[10px] text-[#475569] uppercase font-semibold">{t.iso}</p>
                </div>
                {isSelected && <Check className="w-3.5 h-3.5 text-[#00A892] flex-shrink-0" />}
              </button>
            );
          })}
        </div>

        {/* Diaspora Live Section */}
        <div className="mt-4 pt-4 border-t border-[#E2E8F0] space-y-3">
          <label className="flex items-center gap-2.5 cursor-pointer select-none group">
            <input
              type="checkbox"
              checked={isDiaspora}
              onChange={(e) => setIsDiaspora(e.target.checked)}
              className="w-4 h-4 rounded border-[#94A3B8] bg-white text-[#00A892] accent-[#00A892] focus:ring-[#0EA5E9]"
            />
            <span className="text-xs font-bold text-[#1E3354] group-hover:text-[#0B1B3B] transition-colors flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-[#D97706]" />
              I currently live in the Global Diaspora
            </span>
          </label>

          {isDiaspora && (
            <div className="space-y-2 p-3 rounded-2xl bg-[#F4F7FB] border border-[#CBD5E1] animate-fadeIn">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold text-[#1E3354]">Where do you live now?</p>
                <input
                  type="text"
                  value={searchDiaspora}
                  onChange={(e) => setSearchDiaspora(e.target.value)}
                  placeholder="Filter country…"
                  className="bg-white border border-[#CBD5E1] rounded-lg px-2 py-1 text-[11px] text-[#0B1B3B] placeholder-[#64748B] focus:outline-none focus:border-[#0EA5E9] w-32"
                />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-[140px] overflow-y-auto pr-1 select-none custom-scrollbar">
                {filteredDiasporaCountries.map((c) => {
                  const isDiasporaSelected = selectedDiasporaCountry?.iso === c.iso;
                  return (
                    <button
                      key={c.iso}
                      type="button"
                      onClick={() => setSelectedDiasporaCountry(c)}
                      className={`flex items-center gap-2 p-2 rounded-lg border text-left text-xs transition-all cursor-pointer ${
                        isDiasporaSelected
                          ? 'bg-[#FEF3C7] border-[#F59E0B] text-[#0B1B3B] font-bold'
                          : 'bg-white border-[#E2E8F0] text-[#334155] hover:border-[#94A3B8]'
                      }`}
                    >
                      <span className="text-lg">{c.flag}</span>
                      <span className="truncate">{c.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Privacy Note */}
        <div className="mt-4 flex items-center gap-2 text-[11px] text-[#3B5278] bg-[#F1F5F9] px-3 py-2 rounded-xl border border-[#E2E8F0]">
          <ShieldCheck className="w-4 h-4 text-[#0E7490] flex-shrink-0" />
          <span>Caribbean identity is optional and private by default. You control all visibility.</span>
        </div>

        {/* Action Button */}
        <div className="mt-5 pt-4 border-t border-[#E2E8F0]">
          <button
            type="button"
            disabled={!selectedTerritory}
            onClick={handleContinue}
            className="w-full min-h-[48px] py-3.5 px-4 rounded-xl font-extrabold text-sm tracking-wide bg-gradient-to-r from-[#FF7A59] via-[#FB8C4E] to-[#F59E0B] text-[#0B1B3B] hover:brightness-[1.04] active:scale-[0.99] transition-all shadow-[0_14px_28px_-8px_rgba(245,158,11,0.55),0_4px_12px_-4px_rgba(255,122,89,0.4)] flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <span>NEXT: YOUR IDENTITY</span>
            <ArrowRight className="w-4 h-4 stroke-[2.5]" />
          </button>
        </div>
      </GatewayCard>
    </GatewayShell>
  );
}
