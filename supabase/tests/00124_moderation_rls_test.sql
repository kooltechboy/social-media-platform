-- =============================================================================
-- Test Suite: 00124 Content Moderation, Quarantine, CSAM Legal Hold & UGC Safety
-- =============================================================================
-- Transactional verification suite (BEGIN; ... ROLLBACK;) for Migration 00124.
-- Verifies:
--   (a) Non-moderator UPDATE posts SET is_hidden = false fails
--   (b) 3rd distinct authenticated user calling submit_content_report with
--       'child_safety' succeeds and sets posts.is_hidden = true +
--       moderation_cases.source = 'threshold_auto_hide' without trigger failure
--   (c) Duplicate submit_content_report call returns duplicate = true without
--       adding duplicate audit_logs rows
--   (d) is_quarantine_object_locked returns false for another user's path
--   (e) csam_incident_reports blocks shortening legal_hold_until or mutating
--       forensic sha256_hex even for an active superadmin caller
-- =============================================================================

BEGIN;

-- 1. Seed test identities, profiles, post, media_asset, and csam_incident_report
DO $$
DECLARE
    v_author_id UUID := '11111111-1111-4111-8111-111111111101';
    v_rep1_id   UUID := '11111111-1111-4111-8111-111111111102';
    v_rep2_id   UUID := '11111111-1111-4111-8111-111111111103';
    v_rep3_id   UUID := '11111111-1111-4111-8111-111111111104';
    v_super_id  UUID := '11111111-1111-4111-8111-111111111105';
    v_post_id   UUID := '22222222-2222-4222-8222-222222222201';
    v_asset_id  UUID := '33333333-3333-4333-8333-333333333301';
    v_csam_id   UUID := '44444444-4444-4444-8444-444444444401';
BEGIN
    INSERT INTO auth.users (
        id, email, encrypted_password, email_confirmed_at, created_at, updated_at,
        raw_app_meta_data, raw_user_meta_data, aud, role
    )
    VALUES
        (v_author_id, 'mod124_author@test.tukubi.com', 'x', now(), now(), now(), '{}', '{}', 'authenticated', 'authenticated'),
        (v_rep1_id,   'mod124_rep1@test.tukubi.com',   'x', now(), now(), now(), '{}', '{}', 'authenticated', 'authenticated'),
        (v_rep2_id,   'mod124_rep2@test.tukubi.com',   'x', now(), now(), now(), '{}', '{}', 'authenticated', 'authenticated'),
        (v_rep3_id,   'mod124_rep3@test.tukubi.com',   'x', now(), now(), now(), '{}', '{}', 'authenticated', 'authenticated'),
        (v_super_id,  'mod124_super@test.tukubi.com',  'x', now(), now(), now(), '{}', '{}', 'authenticated', 'authenticated')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.profiles (id, username, display_name)
    VALUES
        (v_author_id, 'mod124_author', 'Mod124 Author'),
        (v_rep1_id,   'mod124_rep1',   'Mod124 Reporter 1'),
        (v_rep2_id,   'mod124_rep2',   'Mod124 Reporter 2'),
        (v_rep3_id,   'mod124_rep3',   'Mod124 Reporter 3'),
        (v_super_id,  'mod124_super',  'Mod124 Superadmin')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.accounts (id, profile_id, role, status)
    VALUES (v_super_id, v_super_id, 'superadmin', 'active')
    ON CONFLICT (profile_id) DO UPDATE SET role = 'superadmin', status = 'active';

    INSERT INTO public.posts (id, author_id, content, visibility, is_hidden)
    VALUES (v_post_id, v_author_id, 'Test post for 00124 RLS verification', 'public', true)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.media_assets (
        id, owner_id, surface, media_kind, original_file_name, mime_type,
        size_bytes, storage_path, stage, legal_hold_until
    )
    VALUES (
        v_asset_id, v_author_id, 'post', 'image', 'locked.jpg', 'image/jpeg',
        1024, v_author_id::text || '/locked.jpg', 'quarantined', now() + interval '90 days'
    )
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.csam_incident_reports (
        id, media_asset_id, subject_profile_id, quarantine_bucket, quarantine_path,
        sha256_hex, detector_provider, confidence_score, legal_hold_until
    )
    VALUES (
        v_csam_id, v_asset_id, v_author_id, 'media-quarantine', v_author_id::text || '/locked.jpg',
        repeat('a', 64), 'thorn_safer', 0.9900, now() + interval '90 days'
    )
    ON CONFLICT (id) DO NOTHING;
END $$;

-- 2. (a) Non-moderator UPDATE posts SET is_hidden = false MUST fail
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-4111-8111-111111111101', 'role', 'authenticated')::text, true);

DO $$
BEGIN
    BEGIN
        UPDATE public.posts
        SET is_hidden = false
        WHERE id = '22222222-2222-4222-8222-222222222201';
        RAISE EXCEPTION 'TEST FAILED: Non-moderator author was allowed to clear posts.is_hidden!';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM NOT ILIKE '%Only moderators or service_role may modify posts.is_hidden%' THEN
            RAISE;
        END IF;
        RAISE NOTICE 'TEST PASSED (a): Non-moderator posts.is_hidden mutation rejected.';
    END;
END $$;

RESET ROLE;

-- Reset test post to visible before testing crowd-safety auto-shield
UPDATE public.posts
SET is_hidden = false
WHERE id = '22222222-2222-4222-8222-222222222201';

-- 3. (b) & (c) 3rd distinct authenticated user triggers crowd-safety auto-shield cleanly;
--    duplicate call returns duplicate = true without adding duplicate audit_logs
SET LOCAL ROLE authenticated;

DO $$
DECLARE
    v_post_id UUID := '22222222-2222-4222-8222-222222222201';
    v_r1 JSONB;
    v_r2 JSONB;
    v_r3 JSONB;
    v_dup JSONB;
BEGIN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-4111-8111-111111111102', 'role', 'authenticated')::text, true);
    v_r1 := public.submit_content_report('post', v_post_id, 'child_safety', 'Report 1');
    IF (v_r1->>'auto_hidden')::boolean IS NOT FALSE THEN
        RAISE EXCEPTION 'TEST FAILED: 1st report should not auto-hide: %', v_r1;
    END IF;

    PERFORM set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-4111-8111-111111111103', 'role', 'authenticated')::text, true);
    v_r2 := public.submit_content_report('post', v_post_id, 'child_safety', 'Report 2');
    IF (v_r2->>'auto_hidden')::boolean IS NOT FALSE THEN
        RAISE EXCEPTION 'TEST FAILED: 2nd report should not auto-hide: %', v_r2;
    END IF;

    PERFORM set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-4111-8111-111111111104', 'role', 'authenticated')::text, true);
    v_r3 := public.submit_content_report('post', v_post_id, 'child_safety', 'Report 3');
    IF (v_r3->>'auto_hidden')::boolean IS NOT TRUE OR (v_r3->>'priority') <> 'critical' THEN
        RAISE EXCEPTION 'TEST FAILED: 3rd critical report did not auto-hide: %', v_r3;
    END IF;

    -- Duplicate call from 3rd reporter
    v_dup := public.submit_content_report('post', v_post_id, 'spam', 'Duplicate call');
    IF (v_dup->>'duplicate')::boolean IS NOT TRUE THEN
        RAISE EXCEPTION 'TEST FAILED: Duplicate report did not return duplicate = true: %', v_dup;
    END IF;

    -- (d) Cross-tenant quarantine lock oracle check: rep3 probing author's locked path returns false
    IF public.is_quarantine_object_locked('media-quarantine', '11111111-1111-4111-8111-111111111101/locked.jpg') IS NOT FALSE THEN
        RAISE EXCEPTION 'TEST FAILED: Cross-tenant is_quarantine_object_locked oracle returned true!';
    END IF;
    RAISE NOTICE 'TEST PASSED (d): is_quarantine_object_locked returns false for another user path.';
END $$;

RESET ROLE;

DO $$
DECLARE
    v_post_id     UUID := '22222222-2222-4222-8222-222222222201';
    v_is_hidden   BOOLEAN;
    v_case_source VARCHAR(24);
    v_audit_count INTEGER;
BEGIN
    SELECT is_hidden INTO v_is_hidden FROM public.posts WHERE id = v_post_id;
    SELECT source INTO v_case_source FROM public.moderation_cases WHERE target_type = 'post' AND target_id = v_post_id;
    SELECT COUNT(*)::INTEGER INTO v_audit_count
    FROM public.audit_logs
    WHERE action = 'moderation.threshold_auto_hide'
      AND entity_type = 'post'
      AND entity_id = v_post_id;

    IF v_is_hidden IS NOT TRUE OR v_case_source <> 'threshold_auto_hide' THEN
        RAISE EXCEPTION 'TEST FAILED (b): Expected is_hidden=true and source=threshold_auto_hide, got hidden=%, source=%', v_is_hidden, v_case_source;
    END IF;

    IF v_audit_count <> 1 THEN
        RAISE EXCEPTION 'TEST FAILED (c): Expected exactly 1 threshold_auto_hide audit log, got %', v_audit_count;
    END IF;

    RAISE NOTICE 'TEST PASSED (b) & (c): Crowd-safety auto-shield hid post and logged single audit entry.';
END $$;

-- 4. (e) Active superadmin cannot shorten legal_hold_until or mutate sha256_hex on csam_incident_reports
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-4111-8111-111111111105', 'role', 'authenticated')::text, true);

DO $$
DECLARE
    v_csam_id UUID := '44444444-4444-4444-8444-444444444401';
BEGIN
    BEGIN
        UPDATE public.csam_incident_reports
        SET legal_hold_until = now() - interval '1 day'
        WHERE id = v_csam_id;
        RAISE EXCEPTION 'TEST FAILED (e): Superadmin was allowed to shorten legal_hold_until!';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM NOT ILIKE '%Cannot shorten or clear statutory legal_hold_until%' THEN
            RAISE;
        END IF;
    END;

    BEGIN
        UPDATE public.csam_incident_reports
        SET sha256_hex = repeat('b', 64)
        WHERE id = v_csam_id;
        RAISE EXCEPTION 'TEST FAILED (e): Superadmin was allowed to mutate forensic sha256_hex!';
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM NOT ILIKE '%Forensic fields on csam_incident_reports are immutable%' THEN
            RAISE;
        END IF;
    END;

    -- Allowed NCMEC workflow update succeeds
    UPDATE public.csam_incident_reports
    SET ncmec_status = 'submitted',
        ncmec_report_id = 'NCMEC-TEST-001',
        submitted_by = '11111111-1111-4111-8111-111111111105',
        submitted_at = now()
    WHERE id = v_csam_id;

    RAISE NOTICE 'TEST PASSED (e): csam_incident_reports enforces legal-hold & forensic immutability while allowing NCMEC updates.';
END $$;

RESET ROLE;

ROLLBACK;
