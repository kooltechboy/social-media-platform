'use client';

import React, { useState, useCallback, useMemo, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import { createBrowserClient } from '@supabase/ssr';
import { ShieldAlert, Loader2 } from 'lucide-react';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';
  const supabase = useMemo(
    () => (url && anonKey ? createBrowserClient(url, anonKey) : null),
    [url, anonKey]
  );

  const handleSubmit = useCallback(
    async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      setError(null);
      setLoading(true);

      const trimmedEmail = email.trim();
      if (!trimmedEmail || !password) {
        setError('Email and password are required.');
        setLoading(false);
        return;
      }

      if (!supabase) {
        setError('Supabase is not configured.');
        setLoading(false);
        return;
      }

      const { error: authError } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });

      if (authError) {
        setError(authError.message);
        setLoading(false);
        return;
      }

      router.push('/');
      router.refresh();
    },
    [email, password, supabase, router],
  );

  return (
    <div className="min-h-screen bg-brand-twilight flex items-center justify-center px-4">
      <div className="w-full max-w-sm space-y-8">
        {/* Branding */}
        <div className="text-center space-y-2">
          <div className="flex justify-center mb-2">
            <Image
              src="/brand/tukubi-emblem.png"
              alt="TUKUBI"
              width={56}
              height={56}
              className="object-contain"
            />
          </div>
          <h1 className="text-xl font-black bg-gradient-to-r from-brand-caribbeanSea via-brand-goldenHour to-brand-sunriseCoral bg-clip-text text-transparent tracking-wider">
            TUKUBI
          </h1>
          <p className="text-sm font-semibold text-amber-300">
            Moderation Center
          </p>
        </div>

        {/* Login form */}
        <form onSubmit={handleSubmit} className="space-y-5" noValidate>
          <div>
            <label
              htmlFor="login-email"
              className="block text-xs font-semibold text-brand-sandstone/60 mb-1.5"
            >
              Email address
            </label>
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="moderator@tukubi.com"
              disabled={loading}
              className="w-full bg-brand-dusk border border-slate-700 rounded-xl px-4 py-2.5 text-sm text-brand-sandstone placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-brand-caribbeanSea focus:border-transparent disabled:opacity-50 transition-colors"
            />
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="block text-xs font-semibold text-brand-sandstone/60 mb-1.5"
            >
              Password
            </label>
            <input
              id="login-password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              disabled={loading}
              className="w-full bg-brand-dusk border border-slate-700 rounded-xl px-4 py-2.5 text-sm text-brand-sandstone placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-brand-caribbeanSea focus:border-transparent disabled:opacity-50 transition-colors"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="bg-rose-500/10 border border-rose-500/30 rounded-xl px-4 py-3 text-xs text-rose-400 font-medium"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full flex items-center justify-center gap-2 bg-gradient-to-r from-brand-caribbeanSea to-brand-sunriseCoral hover:opacity-95 disabled:opacity-60 text-slate-950 font-black text-sm px-4 py-3 rounded-xl transition-all focus:outline-none focus:ring-2 focus:ring-brand-caribbeanSea shadow-lg shadow-brand-caribbeanSea/20"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-slate-950" aria-hidden="true" />
                Signing in...
              </>
            ) : (
              'Sign in to Moderation Center'
            )}
          </button>
        </form>

        {/* Restricted access notice & Image 2 Dark Footer */}
        <div className="pt-4 text-center space-y-4 border-t border-slate-800">
          <p className="text-[11px] text-slate-500">
            Access restricted to authorized Trust &amp; Safety moderators.
            <br />
            New moderator?{' '}
            <a
              href={`${process.env.NEXT_PUBLIC_WEB_URL ?? 'http://localhost:3000'}/moderator/signup`}
              className="text-brand-goldenHour font-bold hover:underline"
            >
              Apply at Moderator Portal →
            </a>
          </p>

          <div className="flex justify-center pt-2">
            <Image
              src="/brand/tukubi-footer-dark.png"
              alt="TUKUBI — The Caribbean Connected."
              width={140}
              height={56}
              className="object-contain rounded-lg border border-white/10"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
