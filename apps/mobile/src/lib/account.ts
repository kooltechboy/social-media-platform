export const STORE_LEGAL_URLS = {
  privacy: 'https://tukubi.com/privacy',
  terms: 'https://tukubi.com/terms',
  safety: 'https://tukubi.com/safety',
  deleteAccount: 'https://tukubi.com/delete-account',
} as const;

export interface PendingDeletionRequest {
  id: string;
  scheduled_deletion_at: string;
  reason?: string | null;
}

interface ReactNativeRuntimeApis {
  Alert?: {
    alert: (title: string, message?: string) => void;
  };
  Linking?: {
    canOpenURL: (url: string) => Promise<boolean>;
    openURL: (url: string) => Promise<unknown>;
  };
}

function getReactNativeApis(): ReactNativeRuntimeApis {
  try {
    // Dynamic resolution prevents Vite/Node test imports from parsing React Native Flow sources.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('react-native') as ReactNativeRuntimeApis;
  } catch {
    return {};
  }
}

/**
 * Fetches the authenticated user's latest scheduled account deletion request, if any.
 */
export async function fetchPendingAccountDeletion(
  supabase: any,
  userId: string
): Promise<PendingDeletionRequest | null> {
  if (!supabase || !userId) return null;
  try {
    const { data, error } = await supabase
      .from('account_deletion_requests')
      .select('id, scheduled_deletion_at, reason')
      .eq('user_id', userId)
      .eq('status', 'scheduled')
      .order('requested_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error || !data) return null;
    return data as PendingDeletionRequest;
  } catch {
    return null;
  }
}

/**
 * Schedules a 30-day grace-period account deletion via migration 00116 RPC.
 */
export async function requestMobileAccountDeletion(
  supabase: any,
  reason = 'Requested via TUKUBI Mobile app'
): Promise<{ success: boolean; requestId?: string; error?: string }> {
  if (!supabase) return { success: false, error: 'Database service unavailable.' };
  try {
    const { data, error } = await supabase.rpc('request_account_deletion', {
      p_reason: reason.trim() || 'Requested via TUKUBI Mobile app',
    });
    if (error) {
      return { success: false, error: error.message || 'Unable to schedule account deletion.' };
    }
    return { success: true, requestId: typeof data === 'string' ? data : undefined };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Unable to schedule account deletion.' };
  }
}

/**
 * Cancels an active scheduled account deletion request via migration 00116 RPC.
 */
export async function cancelMobileAccountDeletion(
  supabase: any,
  requestId: string
): Promise<{ success: boolean; error?: string }> {
  if (!supabase || !requestId) {
    return { success: false, error: 'Missing scheduled deletion request ID.' };
  }
  try {
    const { data, error } = await supabase.rpc('cancel_account_deletion', {
      p_request_id: requestId,
      p_cancellation_reason: 'Cancelled from TUKUBI Mobile app',
    });
    if (error) {
      return { success: false, error: error.message || 'Unable to cancel scheduled deletion.' };
    }
    if (data === false) {
      return { success: false, error: 'No active scheduled deletion request was found.' };
    }
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Unable to cancel scheduled deletion.' };
  }
}

/**
 * Opens an external HTTPS legal/compliance URL using React Native Linking with explicit user fallback.
 */
export async function openExternalStoreUrl(url: string): Promise<void> {
  const { Alert, Linking } = getReactNativeApis();
  const notifyFallback = () => {
    Alert?.alert('Cannot Open Link', `Please open ${url} in your browser.`);
  };

  if (!url.startsWith('https://') || !Linking) {
    notifyFallback();
    return;
  }

  try {
    const supported = await Linking.canOpenURL(url);
    if (!supported) {
      notifyFallback();
      return;
    }
    await Linking.openURL(url);
  } catch {
    notifyFallback();
  }
}
