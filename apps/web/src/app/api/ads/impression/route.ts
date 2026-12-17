import { NextRequest, NextResponse } from 'next/server';
import {
  createServiceSupabaseClient,
  createSupabaseServerClient,
  getCurrentUser,
} from '../../../../lib/supabase/server';

export async function POST(request: NextRequest) {
  let body: any;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
  }

  try {
    const { adId, placement = 'feed' } = body || {};

    if (!adId || typeof adId !== 'string') {
      return NextResponse.json({ error: 'adId is required' }, { status: 400 });
    }

    const supabase = (await createServiceSupabaseClient()) || (await createSupabaseServerClient());
    if (!supabase) {
      return NextResponse.json({ error: 'Database service unavailable' }, { status: 503 });
    }

    const user = await getCurrentUser().catch(() => null);

    // Atomic server-computed spend + impression + double-entry ledger RPC (no unguarded fallback)
    if (typeof (supabase as any).rpc !== 'function') {
      return NextResponse.json({ error: 'Impression billing RPC unavailable' }, { status: 503 });
    }

    const { data: rpcData, error: rpcError } = await supabase.rpc(
      'record_ad_impression_and_spend',
      {
        p_ad_id: adId,
        p_viewer_id: user?.id || null,
        p_placement: placement,
        p_cost_minor: 0,
      }
    );

    if (rpcError) {
      console.error('[ads/impression] record_ad_impression_and_spend RPC failed:', rpcError);
      return NextResponse.json(
        { success: false, error: 'Failed to record billable impression' },
        { status: 503 }
      );
    }

    if (rpcData?.recorded === false) {
      return NextResponse.json(
        { success: false, reason: rpcData.reason || 'Impression not billable' },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      impressionId: rpcData?.impression_id ?? null,
      deduplicated: Boolean(rpcData?.deduplicated),
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Impression logging failure' },
      { status: 500 }
    );
  }
}
