'use client';

import React, { useState } from 'react';
import { Mail, ArrowRight, CheckCircle2, AlertCircle } from 'lucide-react';
import { createSupabaseBrowserClient } from '../../lib/supabase/browser';

interface MagicLinkFormProps {
  onBackToPassword: () => void;
  variant?: 'dark' | 'daylight';
}

export function MagicLinkForm({ onBackToPassword, variant = 'daylight' }: MagicLinkFormProps) {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isDaylight = variant === 'daylight';

  const handleSendMagicLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) {
      setError('Please enter your email address.');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const supabase = createSupabaseBrowserClient();
      if (!supabase) throw new Error('Supabase client failed to load');

      const redirectTo = `${window.location.origin}/auth/callback`;
      const { error: magicLinkError } = await supabase.auth.signInWithOtp({
        email: email.trim(),
        options: {
          emailRedirectTo: redirectTo,
          shouldCreateUser: true,
        },
      });

      if (magicLinkError) {
        setError(magicLinkError.message);
      } else {
        setSent(true);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to send magic link. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  if (sent) {
    return (
      <div className="text-center space-y-4 py-4 animate-fadeIn">
        <div
          className={`w-12 h-12 rounded-full flex items-center justify-center mx-auto ${
            isDaylight
              ? 'bg-emerald-50 border border-emerald-200 text-emerald-600'
              : 'bg-brand-sunriseCoral/20 border border-brand-sunriseCoral/40 text-brand-sunriseCoral'
          }`}
        >
          <CheckCircle2 className="w-6 h-6" />
        </div>
        <div className="space-y-1">
          <h3 className={`text-lg font-bold ${isDaylight ? 'text-[#0B1B3B]' : 'text-white'}`}>
            Check your inbox
          </h3>
          <p className={`text-xs max-w-xs mx-auto ${isDaylight ? 'text-[#3B5278]' : 'text-brand-sandstone/70'}`}>
            We sent a secure login link to{' '}
            <span className={`font-semibold ${isDaylight ? 'text-[#0E7490]' : 'text-brand-caribbeanSea'}`}>
              {email}
            </span>
            . Click the link in the email to sign in.
          </p>
        </div>

        <div className="pt-2 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => setSent(false)}
            className={`text-xs underline underline-offset-2 transition-colors cursor-pointer ${
              isDaylight ? 'text-[#475569] hover:text-[#0B1B3B]' : 'text-brand-sandstone/60 hover:text-white'
            }`}
          >
            Use a different email address
          </button>
          <button
            type="button"
            onClick={onBackToPassword}
            className={`text-xs transition-colors font-semibold cursor-pointer ${
              isDaylight
                ? 'text-[#0E7490] hover:text-[#C2410C]'
                : 'text-brand-caribbeanSea hover:text-brand-goldenHour'
            }`}
          >
            ← Back to password sign in
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSendMagicLink} className="space-y-4 animate-fadeIn" noValidate>
      <div className="space-y-1.5">
        <label
          htmlFor="magic-email"
          className={`block text-xs font-semibold ${isDaylight ? 'text-[#1E3354]' : 'text-brand-sandstone/80'}`}
        >
          Email address
        </label>
        <div className="relative flex items-center">
          <Mail
            className={`absolute left-3.5 w-4 h-4 pointer-events-none ${
              isDaylight ? 'text-[#64748B]' : 'text-brand-sandstone/40'
            }`}
          />
          <input
            id="magic-email"
            type="email"
            required
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (error) setError(null);
            }}
            placeholder="you@example.com"
            className={`w-full rounded-xl pl-10 pr-4 py-3 text-sm transition-all focus:outline-none ${
              isDaylight
                ? 'bg-[#F4F7FB] hover:bg-[#EDF2F8] focus:bg-white border border-[#CBD5E1] focus:border-[#0EA5E9] focus:ring-4 focus:ring-[#0EA5E9]/15 text-[#0B1B3B] placeholder-[#64748B]'
                : 'bg-[#0C1322] border border-white/10 text-white placeholder-brand-sandstone/30 focus:border-brand-caribbeanSea focus:ring-1 focus:ring-brand-caribbeanSea/30'
            }`}
          />
        </div>
      </div>

      {error && (
        <div
          role="alert"
          aria-live="polite"
          className={`p-3 rounded-xl text-xs flex items-center gap-2 ${
            isDaylight
              ? 'bg-rose-50 border border-rose-200 text-rose-800'
              : 'bg-rose-500/10 border border-rose-500/30 text-rose-400'
          }`}
        >
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <button
        type="submit"
        disabled={loading}
        className="w-full min-h-[48px] py-3 px-4 rounded-xl font-extrabold text-sm tracking-wide bg-gradient-to-r from-[#FF7A59] via-[#FB8C4E] to-[#F59E0B] text-[#0B1B3B] hover:brightness-[1.04] active:scale-[0.99] transition-all shadow-[0_12px_28px_-8px_rgba(245,158,11,0.55),0_4px_12px_-4px_rgba(255,122,89,0.35)] flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
      >
        {loading ? (
          <span className="w-4 h-4 border-2 border-[#0B1B3B] border-t-transparent rounded-full animate-spin" />
        ) : (
          <>
            <span>Send Magic Link</span>
            <ArrowRight className="w-4 h-4 stroke-[2.4]" />
          </>
        )}
      </button>

      <div className="text-center pt-1">
        <button
          type="button"
          onClick={onBackToPassword}
          className={`text-xs font-medium transition-colors cursor-pointer ${
            isDaylight ? 'text-[#3B5278] hover:text-[#0B1B3B]' : 'text-brand-sandstone/60 hover:text-white'
          }`}
        >
          Sign in with password instead
        </button>
      </div>
    </form>
  );
}
