'use client';

import React from 'react';

/**
 * Lush, sunlit Caribbean gateway backdrop.
 * Pairs vibrant Caribbean coastal photography with warm golden-hour & ocean-reef
 * directional scrims so typography stays crisp while the islands' turquoise water,
 * emerald hills, and sunset colors shine through.
 */
export function CaribbeanAtmosphere() {
  return (
    <div
      className="fixed inset-0 overflow-hidden pointer-events-none select-none z-0 bg-[#07223B]"
      aria-hidden="true"
    >
      {/* Desktop: Lush Caribbean coastline, turquoise bay, emerald palms & golden horizon */}
      <img
        src="/backgrounds/caribbean-blue-hour.jpg"
        alt=""
        decoding="async"
        className="hidden md:block absolute inset-0 w-full h-full object-cover object-[center_42%] scale-[1.02]"
        style={{ filter: 'saturate(1.28) contrast(1.06) brightness(1.07)' }}
      />

      {/* Mobile/Portrait: Sun-drenched Caribbean golden-hour shore & coral-violet sky */}
      <img
        src="/backgrounds/palm-beach.jpg"
        alt=""
        decoding="async"
        className="block md:hidden absolute inset-0 w-full h-full object-cover object-center scale-[1.02]"
        style={{ filter: 'saturate(1.24) contrast(1.05) brightness(1.01)' }}
      />

      {/* Directional ocean-navy scrim on the left for crisp hero typography contrast;
          opens up across the center turquoise lagoon and right golden horizon */}
      <div
        className="hidden md:block absolute inset-0"
        style={{
          background:
            'linear-gradient(102deg, rgba(5, 26, 48, 0.74) 0%, rgba(7, 38, 66, 0.48) 36%, rgba(9, 48, 76, 0.14) 60%, rgba(11, 27, 59, 0.10) 100%)',
        }}
      />

      {/* Mobile directional scrim for clean top/bottom contrast */}
      <div
        className="block md:hidden absolute inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(6, 28, 52, 0.64) 0%, rgba(8, 34, 62, 0.28) 42%, rgba(6, 24, 44, 0.50) 100%)',
        }}
      />

      {/* Subtle top & bottom horizon edge polish for header & footer legibility */}
      <div
        className="absolute inset-x-0 top-0 h-32"
        style={{
          background: 'linear-gradient(180deg, rgba(5, 22, 42, 0.48) 0%, transparent 100%)',
        }}
      />
      <div
        className="absolute inset-x-0 bottom-0 h-32"
        style={{
          background: 'linear-gradient(0deg, rgba(5, 22, 42, 0.56) 0%, transparent 100%)',
        }}
      />

      {/* Lush Caribbean sunrise & reef color blooms (brand palette: Golden Hour, Coral, Teal, Violet) */}
      <div
        className="absolute -top-28 right-[-6%] w-[760px] h-[520px] rounded-full blur-[140px] opacity-30 motion-safe:animate-subtlePulse"
        style={{
          background:
            'radial-gradient(closest-side, rgba(245, 158, 11, 0.55), rgba(255, 122, 89, 0.28), transparent)',
        }}
      />
      <div
        className="absolute bottom-[-18%] left-[22%] w-[720px] h-[440px] rounded-full blur-[130px] opacity-25"
        style={{
          background:
            'radial-gradient(closest-side, rgba(0, 194, 168, 0.5), rgba(14, 165, 233, 0.28), transparent)',
        }}
      />
      <div
        className="hidden lg:block absolute top-[24%] left-[-8%] w-[520px] h-[520px] rounded-full blur-[150px] opacity-20"
        style={{
          background:
            'radial-gradient(closest-side, rgba(139, 92, 246, 0.45), rgba(14, 165, 233, 0.2), transparent)',
        }}
      />

      {/* Fine film grain to keep wide atmospheric gradients silky */}
      <div
        className="absolute inset-0 opacity-[0.025] mix-blend-overlay"
        style={{
          backgroundImage:
            "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")",
        }}
      />
    </div>
  );
}
