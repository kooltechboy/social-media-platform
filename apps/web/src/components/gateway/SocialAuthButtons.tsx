'use client';

import React, { useState } from 'react';
import { createSupabaseBrowserClient } from '../../lib/supabase/browser';

interface SocialAuthButtonsProps {
  redirectTo?: string;
  onError?: (error: string) => void;
  variant?: 'mockup' | 'light' | 'daylight';
}

export function SocialAuthButtons({
  redirectTo = '/',
  onError,
  variant = 'daylight',
}: SocialAuthButtonsProps) {
  const [loadingProvider, setLoadingProvider] = useState<string | null>(null);

  const isDaylight = variant === 'daylight' || variant === 'light';

  const handleOAuthSignIn = async (provider: 'google' | 'apple' | 'facebook') => {
    setLoadingProvider(provider);
    try {
      const supabase = createSupabaseBrowserClient();
      if (!supabase) {
        throw new Error('Supabase client not initialized');
      }

      const callbackUrl = `${window.location.origin}/auth/callback?next=${encodeURIComponent(redirectTo)}`;

      const { error } = await supabase.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo: callbackUrl,
          queryParams: {
            access_type: 'offline',
            prompt: 'consent',
          },
        },
      });

      if (error) {
        onError?.(error.message);
        setLoadingProvider(null);
      }
    } catch (err: any) {
      onError?.(err?.message || `Failed to initiate sign in with ${provider}`);
      setLoadingProvider(null);
    }
  };

  return (
    <div className="space-y-2.5">
      {/* Google Button */}
      <button
        type="button"
        disabled={!!loadingProvider}
        onClick={() => handleOAuthSignIn('google')}
        aria-label="Continue with Google"
        className={`w-full flex items-center justify-center gap-3 min-h-[46px] py-3 px-4 rounded-xl font-semibold text-sm transition-all active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 cursor-pointer ${
          isDaylight
            ? 'bg-white hover:bg-[#F8FAFC] text-[#0B1B3B] border border-[#CBD5E1] hover:border-[#94A3B8] shadow-[0_2px_8px_-2px_rgba(11,27,59,0.08)] focus-visible:ring-[#0EA5E9]'
            : 'bg-[#081220]/80 hover:bg-[#0E1E34] text-white border border-white/15 hover:border-white/25 shadow-sm focus-visible:ring-[#00C2A8]'
        }`}
      >
        {loadingProvider === 'google' ? (
          <span
            className={`w-4 h-4 border-2 border-t-transparent rounded-full animate-spin ${
              isDaylight ? 'border-[#0B1B3B]' : 'border-white'
            }`}
          />
        ) : (
          <svg className="w-4 h-4 flex-shrink-0" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
            />
            <path
              fill="#34A853"
              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
            />
            <path
              fill="#FBBC05"
              d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
            />
            <path
              fill="#EA4335"
              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
            />
          </svg>
        )}
        <span>Continue with Google</span>
      </button>

      {/* Facebook Button */}
      <button
        type="button"
        disabled={!!loadingProvider}
        onClick={() => handleOAuthSignIn('facebook')}
        aria-label="Continue with Facebook"
        className={`w-full flex items-center justify-center gap-3 min-h-[46px] py-3 px-4 rounded-xl font-semibold text-sm bg-[#1877F2] hover:bg-[#1565D8] text-white transition-all active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0EA5E9] cursor-pointer ${
          isDaylight
            ? 'border border-[#1565D8] shadow-[0_8px_18px_-6px_rgba(24,119,242,0.4)]'
            : 'border border-[#1877F2]/60 shadow-md shadow-blue-950/40'
        }`}
      >
        {loadingProvider === 'facebook' ? (
          <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
        ) : (
          <svg className="w-4 h-4 flex-shrink-0 fill-current" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
          </svg>
        )}
        <span>Continue with Facebook</span>
      </button>
    </div>
  );
}
