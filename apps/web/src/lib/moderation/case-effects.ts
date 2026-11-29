import type { SupabaseClient } from '@supabase/supabase-js';

export type CaseTargetType = 'post' | 'comment' | 'video' | 'media_asset' | 'profile' | string;

export interface CaseEffectInput {
  supabase: SupabaseClient;
  actorId: string;
  caseId: string;
  targetType: CaseTargetType;
  targetId: string;
  reportId?: string | null;
  appellantId?: string | null;
  isCsamRedacted?: boolean | null;
  rationale?: string | null;
}

async function toUint8Array(data: unknown): Promise<Uint8Array> {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (data && typeof (data as Blob).arrayBuffer === 'function') {
    return new Uint8Array(await (data as Blob).arrayBuffer());
  }
  return new Uint8Array(await new Response(data as BodyInit).arrayBuffer());
}

export async function resolveTargetOwnerId(
  supabase: SupabaseClient,
  targetType: CaseTargetType,
  targetId: string,
  fallbackId?: string | null
): Promise<string | null> {
  if (targetType === 'profile') return targetId;
  if (targetType === 'post') {
    const { data } = await supabase.from('posts').select('author_id').eq('id', targetId).maybeSingle();
    return data?.author_id ?? fallbackId ?? null;
  }
  if (targetType === 'comment') {
    const { data } = await supabase.from('comments').select('author_id').eq('id', targetId).maybeSingle();
    return data?.author_id ?? fallbackId ?? null;
  }
  if (targetType === 'video') {
    const { data } = await supabase.from('videos').select('creator_id').eq('id', targetId).maybeSingle();
    return data?.creator_id ?? fallbackId ?? null;
  }
  if (targetType === 'media_asset') {
    const { data } = await supabase.from('media_assets').select('owner_id').eq('id', targetId).maybeSingle();
    return data?.owner_id ?? fallbackId ?? null;
  }
  return fallbackId ?? null;
}

export async function applyTargetModerationDecision(
  input: CaseEffectInput & { action: 'remove' | 'restrict' | 'allow' | 'escalate' }
): Promise<{ ok: boolean; status?: number; error?: string; recipientId: string | null }> {
  const { supabase, targetType, targetId, action, reportId, isCsamRedacted, rationale } = input;
  const nowIso = new Date().toISOString();
  let recipientId: string | null = await resolveTargetOwnerId(supabase, targetType, targetId, input.appellantId);

  if (targetType === 'post') {
    if (action === 'remove' || action === 'restrict') {
      await supabase.from('posts').update({ is_hidden: true }).eq('id', targetId);
    } else if (action === 'allow') {
      await supabase.from('posts').update({ is_hidden: false }).eq('id', targetId);
    }
  } else if (targetType === 'comment') {
    if (action === 'remove' || action === 'restrict') {
      await supabase.from('comments').update({ is_hidden: true }).eq('id', targetId);
    } else if (action === 'allow') {
      await supabase.from('comments').update({ is_hidden: false }).eq('id', targetId);
    }
  } else if (targetType === 'video') {
    if (action === 'remove' || action === 'restrict') {
      await supabase.from('videos').update({ moderation_status: 'rejected' }).eq('id', targetId);
    } else if (action === 'allow') {
      await supabase.from('videos').update({ moderation_status: 'approved' }).eq('id', targetId);
    }
  } else if (targetType === 'media_asset') {
    const { data: asset } = await supabase
      .from('media_assets')
      .select('id, owner_id, storage_path, target_bucket, mime_type, stage, legal_hold_until, metadata')
      .eq('id', targetId)
      .maybeSingle();

    if (asset?.owner_id) {
      recipientId = asset.owner_id;
    }

    if (asset && action === 'allow') {
      if (asset.legal_hold_until && new Date(asset.legal_hold_until) > new Date()) {
        return {
          ok: false,
          status: 403,
          error: 'Cannot promote media asset while statutory legal hold is active.',
          recipientId,
        };
      }

      if (asset.stage === 'quarantined' && supabase.storage) {
        const quarantineBucket = supabase.storage.from('media-quarantine');
        const targetBucketName = asset.target_bucket || 'post-media';
        const targetStorage = supabase.storage.from(targetBucketName);
        const { data: blob, error: dlErr } = await quarantineBucket.download(asset.storage_path);
        if (dlErr || !blob) {
          return {
            ok: false,
            status: 500,
            error: 'Unable to download quarantined media for promotion.',
            recipientId,
          };
        }

        const bytes = await toUint8Array(blob);
        const { error: upErr } = await targetStorage.upload(asset.storage_path, bytes, {
          contentType: asset.mime_type || 'application/octet-stream',
          cacheControl: '31536000, immutable',
          upsert: true,
        });
        if (upErr) {
          return {
            ok: false,
            status: 500,
            error: 'Unable to promote media asset to public bucket.',
            recipientId,
          };
        }

        const { data: pubData } = targetStorage.getPublicUrl(asset.storage_path);
        await supabase
          .from('media_assets')
          .update({
            stage: 'ready',
            promoted_storage_path: asset.storage_path,
            public_url: pubData?.publicUrl || null,
            quarantine_reason: null,
            updated_at: nowIso,
          })
          .eq('id', targetId);

        await quarantineBucket.remove([asset.storage_path]).catch(() => {});
      }
    } else if (asset && (action === 'remove' || action === 'restrict')) {
      await supabase
        .from('media_assets')
        .update({
          stage: 'quarantined',
          quarantine_reason: `moderator_${action}:${(rationale || 'policy_violation').slice(0, 60)}`,
          promoted_storage_path: null,
          public_url: null,
          updated_at: nowIso,
        })
        .eq('id', targetId);

      const hasActiveLegalHold =
        Boolean(isCsamRedacted) ||
        Boolean(asset.legal_hold_until && new Date(asset.legal_hold_until) > new Date());
      if (!hasActiveLegalHold && asset.storage_path && supabase.storage) {
        await supabase.storage.from('media-quarantine').remove([asset.storage_path]).catch(() => {});
      }
    }
  } else if (targetType === 'profile') {
    const suspensionNotes = `Moderation action (${action}) on ${nowIso}${rationale ? `: ${rationale}` : ''}`;
    if (action === 'remove' || action === 'restrict') {
      const { data: existingAcc } = await supabase
        .from('accounts')
        .select('id')
        .or(`profile_id.eq.${targetId},id.eq.${targetId}`)
        .maybeSingle();

      if (existingAcc) {
        await supabase
          .from('accounts')
          .update({ status: 'suspended', notes: suspensionNotes })
          .or(`profile_id.eq.${targetId},id.eq.${targetId}`);
      } else {
        await supabase.from('accounts').insert({
          profile_id: targetId,
          role: 'user',
          status: 'suspended',
          notes: suspensionNotes,
        });
      }
    } else if (action === 'allow' && !isCsamRedacted) {
      await supabase
        .from('accounts')
        .update({ status: 'active' })
        .or(`profile_id.eq.${targetId},id.eq.${targetId}`);
    }
  }

  if (reportId) {
    if (action === 'remove' || action === 'restrict') {
      await supabase.from('reports').update({ status: 'resolved' }).eq('id', reportId);
    } else if (action === 'allow') {
      await supabase.from('reports').update({ status: 'dismissed' }).eq('id', reportId);
    } else if (action === 'escalate') {
      await supabase.from('reports').update({ status: 'reviewing' }).eq('id', reportId);
    }
  }

  if ((action === 'remove' || action === 'restrict') && !isCsamRedacted && recipientId) {
    try {
      await supabase.from('notifications').insert({
        recipient_id: recipientId,
        kind: 'moderation_action',
        actor_id: input.actorId,
        entity_type: targetType,
        entity_id: targetId,
        payload: {
          case_id: input.caseId,
          action,
          rationale: rationale ?? null,
          appealable: true,
        },
      });
    } catch {
      // Non-blocking notification insert
    }
  }

  return { ok: true, recipientId };
}

export async function recordAppealOutcomeNotification(params: {
  supabase: SupabaseClient;
  actorId: string;
  caseId: string;
  targetType: CaseTargetType;
  targetId: string;
  appellantId?: string | null;
  decision: 'upheld' | 'overturned';
  rationale?: string | null;
}): Promise<void> {
  const recipientId =
    params.appellantId ||
    (await resolveTargetOwnerId(params.supabase, params.targetType, params.targetId, null));
  if (!recipientId) return;

  try {
    await params.supabase.from('notifications').insert({
      recipient_id: recipientId,
      kind: 'appeal_outcome',
      actor_id: params.actorId,
      entity_type: params.targetType,
      entity_id: params.targetId,
      payload: {
        case_id: params.caseId,
        decision: params.decision,
        rationale: params.rationale ?? null,
      },
    });
  } catch {
    // Non-blocking notification insert
  }
}

export function auditEntityTypeForTarget(targetType: CaseTargetType): string {
  switch (targetType) {
    case 'post':
      return 'posts';
    case 'comment':
      return 'comments';
    case 'video':
      return 'videos';
    case 'media_asset':
      return 'media_assets';
    case 'profile':
      return 'accounts';
    default:
      return 'moderation_cases';
  }
}
