import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const MIGRATION_PATH = resolve(
  process.cwd(),
  'supabase/migrations/00124_content_moderation_quarantine_and_ugc_safety.sql'
);
const ROLLBACK_PATH = resolve(
  process.cwd(),
  'supabase/rollbacks/00124_content_moderation_quarantine_and_ugc_safety_rollback.sql'
);
const SQL_TEST_PATH = resolve(
  process.cwd(),
  'supabase/tests/00124_moderation_rls_test.sql'
);
const DATABASE_INDEX_PATH = resolve(process.cwd(), 'packages/database/src/index.ts');

describe('Migration 00124: Content Moderation, Quarantine & UGC Safety', () => {
  it('defines migration 00124, paired non-destructive legal-hold rollback, and SQL verification suite', () => {
    expect(existsSync(MIGRATION_PATH)).toBe(true);
    expect(existsSync(ROLLBACK_PATH)).toBe(true);
    expect(existsSync(SQL_TEST_PATH)).toBe(true);

    const sql = readFileSync(MIGRATION_PATH, 'utf8');
    const rollback = readFileSync(ROLLBACK_PATH, 'utf8');

    // 1. Private quarantine bucket
    expect(sql).toContain("'media-quarantine'");
    expect(sql).toMatch(/INSERT INTO storage\.buckets[\s\S]*'media-quarantine',\s*'media-quarantine',\s*false/);
    expect(sql).toContain("'image/heic'");
    expect(sql).toContain('Quarantine owner upload');
    expect(sql).toContain('Quarantine owner read non-legal-hold');

    // 2. Statutory tables with RLS + FORCE ROW LEVEL SECURITY
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.blocked_media_hashes');
    expect(sql).toContain('ALTER TABLE public.blocked_media_hashes ENABLE ROW LEVEL SECURITY');
    expect(sql).toContain('ALTER TABLE public.blocked_media_hashes FORCE ROW LEVEL SECURITY');
    expect(sql).toContain('CHECK (sha256_hex IS NOT NULL OR perceptual_hash IS NOT NULL)');

    expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.csam_incident_reports');
    expect(sql).toContain('ALTER TABLE public.csam_incident_reports ENABLE ROW LEVEL SECURITY');
    expect(sql).toContain('ALTER TABLE public.csam_incident_reports FORCE ROW LEVEL SECURITY');

    // 3. Expanded reports target_type (supports video, story, product, sound, podcast) + pre-index dedup
    expect(sql).toContain("'video'");
    expect(sql).toContain("'story'");
    expect(sql).toContain("'product'");
    expect(sql).toContain("'sound'");
    expect(sql).toContain("'podcast'");
    expect(sql).toContain('ROW_NUMBER() OVER');
    expect(sql).toContain('idx_reports_unique_open_per_user');

    // 4. Suppression enforcement on posts & comments + immutability triggers
    expect(sql).toContain('is_hidden = false');
    expect(sql).toContain('enforce_post_moderation_immutability');
    expect(sql).toContain('enforce_comment_moderation_immutability');
    expect(sql).toContain('enforce_media_asset_immutable_safety_fields');

    // 5. Atomic server-side reporting RPC with 3-report crowd-safety auto-shield
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.submit_content_report');
    expect(sql).toContain('threshold_auto_hide');

    // 6. Rollback preserves active statutory legal-hold evidence and guards media_assets triggers/policies
    expect(rollback).not.toMatch(/DROP TABLE\s+(?:IF EXISTS\s+)?public\.csam_incident_reports/i);
    expect(rollback).toMatch(/90-day|legal[_ ]hold/i);
    expect(rollback).toContain('v_has_locked_media');
    expect(rollback).toContain('is_csam_redacted');
  });

  it('uses SECURITY INVOKER on moderation immutability triggers so SECURITY DEFINER submit_content_report works cleanly', () => {
    const sql = readFileSync(MIGRATION_PATH, 'utf8');

    const postTriggerMatch = sql.match(
      /CREATE OR REPLACE FUNCTION public\.enforce_post_moderation_immutability\(\)[\s\S]*?\$\$;/
    );
    const commentTriggerMatch = sql.match(
      /CREATE OR REPLACE FUNCTION public\.enforce_comment_moderation_immutability\(\)[\s\S]*?\$\$;/
    );
    const mediaTriggerMatch = sql.match(
      /CREATE OR REPLACE FUNCTION public\.enforce_media_asset_immutable_safety_fields\(\)[\s\S]*?\$\$;/
    );

    expect(postTriggerMatch).not.toBeNull();
    expect(commentTriggerMatch).not.toBeNull();
    expect(mediaTriggerMatch).not.toBeNull();

    for (const fnSql of [postTriggerMatch![0], commentTriggerMatch![0], mediaTriggerMatch![0]]) {
      expect(fnSql).toContain('SECURITY INVOKER');
      expect(fnSql).not.toContain('SECURITY DEFINER');
      expect(fnSql).toContain("current_user IN ('postgres', 'supabase_admin')");
      expect(fnSql).toContain("current_setting('role', true) = 'service_role'");
      expect(fnSql).toContain("auth.role() = 'service_role'");
    }

    // Media trigger & insert policy guard all safety/hash/promotion columns
    expect(mediaTriggerMatch![0]).toContain('NEW.sha256_hex IS DISTINCT FROM OLD.sha256_hex');
    expect(mediaTriggerMatch![0]).toContain('NEW.perceptual_hash IS DISTINCT FROM OLD.perceptual_hash');
    expect(mediaTriggerMatch![0]).toContain('NEW.target_bucket IS DISTINCT FROM OLD.target_bucket');
    expect(sql).toContain("'post-media'");
    expect(sql).toContain("'page-media'");
    expect(sql).toContain('AND quarantine_reason IS NULL');
    expect(sql).toContain('AND scanned_at IS NULL');
    expect(sql).toContain("AND safety_signals = '{}'::jsonb");
    expect(sql).toContain('AND sha256_hex IS NULL');
    expect(sql).toContain('AND perceptual_hash IS NULL');
  });

  it('scopes is_quarantine_object_locked to caller folder and owner without relying on current_user', () => {
    const sql = readFileSync(MIGRATION_PATH, 'utf8');
    const lockFnMatch = sql.match(
      /CREATE OR REPLACE FUNCTION public\.is_quarantine_object_locked[\s\S]*?\$\$;/
    );
    expect(lockFnMatch).not.toBeNull();
    const lockFnSql = lockFnMatch![0];

    expect(lockFnSql).not.toContain('current_user');
    expect(lockFnSql).toContain("current_setting('role', true) IN ('postgres', 'supabase_admin') AND auth.uid() IS NULL");
    expect(lockFnSql).toContain("p_bucket IS DISTINCT FROM 'media-quarantine'");
    expect(lockFnSql).toContain('(storage.foldername(p_path))[1] IS DISTINCT FROM v_caller_uid::text');
    expect(lockFnSql).toContain('ma.owner_id = v_caller_uid');
  });

  it('restricts csam_incident_reports strictly to service_role and superadmin with nullable subject_profile_id and forensic immutability trigger', () => {
    const sql = readFileSync(MIGRATION_PATH, 'utf8');

    const csamSectionMatch = sql.match(
      /CREATE TABLE IF NOT EXISTS public\.csam_incident_reports[\s\S]*?(?=--\s*Storage RLS helper)/
    );
    expect(csamSectionMatch).not.toBeNull();
    const csamSection = csamSectionMatch![0];

    expect(csamSection).toContain('subject_profile_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,');
    expect(csamSection).not.toContain('subject_profile_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL NOT NULL');
    expect(csamSection).toContain("role IN ('superadmin', 'super_admin')");
    expect(csamSection).toContain("status = 'active'");
    expect(csamSection).not.toContain('is_moderator()');
    expect(csamSection).not.toContain("'moderator'");
    expect(csamSection).not.toContain("'admin'");
    expect(csamSection).not.toContain("'management'");
    expect(csamSection).not.toMatch(/FOR\s+(INSERT|DELETE)\s+ON\s+public\.csam_incident_reports/i);
    expect(csamSection).toMatch(/FOR\s+SELECT/i);
    expect(csamSection).toMatch(/FOR\s+UPDATE/i);

    expect(csamSection).toContain('enforce_csam_incident_report_immutability');
    expect(csamSection).toContain('SECURITY INVOKER');
    expect(csamSection).toContain('NEW.legal_hold_until < OLD.legal_hold_until');
    expect(csamSection).toContain('NEW.sha256_hex IS DISTINCT FROM OLD.sha256_hex');
  });

  it('keeps blocked_media_hashes locked down to service_role only (zero client policies)', () => {
    const sql = readFileSync(MIGRATION_PATH, 'utf8');
    expect(sql).not.toMatch(/CREATE\s+POLICY[^;]*?\bON\s+public\.blocked_media_hashes\b/i);
  });

  it('enforces advisory lock, duplicate early-return, audit-log deduplication, and crowd-safety auto-shield in submit_content_report', () => {
    const sql = readFileSync(MIGRATION_PATH, 'utf8');
    const rpcMatch = sql.match(
      /CREATE OR REPLACE FUNCTION public\.submit_content_report[\s\S]*?GRANT EXECUTE ON FUNCTION public\.submit_content_report[\s\S]*?;/
    );
    expect(rpcMatch).not.toBeNull();
    const rpcSql = rpcMatch![0];

    expect(rpcSql).toContain('SECURITY DEFINER');
    expect(rpcSql).toContain('SET search_path = public, pg_temp');
    expect(rpcSql).toContain('auth.uid()');
    expect(rpcSql).toMatch(/auth\.uid\(\)\s*IS\s*NULL|v_reporter_id\s*IS\s*NULL/);
    expect(rpcSql).toContain('pg_advisory_xact_lock');
    expect(rpcSql).toContain('IF v_duplicate AND v_case_id IS NOT NULL THEN');
    expect(rpcSql).toContain('IF NOT v_was_already_auto_hidden THEN');
    expect(rpcSql).toContain("p_target_type = 'profile'");
    expect(rpcSql).toContain("moderation_status = 'flagged'");
    expect(rpcSql).toContain('REVOKE ALL ON FUNCTION public.submit_content_report');
    expect(rpcSql).toContain('TO authenticated, service_role');
  });

  it('includes transactional SQL verification suite covering RLS, auto-shield, duplicates, oracle, and CSAM immutability', () => {
    const sqlTest = readFileSync(SQL_TEST_PATH, 'utf8');
    expect(sqlTest).toContain('BEGIN;');
    expect(sqlTest).toContain('ROLLBACK;');
    expect(sqlTest).toContain('SET LOCAL ROLE authenticated;');
    expect(sqlTest).toContain('public.submit_content_report');
    expect(sqlTest).toContain('threshold_auto_hide');
    expect(sqlTest).toContain('public.is_quarantine_object_locked');
    expect(sqlTest).toContain('csam_incident_reports');
  });

  it('exposes blocked_media_hashes and csam_incident_reports in @caribbean/database Table union', () => {
    const dbIndex = readFileSync(DATABASE_INDEX_PATH, 'utf8');
    expect(dbIndex).toContain("'blocked_media_hashes'");
    expect(dbIndex).toContain("'csam_incident_reports'");
  });
});
