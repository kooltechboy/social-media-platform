import React from 'react';
import { BadgeCheck } from 'lucide-react';

interface OfficialBadgeProps {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  showLabel?: boolean;
  label?: string;
  className?: string;
}

export default function OfficialBadge({
  size = 'sm',
  showLabel = false,
  label = 'Official',
  className = '',
}: OfficialBadgeProps) {
  const iconSizes = {
    xs: 'w-3 h-3',
    sm: 'w-3.5 h-3.5',
    md: 'w-4 h-4',
    lg: 'w-5 h-5',
  };

  const textSizes = {
    xs: 'text-[9px] px-1.5 py-0.5',
    sm: 'text-[10px] px-2 py-0.5',
    md: 'text-xs px-2.5 py-1',
    lg: 'text-sm px-3 py-1.5',
  };

  if (!showLabel) {
    return (
      <span
        title="Official TUKUBI Platform Account"
        className={`inline-flex items-center justify-center text-[#F59E0B] hover:text-[#FBBF24] transition-colors ${className}`}
        aria-label="Official TUKUBI Platform Account"
      >
        <span className="relative flex items-center justify-center">
          <BadgeCheck
            aria-hidden="true"
            className={`${iconSizes[size]} fill-[#F59E0B]/20 text-[#F59E0B] drop-shadow-[0_0_8px_rgba(245,158,11,0.45)]`}
          />
        </span>
      </span>
    );
  }

  return (
    <span
      title="Official TUKUBI Platform Account"
      className={`inline-flex items-center gap-1.5 font-black uppercase tracking-wider rounded-full bg-gradient-to-r from-[#F59E0B]/20 via-brand-goldenHour/20 to-[#FBBF24]/15 text-[#FBBF24] border border-[#F59E0B]/45 shadow-[0_0_12px_rgba(245,158,11,0.28)] ${textSizes[size]} ${className}`}
      aria-label="Official TUKUBI Platform Account"
    >
      <BadgeCheck aria-hidden="true" className={`${iconSizes[size]} text-[#F59E0B] fill-[#F59E0B]/25`} />
      <span>{label}</span>
    </span>
  );
}
