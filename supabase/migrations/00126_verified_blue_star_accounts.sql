-- Migration 00126: Verified / Blue Star Accounts System
-- Extends public.profiles and public.businesses with verification provenance metadata,
-- protects privileged verification columns via BEFORE INSERT OR UPDATE triggers,
-- and creates public.verification_requests with strict RLS and partial unique pending index.

-- 1. Extend public.profiles with verification provenance & backfill existing verified/official accounts
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS verification_source VARCHAR(30)
        CHECK (verification_source IN ('none', 'subscription', 'application', 'admin', 'official'))
        NOT NULL DEFAULT 'none',
    ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS verified_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS verification_category VARCHAR(40);

UPDATE public.profiles
SET verification_source = CASE WHEN is_official = true THEN 'official' ELSE 'admin' END,
    verified_at = COALESCE(verified_at, created_at)
WHERE is_verified = true AND verification_source = 'none';

CREATE INDEX IF NOT EXISTS idx_profiles_verification_source
    ON public.profiles(verification_source)
    WHERE is_verified = true;

-- 2. Extend public.businesses with verification provenance & backfill existing verified businesses
ALTER TABLE public.businesses
    ADD COLUMN IF NOT EXISTS verification_source VARCHAR(30)
        CHECK (verification_source IN ('none', 'subscription', 'application', 'admin'))
        NOT NULL DEFAULT 'none',
    ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS verified_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL;

UPDATE public.businesses
SET verification_source = 'admin',
    verified_at = COALESCE(verified_at, created_at)
WHERE is_verified = true AND verification_source = 'none';

CREATE INDEX IF NOT EXISTS idx_businesses_verification_source
    ON public.businesses(verification_source)
    WHERE is_verified = true;

-- 3. Protect privileged verification columns on public.profiles from direct client mutation
CREATE OR REPLACE FUNCTION public.protect_profile_verification_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_is_admin BOOLEAN := false;
BEGIN
    IF auth.role() = 'service_role' OR current_user IN ('postgres', 'supabase_admin', 'service_role') THEN
        RETURN NEW;
    END IF;

    IF auth.uid() IS NOT NULL THEN
        SELECT EXISTS (
            SELECT 1 FROM public.accounts
            WHERE (profile_id = auth.uid() OR id = auth.uid())
              AND role IN ('admin', 'super_admin', 'superadmin', 'management')
              AND (status IS NULL OR status = 'active')
        ) INTO v_is_admin;
    END IF;

    IF v_is_admin THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF NEW.is_verified IS TRUE
           OR NEW.is_official IS TRUE
           OR NEW.verification_source IS DISTINCT FROM 'none'
           OR NEW.verified_at IS NOT NULL
           OR NEW.verified_by IS NOT NULL
           OR NEW.verification_category IS NOT NULL THEN
            RAISE EXCEPTION 'Privileged profile verification columns cannot be set directly by client callers';
        END IF;
    ELSIF TG_OP = 'UPDATE' THEN
        IF OLD.is_verified IS DISTINCT FROM NEW.is_verified
           OR OLD.is_official IS DISTINCT FROM NEW.is_official
           OR OLD.verification_source IS DISTINCT FROM NEW.verification_source
           OR OLD.verified_at IS DISTINCT FROM NEW.verified_at
           OR OLD.verified_by IS DISTINCT FROM NEW.verified_by
           OR OLD.verification_category IS DISTINCT FROM NEW.verification_category THEN
            RAISE EXCEPTION 'Privileged profile verification columns cannot be modified directly by client callers';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_profile_verification_columns ON public.profiles;
CREATE TRIGGER trg_protect_profile_verification_columns
    BEFORE INSERT OR UPDATE ON public.profiles
    FOR EACH ROW
    EXECUTE FUNCTION public.protect_profile_verification_columns();

-- 4. Protect privileged verification columns on public.businesses from direct client mutation
CREATE OR REPLACE FUNCTION public.protect_business_verification_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_is_admin BOOLEAN := false;
BEGIN
    IF auth.role() = 'service_role' OR current_user IN ('postgres', 'supabase_admin', 'service_role') THEN
        RETURN NEW;
    END IF;

    IF auth.uid() IS NOT NULL THEN
        SELECT EXISTS (
            SELECT 1 FROM public.accounts
            WHERE (profile_id = auth.uid() OR id = auth.uid())
              AND role IN ('admin', 'super_admin', 'superadmin', 'management')
              AND (status IS NULL OR status = 'active')
        ) INTO v_is_admin;
    END IF;

    IF v_is_admin THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF NEW.is_verified IS TRUE
           OR NEW.verification_source IS DISTINCT FROM 'none'
           OR NEW.verified_at IS NOT NULL
           OR NEW.verified_by IS NOT NULL THEN
            RAISE EXCEPTION 'Privileged business verification columns cannot be set directly by client callers';
        END IF;
    ELSIF TG_OP = 'UPDATE' THEN
        IF OLD.is_verified IS DISTINCT FROM NEW.is_verified
           OR OLD.verification_source IS DISTINCT FROM NEW.verification_source
           OR OLD.verified_at IS DISTINCT FROM NEW.verified_at
           OR OLD.verified_by IS DISTINCT FROM NEW.verified_by THEN
            RAISE EXCEPTION 'Privileged business verification columns cannot be modified directly by client callers';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_business_verification_columns ON public.businesses;
CREATE TRIGGER trg_protect_business_verification_columns
    BEFORE INSERT OR UPDATE ON public.businesses
    FOR EACH ROW
    EXECUTE FUNCTION public.protect_business_verification_columns();

-- 5. Create public.verification_requests table + partial unique pending index + strict RLS
CREATE TABLE IF NOT EXISTS public.verification_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    requester_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    target_type VARCHAR(20) NOT NULL CHECK (target_type IN ('profile', 'business')),
    target_id UUID NOT NULL,
    category VARCHAR(40) NOT NULL,
    full_legal_name VARCHAR(150),
    evidence_links JSONB NOT NULL DEFAULT '[]'::jsonb,
    statement TEXT,
    status VARCHAR(30) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'rejected', 'revoked', 'resubmission_required')),
    trigger_reason VARCHAR(40) NOT NULL DEFAULT 'applicant_request'
        CHECK (trigger_reason IN ('applicant_request', 'handle_change_rereview', 'display_name_rereview')),
    reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    decision_note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_verification_requests_open_pending
    ON public.verification_requests(target_type, target_id)
    WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_verification_requests_requester
    ON public.verification_requests(requester_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_verification_requests_status_created
    ON public.verification_requests(status, created_at DESC);

ALTER TABLE public.verification_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Requesters and admins read verification requests" ON public.verification_requests;
CREATE POLICY "Requesters and admins read verification requests"
    ON public.verification_requests
    FOR SELECT
    TO authenticated
    USING (
        auth.uid() = requester_id
        OR EXISTS (
            SELECT 1 FROM public.accounts
            WHERE (profile_id = auth.uid() OR id = auth.uid())
              AND role IN ('admin', 'super_admin', 'superadmin', 'management')
              AND (status IS NULL OR status = 'active')
        )
    );

DROP POLICY IF EXISTS "Requesters submit pending verification requests" ON public.verification_requests;
CREATE POLICY "Requesters submit pending verification requests"
    ON public.verification_requests
    FOR INSERT
    TO authenticated
    WITH CHECK (
        auth.uid() = requester_id
        AND status = 'pending'
        AND reviewed_by IS NULL
        AND reviewed_at IS NULL
        AND decision_note IS NULL
        AND trigger_reason = 'applicant_request'
    );

GRANT SELECT, INSERT ON public.verification_requests TO authenticated;
GRANT ALL ON public.verification_requests TO service_role;
