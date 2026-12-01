'use client';

import React from 'react';

interface GatewayCardProps {
  children: React.ReactNode;
  className?: string;
}

/**
 * Sunlit Porcelain Auth & Onboarding Card Pavilion.
 * Matches the `/login` SignInForm visual architecture so every gateway,
 * signup, onboarding, and recovery step shares one cohesive Caribbean Futurism look.
 */
export function GatewayCard({ children, className = '' }: GatewayCardProps) {
  return (
    <div
      className={`bg-[#FFFDF9]/[0.95] backdrop-blur-2xl border border-white/90 rounded-[28px] p-6 sm:p-8 shadow-[0_32px_70px_-16px_rgba(4,18,36,0.55),0_4px_16px_-4px_rgba(4,18,36,0.2)] relative overflow-hidden text-[#0B1B3B] ${className}`}
    >
      {/* Official TUKUBI Caribbean Spectrum Accent Ribbon */}
      <div
        className="absolute top-0 inset-x-0 h-1.5"
        style={{
          background:
            'linear-gradient(90deg, #00C2A8 0%, #0EA5E9 28%, #8B5CF6 58%, #FF7A59 82%, #F59E0B 100%)',
        }}
        aria-hidden="true"
      />
      <div className="pt-1">{children}</div>
    </div>
  );
}
