export type CaseTargetType = 'post' | 'comment' | 'video' | 'media_asset' | 'profile' | 'message' | string;

export interface ModerationStorageBucketLike {
  download(path: string): Promise<{ data: any; error: { message?: string } | null }>;
  upload(
    path: string,
    data: Uint8Array,
    opts?: Record<string, unknown>
  ): Promise<{ data?: any; error: { message?: string } | null }>;
  remove(paths: string[]): Promise<{ data?: any; error: { message?: string } | null }>;
  getPublicUrl(path: string): { data: { publicUrl: string } };
}

export interface ModerationSupabaseLike {
  from(table: string): any;
  storage?: {
    from(bucket: string): ModerationStorageBucketLike;
  };
}

export interface CaseEffectInput {
  supabase: ModerationSupabaseLike;
  actorId: string;
  caseId: string;
  targetType: CaseTargetType;
  targetId: string;
  reportId?: string | null;
  appellantId?: string | null;
  isCsamRedacted?: boolean | null;
  rationale?: string | null;
}

export interface CaseEffectResult {
  ok: boolean;
  status?: number;
  error?: string;
  recipientId: string | null;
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
  supabase: ModerationSupabaseLike,
  targetType: CaseTargetType,
  targetId: string,
  fallbackId?: string | null
): Promise<string | null> {
  if (targetType === 'profile') return targetId;
  if (targetType === 'post') {
    const { data } = await supabase
      .from('posts')
      .select('author_id, created_by_user_id')
      .eq('id', targetId)
      .maybeSingle();
    return data?.author_id ?? data?.created_by_user_id ?? fallbackId ?? null;
  }
  if (targetType === 'comment') {
    const { data } = await supabase
      .from('comments')
      .select('author_id, created_by_user_id')
      .eq('id', targetId)
      .maybeSingle();
    return data?.author_id ?? data?.created_by_user_id ?? fallbackId ?? null;
  }
  if (targetType === 'message') {
    const { data } = await supabase
      .from('messages')
      .select('sender_id')
      .eq('id', targetId)
      .maybeSingle();
    return data?.sender_id ?? fallbackId ?? null;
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

async function syncCompanionPostsForVideo(
  supabase: ModerationSupabaseLike,
  videoRow: { creator_id?: string | null; storage_path?: string | null } | null,
  hidden: boolean
): Promise<{ ok: boolean; error?: string }> {
  if (!videoRow?.storage_path) return { ok: true };

  let query = supabase.from('posts').select('id, media_urls');
  if (videoRow.creator_id) {
    query = query.eq('author_id', videoRow.creator_id);
  }
  if (typeof query.contains === 'function') {
    query = query.contains('media_urls', [videoRow.storage_path]);
  }

  const { data: candidatePosts, error: fetchErr } = await query;
  if (fetchErr) {
    return { ok: false, error: fetchErr.message || 'Failed to look up video companion post.' };
  }

  const matchingPosts = Array.isArray(candidatePosts)
    ? candidatePosts.filter(
        (post: any) =>
          post?.id &&
          Array.isArray(post.media_urls) &&
          post.media_urls.includes(videoRow.storage_path)
      )
    : [];

  for (const post of matchingPosts) {
    const { error: updErr } = await supabase
      .from('posts')
      .update({ is_hidden: hidden })
      .eq('id', post.id);
    if (updErr) {
      return { ok: false, error: updErr.message || 'Failed to synchronize companion feed post.' };
    }
  }

  return { ok: true };
}

export async function applyTargetModerationDecision(
  input: CaseEffectInput & { action: 'remove' | 'restrict' | 'allow' | 'escalate' }
): Promise<CaseEffectResult> {
  const { supabase, targetType, targetId, action, reportId, isCsamRedacted, rationale } = input;
  const nowIso = new Date().toISOString();
  let recipientId: string | null = await resolveTargetOwnerId(
    supabase,
    targetType,
    targetId,
    input.appellantId
  );

  if (targetType === 'post') {
    if (action === 'remove' || action === 'restrict') {
      const { error } = await supabase.from('posts').update({ is_hidden: true }).eq('id', targetId);
      if (error) {
        return { ok: false, status: 500, error: error.message || 'Failed to hide post.', recipientId };
      }
    } else if (action === 'allow') {
      const { error } = await supabase.from('posts').update({ is_hidden: false }).eq('id', targetId);
      if (error) {
        return { ok: false, status: 500, error: error.message || 'Failed to restore post.', recipientId };
      }
    }
  } else if (targetType === 'comment') {
    if (action === 'remove' || action === 'restrict') {
      const { error } = await supabase.from('comments').update({ is_hidden: true }).eq('id', targetId);
      if (error) {
        return { ok: false, status: 500, error: error.message || 'Failed to hide comment.', recipientId };
      }
    } else if (action === 'allow') {
      const { error } = await supabase.from('comments').update({ is_hidden: false }).eq('id', targetId);
      if (error) {
        return { ok: false, status: 500, error: error.message || 'Failed to restore comment.', recipientId };
      }
    }
  } else if (targetType === 'message') {
    if (action === 'remove' || action === 'restrict') {
      const { error } = await supabase
        .from('messages')
        .update({ deleted_at: nowIso })
        .eq('id', targetId);
      if (error) {
        return { ok: false, status: 500, error: error.message || 'Failed to remove message.', recipientId };
      }
    } else if (action === 'allow') {
      const { error } = await supabase
        .from('messages')
        .update({ deleted_at: null })
        .eq('id', targetId);
      if (error) {
        return { ok: false, status: 500, error: error.message || 'Failed to restore message.', recipientId };
      }
    }
  } else if (targetType === 'video') {
    const { data: videoRow, error: videoFetchErr } = await supabase
      .from('videos')
      .select('creator_id, storage_path')
      .eq('id', targetId)
      .maybeSingle();

    if (videoFetchErr) {
      return {
        ok: false,
        status: 500,
        error: videoFetchErr.message || 'Failed to inspect target video.',
        recipientId,
      };
    }

    if (videoRow?.creator_id) {
      recipientId = videoRow.creator_id;
    }

    if (action === 'remove' || action === 'restrict') {
      const { error } = await supabase
        .from('videos')
        .update({ moderation_status: 'rejected' })
        .eq('id', targetId);
      if (error) {
        return { ok: false, status: 500, error: error.message || 'Failed to reject video.', recipientId };
      }
      const syncRes = await syncCompanionPostsForVideo(supabase, videoRow, true);
      if (!syncRes.ok) {
        return { ok: false, status: 500, error: syncRes.error, recipientId };
      }
    } else if (action === 'allow') {
      const { error } = await supabase
        .from('videos')
        .update({ moderation_status: 'approved' })
        .eq('id', targetId);
      if (error) {
        return { ok: false, status: 500, error: error.message || 'Failed to approve video.', recipientId };
      }
      const syncRes = await syncCompanionPostsForVideo(supabase, videoRow, false);
      if (!syncRes.ok) {
        return { ok: false, status: 500, error: syncRes.error, recipientId };
      }
    }
  } else if (targetType === 'media_asset') {
    if (action === 'allow' && isCsamRedacted) {
      return {
        ok: false,
        status: 403,
        error: 'Cannot promote CSAM legal-hold media asset.',
        recipientId,
      };
    }

    const { data: asset, error: assetFetchErr } = await supabase
      .from('media_assets')
      .select(
        'id, owner_id, storage_path, promoted_storage_path, target_bucket, public_url, mime_type, stage, legal_hold_until, metadata'
      )
      .eq('id', targetId)
      .maybeSingle();

    if (assetFetchErr) {
      return {
        ok: false,
        status: 500,
        error: assetFetchErr.message || 'Failed to load media asset.',
        recipientId,
      };
    }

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
            error: dlErr?.message || 'Unable to download quarantined media for promotion.',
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
            error: upErr.message || 'Unable to promote media asset to public bucket.',
            recipientId,
          };
        }

        const { data: pubData } = targetStorage.getPublicUrl(asset.storage_path);
        const { error: assetUpdErr } = await supabase
          .from('media_assets')
          .update({
            stage: 'ready',
            promoted_storage_path: asset.storage_path,
            public_url: pubData?.publicUrl || null,
            quarantine_reason: null,
            updated_at: nowIso,
          })
          .eq('id', targetId);

        if (assetUpdErr) {
          await targetStorage.remove([asset.storage_path]).catch(() => {});
          return {
            ok: false,
            status: 500,
            error: assetUpdErr.message || 'Failed to update media asset promotion state.',
            recipientId,
          };
        }

        await quarantineBucket.remove([asset.storage_path]).catch(() => {});
      }
    } else if (asset && (action === 'remove' || action === 'restrict')) {
      const promotedPath =
        asset.promoted_storage_path ||
        ((asset.stage === 'ready' || Boolean(asset.public_url)) && asset.storage_path
          ? asset.storage_path
          : null);
      if (promotedPath && asset.target_bucket && supabase.storage) {
        const { error: pubRmErr } = await supabase.storage
          .from(asset.target_bucket)
          .remove([promotedPath]);
        if (pubRmErr) {
          console.error(
            '[trust-safety/case-effects] Failed to remove promoted media from public bucket:',
            pubRmErr.message || pubRmErr
          );
          return {
            ok: false,
            status: 500,
            error: pubRmErr.message || 'Failed to remove promoted media from public bucket.',
            recipientId,
          };
        }
      }

      const { error: assetHoldErr } = await supabase
        .from('media_assets')
        .update({
          stage: 'quarantined',
          quarantine_reason: `moderator_${action}:${(rationale || 'policy_violation').slice(0, 60)}`,
          promoted_storage_path: null,
          public_url: null,
          updated_at: nowIso,
        })
        .eq('id', targetId);

      if (assetHoldErr) {
        return {
          ok: false,
          status: 500,
          error: assetHoldErr.message || 'Failed to quarantine media asset.',
          recipientId,
        };
      }

      const hasActiveLegalHold =
        Boolean(isCsamRedacted) ||
        Boolean(asset.legal_hold_until && new Date(asset.legal_hold_until) > new Date());
      if (!hasActiveLegalHold && asset.storage_path && supabase.storage) {
        const { error: rmErr } = await supabase.storage
          .from('media-quarantine')
          .remove([asset.storage_path]);
        if (rmErr) {
          return {
            ok: false,
            status: 500,
            error: rmErr.message || 'Failed to remove non-legal-hold quarantine object.',
            recipientId,
          };
        }
      }
    }
  } else if (targetType === 'profile') {
    const suspensionNotes = `Moderation action (${action}) on ${nowIso}${rationale ? `: ${rationale}` : ''}`;
    if (action === 'remove' || action === 'restrict') {
      const { data: existingAcc, error: accFetchErr } = await supabase
        .from('accounts')
        .select('id')
        .or(`profile_id.eq.${targetId},id.eq.${targetId}`)
        .maybeSingle();

      if (accFetchErr) {
        return {
          ok: false,
          status: 500,
          error: accFetchErr.message || 'Failed to inspect target account.',
          recipientId,
        };
      }

      if (existingAcc) {
        const { error: accUpdErr } = await supabase
          .from('accounts')
          .update({ status: 'suspended', notes: suspensionNotes })
          .or(`profile_id.eq.${targetId},id.eq.${targetId}`);
        if (accUpdErr) {
          return {
            ok: false,
            status: 500,
            error: accUpdErr.message || 'Failed to suspend user account.',
            recipientId,
          };
        }
      } else {
        const { error: accInsErr } = await supabase.from('accounts').insert({
          profile_id: targetId,
          role: 'user',
          status: 'suspended',
          notes: suspensionNotes,
        });
        if (accInsErr) {
          return {
            ok: false,
            status: 500,
            error: accInsErr.message || 'Failed to suspend user account.',
            recipientId,
          };
        }
      }
    } else if (action === 'allow' && !isCsamRedacted) {
      const { error: accRestoreErr } = await supabase
        .from('accounts')
        .update({ status: 'active' })
        .or(`profile_id.eq.${targetId},id.eq.${targetId}`);
      if (accRestoreErr) {
        return {
          ok: false,
          status: 500,
          error: accRestoreErr.message || 'Failed to restore user account.',
          recipientId,
        };
      }
    }
  }

  if (reportId) {
    let nextReportStatus: string | null = null;
    if (action === 'remove' || action === 'restrict') nextReportStatus = 'resolved';
    else if (action === 'allow') nextReportStatus = 'dismissed';
    else if (action === 'escalate') nextReportStatus = 'reviewing';

    if (nextReportStatus) {
      const { error: repErr } = await supabase
        .from('reports')
        .update({ status: nextReportStatus })
        .eq('id', reportId);
      if (repErr) {
        return {
          ok: false,
          status: 500,
          error: repErr.message || 'Failed to update linked report status.',
          recipientId,
        };
      }
    }
  }

  if ((action === 'remove' || action === 'restrict') && !isCsamRedacted && recipientId) {
    const { error: notifErr } = await supabase.from('notifications').insert({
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
    if (notifErr) {
      return {
        ok: false,
        status: 500,
        error: notifErr.message || 'Failed to record moderation notification.',
        recipientId,
      };
    }
  }

  return { ok: true, recipientId };
}

export async function recordAppealOutcomeNotification(params: {
  supabase: ModerationSupabaseLike;
  actorId: string;
  caseId: string;
  targetType: CaseTargetType;
  targetId: string;
  appellantId?: string | null;
  decision: 'upheld' | 'overturned';
  rationale?: string | null;
}): Promise<{ ok: boolean; error?: string }> {
  const recipientId =
    params.appellantId ||
    (await resolveTargetOwnerId(params.supabase, params.targetType, params.targetId, null));
  if (!recipientId) return { ok: true };

  const { error } = await params.supabase.from('notifications').insert({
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

  if (error) {
    return { ok: false, error: error.message || 'Failed to record appeal notification.' };
  }
  return { ok: true };
}

export function auditEntityTypeForTarget(targetType: CaseTargetType): string {
  switch (targetType) {
    case 'post':
      return 'posts';
    case 'comment':
      return 'comments';
    case 'message':
      return 'message';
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
