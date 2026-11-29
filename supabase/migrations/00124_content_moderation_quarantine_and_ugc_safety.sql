-- =============================================================================
-- Migration 00124: Content Moderation, Media Quarantine, CSAM Legal Hold & UGC Safety
-- =============================================================================
-- Governing Rules: AGENTS.md (Mandates 2, 4, 8), TRUST-SAFETY.md, 18 U.S.C. § 2258A,
--                  Apple App Store Guideline 1.2, Google Play UGC Policy
-- Paired Rollback: supabase/rollbacks/00124_content_moderation_quarantine_and_ugc_safety_rollback.sql
--
-- Description:
--   1. Provisions private 'media-quarantine' storage bucket & legal-hold-aware RLS.
--   2. Extends public.media_assets with quarantine/scan/legal-hold columns, hardens
--      owner RLS, and adds BEFORE UPDATE OR DELETE immutability trigger.
--   3. Creates public.blocked_media_hashes (service_role only) and
--      public.csam_incident_reports (service_role + active superadmin only, with
--      forensic/legal-hold immutability trigger).
--   4. Deduplicates open reports safely, expands public.reports target_type CHECK,
--      and adds duplicate open-report unique partial index.
--   5. Expands public.moderation_cases with source, is_csam_redacted, appeal tracking,
--      and 'appealed' status.
--   6. Tracks UGC Community Guidelines acceptance on public.profiles.
--   7. Enforces is_hidden = false & bi-directional blocks in posts & comments SELECT RLS,
--      plus SECURITY INVOKER BEFORE UPDATE immutability triggers on posts.is_hidden &
--      comments.is_hidden.
--   8. Creates SECURITY DEFINER RPC public.submit_content_report with advisory lock,
--      priority mapping, moderation_cases escalation, and 3/5-report crowd-safety auto-shield.
-- =============================================================================

BEGIN;

-- =============================================================================
-- 1. PRIVATE STORAGE BUCKET: 'media-quarantine'
-- =============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'media-quarantine',
    'media-quarantine',
    false,
    104857600, -- 100 MB
    ARRAY[
        'image/jpeg',
        'image/png',
        'image/webp',
        'image/gif',
        'image/avif',
        'image/heic',
        'video/mp4',
        'video/webm',
        'video/quicktime',
        'video/x-matroska',
        'video/3gpp',
        'audio/mpeg',
        'audio/mp4',
        'audio/ogg',
        'audio/wav',
        'audio/aac',
        'audio/webm'
    ]
)
ON CONFLICT (id) DO UPDATE
    SET public = false,
        file_size_limit = EXCLUDED.file_size_limit,
        allowed_mime_types = EXCLUDED.allowed_mime_types;

-- =============================================================================
-- 2. EXTEND PUBLIC.MEDIA_ASSETS & HARDEN IMMUTABILITY / LEGAL HOLD
-- =============================================================================

ALTER TABLE public.media_assets
    ADD COLUMN IF NOT EXISTS target_bucket VARCHAR(40) NOT NULL DEFAULT 'post-media',
    ADD COLUMN IF NOT EXISTS promoted_storage_path TEXT,
    ADD COLUMN IF NOT EXISTS public_url TEXT,
    ADD COLUMN IF NOT EXISTS sha256_hex VARCHAR(64),
    ADD COLUMN IF NOT EXISTS perceptual_hash VARCHAR(64),
    ADD COLUMN IF NOT EXISTS safety_signals JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS scanned_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS legal_hold_until TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_media_assets_sha256
    ON public.media_assets(sha256_hex)
    WHERE sha256_hex IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_media_assets_legal_hold
    ON public.media_assets(legal_hold_until)
    WHERE legal_hold_until IS NOT NULL;

-- Tighten owner RLS on public.media_assets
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
            'caribbean-sounds',
            'live-replays',
            'page-media'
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

DROP POLICY IF EXISTS media_assets_owner_update ON public.media_assets;
CREATE POLICY media_assets_owner_update ON public.media_assets
    FOR UPDATE
    TO authenticated
    USING (
        (SELECT auth.uid()) = owner_id
        AND stage <> 'quarantined'
        AND (legal_hold_until IS NULL OR legal_hold_until <= now())
    )
    WITH CHECK (
        (SELECT auth.uid()) = owner_id
        AND stage NOT IN ('ready', 'quarantined')
        AND legal_hold_until IS NULL
    );

DROP POLICY IF EXISTS media_assets_owner_delete ON public.media_assets;
CREATE POLICY media_assets_owner_delete ON public.media_assets
    FOR DELETE
    TO authenticated
    USING (
        (SELECT auth.uid()) = owner_id
        AND stage <> 'quarantined'
        AND (legal_hold_until IS NULL OR legal_hold_until <= now())
    );

CREATE OR REPLACE FUNCTION public.enforce_media_asset_immutable_safety_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_is_privileged BOOLEAN;
BEGIN
    v_is_privileged := current_user IN ('postgres', 'supabase_admin')
        OR current_setting('role', true) = 'service_role'
        OR auth.role() = 'service_role';

    IF TG_OP = 'DELETE' THEN
        IF OLD.legal_hold_until IS NOT NULL AND OLD.legal_hold_until > now() THEN
            RAISE EXCEPTION 'Cannot delete media_asset % while statutory legal hold is active until %', OLD.id, OLD.legal_hold_until;
        END IF;

        IF v_is_privileged THEN
            RETURN OLD;
        END IF;

        IF OLD.stage = 'quarantined' THEN
            RAISE EXCEPTION 'Cannot delete quarantined media_asset %', OLD.id;
        END IF;

        RETURN OLD;
    END IF;

    IF v_is_privileged THEN
        RETURN NEW;
    END IF;

    IF NEW.stage IS DISTINCT FROM OLD.stage AND NEW.stage IN ('ready', 'quarantined') THEN
        RAISE EXCEPTION 'Only service_role may transition media_asset stage to %', NEW.stage;
    END IF;

    IF NEW.quarantine_reason IS DISTINCT FROM OLD.quarantine_reason
       OR NEW.safety_signals IS DISTINCT FROM OLD.safety_signals
       OR NEW.scanned_at IS DISTINCT FROM OLD.scanned_at
       OR NEW.legal_hold_until IS DISTINCT FROM OLD.legal_hold_until
       OR NEW.promoted_storage_path IS DISTINCT FROM OLD.promoted_storage_path
       OR NEW.public_url IS DISTINCT FROM OLD.public_url
       OR NEW.sha256_hex IS DISTINCT FROM OLD.sha256_hex
       OR NEW.perceptual_hash IS DISTINCT FROM OLD.perceptual_hash
       OR NEW.target_bucket IS DISTINCT FROM OLD.target_bucket
    THEN
        RAISE EXCEPTION 'Only service_role may modify media_asset safety, hash, promotion, or legal-hold fields';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_media_asset_immutable_safety_fields ON public.media_assets;
CREATE TRIGGER trg_enforce_media_asset_immutable_safety_fields
    BEFORE UPDATE OR DELETE ON public.media_assets
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_media_asset_immutable_safety_fields();

-- =============================================================================
-- 3. HASH BLOCKLIST & STATUTORY CSAM INCIDENT LEDGER
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.blocked_media_hashes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sha256_hex VARCHAR(64) UNIQUE,
    perceptual_hash VARCHAR(64),
    category VARCHAR(30) NOT NULL CHECK (category IN ('csam', 'ncii', 'terror_extremism', 'malware')),
    source VARCHAR(60) NOT NULL,
    notes TEXT,
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT blocked_media_hashes_hash_present_check
        CHECK (sha256_hex IS NOT NULL OR perceptual_hash IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_blocked_media_hashes_perceptual
    ON public.blocked_media_hashes(perceptual_hash)
    WHERE perceptual_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_blocked_media_hashes_category
    ON public.blocked_media_hashes(category);

ALTER TABLE public.blocked_media_hashes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blocked_media_hashes FORCE ROW LEVEL SECURITY;
-- Zero client policies on public.blocked_media_hashes: strictly service_role only.

CREATE TABLE IF NOT EXISTS public.csam_incident_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    media_asset_id UUID REFERENCES public.media_assets(id) ON DELETE RESTRICT,
    moderation_case_id UUID REFERENCES public.moderation_cases(id) ON DELETE SET NULL,
    subject_profile_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    quarantine_bucket VARCHAR(40) NOT NULL DEFAULT 'media-quarantine',
    quarantine_path TEXT NOT NULL,
    sha256_hex VARCHAR(64) NOT NULL,
    perceptual_hash VARCHAR(64),
    detector_provider VARCHAR(40) NOT NULL,
    detector_reference_id TEXT,
    confidence_score NUMERIC(5, 4) NOT NULL CHECK (confidence_score BETWEEN 0 AND 1),
    incident_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    legal_hold_until TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '90 days'),
    ncmec_status VARCHAR(24) NOT NULL DEFAULT 'pending_submission'
        CHECK (ncmec_status IN ('pending_submission', 'submitted', 'false_positive_cleared', 'closed_expired')),
    ncmec_report_id TEXT,
    submitted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    submitted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csam_incident_reports_status_hold
    ON public.csam_incident_reports(ncmec_status, legal_hold_until);

CREATE INDEX IF NOT EXISTS idx_csam_incident_reports_subject
    ON public.csam_incident_reports(subject_profile_id)
    WHERE subject_profile_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_csam_incident_reports_case
    ON public.csam_incident_reports(moderation_case_id)
    WHERE moderation_case_id IS NOT NULL;

ALTER TABLE public.csam_incident_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csam_incident_reports FORCE ROW LEVEL SECURITY;

-- Strictly accessible only to service_role and active superadmin accounts.
-- General moderators, admins, management, and regular users are explicitly excluded.
DROP POLICY IF EXISTS "Superadmins read csam incident reports" ON public.csam_incident_reports;
CREATE POLICY "Superadmins read csam incident reports"
    ON public.csam_incident_reports
    FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.accounts
            WHERE (profile_id = (SELECT auth.uid()) OR id = (SELECT auth.uid()))
              AND role IN ('superadmin', 'super_admin')
              AND status = 'active'
        )
    );

DROP POLICY IF EXISTS "Superadmins update csam incident reports" ON public.csam_incident_reports;
CREATE POLICY "Superadmins update csam incident reports"
    ON public.csam_incident_reports
    FOR UPDATE
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.accounts
            WHERE (profile_id = (SELECT auth.uid()) OR id = (SELECT auth.uid()))
              AND role IN ('superadmin', 'super_admin')
              AND status = 'active'
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.accounts
            WHERE (profile_id = (SELECT auth.uid()) OR id = (SELECT auth.uid()))
              AND role IN ('superadmin', 'super_admin')
              AND status = 'active'
        )
    );

CREATE OR REPLACE FUNCTION public.enforce_csam_incident_report_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_is_privileged BOOLEAN;
BEGIN
    v_is_privileged := current_user IN ('postgres', 'supabase_admin')
        OR current_setting('role', true) = 'service_role'
        OR auth.role() = 'service_role';

    IF v_is_privileged THEN
        RETURN NEW;
    END IF;

    -- Superadmin client updates may only advance NCMEC workflow fields
    -- (ncmec_status, ncmec_report_id, submitted_by, submitted_at)
    -- and may never shorten statutory legal_hold_until or alter forensic fields.
    IF NEW.legal_hold_until IS NULL OR NEW.legal_hold_until < OLD.legal_hold_until THEN
        RAISE EXCEPTION 'Cannot shorten or clear statutory legal_hold_until on csam_incident_reports';
    END IF;

    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.media_asset_id IS DISTINCT FROM OLD.media_asset_id
       OR NEW.moderation_case_id IS DISTINCT FROM OLD.moderation_case_id
       OR NEW.subject_profile_id IS DISTINCT FROM OLD.subject_profile_id
       OR NEW.quarantine_bucket IS DISTINCT FROM OLD.quarantine_bucket
       OR NEW.quarantine_path IS DISTINCT FROM OLD.quarantine_path
       OR NEW.sha256_hex IS DISTINCT FROM OLD.sha256_hex
       OR NEW.perceptual_hash IS DISTINCT FROM OLD.perceptual_hash
       OR NEW.detector_provider IS DISTINCT FROM OLD.detector_provider
       OR NEW.detector_reference_id IS DISTINCT FROM OLD.detector_reference_id
       OR NEW.confidence_score IS DISTINCT FROM OLD.confidence_score
       OR NEW.incident_metadata IS DISTINCT FROM OLD.incident_metadata
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
    THEN
        RAISE EXCEPTION 'Forensic fields on csam_incident_reports are immutable for non-service_role callers';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_csam_incident_report_immutability ON public.csam_incident_reports;
CREATE TRIGGER trg_enforce_csam_incident_report_immutability
    BEFORE UPDATE ON public.csam_incident_reports
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_csam_incident_report_immutability();

CREATE OR REPLACE FUNCTION public.prevent_active_csam_legal_hold_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF OLD.legal_hold_until > now() THEN
        RAISE EXCEPTION 'Statutory 90-day preservation hold active on csam_incident_reports % until %', OLD.id, OLD.legal_hold_until;
    END IF;
    RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_active_csam_legal_hold_delete ON public.csam_incident_reports;
CREATE TRIGGER trg_prevent_active_csam_legal_hold_delete
    BEFORE DELETE ON public.csam_incident_reports
    FOR EACH ROW
    EXECUTE FUNCTION public.prevent_active_csam_legal_hold_delete();

-- Storage RLS helper & policies for 'media-quarantine' (defined after csam_incident_reports exists)
CREATE OR REPLACE FUNCTION public.is_quarantine_object_locked(p_bucket TEXT, p_path TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_caller_uid UUID;
    v_is_privileged BOOLEAN;
BEGIN
    v_is_privileged := (
        current_setting('role', true) = 'service_role'
        OR auth.role() = 'service_role'
        OR (current_setting('role', true) IN ('postgres', 'supabase_admin') AND auth.uid() IS NULL)
    );

    IF NOT v_is_privileged THEN
        v_caller_uid := auth.uid();
        IF v_caller_uid IS NULL
           OR p_bucket IS DISTINCT FROM 'media-quarantine'
           OR p_path IS NULL
           OR (storage.foldername(p_path))[1] IS DISTINCT FROM v_caller_uid::text
        THEN
            RETURN false;
        END IF;
    END IF;

    RETURN EXISTS (
        SELECT 1 FROM public.media_assets ma
        WHERE ma.storage_path = p_path
          AND (v_is_privileged OR ma.owner_id = v_caller_uid)
          AND (
              ma.stage = 'quarantined'
              OR (ma.legal_hold_until IS NOT NULL AND ma.legal_hold_until > now())
          )
    )
    OR EXISTS (
        SELECT 1 FROM public.csam_incident_reports cir
        WHERE cir.quarantine_bucket = p_bucket
          AND cir.quarantine_path = p_path
          AND cir.legal_hold_until > now()
    );
END;
$$;

REVOKE ALL ON FUNCTION public.is_quarantine_object_locked(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_quarantine_object_locked(TEXT, TEXT) TO authenticated, service_role;

DROP POLICY IF EXISTS "Quarantine owner upload" ON storage.objects;
CREATE POLICY "Quarantine owner upload"
    ON storage.objects
    FOR INSERT
    TO authenticated
    WITH CHECK (
        bucket_id = 'media-quarantine'
        AND auth.role() = 'authenticated'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

DROP POLICY IF EXISTS "Quarantine owner read non-legal-hold" ON storage.objects;
CREATE POLICY "Quarantine owner read non-legal-hold"
    ON storage.objects
    FOR SELECT
    TO authenticated
    USING (
        bucket_id = 'media-quarantine'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
        AND NOT public.is_quarantine_object_locked('media-quarantine', name)
    );

DROP POLICY IF EXISTS "Quarantine owner delete non-legal-hold" ON storage.objects;
CREATE POLICY "Quarantine owner delete non-legal-hold"
    ON storage.objects
    FOR DELETE
    TO authenticated
    USING (
        bucket_id = 'media-quarantine'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
        AND NOT public.is_quarantine_object_locked('media-quarantine', name)
    );

-- =============================================================================
-- 4. REPORTS, MODERATION_CASES & PROFILES UGC TERMS EXTENSIONS
-- =============================================================================

DO $$
DECLARE
    v_constraint_name TEXT;
BEGIN
    FOR v_constraint_name IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'public.reports'::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) ILIKE '%target_type%'
    LOOP
        EXECUTE format('ALTER TABLE public.reports DROP CONSTRAINT IF EXISTS %I', v_constraint_name);
    END LOOP;
END $$;

ALTER TABLE public.reports
    DROP CONSTRAINT IF EXISTS reports_target_type_check;

ALTER TABLE public.reports
    ADD CONSTRAINT reports_target_type_check
    CHECK (target_type IN (
        'post', 'comment', 'profile', 'message', 'community',
        'livestream', 'video', 'story', 'product', 'sound', 'podcast'
    ));

-- Safely dismiss pre-existing duplicate open/reviewing reports (keeping newest)
-- before creating the partial unique index.
WITH ranked_open_reports AS (
    SELECT id,
           ROW_NUMBER() OVER (
               PARTITION BY reporter_id, target_type, target_id
               ORDER BY created_at DESC, id DESC
           ) AS rn
    FROM public.reports
    WHERE status IN ('open', 'reviewing')
      AND reporter_id IS NOT NULL
)
UPDATE public.reports r
SET status = 'dismissed'
FROM ranked_open_reports ror
WHERE r.id = ror.id
  AND ror.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_reports_unique_open_per_user
    ON public.reports(reporter_id, target_type, target_id)
    WHERE status IN ('open', 'reviewing');

ALTER TABLE public.moderation_cases
    ADD COLUMN IF NOT EXISTS source VARCHAR(24) NOT NULL DEFAULT 'user_report',
    ADD COLUMN IF NOT EXISTS is_csam_redacted BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS appellant_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS appeal_submitted_at TIMESTAMPTZ;

ALTER TABLE public.moderation_cases
    DROP CONSTRAINT IF EXISTS moderation_cases_source_check;

ALTER TABLE public.moderation_cases
    ADD CONSTRAINT moderation_cases_source_check
    CHECK (source IN ('user_report', 'automated_scan', 'threshold_auto_hide', 'staff_escalation'));

DO $$
DECLARE
    v_constraint_name TEXT;
BEGIN
    FOR v_constraint_name IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'public.moderation_cases'::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) ~* '\mstatus\M'
          AND pg_get_constraintdef(oid) NOT ILIKE '%appeal_status%'
          AND pg_get_constraintdef(oid) ILIKE '%queued%'
    LOOP
        EXECUTE format('ALTER TABLE public.moderation_cases DROP CONSTRAINT IF EXISTS %I', v_constraint_name);
    END LOOP;
END $$;

ALTER TABLE public.moderation_cases
    DROP CONSTRAINT IF EXISTS moderation_cases_status_check;

ALTER TABLE public.moderation_cases
    ADD CONSTRAINT moderation_cases_status_check
    CHECK (status IN ('queued', 'assigned', 'decided', 'escalated', 'appealed'));

CREATE INDEX IF NOT EXISTS idx_moderation_cases_active_target
    ON public.moderation_cases(target_type, target_id)
    WHERE status IN ('queued', 'assigned', 'escalated');

ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS ugc_terms_accepted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS ugc_terms_version VARCHAR(20);

-- =============================================================================
-- 5. SUPPRESSION RLS (IS_HIDDEN = FALSE) & IMMUTABILITY TRIGGERS
-- =============================================================================

-- Preserve all block/schedule/community/visibility/page/deleted_at rules from 00096 + 00115
-- while enforcing is_hidden = false for non-author, non-moderator viewers.
DROP POLICY IF EXISTS "View posts policy" ON public.posts;
CREATE POLICY "View posts policy"
    ON public.posts
    FOR SELECT
    TO anon, authenticated
    USING (
        deleted_at IS NULL
        AND (
            -- 1. Author, authorized Page manager, or active moderator can view (for drafts/appeals/moderation)
            ((SELECT auth.uid()) IS NOT NULL AND (
                author_id = (SELECT auth.uid())
                OR created_by_user_id = (SELECT auth.uid())
                OR (page_id IS NOT NULL AND public.is_page_member(page_id, (SELECT auth.uid())))
                OR public.is_moderator()
            ))
            OR (
                -- 2. Non-author, non-moderator viewers only see non-hidden, published, due posts
                is_hidden = false
                AND (post_status IS NULL OR post_status = 'published')
                AND (scheduled_at IS NULL OR scheduled_at <= now())
                -- 3. Bi-directional block enforcement
                AND (
                    (SELECT auth.uid()) IS NULL
                    OR NOT EXISTS (
                        SELECT 1 FROM public.blocks b
                        WHERE (b.blocker_id = (SELECT auth.uid()) AND b.blocked_id = posts.author_id)
                           OR (b.blocker_id = posts.author_id AND b.blocked_id = (SELECT auth.uid()))
                    )
                )
                -- 4. Community privacy boundary
                AND (
                    community_id IS NULL
                    OR public.is_active_community_member(community_id)
                    OR EXISTS (
                        SELECT 1 FROM public.communities c
                        WHERE c.id = posts.community_id
                          AND c.join_policy = 'public'
                    )
                )
                -- 5. Post visibility rules
                AND (
                    visibility = 'public'
                    OR (
                        visibility = 'followers'
                        AND (SELECT auth.uid()) IS NOT NULL
                        AND (
                            EXISTS (
                                SELECT 1 FROM public.follows f
                                WHERE f.follower_id = (SELECT auth.uid())
                                  AND f.following_id = posts.author_id
                            )
                            OR (
                                page_id IS NOT NULL
                                AND EXISTS (
                                    SELECT 1 FROM public.page_followers pf
                                    WHERE pf.user_id = (SELECT auth.uid())
                                      AND pf.page_id = posts.page_id
                                )
                            )
                        )
                    )
                    OR (
                        visibility = 'friends'
                        AND (SELECT auth.uid()) IS NOT NULL
                        AND EXISTS (
                            SELECT 1 FROM public.friendships fr
                            WHERE fr.status = 'accepted'
                              AND (
                                  (fr.requester_id = (SELECT auth.uid()) AND fr.addressee_id = posts.author_id)
                                  OR (fr.addressee_id = (SELECT auth.uid()) AND fr.requester_id = posts.author_id)
                              )
                        )
                    )
                )
            )
        )
    );

-- Drop legacy permissive SELECT policy from 00021 that could otherwise bypass View comments policy
DROP POLICY IF EXISTS "Read comments on visible posts" ON public.comments;
DROP POLICY IF EXISTS "View comments policy" ON public.comments;
CREATE POLICY "View comments policy"
    ON public.comments
    FOR SELECT
    TO anon, authenticated
    USING (
        (
            (post_id IS NOT NULL AND EXISTS (
                SELECT 1 FROM public.posts p WHERE p.id = comments.post_id
            ))
            OR (video_id IS NOT NULL AND EXISTS (
                SELECT 1 FROM public.videos v WHERE v.id = comments.video_id
            ))
        )
        AND (
            comments.is_hidden = false
            OR comments.author_id = (SELECT auth.uid())
            OR public.is_moderator()
        )
        AND (
            comments.author_id = (SELECT auth.uid())
            OR public.is_moderator()
            OR (SELECT auth.uid()) IS NULL
            OR NOT EXISTS (
                SELECT 1 FROM public.blocks b
                WHERE (b.blocker_id = (SELECT auth.uid()) AND b.blocked_id = comments.author_id)
                   OR (b.blocker_id = comments.author_id AND b.blocked_id = (SELECT auth.uid()))
            )
        )
    );

CREATE INDEX IF NOT EXISTS idx_comments_is_hidden
    ON public.comments(post_id, is_hidden)
    WHERE is_hidden = false;

CREATE OR REPLACE FUNCTION public.enforce_post_moderation_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NEW.is_hidden IS DISTINCT FROM OLD.is_hidden THEN
        IF current_user IN ('postgres', 'supabase_admin')
           OR current_setting('role', true) = 'service_role'
           OR auth.role() = 'service_role'
           OR public.is_moderator()
        THEN
            RETURN NEW;
        END IF;
        RAISE EXCEPTION 'Only moderators or service_role may modify posts.is_hidden';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_post_moderation_immutability ON public.posts;
CREATE TRIGGER trg_enforce_post_moderation_immutability
    BEFORE UPDATE ON public.posts
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_post_moderation_immutability();

CREATE OR REPLACE FUNCTION public.enforce_comment_moderation_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NEW.is_hidden IS DISTINCT FROM OLD.is_hidden THEN
        IF current_user IN ('postgres', 'supabase_admin')
           OR current_setting('role', true) = 'service_role'
           OR auth.role() = 'service_role'
           OR public.is_moderator()
        THEN
            RETURN NEW;
        END IF;
        RAISE EXCEPTION 'Only moderators or service_role may modify comments.is_hidden';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_comment_moderation_immutability ON public.comments;
CREATE TRIGGER trg_enforce_comment_moderation_immutability
    BEFORE UPDATE ON public.comments
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_comment_moderation_immutability();

-- =============================================================================
-- 6. ATOMIC SERVER-SIDE REPORTING RPC (submit_content_report)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.submit_content_report(
    p_target_type TEXT,
    p_target_id UUID,
    p_reason TEXT,
    p_details TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_reporter_id UUID;
    v_priority public.moderation_priority;
    v_new_rank SMALLINT;
    v_existing_rank SMALLINT;
    v_report_id UUID;
    v_case_id UUID;
    v_case_priority public.moderation_priority;
    v_case_source VARCHAR(24);
    v_case_signals JSONB;
    v_duplicate BOOLEAN := false;
    v_auto_hidden BOOLEAN := false;
    v_was_already_auto_hidden BOOLEAN := false;
    v_critical_reporters INTEGER := 0;
    v_high_reporters INTEGER := 0;
    v_total_reporters INTEGER := 0;
    v_clean_details TEXT;
BEGIN
    v_reporter_id := auth.uid();
    IF v_reporter_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required to submit a content report';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.accounts a
        WHERE (a.profile_id = v_reporter_id OR a.id = v_reporter_id)
          AND a.status IN ('suspended', 'deactivated')
    ) THEN
        RAISE EXCEPTION 'Account is not active';
    END IF;

    IF p_target_type IS NULL OR p_target_type NOT IN (
        'post', 'comment', 'profile', 'message', 'community',
        'livestream', 'video', 'story', 'product', 'sound', 'podcast'
    ) THEN
        RAISE EXCEPTION 'Invalid target_type: %', COALESCE(p_target_type, '<null>');
    END IF;

    IF p_target_id IS NULL THEN
        RAISE EXCEPTION 'target_id is required';
    END IF;

    IF p_reason IS NULL OR p_reason NOT IN (
        'spam', 'harassment', 'hate_speech', 'scam_fraud', 'misinformation',
        'impersonation', 'self_harm', 'child_safety', 'copyright', 'other'
    ) THEN
        RAISE EXCEPTION 'Invalid report reason: %', COALESCE(p_reason, '<null>');
    END IF;

    IF p_target_type = 'profile' AND p_target_id = v_reporter_id THEN
        RAISE EXCEPTION 'Users cannot report their own profile';
    END IF;

    v_clean_details := NULLIF(left(trim(COALESCE(p_details, '')), 2000), '');

    v_priority := CASE
        WHEN p_reason IN ('child_safety', 'self_harm') THEN 'critical'::public.moderation_priority
        WHEN p_reason IN ('hate_speech', 'harassment', 'scam_fraud', 'impersonation') THEN 'high'::public.moderation_priority
        WHEN p_reason IN ('spam', 'copyright', 'misinformation') THEN 'medium'::public.moderation_priority
        ELSE 'low'::public.moderation_priority
    END;

    v_new_rank := CASE v_priority
        WHEN 'critical'::public.moderation_priority THEN 4
        WHEN 'high'::public.moderation_priority THEN 3
        WHEN 'medium'::public.moderation_priority THEN 2
        ELSE 1
    END;

    -- Serialize concurrent report / moderation_case creation for the same target
    PERFORM pg_advisory_xact_lock(hashtextextended(p_target_type || ':' || p_target_id::text, 0));

    -- Idempotent duplicate open-report check
    SELECT r.id INTO v_report_id
    FROM public.reports r
    WHERE r.reporter_id = v_reporter_id
      AND r.target_type = p_target_type
      AND r.target_id = p_target_id
      AND r.status IN ('open', 'reviewing')
    LIMIT 1;

    IF v_report_id IS NOT NULL THEN
        v_duplicate := true;
    ELSE
        INSERT INTO public.reports (reporter_id, target_type, target_id, reason, details, status)
        VALUES (v_reporter_id, p_target_type, p_target_id, p_reason, v_clean_details, 'open')
        ON CONFLICT (reporter_id, target_type, target_id) WHERE status IN ('open', 'reviewing')
        DO NOTHING
        RETURNING id INTO v_report_id;

        IF v_report_id IS NULL THEN
            v_duplicate := true;
            SELECT r.id INTO v_report_id
            FROM public.reports r
            WHERE r.reporter_id = v_reporter_id
              AND r.target_type = p_target_type
              AND r.target_id = p_target_id
              AND r.status IN ('open', 'reviewing')
            LIMIT 1;
        END IF;
    END IF;

    -- Look up existing active moderation case for this target
    SELECT id, priority, source, signals
    INTO v_case_id, v_case_priority, v_case_source, v_case_signals
    FROM public.moderation_cases
    WHERE target_type = p_target_type
      AND target_id = p_target_id
      AND status IN ('queued', 'assigned', 'escalated')
    ORDER BY created_at DESC
    LIMIT 1
    FOR UPDATE;

    -- If this is a duplicate open report and an active case already exists,
    -- return immediately without mutating case signals/priority or logging duplicate audits.
    IF v_duplicate AND v_case_id IS NOT NULL THEN
        RETURN jsonb_build_object(
            'report_id', v_report_id,
            'case_id', v_case_id,
            'priority', v_case_priority::TEXT,
            'auto_hidden', (v_case_source = 'threshold_auto_hide' OR COALESCE((v_case_signals->>'auto_hidden')::BOOLEAN, false)),
            'duplicate', true
        );
    END IF;

    v_was_already_auto_hidden := (v_case_source = 'threshold_auto_hide');

    -- Aggregate distinct open reporters for this target
    SELECT
        COUNT(DISTINCT reporter_id)::INTEGER,
        COUNT(DISTINCT reporter_id) FILTER (WHERE reason IN ('child_safety', 'self_harm'))::INTEGER,
        COUNT(DISTINCT reporter_id) FILTER (
            WHERE reason IN ('child_safety', 'self_harm', 'hate_speech', 'harassment', 'scam_fraud', 'impersonation')
        )::INTEGER
    INTO v_total_reporters, v_critical_reporters, v_high_reporters
    FROM public.reports
    WHERE target_type = p_target_type
      AND target_id = p_target_id
      AND status IN ('open', 'reviewing');

    -- Upsert or escalate active moderation case
    IF v_case_id IS NULL THEN
        INSERT INTO public.moderation_cases (
            target_type,
            target_id,
            report_id,
            signals,
            priority,
            status,
            source
        )
        VALUES (
            p_target_type,
            p_target_id,
            v_report_id,
            jsonb_build_object(
                'latest_reason', p_reason,
                'open_reporters', v_total_reporters,
                'critical_reporters', v_critical_reporters,
                'high_reporters', v_high_reporters
            ),
            v_priority,
            'queued',
            'user_report'
        )
        RETURNING id, priority, source INTO v_case_id, v_case_priority, v_case_source;
    ELSE
        v_existing_rank := CASE v_case_priority
            WHEN 'critical'::public.moderation_priority THEN 4
            WHEN 'high'::public.moderation_priority THEN 3
            WHEN 'medium'::public.moderation_priority THEN 2
            ELSE 1
        END;

        IF v_new_rank > v_existing_rank THEN
            v_case_priority := v_priority;
        END IF;

        UPDATE public.moderation_cases
        SET priority = v_case_priority,
            report_id = COALESCE(report_id, v_report_id),
            signals = COALESCE(v_case_signals, '{}'::jsonb) || jsonb_build_object(
                'latest_reason', p_reason,
                'open_reporters', v_total_reporters,
                'critical_reporters', v_critical_reporters,
                'high_reporters', v_high_reporters
            )
        WHERE id = v_case_id;
    END IF;

    -- Crowd-safety auto-shield:
    -- >= 3 distinct open critical reports ('child_safety' / 'self_harm')
    -- OR >= 5 distinct open high-priority reports
    IF v_critical_reporters >= 3 OR v_high_reporters >= 5 THEN
        v_auto_hidden := true;
        v_case_priority := 'critical'::public.moderation_priority;

        IF p_target_type = 'post' THEN
            UPDATE public.posts
            SET is_hidden = true
            WHERE id = p_target_id
              AND is_hidden = false;
        ELSIF p_target_type = 'comment' THEN
            UPDATE public.comments
            SET is_hidden = true
            WHERE id = p_target_id
              AND is_hidden = false;
        ELSIF p_target_type = 'video' THEN
            UPDATE public.videos
            SET moderation_status = 'flagged'
            WHERE id = p_target_id
              AND moderation_status <> 'rejected';
        END IF;

        UPDATE public.moderation_cases
        SET priority = 'critical'::public.moderation_priority,
            source = 'threshold_auto_hide',
            status = CASE WHEN status = 'queued' THEN 'escalated' ELSE status END,
            signals = COALESCE(signals, '{}'::jsonb) || jsonb_build_object(
                'auto_hidden', true,
                'critical_reporters', v_critical_reporters,
                'high_reporters', v_high_reporters
            )
        WHERE id = v_case_id;

        IF NOT v_was_already_auto_hidden THEN
            INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
            VALUES (
                v_reporter_id,
                'moderation.threshold_auto_hide',
                p_target_type,
                p_target_id,
                jsonb_build_object(
                    'case_id', v_case_id,
                    'critical_reporters', v_critical_reporters,
                    'high_reporters', v_high_reporters
                )
            );
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'report_id', v_report_id,
        'case_id', v_case_id,
        'priority', v_case_priority::TEXT,
        'auto_hidden', v_auto_hidden,
        'duplicate', v_duplicate
    );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_content_report(TEXT, UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_content_report(TEXT, UUID, TEXT, TEXT) TO authenticated, service_role;

COMMIT;
