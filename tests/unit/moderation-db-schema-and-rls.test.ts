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
const DATABASE_INDEX_PATH = resolve(process.cwd(), 'packages/database/src/index.ts');

describe('Migration 00124: Content Moderation, Quarantine & UGC Safety', () => {
  it('defines migration 00124 and paired non-destructive legal-hold rollback', () => {
    expect(existsSync(MIGRATION_PATH)).toBe(true);
    expect(existsSync(ROLLBACK_PATH)).toBe(true);

    const sql = readFileSync(MIGRATION_PATH, 'utf8');
    const rollback = readFileSync(ROLLBACK_PATH, 'utf8');

    // 1. Private quarantine bucket
    expect(sql).toContain("'media-quarantine'");
    expect(sql).toMatch(/INSERT INTO storage\.buckets[\s\S]*'media-quarantine',\s*'media-quarantine',\s*false/);
    expect(sql).toContain('Quarantine owner upload');
    expect(sql).toContain('Quarantine owner read non-legal-hold');

    // 2. Statutory tables with RLS + FORCE ROW LEVEL SECURITY
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.blocked_media_hashes');
    expect(sql).toContain('ALTER TABLE public.blocked_media_hashes ENABLE ROW LEVEL SECURITY');
    expect(sql).toContain('ALTER TABLE public.blocked_media_hashes FORCE ROW LEVEL SECURITY');

    expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.csam_incident_reports');
    expect(sql).toContain('ALTER TABLE public.csam_incident_reports ENABLE ROW LEVEL SECURITY');
    expect(sql).toContain('ALTER TABLE public.csam_incident_reports FORCE ROW LEVEL SECURITY');

    // 3. Expanded reports target_type (supports video, story, product, sound, podcast)
    expect(sql).toContain("'video'");
    expect(sql).toContain("'story'");
    expect(sql).toContain("'product'");
    expect(sql).toContain("'sound'");
    expect(sql).toContain("'podcast'");
    expect(sql).toContain('idx_reports_unique_open_per_user');

    // 4. Suppression enforcement on posts & comments + immutability triggers
    expect(sql).toContain('is_hidden = false');
    expect(sql).toContain('enforce_post_moderation_immutability');
    expect(sql).toContain('enforce_comment_moderation_immutability');
    expect(sql).toContain('enforce_media_asset_immutable_safety_fields');

    // 5. Atomic server-side reporting RPC with 3-report crowd-safety auto-shield
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.submit_content_report');
    expect(sql).toContain('threshold_auto_hide');

    // 6. Rollback preserves active statutory legal-hold evidence
    expect(rollback).not.toMatch(/DROP TABLE\s+(?:IF EXISTS\s+)?public\.csam_incident_reports/i);
    expect(rollback).toMatch(/90-day|legal[_ ]hold/i);
  });

  it('restricts csam_incident_reports strictly to service_role and superadmin (excluding general moderators)', () => {
    const sql = readFileSync(MIGRATION_PATH, 'utf8');

    // Must not use is_moderator() or general admin/moderator roles on csam_incident_reports
    const csamSectionMatch = sql.match(
      /CREATE TABLE IF NOT EXISTS public\.csam_incident_reports[\s\S]*?(?=--\s*={3,}|CREATE INDEX IF NOT EXISTS idx_reports|ALTER TABLE public\.reports)/
    );
    expect(csamSectionMatch).not.toBeNull();
    const csamSection = csamSectionMatch![0];

    expect(csamSection).toContain("role IN ('superadmin', 'super_admin')");
    expect(csamSection).toContain("status = 'active'");
    expect(csamSection).not.toContain('is_moderator()');
    expect(csamSection).not.toContain("'moderator'");
    expect(csamSection).not.toContain("'admin'");
    expect(csamSection).not.toContain("'management'");
    expect(csamSection).not.toMatch(/FOR\s+(INSERT|DELETE)\s+ON\s+public\.csam_incident_reports/i);
    expect(csamSection).toMatch(/FOR\s+SELECT/i);
    expect(csamSection).toMatch(/FOR\s+UPDATE/i);
  });

  it('keeps blocked_media_hashes locked down to service_role only (zero client policies)', () => {
    const sql = readFileSync(MIGRATION_PATH, 'utf8');
    expect(sql).not.toMatch(/CREATE\s+POLICY[^;]*?\bON\s+public\.blocked_media_hashes\b/i);
  });

  it('enforces auth.uid(), validation, self-report guard, and crowd-safety auto-shield in submit_content_report', () => {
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
    expect(rpcSql).toContain("p_target_type = 'profile'");
    expect(rpcSql).toContain("moderation_status = 'flagged'");
    expect(rpcSql).toContain('REVOKE ALL ON FUNCTION public.submit_content_report');
    expect(rpcSql).toContain('TO authenticated, service_role');
  });

  it('extends media_assets, moderation_cases, and profiles UGC terms columns cleanly', () => {
    const sql = readFileSync(MIGRATION_PATH, 'utf8');

    expect(sql).toContain('target_bucket');
    expect(sql).toContain('promoted_storage_path');
    expect(sql).toContain('sha256_hex');
    expect(sql).toContain('perceptual_hash');
    expect(sql).toContain('safety_signals');
    expect(sql).toContain('scanned_at');
    expect(sql).toContain('legal_hold_until');

    expect(sql).toContain('is_csam_redacted');
    expect(sql).toContain('appellant_id');
    expect(sql).toContain('appeal_submitted_at');
    expect(sql).toContain("'appealed'");

    expect(sql).toContain('ugc_terms_accepted_at');
    expect(sql).toContain('ugc_terms_version');
  });

  it('exposes blocked_media_hashes and csam_incident_reports in @caribbean/database Table union', () => {
    const dbIndex = readFileSync(DATABASE_INDEX_PATH, 'utf8');
    expect(dbIndex).toContain("'blocked_media_hashes'");
    expect(dbIndex).toContain("'csam_incident_reports'");
  });
});
