'use client';

import React, { useState, useEffect } from 'react';

const TAGLINES = [
  'Caribbean people and the global diaspora, connected.',
  'Connect. Create. Discover. Transact.',
  'Culture without borders.',
  'From Kingston to Toronto, Port of Spain to London.',
  'From Santo Domingo to New York, Bridgetown to Miami.',
  'One Caribbean. One Community. One Digital Home.',
  'Your people. Your culture. Your global network.',
];

export function RotatingTaglines() {
  const [index, setIndex] = useState(0);
  const [fade, setFade] = useState(true);

  useEffect(() => {
    const interval = setInterval(() => {
      setFade(false);
      setTimeout(() => {
        setIndex((prev) => (prev + 1) % TAGLINES.length);
        setFade(true);
      }, 400);
    }, 4500);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="h-6 flex items-center">
      <p
        className={`text-[#7FF6E4] text-xs sm:text-sm font-semibold tracking-wide transition-all duration-500 ease-in-out drop-shadow-sm ${
          fade ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-1'
        }`}
        aria-live="polite"
        aria-atomic="true"
      >
        {TAGLINES[index]}
      </p>
    </div>
  );
}
