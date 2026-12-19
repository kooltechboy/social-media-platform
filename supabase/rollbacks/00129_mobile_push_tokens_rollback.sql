-- Rollback for Migration 00129: Mobile Push Notification Tokens
BEGIN;

DROP TRIGGER IF EXISTS trg_mobile_push_tokens_updated_at ON public.mobile_push_tokens;
DROP FUNCTION IF EXISTS public.fn_touch_mobile_push_tokens_updated_at();
DROP TABLE IF EXISTS public.mobile_push_tokens;

COMMIT;
