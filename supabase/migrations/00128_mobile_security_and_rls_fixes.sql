-- =============================================================================
-- Migration 00128: Mobile Security & RLS Hardening
-- =============================================================================
-- STATUS: Staged for review — NOT YET APPLIED to production qixlaqwohhrynownvqwp.
--
-- Fixes verified in Phase 0 Mobile/Supabase Audit:
--   1. Drops legacy permissive policy "Visible videos readable" on public.videos
--      (bypassed moderation_status, visibility='followers', and bi-directional blocks).
--   2. Scopes 'video-uploads' storage INSERT/UPDATE to owner folder prefix.
--   3. Locks record_ad_impression_and_spend to service_role (server API uses
--      createServiceSupabaseClient()), preventing budget-drain via forged p_viewer_id.
--   4. Revokes inappropriate PUBLIC/anon/authenticated EXECUTE grants flagged by
--      Supabase Security Advisor (publish_scheduled_posts, create_monthly_partition,
--      and trigger/internal SECURITY DEFINER functions).
--   5. Restores analytics_events INSERT scoping (prevents forged user_id inserts).
--   6. Adds missing FK on story_reactions(story_id) -> public.stories(id) ON DELETE CASCADE
--      after purging any orphaned rows safely.
--   7. Extends media_assets owner INSERT policy target_bucket allowlist to include
--      'video-uploads' and 'podcast-artwork'.
--
-- Rollback: supabase/rollbacks/00128_mobile_security_and_rls_fixes_rollback.sql
-- =============================================================================

BEGIN;

-- 1. Drop legacy permissive SELECT bypass on public.videos
DROP POLICY IF EXISTS "Visible videos readable" ON public.videos;

-- 2. Harden 'video-uploads' storage policies to enforce owner folder prefix
DROP POLICY IF EXISTS "Authenticated users upload videos" ON storage.objects;
CREATE POLICY "Authenticated users upload videos"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'video-uploads'
    AND (SELECT auth.uid())::text = (storage.foldername(name))[1]
  );

DROP POLICY IF EXISTS "Users update own video uploads" ON storage.objects;
CREATE POLICY "Users update own video uploads"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'video-uploads'
    AND (SELECT auth.uid())::text = (storage.foldername(name))[1]
  )
  WITH CHECK (
    bucket_id = 'video-uploads'
    AND (SELECT auth.uid())::text = (storage.foldername(name))[1]
  );

-- 3. Lock ad spend RPC to service_role only (server route already uses service client)
REVOKE ALL ON FUNCTION public.record_ad_impression_and_spend(UUID, UUID, TEXT, INTEGER)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_ad_impression_and_spend(UUID, UUID, TEXT, INTEGER)
  TO service_role;

-- 4. Revoke unintended anon/authenticated EXECUTE grants on SECURITY DEFINER functions
REVOKE ALL ON FUNCTION public.publish_scheduled_posts()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.publish_scheduled_posts()
  TO service_role;

DO $$
BEGIN
  IF to_regprocedure('public.create_monthly_partition(text,date)') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.create_monthly_partition(text,date) FROM PUBLIC, anon, authenticated';
  END IF;
END $$;

REVOKE EXECUTE ON FUNCTION public.request_account_deletion(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_account_deletion(TEXT) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.cancel_account_deletion(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_account_deletion(UUID, TEXT) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.record_legal_consent(TEXT, TEXT, BOOLEAN, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_legal_consent(TEXT, TEXT, BOOLEAN, TEXT, TEXT, TEXT) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.toggle_page_follow(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.toggle_page_follow(UUID) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.can_manage_page_path(TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_page_path(TEXT, UUID) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.is_verification_admin(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_verification_admin(UUID, BOOLEAN) TO authenticated, service_role;

-- Trigger functions should not be directly callable over PostgREST RPC
REVOKE EXECUTE ON FUNCTION public.fn_sync_community_member_count() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.fn_sync_relief_campaign_raised() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.prevent_active_csam_legal_hold_delete() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.queue_profile_identity_change_rereview() FROM PUBLIC, anon, authenticated;

-- 5. Restore analytics_events INSERT ownership check
DROP POLICY IF EXISTS "analytics_events_insert_all" ON public.analytics_events;
DROP POLICY IF EXISTS "analytics_events_insert_scoped" ON public.analytics_events;
CREATE POLICY "analytics_events_insert_scoped"
  ON public.analytics_events
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    user_id IS NULL
    OR user_id = (SELECT auth.uid())
  );

-- 6. Clean orphan story_reactions (if any) and add missing FK to public.stories
DELETE FROM public.story_reactions sr
WHERE NOT EXISTS (
  SELECT 1 FROM public.stories s WHERE s.id = sr.story_id
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'story_reactions_story_id_fkey'
      AND conrelid = 'public.story_reactions'::regclass
  ) THEN
    ALTER TABLE public.story_reactions
      ADD CONSTRAINT story_reactions_story_id_fkey
      FOREIGN KEY (story_id) REFERENCES public.stories(id) ON DELETE CASCADE;
  END IF;
END $$;

-- 7. Extend media_assets owner INSERT target_bucket allowlist for Reels & podcast artwork
DROP POLICY IF EXISTS media_assets_owner_insert ON public.media_assets;
CREATE POLICY media_assets_owner_insert ON public.media_assets
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (SELECT auth.uid()) = owner_id
    AND stage IN ('uploaded', 'processing')
    AND target_bucket IN (
      'post-media',
      'story-media',
      'avatars',
      'product-images',
      'community-banners',
      'podcast-audio',
      'podcast-video',
      'podcast-artwork',
      'caribbean-sounds',
      'live-replays',
      'page-media',
      'video-uploads'
    )
    AND legal_hold_until IS NULL
    AND promoted_storage_path IS NULL
    AND public_url IS NULL
    AND quarantine_reason IS NULL
    AND scanned_at IS NULL
    AND safety_signals = '{}'::jsonb
    AND sha256_hex IS NULL
    AND perceptual_hash IS NULL
  );

COMMIT;
