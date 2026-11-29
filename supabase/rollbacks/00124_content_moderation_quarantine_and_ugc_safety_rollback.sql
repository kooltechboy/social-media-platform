-- =============================================================================
-- Rollback Script for Migration 00124: Content Moderation, Quarantine & UGC Safety
-- =============================================================================
-- STATUTORY PRESERVATION MANDATE (18 U.S.C. § 2258A):
--   This rollback MUST NEVER drop public.csam_incident_reports or purge
--   media_assets / storage objects subject to an active 90-day legal hold
--   (legal_hold_until > now()) or active quarantine.
-- =============================================================================

BEGIN;

-- 1. Drop atomic reporting RPC
REVOKE ALL ON FUNCTION public.submit_content_report(TEXT, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated, service_role;
DROP FUNCTION IF EXISTS public.submit_content_report(TEXT, UUID, TEXT, TEXT);

-- 2. Drop posts & comments moderation immutability triggers
DROP TRIGGER IF EXISTS trg_enforce_post_moderation_immutability ON public.posts;
DROP FUNCTION IF EXISTS public.enforce_post_moderation_immutability();

DROP TRIGGER IF EXISTS trg_enforce_comment_moderation_immutability ON public.comments;
DROP FUNCTION IF EXISTS public.enforce_comment_moderation_immutability();

DROP INDEX IF EXISTS idx_comments_is_hidden;

-- 3. Restore prior "View posts policy" (from 00115) and "View comments policy" (from 00079)
DROP POLICY IF EXISTS "View posts policy" ON public.posts;
CREATE POLICY "View posts policy"
    ON public.posts
    FOR SELECT
    TO anon, authenticated
    USING (
        deleted_at IS NULL
        AND (
            ((SELECT auth.uid()) IS NOT NULL AND (
                author_id = (SELECT auth.uid())
                OR created_by_user_id = (SELECT auth.uid())
                OR (page_id IS NOT NULL AND public.is_page_member(page_id, (SELECT auth.uid())))
            ))
            OR (
                (post_status IS NULL OR post_status = 'published')
                AND (scheduled_at IS NULL OR scheduled_at <= now())
                AND (
                    (SELECT auth.uid()) IS NULL
                    OR NOT EXISTS (
                        SELECT 1 FROM public.blocks b
                        WHERE (b.blocker_id = (SELECT auth.uid()) AND b.blocked_id = posts.author_id)
                           OR (b.blocker_id = posts.author_id AND b.blocked_id = (SELECT auth.uid()))
                    )
                )
                AND (
                    community_id IS NULL
                    OR public.is_active_community_member(community_id)
                    OR EXISTS (
                        SELECT 1 FROM public.communities c
                        WHERE c.id = posts.community_id
                          AND c.join_policy = 'public'
                    )
                )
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

DROP POLICY IF EXISTS "View comments policy" ON public.comments;
CREATE POLICY "View comments policy" ON public.comments FOR SELECT
USING (
    (post_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.posts p WHERE p.id = comments.post_id
    ))
    OR (video_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.videos v WHERE v.id = comments.video_id
    ))
);

-- 4. Drop profiles UGC terms columns
ALTER TABLE public.profiles
    DROP COLUMN IF EXISTS ugc_terms_version,
    DROP COLUMN IF EXISTS ugc_terms_accepted_at;

-- 5. Revert moderation_cases and reports constraints/indexes
--    Preserve moderation_cases.is_csam_redacted while active CSAM holds or redacted cases exist.
DROP INDEX IF EXISTS idx_moderation_cases_active_target;

ALTER TABLE public.moderation_cases
    DROP CONSTRAINT IF EXISTS moderation_cases_source_check,
    DROP CONSTRAINT IF EXISTS moderation_cases_status_check;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.moderation_cases WHERE status = 'appealed'
    ) THEN
        ALTER TABLE public.moderation_cases
            ADD CONSTRAINT moderation_cases_status_check
            CHECK (status IN ('queued', 'assigned', 'decided', 'escalated'));
    ELSE
        RAISE NOTICE 'Preserving expanded moderation_cases_status_check because appealed rows exist.';
        ALTER TABLE public.moderation_cases
            ADD CONSTRAINT moderation_cases_status_check
            CHECK (status IN ('queued', 'assigned', 'decided', 'escalated', 'appealed'));
    END IF;
END $$;

ALTER TABLE public.moderation_cases
    DROP COLUMN IF EXISTS appeal_submitted_at,
    DROP COLUMN IF EXISTS appellant_id,
    DROP COLUMN IF EXISTS source;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.csam_incident_reports WHERE legal_hold_until > now()
    ) AND NOT EXISTS (
        SELECT 1 FROM public.moderation_cases WHERE is_csam_redacted = true
    ) THEN
        ALTER TABLE public.moderation_cases DROP COLUMN IF EXISTS is_csam_redacted;
    ELSE
        RAISE NOTICE 'Active CSAM holds or redacted cases exist; preserving moderation_cases.is_csam_redacted.';
    END IF;
END $$;

DROP INDEX IF EXISTS idx_reports_unique_open_per_user;

ALTER TABLE public.reports DROP CONSTRAINT IF EXISTS reports_target_type_check;
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.reports
        WHERE target_type IN ('video', 'story', 'product', 'sound', 'podcast')
    ) THEN
        ALTER TABLE public.reports
            ADD CONSTRAINT reports_target_type_check
            CHECK (target_type IN ('post', 'comment', 'profile', 'message', 'community', 'livestream'));
    ELSE
        RAISE NOTICE 'Preserving expanded reports_target_type_check because extended target_type rows exist.';
        ALTER TABLE public.reports
            ADD CONSTRAINT reports_target_type_check
            CHECK (target_type IN ('post', 'comment', 'profile', 'message', 'community', 'livestream', 'video', 'story', 'product', 'sound', 'podcast'));
    END IF;
END $$;

-- 6. Drop media-quarantine storage policies & helper
DROP POLICY IF EXISTS "Quarantine owner delete non-legal-hold" ON storage.objects;
DROP POLICY IF EXISTS "Quarantine owner read non-legal-hold" ON storage.objects;
DROP POLICY IF EXISTS "Quarantine owner upload" ON storage.objects;

REVOKE ALL ON FUNCTION public.is_quarantine_object_locked(TEXT, TEXT) FROM PUBLIC, anon, authenticated, service_role;
DROP FUNCTION IF EXISTS public.is_quarantine_object_locked(TEXT, TEXT);

-- 7. Drop hash blocklist table (non-evidentiary lookup cache)
DROP TABLE IF EXISTS public.blocked_media_hashes;

-- 8. Preserve statutory CSAM incident reports & active 90-day legal-hold records
DO $$
DECLARE
    v_active_holds BIGINT := 0;
BEGIN
    SELECT COUNT(*) INTO v_active_holds
    FROM public.csam_incident_reports
    WHERE legal_hold_until > now();

    RAISE NOTICE 'Preserving public.csam_incident_reports (% active statutory 90-day legal-hold records). Never dropped by rollback.', v_active_holds;
END $$;

-- 9. Guarded media_assets rollback:
--    When ANY quarantined or active legal-hold media_asset (or active CSAM hold) exists,
--    DO NOT drop trg_enforce_media_asset_immutable_safety_fields, DO NOT restore permissive
--    owner UPDATE/DELETE policies, and DO NOT drop media_assets quarantine/legal-hold columns.
DO $$
DECLARE
    v_has_locked_media BOOLEAN := false;
BEGIN
    SELECT (
        EXISTS (
            SELECT 1 FROM public.media_assets
            WHERE stage = 'quarantined'
               OR (legal_hold_until IS NOT NULL AND legal_hold_until > now())
        )
        OR EXISTS (
            SELECT 1 FROM public.csam_incident_reports
            WHERE legal_hold_until > now()
        )
    ) INTO v_has_locked_media;

    IF v_has_locked_media THEN
        RAISE NOTICE 'Quarantined or active statutory legal-hold media_assets exist; preserving trg_enforce_media_asset_immutable_safety_fields, tightened owner RLS, and legal-hold columns.';
    ELSE
        DROP TRIGGER IF EXISTS trg_enforce_media_asset_immutable_safety_fields ON public.media_assets;
        DROP FUNCTION IF EXISTS public.enforce_media_asset_immutable_safety_fields();

        DROP POLICY IF EXISTS media_assets_owner_insert ON public.media_assets;
        CREATE POLICY media_assets_owner_insert ON public.media_assets
            FOR INSERT
            WITH CHECK (auth.uid() = owner_id);

        DROP POLICY IF EXISTS media_assets_owner_update ON public.media_assets;
        CREATE POLICY media_assets_owner_update ON public.media_assets
            FOR UPDATE
            USING (auth.uid() = owner_id)
            WITH CHECK (auth.uid() = owner_id);

        DROP POLICY IF EXISTS media_assets_owner_delete ON public.media_assets;
        CREATE POLICY media_assets_owner_delete ON public.media_assets
            FOR DELETE
            USING (auth.uid() = owner_id);

        DROP INDEX IF EXISTS idx_media_assets_legal_hold;
        DROP INDEX IF EXISTS idx_media_assets_sha256;
        ALTER TABLE public.media_assets
            DROP COLUMN IF EXISTS legal_hold_until,
            DROP COLUMN IF EXISTS scanned_at,
            DROP COLUMN IF EXISTS safety_signals,
            DROP COLUMN IF EXISTS perceptual_hash,
            DROP COLUMN IF EXISTS sha256_hex,
            DROP COLUMN IF EXISTS public_url,
            DROP COLUMN IF EXISTS promoted_storage_path,
            DROP COLUMN IF EXISTS target_bucket;
    END IF;
END $$;

COMMIT;
