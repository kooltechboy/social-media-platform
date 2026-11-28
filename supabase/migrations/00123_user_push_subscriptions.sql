-- =============================================================================
-- Migration 00123: Web Push Subscriptions (PWA VAPID Push Protocol)
-- Description:
--   Adds public.user_push_subscriptions to store browser PushSubscription JSON
--   objects per user/device with strict owner-only Row Level Security (RLS).
-- Rollback Strategy:
--   DROP TRIGGER IF EXISTS trg_user_push_subscriptions_updated_at ON public.user_push_subscriptions;
--   DROP FUNCTION IF EXISTS public.set_user_push_subscriptions_updated_at();
--   DROP TABLE IF EXISTS public.user_push_subscriptions;
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.user_push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  subscription JSONB NOT NULL,
  platform VARCHAR(64),
  user_agent TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  last_used_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_user_push_subscriptions_user_endpoint UNIQUE (user_id, endpoint)
);

CREATE INDEX IF NOT EXISTS idx_user_push_subscriptions_user_id
  ON public.user_push_subscriptions(user_id);

CREATE INDEX IF NOT EXISTS idx_user_push_subscriptions_active
  ON public.user_push_subscriptions(user_id, is_active)
  WHERE is_active = true;

ALTER TABLE public.user_push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owner read own push subscriptions" ON public.user_push_subscriptions;
CREATE POLICY "Owner read own push subscriptions"
  ON public.user_push_subscriptions
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Owner insert own push subscriptions" ON public.user_push_subscriptions;
CREATE POLICY "Owner insert own push subscriptions"
  ON public.user_push_subscriptions
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Owner update own push subscriptions" ON public.user_push_subscriptions;
CREATE POLICY "Owner update own push subscriptions"
  ON public.user_push_subscriptions
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Owner delete own push subscriptions" ON public.user_push_subscriptions;
CREATE POLICY "Owner delete own push subscriptions"
  ON public.user_push_subscriptions
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.set_user_push_subscriptions_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.set_user_push_subscriptions_updated_at() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_user_push_subscriptions_updated_at ON public.user_push_subscriptions;
CREATE TRIGGER trg_user_push_subscriptions_updated_at
  BEFORE UPDATE ON public.user_push_subscriptions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_user_push_subscriptions_updated_at();

COMMIT;
