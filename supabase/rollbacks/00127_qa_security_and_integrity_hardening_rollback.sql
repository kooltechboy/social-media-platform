-- Rollback for Migration 00127: QA Deep-Dive Security, RLS, Payment & Performance Hardening
BEGIN;

DROP INDEX IF EXISTS public.idx_video_shares_shared_by;
DROP INDEX IF EXISTS public.idx_video_shares_video_id;
DROP INDEX IF EXISTS public.idx_video_saves_video_id;

DROP TRIGGER IF EXISTS trg_guard_event_verification_columns ON public.events;
DROP FUNCTION IF EXISTS public.guard_event_verification_columns();

COMMIT;
