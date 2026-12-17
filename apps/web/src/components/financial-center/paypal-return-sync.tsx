'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, CheckCircle2, Info, Loader2, X } from 'lucide-react';

export interface PaypalReturnSyncProps {
  mode: 'capture' | 'subscription';
  intentId?: string;
  token?: string;
  subscriptionId?: string;
  returnStatus?: string;
}

export type PayPalReturnAction =
  | { type: 'none' }
  | { type: 'cancelled'; message: string }
  | {
      type: 'capture';
      endpoint: '/api/payments/paypal/capture';
      payload: { token: string; intentId: string };
    }
  | {
      type: 'subscription';
      endpoint: '/api/payments/subscriptions/confirm';
      payload: { subscriptionId: string };
    };

export interface PayPalSyncResult {
  status: 'idle' | 'pending' | 'success' | 'error';
  message: string | null;
}

const CANCELLED_MESSAGE = 'PayPal checkout was canceled. No charges were applied.';

/**
 * Resolves the PayPal return action from SSR searchParams props.
 */
export function resolvePayPalReturnAction(
  props: PaypalReturnSyncProps
): PayPalReturnAction {
  const normalizedStatus = (props.returnStatus ?? '').trim().toLowerCase();
  if (normalizedStatus === 'cancelled' || normalizedStatus === 'cancel') {
    return { type: 'cancelled', message: CANCELLED_MESSAGE };
  }

  const intentId = props.intentId?.trim();
  const token = props.token?.trim();
  if (props.mode === 'capture' && intentId && token) {
    return {
      type: 'capture',
      endpoint: '/api/payments/paypal/capture',
      payload: { token, intentId },
    };
  }

  const subscriptionId = props.subscriptionId?.trim();
  if (props.mode === 'subscription' && subscriptionId) {
    return {
      type: 'subscription',
      endpoint: '/api/payments/subscriptions/confirm',
      payload: { subscriptionId },
    };
  }

  return { type: 'none' };
}

/**
 * Executes the resolved PayPal capture or subscription confirmation request.
 */
export async function executePayPalReturnSync(
  action: PayPalReturnAction,
  fetchImpl: typeof fetch = fetch
): Promise<PayPalSyncResult> {
  if (action.type !== 'capture' && action.type !== 'subscription') {
    return { status: 'idle', message: null };
  }

  try {
    const res = await fetchImpl(action.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(action.payload),
    });

    const data = await res.json().catch(() => ({}));
    if (res.status === 202 || data?.pending) {
      return {
        status: 'pending',
        message:
          (typeof data?.error === 'string' && data.error) ||
          'PayPal subscription approval is still finalizing; please retry in a moment.',
      };
    }

    if (!res.ok || !data?.success) {
      return {
        status: 'error',
        message:
          (typeof data?.error === 'string' && data.error) ||
          'Unable to verify PayPal checkout. Please refresh or contact support.',
      };
    }

    if (action.type === 'capture') {
      return {
        status: 'success',
        message: data.duplicate
          ? 'Payment already verified and recorded in your TUKUBI ledger.'
          : 'PayPal payment verified and settled in your TUKUBI ledger!',
      };
    }

    return {
      status: 'success',
      message: 'PayPal subscription confirmed and activated!',
    };
  } catch (err) {
    return {
      status: 'error',
      message:
        err instanceof Error
          ? err.message
          : 'Network error verifying PayPal checkout.',
    };
  }
}

export default function PaypalReturnSync({
  mode,
  intentId,
  token,
  subscriptionId,
  returnStatus,
}: PaypalReturnSyncProps) {
  const router = useRouter();
  const lastTriggeredKeyRef = useRef<string | null>(null);
  const action = resolvePayPalReturnAction({
    mode,
    intentId,
    token,
    subscriptionId,
    returnStatus,
  });

  const [dismissed, setDismissed] = useState(false);
  const [syncState, setSyncState] = useState<'idle' | 'loading' | 'pending' | 'success' | 'error'>(
    action.type === 'capture' || action.type === 'subscription' ? 'loading' : 'idle'
  );
  const [message, setMessage] = useState<string | null>(
    action.type === 'cancelled'
      ? action.message
      : action.type === 'capture'
        ? 'Verifying your PayPal payment...'
        : action.type === 'subscription'
          ? 'Confirming your PayPal subscription...'
          : null
  );

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const triggerSync = useCallback((currentAction: PayPalReturnAction) => {
    setDismissed(false);
    setSyncState('loading');
    setMessage(
      currentAction.type === 'capture'
        ? 'Verifying your PayPal payment...'
        : 'Confirming your PayPal subscription...'
    );

    void executePayPalReturnSync(currentAction).then((result) => {
      if (!mountedRef.current) return;
      if (result.status === 'success') {
        setSyncState('success');
        setMessage(result.message);
        router.refresh();
      } else if (result.status === 'pending') {
        setSyncState('pending');
        setMessage(result.message);
      } else if (result.status === 'error') {
        setSyncState('error');
        setMessage(result.message);
      }
    });
  }, [router]);

  const triggerSyncRef = useRef(triggerSync);
  triggerSyncRef.current = triggerSync;

  useEffect(() => {
    const currentAction = resolvePayPalReturnAction({
      mode,
      intentId,
      token,
      subscriptionId,
      returnStatus,
    });
    if (currentAction.type !== 'capture' && currentAction.type !== 'subscription') {
      return;
    }

    const actionKey =
      currentAction.type === 'capture'
        ? `capture:${currentAction.payload.intentId}:${currentAction.payload.token}`
        : `subscription:${currentAction.payload.subscriptionId}`;

    if (lastTriggeredKeyRef.current === actionKey) {
      return;
    }
    lastTriggeredKeyRef.current = actionKey;

    triggerSyncRef.current(currentAction);
  }, [mode, intentId, token, subscriptionId, returnStatus, router]);

  if (dismissed) {
    return null;
  }

  if (action.type === 'none' && syncState === 'idle') {
    return null;
  }

  if (action.type === 'cancelled') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="rounded-2xl bg-brand-dusk/90 border border-brand-goldenHour/40 px-4 py-3 text-sm text-brand-sandstone flex items-center justify-between gap-3 shadow-lg"
      >
        <div className="flex items-center gap-3 min-w-0">
          <Info className="w-5 h-5 text-brand-goldenHour shrink-0" />
          <span className="font-medium">{action.message}</span>
        </div>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Dismiss PayPal cancellation notice"
          className="min-h-[44px] min-w-[44px] px-3 rounded-xl text-xs font-bold text-brand-goldenHour hover:bg-white/5 transition-colors flex items-center justify-center shrink-0 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    );
  }

  if (syncState === 'loading') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="rounded-2xl bg-brand-dusk/90 border border-brand-caribbeanTeal/40 px-4 py-3 text-sm text-brand-sandstone flex items-center gap-3 shadow-lg"
      >
        <Loader2 className="w-5 h-5 text-brand-caribbeanTeal animate-spin shrink-0" />
        <span className="font-semibold">{message}</span>
      </div>
    );
  }

  if (syncState === 'pending') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="rounded-2xl bg-brand-dusk/90 border border-brand-goldenHour/40 px-4 py-3 text-sm text-brand-sandstone flex items-center justify-between gap-3 shadow-lg"
      >
        <div className="flex items-center gap-3 min-w-0">
          <Info className="w-5 h-5 text-brand-goldenHour shrink-0" />
          <span className="font-medium">{message}</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => triggerSync(action)}
            className="min-h-[44px] px-3 rounded-xl bg-brand-goldenHour/15 border border-brand-goldenHour/40 text-xs font-bold text-brand-goldenHour hover:bg-brand-goldenHour/25 transition-colors cursor-pointer"
          >
            Retry
          </button>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="Dismiss PayPal pending notice"
            className="min-h-[44px] min-w-[44px] px-3 rounded-xl text-xs font-bold text-brand-sandstone/70 hover:bg-white/5 transition-colors flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  if (syncState === 'error') {
    return (
      <div
        role="alert"
        className="rounded-2xl bg-rose-500/10 border border-rose-500/40 px-4 py-3 text-sm text-rose-200 flex items-center justify-between gap-3 shadow-lg"
      >
        <div className="flex items-center gap-3 min-w-0">
          <AlertCircle className="w-5 h-5 text-rose-400 shrink-0" />
          <span className="font-semibold">{message}</span>
        </div>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Dismiss PayPal error notice"
          className="min-h-[44px] min-w-[44px] px-3 rounded-xl text-xs font-bold text-rose-200 hover:bg-rose-500/10 transition-colors flex items-center justify-center shrink-0 cursor-pointer"
        >
          Dismiss
        </button>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="rounded-2xl bg-emerald-500/10 border border-emerald-500/40 px-4 py-3 text-sm text-emerald-200 flex items-center justify-between gap-3 shadow-lg"
    >
      <div className="flex items-center gap-3 min-w-0">
        <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
        <span className="font-semibold">{message}</span>
      </div>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Dismiss PayPal confirmation notice"
        className="min-h-[44px] min-w-[44px] px-3 rounded-xl text-xs font-bold text-emerald-200 hover:bg-emerald-500/10 transition-colors flex items-center justify-center shrink-0 cursor-pointer"
      >
        Dismiss
      </button>
    </div>
  );
}
