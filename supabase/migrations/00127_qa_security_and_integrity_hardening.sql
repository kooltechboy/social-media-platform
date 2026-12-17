-- ============================================================================
-- Migration 00127: QA Deep-Dive Security, RLS, Payment & Performance Hardening
-- ============================================================================
-- Addresses verified security & integrity findings:
--   1. Revoke direct client EXECUTE on public.place_order_with_escrow (service_role only).
--   2. Restore active-status & profile_id checks in is_staff_or_ad_moderator() and 00125 RLS.
--   3. Protect public.events editorial verification columns from host self-verification.
--   4. Tighten public.account_deletion_requests UPDATE RLS policy.
--   5. Scope public.story_views and public.story_reactions SELECT RLS policies.
--   6. Revoke public.increment_video_counter from anon/authenticated.
--   7. Add missing FK indexes on video_saves(video_id), video_shares(video_id, shared_by_profile_id).
-- ============================================================================

BEGIN;

-- 1. Restrict place_order_with_escrow to service_role only (prevents free paid-order creation)
DO $$
DECLARE
  fn_sig text;
BEGIN
  FOR fn_sig IN
    SELECT p.oid::regprocedure::text
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'place_order_with_escrow'
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn_sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', fn_sig);
  END LOOP;
END $$;

-- 2. Restore status = 'active' and (profile_id = ... OR id = ...) in is_staff_or_ad_moderator
CREATE OR REPLACE FUNCTION public.is_staff_or_ad_moderator(p_user_id UUID DEFAULT NULL)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_target UUID := COALESCE(p_user_id, auth.uid());
BEGIN
  IF v_target IS NULL THEN
    RETURN FALSE;
  END IF;
  RETURN EXISTS (
    SELECT 1
    FROM public.accounts
    WHERE (profile_id = v_target OR id = v_target)
      AND status = 'active'
      AND role IN ('admin', 'superadmin', 'super_admin', 'moderator', 'management')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.is_staff_or_ad_moderator(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_staff_or_ad_moderator(UUID) TO authenticated, service_role;

-- 3. Tighten 00125 staff subscription SELECT policies to require status = 'active'
DROP POLICY IF EXISTS "Subscriber read subscription" ON public.commercial_subscriptions;
CREATE POLICY "Subscriber read subscription" ON public.commercial_subscriptions
  FOR SELECT USING (
    auth.uid() = subscriber_id
    OR EXISTS (
      SELECT 1 FROM public.accounts
      WHERE (profile_id = auth.uid() OR id = auth.uid())
        AND status = 'active'
        AND role IN ('admin', 'superadmin', 'super_admin', 'finance', 'management')
    )
  );

DROP POLICY IF EXISTS "Participants read subscriptions" ON public.subscriptions;
CREATE POLICY "Participants read subscriptions" ON public.subscriptions
  FOR SELECT USING (
    subscriber_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.creator_accounts ca
      WHERE ca.id = creator_account_id AND ca.profile_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.accounts
      WHERE (profile_id = auth.uid() OR id = auth.uid())
        AND status = 'active'
        AND role IN ('admin', 'superadmin', 'super_admin', 'finance', 'management')
    )
  );

DROP POLICY IF EXISTS "Business owners read subscription" ON public.business_subscriptions;
CREATE POLICY "Business owners read subscription" ON public.business_subscriptions
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.businesses b
      WHERE b.id = business_subscriptions.business_id
        AND b.owner_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.accounts
      WHERE (profile_id = auth.uid() OR id = auth.uid())
        AND status = 'active'
        AND role IN ('admin', 'superadmin', 'super_admin', 'finance', 'management')
    )
  );

-- 4. Prevent event hosts from self-verifying editorial columns on public.events
CREATE OR REPLACE FUNCTION public.guard_event_verification_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Allow service_role or active staff/moderators
  IF current_setting('role', true) = 'service_role' OR public.is_staff_or_ad_moderator(auth.uid()) THEN
    RETURN NEW;
  END IF;

  IF NEW.verification_status IS DISTINCT FROM OLD.verification_status
     OR NEW.source_type IS DISTINCT FROM OLD.source_type
     OR NEW.last_verified_at IS DISTINCT FROM OLD.last_verified_at THEN
    RAISE EXCEPTION 'Only TUKUBI editorial staff may modify event verification metadata';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_event_verification_columns() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_event_verification_columns ON public.events;
CREATE TRIGGER trg_guard_event_verification_columns
  BEFORE UPDATE ON public.events
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_event_verification_columns();

-- 5. Tighten account_deletion_requests UPDATE policy so users can only cancel their own pending request
DROP POLICY IF EXISTS "Users update own scheduled deletion request" ON public.account_deletion_requests;
CREATE POLICY "Users update own scheduled deletion request" ON public.account_deletion_requests
  FOR UPDATE
  USING (auth.uid() = user_id AND status = 'scheduled')
  WITH CHECK (auth.uid() = user_id AND status = 'cancelled');

-- 6. Scope story_views & story_reactions SELECT policies (no anonymous/global exposure)
DROP POLICY IF EXISTS "story_views_select" ON public.story_views;
CREATE POLICY "story_views_select" ON public.story_views
  FOR SELECT USING (
    auth.uid() = viewer_id
    OR EXISTS (
      SELECT 1 FROM public.stories s
      WHERE s.id = story_views.story_id
        AND s.author_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "story_reactions_select" ON public.story_reactions;
CREATE POLICY "story_reactions_select" ON public.story_reactions
  FOR SELECT USING (
    auth.uid() IS NOT NULL
  );

-- 7. Revoke direct client EXECUTE on increment_video_counter (service_role only)
DO $$
DECLARE
  fn_sig text;
BEGIN
  FOR fn_sig IN
    SELECT p.oid::regprocedure::text
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'increment_video_counter'
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn_sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', fn_sig);
  END LOOP;
END $$;

-- 8. Add missing FK indexes on video_saves and video_shares for query performance
CREATE INDEX IF NOT EXISTS idx_video_saves_video_id ON public.video_saves (video_id);
CREATE INDEX IF NOT EXISTS idx_video_shares_video_id ON public.video_shares (video_id);
CREATE INDEX IF NOT EXISTS idx_video_shares_shared_by ON public.video_shares (shared_by_profile_id);

COMMIT;
