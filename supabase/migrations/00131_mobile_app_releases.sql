-- =============================================================================
-- Migration 00131: Mobile App Release Metadata (Direct APK & Update Checks)
-- =============================================================================
-- STATUS: Staged for review — NOT YET APPLIED to production qixlaqwohhrynownvqwp.
--
-- Justification:
--   Enables tukubi.com direct Android APK distribution and non-blocking
--   in-app update awareness (latest_version, min_supported_version, SHA-256
--   integrity hash). Publicly readable; writes restricted to service_role.
--
-- Rollback: supabase/rollbacks/00131_mobile_app_releases_rollback.sql
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.mobile_app_releases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  platform TEXT NOT NULL CHECK (platform IN ('android', 'ios')),
  channel TEXT NOT NULL DEFAULT 'production' CHECK (channel IN ('production', 'beta')),
  latest_version TEXT NOT NULL,
  latest_build_number INTEGER NOT NULL CHECK (latest_build_number > 0),
  min_supported_version TEXT NOT NULL,
  min_supported_build_number INTEGER NOT NULL CHECK (min_supported_build_number > 0),
  download_url TEXT,
  sha256_checksum TEXT,
  release_notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  published_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (platform, channel)
);

ALTER TABLE public.mobile_app_releases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mobile_app_releases FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "mobile_app_releases_select_public" ON public.mobile_app_releases;
CREATE POLICY "mobile_app_releases_select_public"
  ON public.mobile_app_releases
  FOR SELECT
  TO anon, authenticated
  USING (is_active = true);

-- Only service_role / admins may insert/update/delete release metadata (no client write policies).

COMMIT;
