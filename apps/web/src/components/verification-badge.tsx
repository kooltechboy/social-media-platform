import React from 'react';
import { ShieldCheck, Landmark } from 'lucide-react';
import BlueStarBadge from './blue-star-badge';

export type VerificationLevel =
  | 'unverified'
  | 'email_verified'
  | 'phone_verified'
  | 'identity_verified'
  | 'business_verified'
  | 'government_verified'
  | 'institution_verified'
  | 'creator_verified';

interface VerificationBadgeProps {
  level: VerificationLevel;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
  showLabel?: boolean;
}

export default function VerificationBadge({
  level,
  size = 'xs',
  className = '',
  showLabel = false,
}: VerificationBadgeProps) {
  if (level === 'unverified') return null;

  switch (level) {
    case 'government_verified':
      return (
        <span
          title="Government Verified Civic Entity"
          aria-label="Government Verified Civic Entity"
          className={`inline-flex items-center gap-1 text-[10px] font-black px-2 py-0.5 rounded-full bg-brand-goldenHour/20 text-[#FBBF24] border border-brand-goldenHour/45 shadow-[0_0_10px_rgba(245,158,11,0.22)] ${className}`}
        >
          <Landmark className="w-3 h-3 text-[#F59E0B]" aria-hidden="true" />
          {showLabel && <span>GOVERNMENT</span>}
        </span>
      );

    case 'business_verified':
      return (
        <BlueStarBadge
          size={size}
          category="business"
          showLabel={showLabel}
          label={showLabel ? 'BUSINESS' : undefined}
          className={className}
        />
      );

    case 'creator_verified':
      return (
        <BlueStarBadge
          size={size}
          category="creator"
          showLabel={showLabel}
          label={showLabel ? 'CREATOR' : undefined}
          className={className}
        />
      );

    case 'institution_verified':
      return (
        <BlueStarBadge
          size={size}
          category="institution"
          showLabel={showLabel}
          label={showLabel ? 'INSTITUTION' : undefined}
          className={className}
        />
      );

    case 'identity_verified':
      return (
        <BlueStarBadge
          size={size}
          showLabel={showLabel}
          label={showLabel ? 'VERIFIED' : undefined}
          className={className}
        />
      );

    case 'email_verified':
    case 'phone_verified':
    default:
      return (
        <span
          title="Contact Verified"
          className={`inline-flex items-center gap-1 text-[10px] font-semibold text-brand-sandstone/60 ${className}`}
        >
          <ShieldCheck className="w-3 h-3 text-brand-sandstone/40" aria-hidden="true" />
        </span>
      );
  }
}
