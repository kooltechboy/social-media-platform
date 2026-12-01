'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Check, CheckCircle2 } from 'lucide-react';
import { GatewayShell } from '../../../components/gateway/GatewayShell';
import { GatewayCard } from '../../../components/gateway/GatewayCard';
import { StepProgress } from '../../../components/gateway/signup/StepProgress';
import { getSignupSession, saveSignupSession, type SignupState } from '../../../lib/auth/signup-session';

interface InterestItem {
  id: string;
  name: string;
  emoji: string;
  subtitle: string;
  hasAudioWave?: boolean;
}

const INTEREST_TOPICS: InterestItem[] = [
  { id: 'music', name: 'Reggae & Soca', emoji: '🎵', subtitle: 'Dancehall, Kompa, Calypso, Bachata, Salsa', hasAudioWave: true },
  { id: 'food', name: 'Island Culinary', emoji: '🍛', subtitle: 'Jerk, Roti, Seafood, Island Fusion' },
  { id: 'carnival', name: 'Carnival Mas', emoji: '🎭', subtitle: 'Trinidad, Crop Over, Junkanoo, Caribana' },
  { id: 'tech', name: 'CaribAI & Tech', emoji: '💻', subtitle: 'Fintech, developer ecosystem, AI models' },
  { id: 'finance', name: 'Caribbean Finance', emoji: '💰', subtitle: 'Multi-currency ledger, commerce & payments' },
  { id: 'travel', name: 'Travel & Islands', emoji: '🏝️', subtitle: 'Hidden beaches, eco-resorts, diving, sailing' },
  { id: 'sports', name: 'Sports & Cricket', emoji: '⚽', subtitle: 'Football, Track & Field, Cricket, Boxing' },
  { id: 'culture', name: 'Art & Heritage', emoji: '🎨', subtitle: 'Visual art, literature, spoken word, fashion' },
  { id: 'podcasts', name: 'Podcasts & Talk', emoji: '🎙️', subtitle: 'Diaspora dialogue, news, comedy, interviews', hasAudioWave: true },
  { id: 'live', name: 'Live Sound Systems', emoji: '📺', subtitle: 'DJs, festivals, concerts, street galas', hasAudioWave: true },
  { id: 'business', name: 'Enterprise & Startups', emoji: '💼', subtitle: 'Commerce, investing, real estate, trade' },
  { id: 'shopping', name: 'Marketplace & Crafts', emoji: '🛍️', subtitle: 'Artisan goods, fashion, apparel, spices' },
  { id: 'education', name: 'Education & Languages', emoji: '🎓', subtitle: 'Patois, Creole, history, universities' },
  { id: 'community', name: 'Diaspora Hubs', emoji: '❤️', subtitle: 'Island associations, relief, youth mentorship' },
  { id: 'lifestyle', name: 'Coastal Lifestyle', emoji: '🏄', subtitle: 'Wellness, yoga, sailing, sea conservation' },
  { id: 'diaspora', name: 'Global Connections', emoji: '🌎', subtitle: 'UK, US, Canada, EU, African linkages' },
];

function AudioWaveform() {
  return (
    <div className="flex items-center gap-[2px] h-3">
      <span className="w-[2px] h-2 bg-[#E05A3B] rounded-full animate-pulse" />
      <span className="w-[2px] h-3 bg-[#D97706] rounded-full animate-pulse" style={{ animationDelay: '0.2s' }} />
      <span className="w-[2px] h-1.5 bg-[#00A892] rounded-full animate-pulse" style={{ animationDelay: '0.4s' }} />
      <span className="w-[2px] h-3 bg-[#E05A3B] rounded-full animate-pulse" style={{ animationDelay: '0.1s' }} />
      <span className="w-[2px] h-2 bg-[#00A892] rounded-full animate-pulse" style={{ animationDelay: '0.3s' }} />
    </div>
  );
}

export default function SignupInterestsPage() {
  const router = useRouter();
  const [session, setSession] = useState<SignupState>({});
  const [selectedInterests, setSelectedInterests] = useState<string[]>(['music', 'food', 'culture']);

  useEffect(() => {
    const s = getSignupSession();
    setSession(s);
    if (s.interests && s.interests.length > 0) {
      setSelectedInterests(s.interests);
    }
  }, []);

  const toggleInterest = (id: string) => {
    setSelectedInterests((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleContinue = () => {
    if (selectedInterests.length < 3) return;

    saveSignupSession({
      interests: selectedInterests,
    });

    router.push('/signup/complete');
  };

  return (
    <GatewayShell activeIslandIso={session.originCountryIso}>
      <GatewayCard>
        <StepProgress currentStep={4} totalSteps={5} backHref="/signup/account" />

        <div className="mb-4">
          <h2 className="font-serif text-2xl sm:text-[1.9rem] font-bold text-[#0B1B3B] tracking-tight leading-tight">
            What do you want to discover?
          </h2>
          <p className="text-xs sm:text-sm text-[#3B5278] mt-1 font-medium">
            Pick 3+ topics to calibrate your Home Feed, CaribAI recommendations, and live streams.
          </p>
        </div>

        {/* Selected Counter Badge */}
        <div className="mb-3 flex items-center justify-between text-xs">
          <span className="text-[#475569] font-medium">
            Active Vibes:{' '}
            <strong className="text-[#0E7490] font-bold">{selectedInterests.length}</strong>{' '}
            selected
          </span>
          {selectedInterests.length < 3 ? (
            <span className="text-[#B45309] text-[11px] font-semibold">
              Select {3 - selectedInterests.length} more to continue
            </span>
          ) : (
            <span className="text-[#047857] text-[11px] font-bold flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" /> Calibrated
            </span>
          )}
        </div>

        {/* Topics Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[300px] overflow-y-auto pr-1 select-none custom-scrollbar">
          {INTEREST_TOPICS.map((topic) => {
            const isSelected = selectedInterests.includes(topic.id);
            return (
              <button
                key={topic.id}
                type="button"
                onClick={() => toggleInterest(topic.id)}
                className={`flex items-start gap-2.5 p-3 rounded-2xl border text-left transition-all relative overflow-hidden cursor-pointer ${
                  isSelected
                    ? 'bg-gradient-to-br from-[#ECFDFB] via-[#FFFBEB] to-[#FFF1EE] border-[#FF7A59] shadow-sm ring-1 ring-[#FF7A59]/35'
                    : 'bg-[#F4F7FB] border-[#CBD5E1]/70 hover:border-[#94A3B8] hover:bg-white'
                }`}
              >
                <span className="text-2xl flex-shrink-0 pt-0.5">{topic.emoji}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-xs font-bold text-[#0B1B3B] leading-tight">{topic.name}</p>
                    {isSelected && (
                      <div className="w-4 h-4 rounded-full bg-[#E05A3B] text-white flex items-center justify-center flex-shrink-0">
                        <Check className="w-2.5 h-2.5 stroke-[3]" />
                      </div>
                    )}
                  </div>
                  <p className="text-[10.5px] text-[#475569] truncate mt-0.5">{topic.subtitle}</p>
                  {topic.hasAudioWave && isSelected && (
                    <div className="mt-1.5 flex items-center gap-1.5 text-[9.5px] text-[#C2410C] font-semibold">
                      <AudioWaveform />
                      <span>Live stream tuned</span>
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* Action Button */}
        <div className="mt-5 pt-4 border-t border-[#E2E8F0]">
          <button
            type="button"
            disabled={selectedInterests.length < 3}
            onClick={handleContinue}
            className="w-full min-h-[48px] py-3.5 px-4 rounded-xl font-extrabold text-sm tracking-wide bg-gradient-to-r from-[#FF7A59] via-[#FB8C4E] to-[#F59E0B] text-[#0B1B3B] hover:brightness-[1.04] active:scale-[0.99] transition-all shadow-[0_14px_28px_-8px_rgba(245,158,11,0.55),0_4px_12px_-4px_rgba(255,122,89,0.4)] flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <span>COMPLETE &amp; LAUNCH TUKUBI</span>
            <ArrowRight className="w-4 h-4 stroke-[2.5]" />
          </button>
        </div>
      </GatewayCard>
    </GatewayShell>
  );
}
