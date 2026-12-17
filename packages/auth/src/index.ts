// Identity & Authentication Abstraction for TUKUBI
/**
 * @module @caribbean/auth
 * @deprecated For Next.js Server Components and Server Actions in apps/web,
 * use `createSupabaseServerClient` and `getCurrentUser` from `apps/web/src/lib/supabase/server.ts`.
 */

// ---------------------------------------------------------------------------
// The caller passes in a Supabase client; we avoid a direct dependency on
// @supabase/supabase-js by declaring a structural type contract.
// ---------------------------------------------------------------------------

type SupabaseClientLike = {
  auth: {
    getUser(): Promise<{
      data: { user: { id: string; email?: string } | null };
      error: unknown;
    }>;
  };
  from(table: string): {
    select(columns: string): {
      eq(col: string, val: string): {
        maybeSingle(): Promise<{
          data: Record<string, unknown> | null;
          error: unknown;
        }>;
      };
    };
  };
};

// ---------------------------------------------------------------------------

export type SystemRole =
  | 'super_admin'
  | 'superadmin'
  | 'admin'
  | 'management'
  | 'moderator'
  | 'support'
  | 'content_manager'
  | 'analyst'
  | 'creator'
  | 'business'
  | 'user';

export const STAFF_ROLES: SystemRole[] = [
  'super_admin',
  'superadmin',
  'admin',
  'management',
  'moderator',
  'support',
  'content_manager',
  'analyst',
];

export interface AuthSession {
  userId: string;
  email: string;
  username: string;
  displayName: string;
  /** Optional — only populated when the profile includes a country code. */
  originCountryIso?: string;
  accountType: 'personal' | 'creator' | 'business' | 'organization';
  systemRole: SystemRole;
  mfaEnabled: boolean;
}

export class AuthManager {
  /**
   * @deprecated Use `createSessionFromSupabase()` instead.
   * Legacy mock validator — returns hardcoded data and does NOT verify tokens.
   */
  public static validateSession(_token: string): AuthSession | null {
    // Deprecated: callers must use createSessionFromSupabase with a live Supabase client.
    return null;
  }

  /**
   * Creates an AuthSession from a live Supabase client instance.
   *
   * 1. Calls `supabase.auth.getUser()` to retrieve the authenticated user.
   * 2. Queries the `profiles` table for username, display_name, and account_type.
   * 3. Queries the `accounts` table for staff system role.
   * 4. Returns a fully-populated `AuthSession`, or `null` when no valid session
   *    exists (e.g. expired JWT, missing profile row).
   */
  public static async createSessionFromSupabase(
    supabaseClient: SupabaseClientLike,
  ): Promise<AuthSession | null> {
    // Step 1 — Resolve the authenticated user from Supabase Auth
    const { data: authData, error: authError } =
      await supabaseClient.auth.getUser();

    if (authError || !authData.user) {
      return null;
    }

    const user = authData.user;

    // Step 2 — Fetch the profile row and account role
    const [profileRes, accountRes] = await Promise.all([
      supabaseClient
        .from('profiles')
        .select('username, display_name, account_type, origin_country_iso')
        .eq('id', user.id)
        .maybeSingle(),
      supabaseClient
        .from('accounts')
        .select('role, status')
        .eq('profile_id', user.id)
        .maybeSingle()
        .catch(() => ({ data: null })),
    ]);

    const profile = profileRes.data;
    if (profileRes.error || !profile) {
      return null;
    }

    const account = (accountRes as { data: Record<string, unknown> | null })?.data;
    const accountStatus = typeof account?.status === 'string' ? account.status : null;
    if (accountStatus && accountStatus !== 'active') {
      return null;
    }
    const systemRole = (account?.role as SystemRole) ?? 'user';

    // Step 3 — Build the session
    const session: AuthSession = {
      userId: user.id,
      email: user.email ?? '',
      username: (profile.username as string) ?? '',
      displayName: (profile.display_name as string) ?? '',
      accountType:
        (profile.account_type as AuthSession['accountType']) ?? 'personal',
      systemRole,
      mfaEnabled: false, // determined by Supabase MFA factor list; default safe
    };

    if (profile.origin_country_iso) {
      session.originCountryIso = profile.origin_country_iso as string;
    }

    return session;
  }

  /**
   * Formats Passkey WebAuthn challenge payload with cryptographically random 32-byte challenge.
   */
  public static createPasskeyChallenge(userId: string) {
    const bytes = new Uint8Array(32);
    if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
      globalThis.crypto.getRandomValues(bytes);
    } else {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const nodeCrypto = require('node:crypto') as { randomBytes: (n: number) => Uint8Array };
      bytes.set(nodeCrypto.randomBytes(32));
    }
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    const challenge =
      typeof Buffer !== 'undefined'
        ? Buffer.from(bytes).toString('base64url')
        : btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

    return {
      challenge,
      rp: { name: 'TUKUBI', id: 'tukubi.com' },
      user: { id: userId, name: userId, displayName: 'Caribbean User' },
      pubKeyCredParams: [{ alg: -7, type: 'public-key' }],
      timeout: 60000,
    };
  }
}
