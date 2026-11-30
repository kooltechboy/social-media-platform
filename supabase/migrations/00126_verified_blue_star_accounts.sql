-- Migration 00126: Verified / Blue Star Accounts System
-- Extends public.profiles and public.businesses with verification provenance metadata,
-- protects privileged verification columns via SECURITY INVOKER BEFORE INSERT OR UPDATE triggers,
-- repairs 00125 creator_accounts trigger to SECURITY INVOKER,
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

-- 3. Narrow SECURITY DEFINER admin lookup helper (triggers themselves stay SECURITY INVOKER)
CREATE OR REPLACE FUNCTION public.is_verification_admin(
    p_uid UUID,
    p_include_finance BOOLEAN DEFAULT false
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT CASE
        WHEN p_uid IS NULL THEN false
        ELSE EXISTS (
            SELECT 1 FROM public.accounts
            WHERE (profile_id = p_uid OR id = p_uid)
              AND COALESCE(status, 'active') = 'active'
              AND (
                  role IN ('admin', 'super_admin', 'superadmin', 'management')
                  OR (p_include_finance AND role = 'finance')
              )
        )
    END;
$$;

REVOKE ALL ON FUNCTION public.is_verification_admin(UUID, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_verification_admin(UUID, BOOLEAN) TO authenticated, service_role;

-- 4. Protect privileged verification columns on public.profiles from direct client mutation
CREATE OR REPLACE FUNCTION public.protect_profile_verification_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF auth.role() = 'service_role'
       OR current_user IN ('postgres', 'supabase_admin', 'service_role')
       OR public.is_verification_admin(auth.uid(), false) THEN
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

        -- Anti-impersonation guard at the DB boundary: any handle or display_name change on a
        -- verified non-official profile (including mobile direct updates and REST API writes)
        -- atomically revokes verification before committing the new identity.
        IF OLD.is_verified IS TRUE AND COALESCE(OLD.is_official, false) IS FALSE THEN
            IF LOWER(TRIM(COALESCE(OLD.username, ''))) IS DISTINCT FROM LOWER(TRIM(COALESCE(NEW.username, '')))
               OR (
                   NULLIF(regexp_replace(LOWER(TRIM(COALESCE(OLD.display_name, ''))), '\s+', ' ', 'g'), '') IS NOT NULL
                   AND NULLIF(regexp_replace(LOWER(TRIM(COALESCE(NEW.display_name, ''))), '\s+', ' ', 'g'), '') IS NOT NULL
                   AND regexp_replace(LOWER(TRIM(COALESCE(OLD.display_name, ''))), '\s+', ' ', 'g')
                       IS DISTINCT FROM regexp_replace(LOWER(TRIM(COALESCE(NEW.display_name, ''))), '\s+', ' ', 'g')
               ) THEN
                NEW.is_verified := false;
                NEW.verification_source := 'none';
                NEW.verified_at := NULL;
                NEW.verified_by := NULL;
            END IF;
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

-- 4b. Queue identity-change re-review & sync creator_accounts atomically on verified non-official renames
CREATE OR REPLACE FUNCTION public.queue_profile_identity_change_rereview()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_username_changed BOOLEAN;
    v_display_name_changed BOOLEAN;
    v_reason VARCHAR(40);
    v_statement TEXT;
BEGIN
    IF OLD.is_verified IS TRUE AND COALESCE(OLD.is_official, false) IS FALSE AND NEW.is_verified IS FALSE THEN
        v_username_changed := LOWER(TRIM(COALESCE(OLD.username, ''))) IS DISTINCT FROM LOWER(TRIM(COALESCE(NEW.username, '')));
        v_display_name_changed :=
            NULLIF(regexp_replace(LOWER(TRIM(COALESCE(OLD.display_name, ''))), '\s+', ' ', 'g'), '') IS NOT NULL
            AND NULLIF(regexp_replace(LOWER(TRIM(COALESCE(NEW.display_name, ''))), '\s+', ' ', 'g'), '') IS NOT NULL
            AND regexp_replace(LOWER(TRIM(COALESCE(OLD.display_name, ''))), '\s+', ' ', 'g')
                IS DISTINCT FROM regexp_replace(LOWER(TRIM(COALESCE(NEW.display_name, ''))), '\s+', ' ', 'g');

        IF v_username_changed OR v_display_name_changed THEN
            UPDATE public.creator_accounts
            SET is_verified = false,
                updated_at = NOW()
            WHERE profile_id = NEW.id
              AND is_verified IS TRUE;

            v_reason := CASE WHEN v_username_changed THEN 'handle_change_rereview' ELSE 'display_name_rereview' END;
            v_statement := 'Automatic anti-impersonation re-review triggered: ' ||
                trim(both '; ' from concat_ws('; ',
                    CASE WHEN v_username_changed THEN '@' || LOWER(TRIM(COALESCE(OLD.username, ''))) || ' -> @' || LOWER(TRIM(COALESCE(NEW.username, ''))) END,
                    CASE WHEN v_display_name_changed THEN 'display_name changed' END
                )) || '.';

            INSERT INTO public.verification_requests (
                requester_id,
                target_type,
                target_id,
                category,
                full_legal_name,
                evidence_links,
                statement,
                status,
                trigger_reason,
                created_at,
                updated_at
            )
            VALUES (
                NEW.id,
                'profile',
                NEW.id,
                COALESCE(NULLIF(TRIM(COALESCE(OLD.verification_category, '')), ''), 'identity_rereview'),
                NULLIF(TRIM(COALESCE(NEW.display_name, '')), ''),
                '{}'::TEXT[],
                v_statement,
                'pending',
                v_reason,
                NOW(),
                NOW()
            )
            ON CONFLICT (target_type, target_id) WHERE status = 'pending'
            DO UPDATE SET
                trigger_reason = EXCLUDED.trigger_reason,
                full_legal_name = EXCLUDED.full_legal_name,
                statement = EXCLUDED.statement,
                updated_at = NOW();
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.queue_profile_identity_change_rereview() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_queue_profile_identity_change_rereview ON public.profiles;
CREATE TRIGGER trg_queue_profile_identity_change_rereview
    AFTER UPDATE ON public.profiles
    FOR EACH ROW
    EXECUTE FUNCTION public.queue_profile_identity_change_rereview();

-- 5. Protect privileged verification columns on public.businesses from direct client mutation
CREATE OR REPLACE FUNCTION public.protect_business_verification_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF auth.role() = 'service_role'
       OR current_user IN ('postgres', 'supabase_admin', 'service_role')
       OR public.is_verification_admin(auth.uid(), false) THEN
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

-- 6. Repair 00125 creator_accounts column protection trigger to SECURITY INVOKER
CREATE OR REPLACE FUNCTION public.protect_creator_account_privileged_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF auth.role() = 'service_role'
       OR current_user IN ('postgres', 'supabase_admin', 'service_role')
       OR public.is_verification_admin(auth.uid(), true) THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF NEW.is_verified IS TRUE
           OR NEW.kyc_status IS DISTINCT FROM 'unverified'
           OR NEW.payout_threshold_minor IS DISTINCT FROM 5000 THEN
            RAISE EXCEPTION 'Privileged creator_accounts columns (is_verified, kyc_status, payout_threshold_minor) cannot be set directly by client callers';
        END IF;
    ELSIF TG_OP = 'UPDATE' THEN
        IF OLD.is_verified IS DISTINCT FROM NEW.is_verified
           OR OLD.kyc_status IS DISTINCT FROM NEW.kyc_status
           OR OLD.payout_threshold_minor IS DISTINCT FROM NEW.payout_threshold_minor THEN
            RAISE EXCEPTION 'Privileged creator_accounts columns (is_verified, kyc_status, payout_threshold_minor) cannot be modified directly by client callers';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

-- 7. Create public.verification_requests table + partial unique pending index + strict RLS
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
        OR public.is_verification_admin(auth.uid(), false)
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
        AND (
            (target_type = 'profile' AND target_id = auth.uid())
            OR (
                target_type = 'business'
                AND EXISTS (
                    SELECT 1 FROM public.businesses b
                    WHERE b.id = target_id
                      AND b.owner_id = auth.uid()
                      AND b.deleted_at IS NULL
                )
            )
        )
    );

GRANT SELECT, INSERT ON public.verification_requests TO authenticated;
GRANT ALL ON public.verification_requests TO service_role;
