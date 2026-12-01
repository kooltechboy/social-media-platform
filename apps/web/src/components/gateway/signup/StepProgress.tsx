'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

interface StepProgressProps {
  currentStep: number; // 1 to 5
  totalSteps?: number;
  backHref?: string;
}

const STEP_TITLES = [
  'Intent',
  'Your Caribbean',
  'Identity',
  'Interests',
  'Ready',
];

export function StepProgress({ currentStep, totalSteps = 5, backHref }: StepProgressProps) {
  return (
    <div className="space-y-3 mb-5">
      <div className="flex items-center justify-between gap-2">
        {backHref ? (
          <Link
            href={backHref}
            className="inline-flex items-center gap-1 text-xs text-[#475569] hover:text-[#0B1B3B] transition-colors font-semibold"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </Link>
        ) : (
          <span className="text-xs text-[#475569] font-semibold">Join TUKUBI</span>
        )}

        <span className="text-[11px] font-bold text-[#0E7490] uppercase tracking-wider">
          Step {currentStep} of {totalSteps} — {STEP_TITLES[currentStep - 1]}
        </span>
      </div>

      {/* Progress Bars */}
      <div className="grid grid-cols-5 gap-1.5">
        {Array.from({ length: totalSteps }).map((_, idx) => {
          const stepNum = idx + 1;
          const isActive = stepNum <= currentStep;
          return (
            <div
              key={stepNum}
              className={`h-1.5 rounded-full transition-all duration-500 ${
                isActive
                  ? 'bg-gradient-to-r from-[#00C2A8] via-[#0EA5E9] to-[#FF7A59]'
                  : 'bg-[#E2E8F0]'
              }`}
            />
          );
        })}
      </div>
    </div>
  );
}
