-- =============================================================================
-- Migration 00130: Dedicated Video Likes Table (Reels & Shorts)
-- =============================================================================
-- STATUS: Staged for review — NOT YET APPLIED to production qixlaqwohhrynownvqwp.
--
-- Justification:
--   Web reel-actions.ts and short-actions.ts currently overload
--   video_views.completed as a boolean "like" flag and perform non-atomic
--   read-modify-write updates on videos.likes_count. This migration provides a
--   dedicated normalized table with owner RLS and an atomic counter trigger.
--
-- Rollback: supabase/rollbacks/00130_video_likes_table_rollback.sql
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.video_likes (
  video_id UUID NOT NULL REFERENCES public.videos(id) ON DELETE CASCADE,
  profile_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (video_id, profile_id)
);

CREATE INDEX IF NOT EXISTS idx_video_likes_profile
  ON public.video_likes (profile_id, created_at DESC);

ALTER TABLE public.video_likes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.video_likes FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "video_likes_select_visible" ON public.video_likes;
CREATE POLICY "video_likes_select_visible"
  ON public.video_likes
  FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.videos v WHERE v.id = video_likes.video_id
    )
  );

DROP POLICY IF EXISTS "video_likes_insert_own" ON public.video_likes;
CREATE POLICY "video_likes_insert_own"
  ON public.video_likes
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = profile_id);

DROP POLICY IF EXISTS "video_likes_delete_own" ON public.video_likes;
CREATE POLICY "video_likes_delete_own"
  ON public.video_likes
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = profile_id);

CREATE OR REPLACE FUNCTION public.fn_sync_video_likes_count()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.videos
      SET likes_count = COALESCE(likes_count, 0) + 1
      WHERE id = NEW.video_id;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.videos
      SET likes_count = GREATEST(0, COALESCE(likes_count, 0) - 1)
      WHERE id = OLD.video_id;
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.fn_sync_video_likes_count()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_sync_video_likes_count ON public.video_likes;
CREATE TRIGGER trg_sync_video_likes_count
  AFTER INSERT OR DELETE ON public.video_likes
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_sync_video_likes_count();

COMMIT;
