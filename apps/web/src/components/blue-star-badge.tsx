import React, { useId } from 'react';

export interface BlueStarBadgeProps {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  showLabel?: boolean;
  label?: string;
  category?: string | null;
  className?: string;
}

const ICON_SIZES: Record<NonNullable<BlueStarBadgeProps['size']>, string> = {
  xs: 'w-3.5 h-3.5',
  sm: 'w-4 h-4',
  md: 'w-5 h-5',
  lg: 'w-6 h-6',
};

const PILL_SIZES: Record<NonNullable<BlueStarBadgeProps['size']>, string> = {
  xs: 'text-[9px] px-1.5 py-0.5',
  sm: 'text-[10px] px-2 py-0.5',
  md: 'text-xs px-2.5 py-1',
  lg: 'text-sm px-3 py-1.5',
};

function resolveCategoryLabel(category?: string | null): string {
  const normalized = (category || '').trim().toLowerCase();
  if (!normalized) return 'Verified Account';
  if (normalized === 'creator' || normalized === 'creator_verified') return 'Verified Creator';
  if (normalized === 'business' || normalized === 'merchant' || normalized === 'page' || normalized === 'business_verified') {
    return 'Verified Business';
  }
  if (normalized === 'patron' || normalized === 'user_premium' || normalized === 'subscriber') {
    return 'Verified TUKUBI Patron';
  }
  if (normalized === 'journalist_media' || normalized === 'journalist') return 'Verified Journalist';
  if (normalized === 'public_figure') return 'Verified Public Figure';
  if (normalized === 'institution' || normalized === 'organization' || normalized === 'institution_verified') {
    return 'Verified Institution';
  }
  if (normalized === 'community_leader') return 'Verified Community Leader';
  return 'Verified Account';
}

export default function BlueStarBadge({
  size = 'sm',
  showLabel = false,
  label,
  category,
  className = '',
}: BlueStarBadgeProps) {
  const gradientId = useId();
  const accessibleLabel = label?.trim() || resolveCategoryLabel(category);

  const starSvg = (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={`${ICON_SIZES[size]} shrink-0 drop-shadow-[0_0_8px_rgba(14,165,233,0.45)]`}
      fill="none"
    >
      <defs>
        <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#0EA5E9" />
        </linearGradient>
      </defs>
      <polygon
        points="12,2.1 14.95,8.25 21.7,9.18 16.78,13.9 17.98,20.62 12,17.38 6.02,20.62 7.22,13.9 2.3,9.18 9.05,8.25"
        fill={`url(#${gradientId})`}
        stroke="#38BDF8"
        strokeWidth="1.15"
        strokeLinejoin="round"
      />
    </svg>
  );

  if (!showLabel) {
    return (
      <span
        title={accessibleLabel}
        aria-label={accessibleLabel}
        className={`inline-flex items-center justify-center shrink-0 text-[#0EA5E9] hover:text-[#38BDF8] transition-colors ${className}`}
      >
        {starSvg}
      </span>
    );
  }

  return (
    <span
      title={accessibleLabel}
      aria-label={accessibleLabel}
      className={`inline-flex items-center gap-1.5 font-black uppercase tracking-wider rounded-full bg-[#0EA5E9]/15 text-[#38BDF8] border border-[#0EA5E9]/40 shadow-[0_0_12px_rgba(14,165,233,0.25)] shrink-0 ${PILL_SIZES[size]} ${className}`}
    >
      {starSvg}
      <span>{accessibleLabel}</span>
    </span>
  );
}
