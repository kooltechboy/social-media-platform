# Sub-Project 1: Content Moderation, CSAM Screening & UGC Safety — Design Specification

**Author:** Antigravity Engineering Agent  
**Date:** 2026-11-28  
**Branch:** `main`  
**Status:** Draft — Pending User Review  
**Governing Rules:** `AGENTS.md` (Mandates 1, 2, 4, 5, 6, 7, 10), `TRUST-SAFETY.md`, Apple App Store Review Guideline 1.2 (User-Generated Content), Google Play User-Generated Content Policy, 18 U.S.C. § 2258A (CSAM Reporting & Preservation)

---

## 1. Overview & Problem Statement

Tukubi accepts user-generated images, videos, audio, stories, reels/shorts, direct messages, comments, and marketplace listings across web (`apps/web`) and universal mobile (`apps/mobile`). Audit of the repository on 2026-11-28 identified critical safety and compliance gaps that must be closed before opening public traffic or submitting store builds:

1. **Zero Active Content Scanning:** `packages/trust-safety` (`ContentRiskEngine`) has zero callers across `apps/` and `packages/`. No image, video, text, URL, or CSAM perceptual-hash scanner executes on uploads or post creation.
2. **Public Media Upload Bypass:** Migration `00073_media_pipeline_and_streaming.sql` created `public.media_assets` with a `'quarantined'` stage and RLS exposing only `stage = 'ready'`, yet web composers (`universal-composer.tsx`, `story-creator-modal.tsx`, `create-short-modal.tsx`, `create-reel-modal.tsx`, `message-thread.tsx`) and mobile (`apps/mobile/src/lib/mediaUpload.ts`) upload directly to public storage buckets (`post-media`, `story-media`, `avatars`) and immediately publish public URLs.
3. **Broken Suppression Enforcement (`is_hidden`):** Moderator removal actions in `apps/web/src/lib/moderation/actions.ts` and `apps/moderation/src/app/api/moderation/action/route.ts` set `posts.is_hidden = true` and `comments.is_hidden = true`, while `public.posts` RLS (`00096`), `public.comments` RLS (`00079`), `buildRankedFeed` (`apps/web/src/lib/feed/ranking.ts`), and mobile feeds never filter out `is_hidden = true` records, nor prevent authors from resetting `is_hidden` to `false`.
4. **Silent Reporting Failures:**
   - `reportPostAction` (`apps/web/src/lib/social/actions.ts`) attempts to insert into `public.moderation_cases` using the caller's session client, which is rejected by `"Staff insert moderation cases"` RLS (`00022`).
   - `reportShortAction` (`apps/web/src/lib/media/short-actions.ts`) inserts `target_type: 'video'` and `status: 'pending'` into `public.reports` (violating `00007` `CHECK` constraints) and inserts a non-existent `source` column into `public.moderation_cases`, failing silently because errors are not checked.
5. **Missing CSAM Legal Hold & NCMEC Workflow:** No hash blocklist table, 90-day statutory preservation hold, moderator preview redaction, or NCMEC CyberTipline incident dossier exists.
6. **Missing Mobile UGC Controls & Community Terms Gate:** `apps/mobile` lacks report sheets, block/unblock actions, muted/blocked feed filtering, and a UGC Community Guidelines acceptance gate required by Apple Guideline 1.2 and Google Play UGC rules.

---

## 2. Architecture Overview

Sub-Project 1 implements a **Quarantine-First Pluggable Safety Pipeline**:

```
CLIENT (Web / Mobile)
  │
  ├─ 1. Upload binary ────────► storage.buckets['media-quarantine'] (PRIVATE: owner + service_role)
  │                             + public.media_assets (stage = 'uploaded', sha256, dhash)
  │
  ├─ 2. Request scan ─────────► POST /api/v1/media/scan (Server / Service Role)
  │                               ├─ HashBlocklistScanner (local blocked_media_hashes lookup)
  │                               ├─ VisualSafetyScanner (Thorn Safer / Hive Moderation adapter)
  │                               └─ ContentRiskEngine.evaluate(signals)
  │                                    ├── ALLOW (< 0.50) ────► Copy to target public bucket, delete quarantine object,
  │                                    │                        media_assets.stage = 'ready', return publicUrl
  │                                    ├── REVIEW (0.50–0.84) ► Keep in media-quarantine (stage = 'quarantined'),
  │                                    │                        create moderation_cases row, hold content hidden
  │                                    └── RESTRICT (>= 0.85 or CSAM match)
  │                                          ├─ Standard severe violation: quarantine + hide + critical case
  │                                          └─ CSAM / CSAE match:
  │                                               • Lock object in media-quarantine (90-day legal hold)
  │                                               • Insert blocked_media_hashes + csam_incident_reports
  │                                               • Suspend uploader account + invalidate sessions
  │                                               • Redact previews in moderator consoles (Safety Officer only)
  │
  └─ 3. Publish text / URLs ──► Server Actions (posts, comments, shorts, stories, DMs, products)
                                  ├─ MultilingualTextSafetyScanner (CaribAI/OpenRouter/OpenAI + deterministic URL/scam/velocity)
                                  └─ ContentRiskEngine.evaluate(signals) -> allow | review (is_hidden=true + case) | restrict
```

---

## 3. Database Schema & Migration (`00124_content_moderation_quarantine_and_ugc_safety.sql`)

All DDL changes are shipped in `supabase/migrations/00124_content_moderation_quarantine_and_ugc_safety.sql` with a paired rollback script in `supabase/rollbacks/00124_content_moderation_quarantine_and_ugc_safety_rollback.sql`.

### 3.1 Storage Bucket: `media-quarantine`
- Provision `storage.buckets` row `id = 'media-quarantine'`, `public = false`, `file_size_limit = 104857600` (100 MB), allowing standard image, video, and audio MIME types.
- `storage.objects` RLS on `media-quarantine`:
  - Authenticated users can `INSERT` only into their own prefix `(storage.foldername(name))[1] = auth.uid()::text`.
  - Authenticated users can `SELECT` their own object only while `NOT EXISTS` a legal-hold quarantine lock, and cannot `DELETE` quarantined legal-hold objects.
  - Zero `anon` or public read access; promotion and legal-hold operations execute strictly via `service_role`.

### 3.2 Media Assets Extensions (`public.media_assets`)
Extend `public.media_assets` (`00073`) with:
- `target_bucket VARCHAR(40) NOT NULL DEFAULT 'post-media'`
- `promoted_storage_path TEXT`
- `public_url TEXT`
- `sha256_hex VARCHAR(64)`
- `perceptual_hash VARCHAR(64)`
- `safety_signals JSONB NOT NULL DEFAULT '{}'::jsonb`
- `scanned_at TIMESTAMPTZ`
- `legal_hold_until TIMESTAMPTZ`
- Tighten `media_assets_owner_update` and `media_assets_owner_delete` RLS + `BEFORE UPDATE` trigger `enforce_media_asset_immutable_safety_fields()` so non-service-role callers cannot set `stage = 'ready'`, clear `quarantine_reason`, alter `safety_signals`, or delete rows where `legal_hold_until > now()`.

### 3.3 Hash Blocklist & Statutory CSAM Incident Ledger
1. **`public.blocked_media_hashes`** (RLS enabled, `FORCE ROW LEVEL SECURITY`, zero client policies — `service_role` only):
   - `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
   - `sha256_hex VARCHAR(64) UNIQUE`
   - `perceptual_hash VARCHAR(64)` (indexed for Hamming-distance / exact lookup)
   - `category VARCHAR(30) NOT NULL CHECK (category IN ('csam', 'ncii', 'terror_extremism', 'malware'))`
   - `source VARCHAR(60) NOT NULL` (`'thorn_safer'`, `'hive'`, `'safety_officer'`, `'ncmec_hash'`)
   - `notes TEXT`
   - `created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL`
   - `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`

2. **`public.csam_incident_reports`** (RLS enabled, `FORCE ROW LEVEL SECURITY`; accessible strictly to `service_role` and `superadmin` accounts — general `moderator` role is explicitly excluded):
   - `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
   - `media_asset_id UUID REFERENCES public.media_assets(id) ON DELETE RESTRICT`
   - `moderation_case_id UUID REFERENCES public.moderation_cases(id) ON DELETE SET NULL`
   - `subject_profile_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL NOT NULL`
   - `quarantine_bucket VARCHAR(40) NOT NULL DEFAULT 'media-quarantine'`
   - `quarantine_path TEXT NOT NULL`
   - `sha256_hex VARCHAR(64) NOT NULL`
   - `perceptual_hash VARCHAR(64)`
   - `detector_provider VARCHAR(40) NOT NULL`
   - `detector_reference_id TEXT`
   - `confidence_score NUMERIC(5, 4) NOT NULL CHECK (confidence_score BETWEEN 0 AND 1)`
   - `incident_metadata JSONB NOT NULL DEFAULT '{}'::jsonb` (upload timestamp, MIME type, size bytes, request IP hash/header snapshot when available, associated entity reference)
   - `legal_hold_until TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '90 days')`
   - `ncmec_status VARCHAR(24) NOT NULL DEFAULT 'pending_submission' CHECK (ncmec_status IN ('pending_submission', 'submitted', 'false_positive_cleared', 'closed_expired'))`
   - `ncmec_report_id TEXT`
   - `submitted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL`
   - `submitted_at TIMESTAMPTZ`
   - `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`

### 3.4 Reports, Moderation Cases, Content Suppression & UGC Terms Gate
1. **Expand `public.reports` Constraints:**
   - Update `target_type` `CHECK` constraint to allow `('post', 'comment', 'profile', 'message', 'community', 'livestream', 'video', 'story', 'product', 'sound', 'podcast')`.
   - Keep canonical `status` `CHECK` (`'open'`, `'reviewing'`, `'resolved'`, `'dismissed'`).
   - Add unique partial index `(reporter_id, target_type, target_id) WHERE status IN ('open', 'reviewing')` to prevent duplicate report spam from a single user against the same item.

2. **Expand `public.moderation_cases`:**
   - Add `source VARCHAR(24) NOT NULL DEFAULT 'user_report' CHECK (source IN ('user_report', 'automated_scan', 'threshold_auto_hide', 'staff_escalation'))`.
   - Add `is_csam_redacted BOOLEAN NOT NULL DEFAULT false` (when `true`, moderator UIs hide media previews and display a statutory legal-hold notice).
   - Add `appellant_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL` and `appeal_submitted_at TIMESTAMPTZ`.
   - Expand `status` `CHECK` to `('queued', 'assigned', 'decided', 'escalated', 'appealed')` (aligning with `apps/web/src/app/moderation/cases/page.tsx`).

3. **Harden Content Visibility & Immutability Triggers:**
   - **`public.posts` (`"View posts policy"`):** Require `is_hidden = false` for all non-author, non-moderator viewers (`public.is_moderator()` can inspect for review; authors can view own hidden row solely in their own moderation/appeal status context, while feed queries explicitly filter `.eq('is_hidden', false)`). Add `BEFORE UPDATE` trigger `enforce_post_moderation_immutability()` preventing non-moderator callers from changing `is_hidden`.
   - **`public.comments` (`"View comments policy"`):** Require `comments.is_hidden = false` (unless `public.is_moderator()` or `comments.author_id = auth.uid()`) AND bi-directional `public.blocks` exclusion between viewer and `comments.author_id`. Add `BEFORE UPDATE` trigger preventing non-moderators from modifying `comments.is_hidden`.
   - **`public.profiles` UGC Terms Tracking:** Add `ugc_terms_accepted_at TIMESTAMPTZ` and `ugc_terms_version VARCHAR(20)` on `public.profiles` so both web and mobile enforce Apple Guideline 1.2 / Google Play UGC terms acceptance prior to first post, upload, comment, or DM.

4. **Atomic Server-Side Reporting RPC (`public.submit_content_report`):**
   - `SECURITY DEFINER` function (`SET search_path = public, pg_temp`), executable by `authenticated`:
     - Validates `auth.uid()` is active, `target_type` and `reason` are valid, and reporter is not reporting themselves.
     - Inserts (or idempotently returns existing open report) in `public.reports`.
     - Maps reason to priority (`child_safety` / `self_harm` -> `'critical'`; `hate_speech` / `harassment` / `scam_fraud` / `impersonation` -> `'high'`; `spam` / `copyright` / `misinformation` -> `'medium'`; `'other'` -> `'low'`).
     - Upserts an active `public.moderation_cases` row for `(target_type, target_id)` (escalating priority if the new report is higher priority than the existing queued case).
     - **Crowd-Safety Auto-Shield:** If an item accumulates $\ge 3$ distinct open reports with `reason IN ('child_safety', 'self_harm')` (or $\ge 5$ distinct high-priority reports), automatically sets `is_hidden = true` (or `videos.moderation_status = 'flagged'`) and `moderation_cases.source = 'threshold_auto_hide'`, `priority = 'critical'`.

---

## 4. `@caribbean/trust-safety` Package Architecture

Expand `packages/trust-safety` from a passive scoring helper into a modular, zero-dependency-leakage domain package:

```
packages/trust-safety/src/
  ├── index.ts                  # Public exports
  ├── types.ts                  # Signals, scan requests/results, CSAM match & appeal types
  ├── risk-engine.ts            # ContentRiskEngine + priorityForReason + CSAM zero-tolerance override
  ├── appeal-policy.ts          # AppealPolicy (blocks self-review & CSAM appeals)
  ├── hash-utils.ts             # SHA-256 + lightweight perceptual 64-bit dHash / Hamming distance
  ├── text-scanner.ts           # Deterministic scam/phishing URL, slur/threat, & spam heuristics + AI adapter hook
  ├── adapters/
  │   ├── types.ts              # VisualSafetyAdapter & TextSafetyAdapter interfaces
  │   ├── thorn-safer.ts        # Safer by Thorn CSAM perceptual hash + classifier API adapter
  │   ├── hive-moderation.ts    # Hive Visual & CSAM moderation API adapter
  │   └── openrouter-safety.ts  # Multilingual text/vision safety adapter (EN/ES/FR/HT/NL/PAP)
  └── orchestrator.ts           # SafetyPipelineOrchestrator (chains hash blocklist -> external adapters -> RiskEngine)
```

### Key Behavioral Rules in `SafetyPipelineOrchestrator`:
1. **Hash Blocklist First:** Computes `sha256Hex` (and `perceptualHash` when image bytes/pixels are provided) and checks `HashBlocklistLookup`. Any `csam` match immediately returns `{ decision: 'restrict', priority: 'critical', csamDetected: true, autoRestricted: true }` without waiting on network APIs.
2. **External Visual Adapters:**
   - Runs `ThornSaferAdapter` if `THORN_SAFER_API_KEY` is set, and/or `HiveModerationAdapter` if `HIVE_API_KEY` is set.
   - For videos, inspects poster thumbnail / sampled keyframes when full video sync scan is unavailable, plus video stream URL where supported by Hive.
3. **Fail-Safe Mode (`STRICT_MEDIA_MODERATION`):**
   - When `STRICT_MEDIA_MODERATION=true` (production recommended default once keys are provisioned) and no visual adapter succeeded on an image/video upload, orchestrator returns `decision: 'review'` (`priority: 'medium'`) rather than `'allow'` so unverified media never auto-publishes silently.
   - When `STRICT_MEDIA_MODERATION` is unset/`false` (local dev / closed testing before API keys are entered), deterministic hash blocklist + MIME/magic-byte verification + text/URL scanner run synchronously and log `"degraded_unconfigured_visual_provider"` in `media_assets.metadata`.
4. **Multilingual Text & URL Safety:**
   - Combines deterministic checks (credential-harvesting/phishing URL patterns, known scam templates, repeated flood tokens, self-harm crisis keywords, minor-exploitation terms across EN/ES/FR/HT) with `OpenRouterSafetyAdapter` when `OPENROUTER_API_KEY` is configured.

---

## 5. Application Endpoints, Server Actions & UI Surfaces

### 5.1 Media Quarantine & Scan Endpoint (`apps/web`)
- **`POST /api/v1/media/scan`:**
  - Authenticates caller via Supabase session (cookies or `Authorization: Bearer <access_token>` so both `apps/web` and `apps/mobile` use the exact same endpoint!).
  - Verifies caller owns the uploaded `media-quarantine` object (`{userId}/...`), validates magic bytes match declared MIME type (preventing renamed executables/HTML XSS), computes SHA-256, records `public.media_assets`, and invokes `SafetyPipelineOrchestrator`.
  - **On `allow`:** Copies file from `media-quarantine` to the requested destination bucket (`post-media`, `story-media`, `avatars`, `product-images`, `community-banners`, `podcast-audio`, `podcast-video`, `caribbean-sounds`), deletes quarantine object, marks `media_assets.stage = 'ready'`, and returns `{ status: 'ready', assetId, url, path }`.
  - **On `review`:** Keeps file in `media-quarantine` (`stage = 'quarantined'`), creates `moderation_cases` row (`source = 'automated_scan'`), and returns `{ status: 'quarantined_review', assetId, message }`.
  - **On `restrict`:** Keeps file in `media-quarantine` (`stage = 'quarantined'`); if `csamDetected`, executes atomic CSAM lockdown (`blocked_media_hashes` + `csam_incident_reports` + `accounts.status = 'suspended'` + audit log) and returns generic `{ status: 'rejected', error: 'Upload violates Tukubi Safety Policies.' }` without leaking detection internals to the offender.
- Update shared upload helpers (`universal-composer.tsx`, `story-creator-modal.tsx`, `create-short-modal.tsx`, `create-reel-modal.tsx`, `message-thread.tsx`, `profile-actions.ts`, and `apps/mobile/src/lib/mediaUpload.ts`) to route through `media-quarantine` -> `/api/v1/media/scan`.

### 5.2 Publish-Time Text/URL Screening & Unified Reporting (`apps/web`)
- Wire text + URL safety evaluation into post creation (`apps/web/src/lib/social/actions.ts`), comment creation, short/reel creation (`short-actions.ts`), and DM send (`messaging/actions.ts`). High-risk (`restrict`) blocks creation or hides immediately; medium-risk (`review`) publishes hidden pending moderator review (`is_hidden = true` + `moderation_cases` entry).
- Replace broken `reportPostAction` and `reportShortAction` inserts with `supabase.rpc('submit_content_report', ...)` and expose a reusable `ReportContentModal` across posts, comments, profiles, reels/shorts, and messages.
- Enforce `.eq('is_hidden', false)` and `public.mutes` filtering inside `buildRankedFeed` (`apps/web/src/lib/feed/ranking.ts`) and `hydratePostsEngagement` (`apps/web/src/lib/feed/hydrate-posts.ts`).

### 5.3 Moderator Console, Appeals & CSAM Officer Escalation
- **Moderator Side-Effects (`apps/web/src/lib/moderation/actions.ts` & `apps/moderation/src/app/api/moderation/action/route.ts`):**
  - Handle all target types cleanly: `post` (`posts.is_hidden`), `comment` (`comments.is_hidden`), `video` (`videos.moderation_status = 'rejected' | 'approved'`), `media_asset` (promote from `media-quarantine` on `allow`, purge non-legal-hold object on `remove`), `profile` (suspend account on `restrict`/`remove`).
  - Send user notification (`notifications` kind `'moderation_action'`) when content is removed/restricted (except on CSAM cases).
- **CSAM Redaction & Officer View:**
  - In `/moderation` and `apps/moderation`, any case with `is_csam_redacted = true` never renders `<img>`/`<video>` tags and locks resolution to `superadmin`.
  - Add `/admin/trust-safety/ncmec` (`superadmin` only) listing `csam_incident_reports` metadata (no raw imagery rendered), legal-hold countdown, and structured CyberTipline report export / status tracking (`submitted` + `ncmec_report_id`).
- **User Appeals (`POST /api/v1/moderation/appeals` + `/settings/moderation` or notification link):**
  - Authenticated author of a hidden/rejected post, comment, or video can submit one appeal (`appeal_rationale`), transitioning `moderation_cases.appeal_status` from `'none'` to `'submitted'` and `status` to `'appealed'` (blocked if `is_csam_redacted = true`).
  - `resolveAppealAction` and `/api/moderation/appeal` verify via `AppealPolicy` that `appeal_decided_by != original moderator_id`.

### 5.4 Mobile App Store UGC Compliance (`apps/mobile`)
- **`UgcTermsModal` (`apps/mobile/src/components/UgcTermsModal.tsx`):** Shown before first post/reel/comment/message if `profiles.ugc_terms_accepted_at` is null; records acceptance timestamp + version in `public.profiles` (mirrored on web composer for parity).
- **`SafetyActionSheet` (`apps/mobile/src/components/SafetyActionSheet.tsx`):** Native bottom sheet accessible via `•••` menu on `HomeScreen`, `FeedsScreen`, `ReelsScreen`, `ProfileScreen`, and `MessagesScreen` providing:
  - **Report Content / Account** -> calls `supabase.rpc('submit_content_report', ...)` with reason chips (`REPORT_REASONS`) and optional details, showing confirmation toast.
  - **Block User** -> removes bilateral follows/friendships, upserts `public.blocks`, and optimistically removes all items by that user from mobile state.
- **Feed & Reel Filtering (`apps/mobile`):** Ensure `HomeScreen`, `FeedsScreen`, `ReelsScreen`, and `ExploreScreen` filter `is_hidden = false` (and `moderation_status = 'approved'` on videos) plus local `blocks`/`mutes` exclusion.

---

## 6. Environment Variables

Document in `.env.example` (never commit secret values):
- `STRICT_MEDIA_MODERATION=false` (`true` in production once visual safety provider credentials are set)
- `THORN_SAFER_API_KEY=` (Optional — Safer by Thorn CSAM hash & classifier API key)
- `HIVE_API_KEY=` (Optional — Hive Moderation visual & CSAM API key)
- `NCMEC_ESP_ID=` / `NCMEC_API_USERNAME=` / `NCMEC_API_PASSWORD=` (Optional — NCMEC CyberTipline ESP credentials once registered)

---

## 7. Verification Plan & Rollback

### 7.1 Automated Tests
1. **Unit Suite (`packages/trust-safety/src/__tests__/trust-safety.test.ts`):**
   - `ContentRiskEngine` thresholds, `imageSafety` & `videoSafety` auto-restrict, CSAM zero-tolerance override.
   - `HashBlocklistScanner` exact SHA-256 and perceptual dHash Hamming-distance matching.
   - `MultilingualTextSafetyScanner` phishing/scam URL detection, crisis/exploitation triggers, and clean Caribbean dialect pass-through (preventing false positives on benign Patois/Creole expressions).
   - `SafetyPipelineOrchestrator` strict vs. non-strict fail-safe behavior and adapter error resilience.
   - `AppealPolicy` blocking self-review by the original moderator and blocking appeals on `is_csam_redacted` cases.
2. **Integration & Security Suite (`tests/unit/moderation-pipeline-and-ugc-safety.test.ts`):**
   - Migration `00124` structural & RLS policy verification (`media-quarantine` private, `blocked_media_hashes` & `csam_incident_reports` locked down, `is_hidden = false` enforced on `posts` and `comments`, `submit_content_report` RPC + 3-report crowd-safety auto-shield).
   - Mobile & web UGC parity checks (`UgcTermsModal`, `SafetyActionSheet`, `mediaUpload.ts` quarantine scan flow).
3. **Workspace Gates:**
   - `pnpm.cmd run typecheck` (31/31 packages zero errors)
   - `pnpm.cmd run check:prohibited` (zero violations)
   - `pnpm.cmd run test:unit`

### 7.2 Rollback Strategy
- Execute `supabase/rollbacks/00124_content_moderation_quarantine_and_ugc_safety_rollback.sql` to restore prior `posts`/`comments`/`reports` policies and drop new functions/triggers while preserving any active `csam_incident_reports` rows if a statutory 90-day hold is in effect (never destroy active legal-hold evidence on rollback).
