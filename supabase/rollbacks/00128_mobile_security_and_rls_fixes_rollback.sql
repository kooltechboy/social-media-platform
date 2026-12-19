-- Rollback for Migration 00128: Mobile Security & RLS Hardening
BEGIN;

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

ALTER TABLE public.story_reactions
  DROP CONSTRAINT IF EXISTS story_reactions_story_id_fkey;

DROP POLICY IF EXISTS "analytics_events_insert_scoped" ON public.analytics_events;
CREATE POLICY "analytics_events_insert_all"
  ON public.analytics_events
  FOR INSERT
  WITH CHECK (true);

GRANT EXECUTE ON FUNCTION public.record_ad_impression_and_spend(UUID, UUID, TEXT, INTEGER)
  TO authenticated, service_role;

DROP POLICY IF EXISTS "Users update own video uploads" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users upload videos" ON storage.objects;
CREATE POLICY "Authenticated users upload videos"
  ON storage.objects FOR INSERT
  WITH CHECK (bucket_id = 'video-uploads' AND auth.role() = 'authenticated');

-- Note: Intentionally does NOT restore insecure legacy policy "Visible videos readable"
-- unless explicitly required during an emergency rollback.

COMMIT;
