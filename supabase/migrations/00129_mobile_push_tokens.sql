-- =============================================================================
-- Migration 00129: Mobile Push Notification Tokens (FCM v1 / APNs)
-- =============================================================================
-- STATUS: Staged for review — NOT YET APPLIED to production qixlaqwohhrynownvqwp.
--
-- Justification:
--   user_push_subscriptions (00123) is strictly Web Push VAPID (endpoint, p256dh,
--   auth, subscription NOT NULL). Native Android (FCM) and iOS (APNs) require
--   dedicated device token storage with owner-only RLS and clean rotation/logout.
--
-- Rollback: supabase/rollbacks/00129_mobile_push_tokens_rollback.sql
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.mobile_push_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  device_id TEXT,
  platform TEXT NOT NULL CHECK (platform IN ('android', 'ios')),
  token_provider TEXT NOT NULL CHECK (token_provider IN ('fcm', 'apns')),
  token TEXT NOT NULL CHECK (char_length(token) BETWEEN 16 AND 4096),
  app_version TEXT,
  locale TEXT DEFAULT 'en',
  is_active BOOLEAN NOT NULL DEFAULT true,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, token)
);

CREATE INDEX IF NOT EXISTS idx_mobile_push_tokens_user_active
  ON public.mobile_push_tokens (user_id, is_active)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_mobile_push_tokens_platform_active
  ON public.mobile_push_tokens (platform, token_provider)
  WHERE is_active = true;

ALTER TABLE public.mobile_push_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mobile_push_tokens FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "mobile_push_tokens_select_own" ON public.mobile_push_tokens;
CREATE POLICY "mobile_push_tokens_select_own"
  ON public.mobile_push_tokens
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "mobile_push_tokens_insert_own" ON public.mobile_push_tokens;
CREATE POLICY "mobile_push_tokens_insert_own"
  ON public.mobile_push_tokens
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "mobile_push_tokens_update_own" ON public.mobile_push_tokens;
CREATE POLICY "mobile_push_tokens_update_own"
  ON public.mobile_push_tokens
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "mobile_push_tokens_delete_own" ON public.mobile_push_tokens;
CREATE POLICY "mobile_push_tokens_delete_own"
  ON public.mobile_push_tokens
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- Updated_at trigger helper (self-contained)
CREATE OR REPLACE FUNCTION public.fn_touch_mobile_push_tokens_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_mobile_push_tokens_updated_at ON public.mobile_push_tokens;
CREATE TRIGGER trg_mobile_push_tokens_updated_at
  BEFORE UPDATE ON public.mobile_push_tokens
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_touch_mobile_push_tokens_updated_at();

REVOKE EXECUTE ON FUNCTION public.fn_touch_mobile_push_tokens_updated_at()
  FROM PUBLIC, anon, authenticated;

COMMIT;
