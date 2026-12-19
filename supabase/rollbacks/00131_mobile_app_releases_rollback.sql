-- Rollback for Migration 00131: Mobile App Release Metadata
BEGIN;

DROP TABLE IF EXISTS public.mobile_app_releases;

COMMIT;
