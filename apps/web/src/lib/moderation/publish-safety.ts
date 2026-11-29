import {
  SafetyPipelineOrchestrator,
  type HashBlocklistLookup,
  type MediaScanOutcome,
  type ModerationDecision,
} from '@caribbean/trust-safety';
import { createServiceSupabaseClient, createSupabaseServerClient } from '../supabase/server';
import { logger } from '../logger';

export type PublishSurface = 'post' | 'comment' | 'video' | 'message';

export interface TextScreenResult {
  decision: ModerationDecision;
  csamDetected: boolean;
  outcome: MediaScanOutcome;
}

function buildTextHashLookup(
  serviceClient: Awaited<ReturnType<typeof createServiceSupabaseClient>>
): HashBlocklistLookup | undefined {
  if (!serviceClient) return undefined;
  return async ({ sha256Hex }) => {
    const { data } = await serviceClient
      .from('blocked_media_hashes')
      .select('id, category, source')
      .eq('sha256_hex', sha256Hex)
      .maybeSingle();
    if (!data) return { matched: false };
    return {
      matched: true,
      category: data.category,
      source: data.source,
      referenceId: data.id,
    };
  };
}

export async function lockdownCsamPublishAttempt(params: {
  userId: string;
  surface: PublishSurface;
  outcome: MediaScanOutcome;
  artifactKind: 'text' | 'audio';
  quarantineBucket?: string;
  quarantinePath?: string;
  mimeType?: string;
  sizeBytes?: number;
}): Promise<void> {
  const serviceClient = await createServiceSupabaseClient();
  if (!serviceClient) return;

  const nowIso = new Date().toISOString();
  const legalHoldUntil = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString();
  const quarantineBucket = params.quarantineBucket || 'text-screening';
  const quarantinePath =
    params.quarantinePath || `${params.artifactKind}/${params.surface}/${params.userId}/${Date.now()}`;

  try {
    if (params.artifactKind === 'audio') {
      const { error: hashUpsertErr } = await serviceClient.from('blocked_media_hashes').upsert(
        {
          sha256_hex: params.outcome.sha256Hex,
          perceptual_hash: params.outcome.perceptualHash,
          category: 'csam',
          source: params.outcome.detectorProvider.slice(0, 60) || 'automated_scan',
          notes: `Automated CSAM audio block during ${params.surface} publish`,
        },
        { onConflict: 'sha256_hex' }
      );
      if (hashUpsertErr) {
        logger.error('[publish-safety] Failed to upsert blocked_media_hashes', hashUpsertErr, {
          userId: params.userId,
          surface: params.surface,
        });
      }
    }

    const { data: caseRow, error: caseInsertErr } = await serviceClient
      .from('moderation_cases')
      .insert({
        target_type: 'profile',
        target_id: params.userId,
        signals: params.outcome.signals,
        ai_recommendation: 'remove',
        priority: 'critical',
        status: 'escalated',
        source: 'automated_scan',
        is_csam_redacted: true,
      })
      .select('id')
      .maybeSingle();

    if (caseInsertErr) {
      logger.error('[publish-safety] Failed to insert CSAM moderation_cases record', caseInsertErr, {
        userId: params.userId,
        surface: params.surface,
      });
    }

    const { error: incidentErr } = await serviceClient.from('csam_incident_reports').insert({
      media_asset_id: null,
      moderation_case_id: caseRow?.id ?? null,
      subject_profile_id: params.userId,
      quarantine_bucket: quarantineBucket.slice(0, 40),
      quarantine_path: quarantinePath,
      sha256_hex: params.outcome.sha256Hex,
      perceptual_hash: params.outcome.perceptualHash,
      detector_provider: params.outcome.detectorProvider.slice(0, 40),
      detector_reference_id: params.outcome.detectorReferenceId ?? null,
      confidence_score: Math.min(
        1,
        Math.max(0, Number(params.outcome.signals.csam ?? params.outcome.evaluation.maxScore ?? 1))
      ),
      incident_metadata: {
        subject_profile_id: params.userId,
        surface: params.surface,
        artifact_kind: params.artifactKind,
        mime_type: params.mimeType ?? 'text/plain',
        size_bytes: params.sizeBytes ?? 0,
        detected_at: nowIso,
      },
      legal_hold_until: legalHoldUntil,
      ncmec_status: 'pending_submission',
    });

    if (incidentErr) {
      logger.error('[publish-safety] Failed to insert csam_incident_reports record', incidentErr, {
        userId: params.userId,
        surface: params.surface,
      });
    }

    const suspensionNotes = `Automatic statutory CSAM suspension during ${params.surface} publish on ${nowIso}`;
    const { data: updatedAccounts, error: updErr } = await serviceClient
      .from('accounts')
      .update({
        status: 'suspended',
        notes: suspensionNotes,
      })
      .or(`profile_id.eq.${params.userId},id.eq.${params.userId}`)
      .select('id');

    if (updErr) {
      logger.error('[publish-safety] Failed to update accounts suspension status', updErr, {
        userId: params.userId,
        surface: params.surface,
      });
    }

    if (updErr || !Array.isArray(updatedAccounts) || updatedAccounts.length === 0) {
      const { error: accUpsertErr } = await serviceClient.from('accounts').upsert(
        {
          profile_id: params.userId,
          role: 'user',
          status: 'suspended',
          notes: suspensionNotes,
        },
        { onConflict: 'profile_id' }
      );
      if (accUpsertErr) {
        logger.error('[publish-safety] Failed to upsert suspended accounts record', accUpsertErr, {
          userId: params.userId,
          surface: params.surface,
        });
      }
    }

    const { error: auditErr } = await serviceClient.from('audit_logs').insert({
      actor_id: params.userId,
      action: 'publish.csam_blocked',
      entity_type: params.surface,
      entity_id: params.userId,
      metadata: {
        artifact_kind: params.artifactKind,
        sha256_hex: params.outcome.sha256Hex,
        detector_provider: params.outcome.detectorProvider,
        moderation_case_id: caseRow?.id ?? null,
        legal_hold_until: legalHoldUntil,
      },
    });

    if (auditErr) {
      logger.error('[publish-safety] Failed to insert CSAM lockdown audit log', auditErr, {
        userId: params.userId,
        surface: params.surface,
      });
    }

    try {
      const adminAuth = serviceClient.auth?.admin;
      if (adminAuth && typeof adminAuth.updateUserById === 'function') {
        await adminAuth.updateUserById(params.userId, { ban_duration: '876000h' });
      }
      if (adminAuth && typeof adminAuth.signOut === 'function') {
        const serverClient = await createSupabaseServerClient().catch(() => null);
        const sessionRes =
          typeof serverClient?.auth?.getSession === 'function'
            ? await serverClient.auth.getSession().catch(() => null)
            : null;
        const jwt = sessionRes?.data?.session?.access_token;
        if (typeof jwt === 'string' && jwt.trim().length > 0) {
          await adminAuth.signOut(jwt.trim(), 'global');
        }
      }
    } catch {
      // Non-fatal in mocked/partial test environments
    }
  } catch (err) {
    logger.error('[publish-safety] Failed during CSAM lockdown persistence', err, {
      userId: params.userId,
      surface: params.surface,
    });
  }
}

export async function screenPublishText(params: {
  userId: string;
  surface: PublishSurface;
  text: string;
  urls?: string[];
}): Promise<TextScreenResult> {
  const orchestrator = new SafetyPipelineOrchestrator();
  const outcome = await orchestrator.scanText({
    text: params.text,
    urls: params.urls,
  });

  if (outcome.csamDetected) {
    await lockdownCsamPublishAttempt({
      userId: params.userId,
      surface: params.surface,
      outcome,
      artifactKind: 'text',
      sizeBytes: new TextEncoder().encode(params.text).byteLength,
    });
  }

  return {
    decision: outcome.evaluation.decision,
    csamDetected: outcome.csamDetected,
    outcome,
  };
}

export async function screenPublishAudioBytes(params: {
  userId: string;
  surface: PublishSurface;
  bytes: Uint8Array;
  mimeType: string;
  storagePath: string;
}): Promise<MediaScanOutcome> {
  const serviceClient = await createServiceSupabaseClient();
  const orchestrator = new SafetyPipelineOrchestrator({
    hashBlocklistLookup: buildTextHashLookup(serviceClient),
  });

  const outcome = await orchestrator.scanMedia({
    bytes: params.bytes,
    mimeType: params.mimeType,
    mediaKind: 'audio',
  });

  if (outcome.csamDetected) {
    if (serviceClient?.storage) {
      try {
        const { error: quarantineUploadErr } = await serviceClient.storage
          .from('media-quarantine')
          .upload(params.storagePath, params.bytes, {
            contentType: params.mimeType,
            upsert: false,
          });
        if (quarantineUploadErr) {
          logger.error('[publish-safety] Failed to preserve CSAM audio in media-quarantine', quarantineUploadErr, {
            userId: params.userId,
            surface: params.surface,
            storagePath: params.storagePath,
          });
        }
      } catch (uploadErr) {
        logger.error('[publish-safety] Failed to preserve CSAM audio in media-quarantine', uploadErr, {
          userId: params.userId,
          surface: params.surface,
          storagePath: params.storagePath,
        });
      }
    }

    await lockdownCsamPublishAttempt({
      userId: params.userId,
      surface: params.surface,
      outcome,
      artifactKind: 'audio',
      quarantineBucket: 'media-quarantine',
      quarantinePath: params.storagePath,
      mimeType: params.mimeType,
      sizeBytes: params.bytes.byteLength,
    });
  }

  return outcome;
}

export async function queueAutomatedReviewCase(params: {
  targetType: 'post' | 'comment' | 'video' | 'message' | 'profile';
  targetId: string;
  actorId: string;
  outcome: MediaScanOutcome;
}): Promise<void> {
  const serviceClient = await createServiceSupabaseClient();
  const fallbackClient = serviceClient || (await createSupabaseServerClient());
  if (!fallbackClient) return;

  try {
    const aiRecommendation = params.outcome.evaluation.maxScore >= 0.85 ? 'restrict' : 'escalate';
    const { error: reviewCaseErr } = await fallbackClient.from('moderation_cases').insert({
      target_type: params.targetType,
      target_id: params.targetId,
      signals: params.outcome.signals,
      ai_recommendation: aiRecommendation,
      priority: params.outcome.evaluation.priority,
      status: 'queued',
      source: 'automated_scan',
      is_csam_redacted: false,
    });
    if (reviewCaseErr) {
      logger.warn('[publish-safety] Failed to insert automated review case', {
        targetType: params.targetType,
        targetId: params.targetId,
        error: reviewCaseErr.message || 'unknown',
      });
    }

    const { error: reviewAuditErr } = await fallbackClient.from('audit_logs').insert({
      actor_id: params.actorId,
      action: 'publish.automated_review_hold',
      entity_type: params.targetType,
      entity_id: params.targetId,
      metadata: {
        decision: params.outcome.evaluation.decision,
        priority: params.outcome.evaluation.priority,
        max_dimension: params.outcome.evaluation.maxDimension,
        max_score: params.outcome.evaluation.maxScore,
        detector_provider: params.outcome.detectorProvider,
      },
    });
    if (reviewAuditErr) {
      logger.warn('[publish-safety] Failed to insert automated review audit log', {
        targetType: params.targetType,
        targetId: params.targetId,
        error: reviewAuditErr.message || 'unknown',
      });
    }
  } catch (err) {
    logger.warn('[publish-safety] Failed to queue automated review case', {
      targetType: params.targetType,
      targetId: params.targetId,
      error: err instanceof Error ? err.message : 'unknown',
    });
  }
}
