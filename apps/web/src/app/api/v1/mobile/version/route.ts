import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '../../../../../lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const platformParam =
    request.nextUrl.searchParams.get('platform')?.toLowerCase() === 'ios'
      ? 'ios'
      : 'android';
  const channel =
    request.nextUrl.searchParams.get('channel')?.toLowerCase() === 'beta'
      ? 'beta'
      : 'production';

  try {
    const supabase = await createSupabaseServerClient();
    if (!supabase) {
      return NextResponse.json(
        { error: 'Release metadata service unavailable' },
        { status: 503 }
      );
    }

    const { data, error } = await supabase
      .from('mobile_app_releases')
      .select(
        'platform, channel, latest_version, latest_build_number, ' +
          'min_supported_version, min_supported_build_number, ' +
          'download_url, sha256_checksum, release_notes, published_at'
      )
      .eq('platform', platformParam)
      .eq('channel', channel)
      .eq('is_active', true)
      .maybeSingle();

    if (error) {
      return NextResponse.json({ error: 'Failed to load release info' }, { status: 500 });
    }

    if (!data) {
      return NextResponse.json(
        {
          platform: platformParam,
          channel,
          available: false,
        },
        {
          headers: { 'Cache-Control': 'public, max-age=120' },
        }
      );
    }

    return NextResponse.json(
      { available: true, ...(data as unknown as Record<string, unknown>) },
      {
        headers: { 'Cache-Control': 'public, max-age=300' },
      }
    );
  } catch {
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}
