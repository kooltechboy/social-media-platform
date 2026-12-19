# TUKUBI Supabase Integration Audit

**Date:** 2026-12-19  
**Live Project Verified (Read-Only):** `qixlaqwohhrynownvqwp` (*Social Media Platform*, `us-east-1`, `ACTIVE_HEALTHY`, Postgres `17.6.1.155`)  
**Repository Migrations Verified:** `supabase/migrations/00001_initial_schema.sql` through `00127_qa_security_and_integrity_hardening.sql` (all **127** confirmed applied on live prod via `list_migrations`).

---

## 1. Schema Scale & Table Summary

- **Total tables defined:** **233** (**206** base/parent tables + **27** partition children: `chat_messages_p0..p7`, `analytics_events_2026_01..12 + default`, `feed_activity_timeline_2026_08..12 + default`).
- **RLS coverage:** **233 / 233** tables have `ENABLE ROW LEVEL SECURITY`.
- **Key Domain Groups:**
  - *Geography/Culture:* `countries`, `regions`, `cities`, `languages`, `country_languages`, `cultural_observances` (`00117`).
  - *Identity/Auth/Devices:* `profiles`, `profile_identity`, `profile_interests`, `profile_counts`, `accounts`, `device_sessions`, `user_devices` (`00023`), `official_accounts`, `official_account_operators`, `reserved_usernames`, `user_favorites`, `user_active_identity` (`00089`), `parental_consent_requests` (`00091`), `verification_requests` (`00126`).
  - *Social Graph:* `follows`, `blocks`, `friendships`, `mutes`.
  - *Posts/Media/Drafts/Stories/Polls:* `posts` (w/ `idempotency_key`, `link_previews`, `deleted_at`), `post_media` (dual cols per `00121`), `post_hashtags`, `post_mentions`, `post_external_media`, `stories`, `story_views`, `story_reactions` (`00118`), `creator_content_drafts` (`00057`/`00122`), `media_assets` (`00073`/`00124`), `polls`, `poll_options`, `poll_votes`, `url_metadata_cache`, `content_translations_cache`, `hidden_posts`, `comments`, `post_reactions`, `post_shares`, `saved_posts` (`profile_id`).
  - *Messaging:* `conversations`, `conversation_members`, `messages`, `message_attachments`, `message_receipts`, `message_reactions` (`profile_id`, NOT `user_id`), `message_requests`, `chat_messages_partitioned`.
  - *Notifications/Push:* `notifications`, `notification_preferences`, `user_push_subscriptions` (`00123`, **Web Push VAPID only**).
  - *Communities/Pages/Events/Relief:* `communities`, `community_roles`, `community_members`, `businesses`, `page_categories`, `page_roles`, `page_followers`, `events`, `event_attendees`, `tickets`, `relief_campaigns`, `relief_donations`.
  - *Creator/Media/Live/Podcasts:* `videos` (`00110`/`00115`), `video_views`, `video_saves`, `video_shares`, `sounds`, `sound_licenses`, `sound_usage`, `sound_lounges`, `sound_lounge_members`, `podcasts`, `podcast_episodes`, `podcast_followers`, `podcast_progress`, `podcast_analytics`, `podcast_collaborators`, `podcast_timed_links`, `podcast_transcripts`, `podcast_distribution_destinations`, `podcast_feed_tokens`, `podcast_comments`, `podcast_sponsor_campaigns`, `livestreams` (`00113` co-host cols), `live_messages`, `live_gifts`, `live_viewers`, `live_moderators`, `live_replays`, `livestream_products`.
  - *Payments/Ledger/Ads/Marketplace:* `ledger_accounts`, `ledger_entries` (immutable double-entry w/ deferred `trg_ledger_sum_zero`), `payment_intents`, `payment_attempts`, `payment_methods`, `payment_connections`, `payment_providers`, `payment_webhooks`, `payment_audit_logs`, `transfer_records`, `reconciliation_reports`, `refunds`, `disputes`, `chargebacks`, `payouts`, `commissions`, `creator_accounts`, `subscriptions` (`billing_source` supports `apple_iap`, `google_play` per `00125`), `commercial_subscriptions`, `business_subscriptions`, `products`, `orders`, `order_items`, `marketplace_*`, `advertisers`, `campaigns`, `ad_sets`, `ads`, `ad_events`.
  - *Moderation/Lifecycle:* `reports`, `moderation_cases`, `moderation_actions`, `risk_scores`, `blocked_media_hashes`, `csam_incident_reports`, `legal_consent_records`, `account_deletion_requests`.
  - *Recognition (25 tables, `00041`) & Help/Learn (6 tables, `00087`).*

---

## 2. Live Storage Buckets (13 Verified on `qixlaqwohhrynownvqwp`)

| Bucket | Public | Size Limit | Mobile Notes / Policy Issues |
| :--- | :---: | :---: | :--- |
| `avatars` | `true` | 10 MB | Owner folder + `can_manage_page_path` |
| `post-media` | `true` | 100 MB | Owner folder |
| `story-media` | `true` | 50 MB | Owner folder |
| `podcast-audio` | `true` | 2 GB | Exceeds local `config.toml` `50MiB` limit |
| `podcast-video` | `true` | 5 GB | Owner folder |
| `podcast-artwork` | `true` | 20 MB | **Excluded** from `media_assets.target_bucket` CHECK (`00124`) |
| `product-images` | `true` | 20 MB | Owner folder |
| `community-banners` | `true` | 10 MB | Owner folder |
| `caribbean-sounds` | `true` | 50 MB | Owner folder (hardened `00090`) |
| `live-replays` | `true` | 1 GB | Owner folder (hardened `00090`) |
| `page-media` | `true` | 10 MB | `can_manage_page_path` OR owner folder |
| `video-uploads` | `true` | 500 MB | **POLICY GAP:** INSERT only checks `auth.role() = 'authenticated'` (no folder ownership check), no UPDATE policy, **excluded** from `media_assets.target_bucket` CHECK |
| `media-quarantine` | **`false`** | 100 MB | Owner INSERT; SELECT/DELETE blocked when `is_quarantine_object_locked()` is true |

---

## 3. Live Realtime Publication (`supabase_realtime` — Verified)

Exactly **7** tables are published to `supabase_realtime`:
1. `public.conversations`
2. `public.conversation_members`
3. `public.messages`
4. `public.notifications`
5. `public.posts`
6. `public.sound_lounges`
7. `public.sound_lounge_members`

> [!NOTE]
> `live_messages`, `live_viewers`, `story_reactions`, and presence/typing tables are **NOT** in `supabase_realtime`. Typing indicators and online presence **must** use Supabase Realtime **Presence / Broadcast** channels. Live chat requires either adding `live_messages` to `supabase_realtime` or using Broadcast channels.

---

## 4. Edge Functions & Scheduled Jobs (Local vs Live Drift!)

| Function | Local Repo | Live Prod (`qixlaqwohhrynownvqwp`) | Critical Finding |
| :--- | :---: | :---: | :--- |
| `compute-trending` | `supabase/functions/compute-trending/index.ts` | **NOT DEPLOYED** | **HIGH:** No HTTP method check and **zero Authorization check** — invokes `service_role` writes on `trending_signals`. |
| `reconcile-daily` | `supabase/functions/reconcile-daily/index.ts` | **NOT DEPLOYED** | Checks `POST` + `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`. Note `pg_cron` job `daily-reconciliation` (`00059`) expects this endpoint! |
| *Push notification dispatcher* | **Missing** | **NOT DEPLOYED** | No FCM/APNs/Web Push sender exists anywhere. |
| *Account deletion hard-purge* | **Missing** | **NOT DEPLOYED** | `request_account_deletion()` only marks `pending_deletion` (+30d); no purge worker executes deletions. |

`list_edge_functions` on live project `qixlaqwohhrynownvqwp` returned **`{"functions":[]}`**.

---

## 5. Live Supabase Security Advisor Findings (`qixlaqwohhrynownvqwp`)

Executed via Supabase MCP `get_advisors(type="security")` on `2026-12-19`:

| Lint Rule | Severity | Count | Key Verified Details |
| :--- | :---: | :---: | :--- |
| `rls_enabled_no_policy` | INFO | 1 | `public.blocked_media_hashes` has RLS enabled with no policies (intentional deny-all for client roles / service-role-only). |
| `anon_security_definer_function_executable` | **WARN** | **11** | Includes `request_account_deletion`, `cancel_account_deletion`, `record_legal_consent`, `toggle_page_follow`, `increment_help_article_views`, `is_verification_admin`, `can_manage_page_path`, and 4 trigger functions (`fn_sync_community_member_count`, `fn_sync_relief_campaign_raised`, `prevent_active_csam_legal_hold_delete`, `queue_profile_identity_change_rereview`). |
| `authenticated_security_definer_function_executable` | **WARN** | **54** | Includes `publish_scheduled_posts()` (still executable by `authenticated` on live prod!), `record_ad_impression_and_spend(p_ad_id, p_viewer_id, p_placement, p_cost_minor)`, `create_secure_checkout(...)`, `confirm_parental_consent(...)`, plus legitimate RPCs (`get_or_create_direct_conversation`, `mark_conversation_read`, `get_user_messaging_friends`, `submit_content_report`, `toggle_page_follow`, etc.). |
| `auth_leaked_password_protection` | **WARN** | **1** | **HaveIBeenPwned leaked password protection is DISABLED** on production Auth. |

---

## 6. Verified Schema & RLS Bugs (Confirmed on Live Prod & Migrations)

1. **[CRITICAL/HIGH] Active legacy policy `"Visible videos readable"` on `public.videos`** — Confirmed **LIVE** via `pg_policies` query on `qixlaqwohhrynownvqwp` alongside `"Visible videos readable by community"`. Because permissive RLS policies are OR'd, `"Visible videos readable"` (`00009:112`) bypasses `00110`/`00115`'s moderation, followers-only, and bi-directional `blocks` enforcement.
2. **[HIGH] `record_ad_impression_and_spend(p_ad_id, p_viewer_id, ...)`** (`00115:576,750`) — Callable by `authenticated` with arbitrary `p_viewer_id`; enables advertiser budget-drain griefing.
3. **[HIGH] `compute-trending` Edge Function** — Zero caller authentication (must add `Bearer` service-role verification before deploying).
4. **[MEDIUM] `video-uploads` storage INSERT policy** (`00118:38`) — Allows any authenticated user to upload into any prefix (no `(storage.foldername(name))[1] = auth.uid()::text` check); missing UPDATE policy.
5. **[MEDIUM] `analytics_events` INSERT policy** (`00076:78`) — `WITH CHECK (true)` allows forged events for arbitrary `user_id` (contradicts `supabase/tests/rls_tests.sql` Test 8).
6. **[MEDIUM] `story_reactions` missing FK** (`00118:89`) — No FK referencing `public.stories(id)`.
7. **[LOW] `media_assets.target_bucket` CHECK** (`00124:94`) — Omits `video-uploads` and `podcast-artwork`.
8. **[LOW] `publish_scheduled_posts()` live GRANT** — Live advisor confirms `authenticated` can execute it; should be `service_role` only.
9. **[LOW] `user_push_subscriptions` (`00123`) Web-only schema** — Columns `endpoint`, `p256dh`, `auth`, `subscription` are all `NOT NULL`; cannot store FCM/APNs device tokens cleanly.
10. **[LOW] TypeScript `Database` types missing** — `packages/database/src/index.ts` is handwritten and omits 7 tables (`account_deletion_requests`, `chat_messages_partitioned`, `cultural_observances`, `legal_consent_records`, `story_reactions`, `video_saves`, `video_shares`).
11. **[INFO] Hardcoded tester bans (`00106`)** — Two restrictive policies + trigger block UUIDs `a5df3d20-e923-4995-ab94-544fef75a751` and `7102174d-57f0-4140-bbba-5ac21455d777`.
12. **[INFO] Local `supabase/config.toml` drift** — `file_size_limit = "50MiB"` vs bucket limits up to `5GB`; `[auth.external.apple] enabled = false`; `[auth.mfa.totp]` disabled.

---

## 7. Required Backward-Compatible Migrations Before Flutter Production Launch

> [!WARNING]
> All migrations below are **proposed only**. Per governance rules, do NOT apply DDL to production `qixlaqwohhrynownvqwp` without explicit review, staging verification, and paired rollback scripts in `supabase/rollbacks/`.

1. **`00128_mobile_security_and_rls_fixes.sql` (+ rollback):**
   - `DROP POLICY IF EXISTS "Visible videos readable" ON public.videos;`
   - Scope `video-uploads` storage INSERT/UPDATE to `(storage.foldername(name))[1] = auth.uid()::text`.
   - Enforce `p_viewer_id = auth.uid()` (or revoke to `service_role`) on `record_ad_impression_and_spend`.
   - Revoke `EXECUTE` from `anon` on the 11 flagged `SECURITY DEFINER` functions where inappropriate (verify trigger execution remains intact); revoke `authenticated` on `publish_scheduled_posts()` and `create_monthly_partition()`.
   - Restore `analytics_events` INSERT check (`user_id IS NULL OR user_id = auth.uid()`).
   - Add FK on `story_reactions.story_id` referencing `public.stories(id) ON DELETE CASCADE`.
   - Extend `media_assets.target_bucket` CHECK to include `'video-uploads'` and `'podcast-artwork'`.
2. **`00129_mobile_push_tokens.sql` (+ rollback):**
   - Create `public.mobile_push_tokens` (`id`, `user_id`, `device_id`, `platform CHECK ('android','ios')`, `token_provider CHECK ('fcm','apns')`, `token`, `app_version`, `is_active`, `created_at`, `updated_at`, `last_seen_at`, `UNIQUE (user_id, token)`), owner-only RLS, index on `(user_id, is_active)`.
3. **`00130_video_likes_table.sql` (+ rollback):**
   - Create dedicated `public.video_likes` (`video_id`, `profile_id`, `created_at`, PK `(video_id, profile_id)`) with RLS + atomic counter trigger so Reels/Shorts stop overloading `video_views.completed`.
4. **`00131_mobile_app_releases.sql` (optional, + rollback):**
   - Read-only public release metadata table (`platform`, `latest_version`, `min_supported_version`, `download_url`, `release_notes`, `sha256_checksum`, `published_at`) powering Android APK update awareness via `tukubi.com`.

### Mobile Client Contract Rules
- **Post media dual writes (`00121`):** Write both `(storage_path, media_kind)` AND `(media_url, media_type)` plus `(aspect_ratio, width, height, blurhash, thumbnail_url)` on `post_media`.
- **Messaging (`00109`):** Use `message_reactions.profile_id` (NOT `user_id`), call `mark_conversation_read(conv_id, up_to_sequence)` on thread open/read, fetch newest messages descending + paginate older via `sequence_number` cursor, use `get_user_messaging_friends()` (no args), and use Realtime Presence/Broadcast for online status & typing.
- **Quarantine uploads (`00124`):** Upload to `media-quarantine/<uid>/...` first; do not set server-only fields (`sha256_hex`, `promoted_storage_path`, `public_url`, `stage='ready'`).
- **Subscriptions (`00125`):** Client writes blocked; route iOS/Android digital goods through `/api/payments/iap/verify` with Bearer JWT.
- **Push registration:** Register FCM/APNs tokens into `mobile_push_tokens` after login, deactivate on logout, rotate on token refresh.
