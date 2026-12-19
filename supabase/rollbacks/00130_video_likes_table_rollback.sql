-- Rollback for Migration 00130: Dedicated Video Likes Table
BEGIN;

DROP TRIGGER IF EXISTS trg_sync_video_likes_count ON public.video_likes;
DROP FUNCTION IF EXISTS public.fn_sync_video_likes_count();
DROP TABLE IF EXISTS public.video_likes;

COMMIT;
