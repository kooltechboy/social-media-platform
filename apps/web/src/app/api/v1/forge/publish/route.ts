import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { validateForgePublishPayload, type ForgePublishPayload, type ForgePublishResult } from '@caribbean/api';
import { createServiceSupabaseClient } from '../../../../../lib/supabase/server';
import { isBannedTesterAccount, BANNED_TESTER_USER_IDS } from '../../../../../lib/auth/banned-testers';

function safeSecretEqual(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const apiKey = req.headers.get('x-forge-key') || req.headers.get('authorization')?.replace('Bearer ', '');
  const expectedKey = process.env.FORGE_SERVICE_API_KEY;

  if (!expectedKey || !safeSecretEqual(apiKey, expectedKey)) {
    return NextResponse.json(
      { success: false, platform: 'tukubi', error: 'Unauthorized: Invalid or missing Forge Service Key', timestamp: new Date().toISOString() },
      { status: 401 }
    );
  }

  const supabase = await createServiceSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { success: false, platform: 'tukubi', error: 'Internal server error: Database unreachable', timestamp: new Date().toISOString() },
      { status: 500 }
    );
  }

  // Feature Flag Check: forge_integration_enabled
  const { data: flag } = await supabase
    .from('feature_flags')
    .select('is_enabled')
    .eq('key', 'forge_integration_enabled')
    .maybeSingle();

  if (!flag || !flag.is_enabled) {
    return NextResponse.json(
      { success: false, platform: 'tukubi', error: 'Forge integration is currently disabled by feature flag', timestamp: new Date().toISOString() },
      { status: 403 }
    );
  }

  let payload: ForgePublishPayload;
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json(
      { success: false, platform: 'tukubi', error: 'Invalid JSON payload', timestamp: new Date().toISOString() },
      { status: 400 }
    );
  }

  const validation = validateForgePublishPayload(payload);
  if (!validation.valid) {
    return NextResponse.json(
      { success: false, platform: 'tukubi', error: validation.errors.join('; '), timestamp: new Date().toISOString() },
      { status: 400 }
    );
  }

  if (payload.creatorId && (BANNED_TESTER_USER_IDS.has(payload.creatorId) || isBannedTesterAccount({ id: payload.creatorId }))) {
    return NextResponse.json(
      { success: false, platform: 'tukubi', error: 'Forbidden: Test accounts (Bravo Tester / Alpha Tester) are strictly prohibited from publishing on this platform.', timestamp: new Date().toISOString() },
      { status: 403 }
    );
  }

  try {
    let publicationId: string | undefined;

    if (payload.contentType === 'post') {
      const mediaUrls = payload.content.media?.map((m: { url: string }) => m.url) || [];
      const { data, error } = await supabase
        .from('posts')
        .insert({
          author_id: payload.creatorId,
          content: payload.content.body,
          cultural_tags: payload.content.culturalTags || [],
          media_urls: mediaUrls,
          visibility: 'public',
        })
        .select('id')
        .single();

      if (error) throw error;
      publicationId = data.id;
    } else if (payload.contentType === 'reel') {
      const videoAsset = payload.content.media?.find((m: { kind: string }) => m.kind === 'video') || payload.content.media?.[0];
      const { data, error } = await supabase
        .from('videos')
        .insert({
          creator_id: payload.creatorId,
          title: payload.content.title || payload.content.body.slice(0, 60),
          description: payload.content.body,
          video_kind: 'reel',
          storage_path: videoAsset?.url || '',
          state: 'ready',
        })
        .select('id')
        .single();

      if (error) throw error;
      publicationId = data.id;
    } else if (payload.contentType === 'story') {
      const mediaAsset = payload.content.media?.[0];
      const { data, error } = await supabase
        .from('stories')
        .insert({
          author_id: payload.creatorId,
          media_url: mediaAsset?.url || null,
          media_kind: mediaAsset?.kind === 'video' ? 'video' : 'photo',
          caption: payload.content.body,
        })
        .select('id')
        .single();

      if (error) throw error;
      publicationId = data.id;
    }

    const result: ForgePublishResult = {
      success: true,
      platform: 'tukubi',
      publicationId,
      liveUrl: publicationId ? `https://tukubi.com/post/${publicationId}` : undefined,
      timestamp: new Date().toISOString(),
    };

    return NextResponse.json(result);
  } catch (err: any) {
    return NextResponse.json(
      {
        success: false,
        platform: 'tukubi',
        error: err?.message || 'Publishing failed',
        timestamp: new Date().toISOString(),
      },
      { status: 500 }
    );
  }
}
