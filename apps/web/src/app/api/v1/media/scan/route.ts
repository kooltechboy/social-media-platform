import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  SafetyPipelineOrchestrator,
  computeSha256Hex,
  hammingDistanceHex,
  type ContentSignals,
  type HashBlocklistLookup,
  type MediaScanOutcome,
  type ModerationDecision,
  type ModerationPriority,
} from '@caribbean/trust-safety';
import {
  createServiceSupabaseClient,
  createSupabaseServerClient,
  getCurrentUser,
} from '@/lib/supabase/server';
import { createScopedLogger } from '@/lib/logger';
import { checkRateLimit, getRateLimitHeaders } from '@/lib/rate-limit/sliding-window';

export const dynamic = 'force-dynamic';

const log = createScopedLogger('api:v1:media:scan');

const ALLOWED_TARGET_BUCKETS = new Set([
  'post-media',
  'story-media',
  'avatars',
  'product-images',
  'community-banners',
  'podcast-audio',
  'podcast-video',
  'caribbean-sounds',
  'live-replays',
  'page-media',
]);

const ALLOWED_SURFACES = new Set([
  'post',
  'story',
  'reel',
  'long_form',
  'podcast',
  'live_replay',
  'message',
  'product',
  'avatar',
  'banner',
]);

const SURFACE_ALIASES: Record<string, string> = {
  short: 'reel',
  shorts: 'reel',
  chat: 'message',
  dm: 'message',
};

const ScanRequestSchema = z.object({
  quarantinePath: z.string().min(1).max(512),
  targetBucket: z.string().min(1).max(40),
  surface: z.string().min(1).max(30),
  mediaKind: z.enum(['image', 'video', 'audio']),
  mimeType: z.string().min(3).max(100),
  originalFileName: z.string().max(255).optional(),
  posterQuarantinePath: z.string().min(1).max(512).optional(),
  posterMimeType: z.string().min(3).max(100).optional(),
});

const DECISION_RANK: Record<ModerationDecision, number> = {
  allow: 0,
  review: 1,
  restrict: 2,
};

const PRIORITY_RANK: Record<ModerationPriority, number> = {
  low: 0,
  medium: 1,
  high: 2,
  critical: 3,
};

function isValidUserQuarantinePath(objectPath: string, userId: string): boolean {
  if (!objectPath || objectPath.length > 512) return false;
  if (objectPath.startsWith('/') || objectPath.startsWith('\\')) return false;
  if (objectPath.includes('\\') || objectPath.includes('\0')) return false;

  let decoded = objectPath;
  try {
    decoded = decodeURIComponent(objectPath);
  } catch {
    return false;
  }

  for (const candidate of [objectPath, decoded]) {
    if (
      candidate.startsWith('/') ||
      candidate.startsWith('\\') ||
      candidate.includes('\\') ||
      candidate.includes('\0') ||
      candidate.includes('..')
    ) {
      return false;
    }
    const segments = candidate.split('/');
    if (segments.length < 2) return false;
    if (segments.some((seg) => seg === '' || seg === '.' || seg === '..')) return false;
  }

  return (
    objectPath.startsWith(`${userId}/`) &&
    decoded.startsWith(`${userId}/`) &&
    objectPath.length > userId.length + 1
  );
}

async function toUint8Array(data: unknown): Promise<Uint8Array> {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (data && typeof (data as Blob).arrayBuffer === 'function') {
    return new Uint8Array(await (data as Blob).arrayBuffer());
  }
  return new Uint8Array(await new Response(data as BodyInit).arrayBuffer());
}

function combineOutcomes(primary: MediaScanOutcome, poster?: MediaScanOutcome | null): MediaScanOutcome {
  if (!poster) return primary;

  const mergedSignals: ContentSignals = { ...primary.signals };
  (Object.keys(poster.signals) as Array<keyof ContentSignals>).forEach((key) => {
    const val = poster.signals[key];
    if (typeof val === 'number') {
      mergedSignals[key] = Math.max(mergedSignals[key] ?? 0, val);
    }
  });

  const primaryWonDecision =
    DECISION_RANK[primary.evaluation.decision] >= DECISION_RANK[poster.evaluation.decision];
  const decision = primaryWonDecision ? primary.evaluation.decision : poster.evaluation.decision;
  const priority =
    PRIORITY_RANK[primary.evaluation.priority] >= PRIORITY_RANK[poster.evaluation.priority]
      ? primary.evaluation.priority
      : poster.evaluation.priority;
  const csamDetected = primary.csamDetected || poster.csamDetected;

  const winningEval =
    poster.csamDetected && !primary.csamDetected
      ? poster.evaluation
      : primaryWonDecision
        ? primary.evaluation
        : poster.evaluation;

  return {
    sha256Hex: primary.sha256Hex,
    perceptualHash: primary.perceptualHash ?? poster.perceptualHash,
    signals: mergedSignals,
    evaluation: {
      ...winningEval,
      decision,
      priority: csamDetected ? 'critical' : priority,
      csamDetected,
      autoRestricted: primary.evaluation.autoRestricted || poster.evaluation.autoRestricted,
    },
    csamDetected,
    detectorProvider:
      poster.detectorProvider && poster.detectorProvider !== primary.detectorProvider
        ? `${primary.detectorProvider}+poster:${poster.detectorProvider}`
        : primary.detectorProvider,
    detectorReferenceId: primary.detectorReferenceId || poster.detectorReferenceId,
    degradedReason: primary.degradedReason || poster.degradedReason,
  };
}

export async function POST(request: NextRequest) {
  const serviceClient = await createServiceSupabaseClient();
  if (!serviceClient) {
    return NextResponse.json({ status: 'rejected', error: 'Database service unavailable.' }, { status: 503 });
  }

  // 1. Authenticate caller via Authorization: Bearer <token> OR cookie session
  let userId: string | null = null;
  let bearerToken: string | undefined;

  const authHeader = request.headers.get('authorization') || request.headers.get('Authorization');
  const bearerMatch = authHeader?.match(/^Bearer\s+(.+)$/i);

  if (bearerMatch) {
    bearerToken = bearerMatch[1].trim();
    if (!bearerToken) {
      return NextResponse.json({ status: 'rejected', error: 'Unauthorized' }, { status: 401 });
    }
    const { data: tokenData, error: tokenErr } = await serviceClient.auth.getUser(bearerToken);
    if (tokenErr || !tokenData?.user?.id) {
      return NextResponse.json({ status: 'rejected', error: 'Unauthorized' }, { status: 401 });
    }
    userId = tokenData.user.id;
  } else {
    const sessionUser = await getCurrentUser();
    if (!sessionUser?.id) {
      return NextResponse.json({ status: 'rejected', error: 'Unauthorized' }, { status: 401 });
    }
    userId = sessionUser.id;
  }

  // 2. Reject suspended / deactivated accounts before scanning or promoting
  try {
    const { data: account } = await serviceClient
      .from('accounts')
      .select('status')
      .or(`profile_id.eq.${userId},id.eq.${userId}`)
      .maybeSingle();

    if (account && account.status && account.status !== 'active') {
      return NextResponse.json(
        { status: 'rejected', error: 'Account is suspended and cannot upload media.' },
        { status: 403 }
      );
    }
  } catch {
    // Continue if account lookup is unavailable
  }

  // 3. Rate limit check per authenticated user
  const rl = await checkRateLimit(`media-scan:${userId}`, 'api');
  if (!rl.success) {
    return NextResponse.json(
      { status: 'rejected', error: 'Too many media scan requests. Please wait a moment.' },
      { status: 429, headers: getRateLimitHeaders(rl) }
    );
  }

  // 4. Parse and validate JSON payload
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ status: 'rejected', error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = ScanRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { status: 'rejected', error: 'Invalid media scan payload.', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const {
    quarantinePath,
    targetBucket,
    surface: rawSurface,
    mediaKind,
    mimeType,
    originalFileName,
    posterQuarantinePath,
    posterMimeType,
  } = parsed.data;

  // 5. Cross-tenant & path-traversal guard (403)
  if (!isValidUserQuarantinePath(quarantinePath, userId)) {
    log.warn('Blocked cross-tenant or traversal quarantinePath', { userId, quarantinePath });
    return NextResponse.json(
      { status: 'rejected', error: 'Forbidden: invalid quarantine object path.' },
      { status: 403 }
    );
  }

  if (posterQuarantinePath && !isValidUserQuarantinePath(posterQuarantinePath, userId)) {
    log.warn('Blocked cross-tenant or traversal posterQuarantinePath', { userId, posterQuarantinePath });
    return NextResponse.json(
      { status: 'rejected', error: 'Forbidden: invalid poster quarantine path.' },
      { status: 403 }
    );
  }

  // 6. Validate target bucket & surface allowlists (400)
  if (!ALLOWED_TARGET_BUCKETS.has(targetBucket)) {
    return NextResponse.json({ status: 'rejected', error: 'Invalid target storage bucket.' }, { status: 400 });
  }

  const normalizedSurface = SURFACE_ALIASES[rawSurface.toLowerCase()] || rawSurface.toLowerCase();
  if (!ALLOWED_SURFACES.has(normalizedSurface)) {
    return NextResponse.json({ status: 'rejected', error: 'Invalid upload surface.' }, { status: 400 });
  }

  const normalizedMime = mimeType.toLowerCase().split(';')[0].trim();
  const normalizedPosterMime = (posterMimeType || 'image/jpeg').toLowerCase().split(';')[0].trim();
  const resolvedFileName =
    originalFileName?.trim() || quarantinePath.split('/').pop() || `upload_${Date.now()}`;

  // 7. Prevent re-promoting already quarantined or locked objects
  const { data: existingAsset } = await serviceClient
    .from('media_assets')
    .select('id, stage, promoted_storage_path, public_url, legal_hold_until')
    .eq('owner_id', userId)
    .eq('storage_path', quarantinePath)
    .maybeSingle();

  if (existingAsset?.stage === 'quarantined') {
    return NextResponse.json(
      {
        status: 'rejected',
        assetId: existingAsset.id,
        error: 'Upload violates Tukubi Safety Policies.',
      },
      { status: 422 }
    );
  }

  // 8. Download binary from private 'media-quarantine' bucket
  const quarantineBucket = serviceClient.storage.from('media-quarantine');
  const { data: downloadedData, error: downloadError } = await quarantineBucket.download(quarantinePath);

  if (downloadError || !downloadedData) {
    return NextResponse.json(
      { status: 'rejected', error: 'Quarantined media object could not be found.' },
      { status: 404 }
    );
  }

  const bytes = await toUint8Array(downloadedData);
  if (bytes.byteLength === 0) {
    return NextResponse.json(
      { status: 'rejected', error: 'Uploaded media file is empty.' },
      { status: 400 }
    );
  }

  let posterBytes: Uint8Array | undefined;
  if (posterQuarantinePath) {
    const { data: posterData, error: posterError } = await quarantineBucket.download(posterQuarantinePath);
    if (posterError || !posterData) {
      return NextResponse.json(
        { status: 'rejected', error: 'Quarantined poster thumbnail could not be found.' },
        { status: 404 }
      );
    }
    posterBytes = await toUint8Array(posterData);
    if (posterBytes.byteLength === 0) {
      return NextResponse.json(
        { status: 'rejected', error: 'Uploaded poster thumbnail is empty.' },
        { status: 400 }
      );
    }
  }

  // 9. Create short-lived 60s signed URL for Hive visual moderation if configured
  let signedUrl: string | undefined;
  if (
    process.env.HIVE_API_KEY &&
    (mediaKind === 'image' || mediaKind === 'video') &&
    typeof quarantineBucket.createSignedUrl === 'function'
  ) {
    const { data: signedData } = await quarantineBucket.createSignedUrl(quarantinePath, 60);
    if (signedData?.signedUrl) {
      signedUrl = signedData.signedUrl;
    }
  }

  // 10. Wire local hash blocklist lookup (SHA-256 exact + perceptual dHash Hamming <= 4)
  const hashBlocklistLookup: HashBlocklistLookup = async ({ sha256Hex, perceptualHash }) => {
    const { data: exactShaRow } = await serviceClient
      .from('blocked_media_hashes')
      .select('id, category, source')
      .eq('sha256_hex', sha256Hex)
      .maybeSingle();

    if (exactShaRow) {
      return {
        matched: true,
        category: exactShaRow.category,
        source: exactShaRow.source,
        referenceId: exactShaRow.id,
      };
    }

    if (perceptualHash) {
      const { data: exactPerceptualRow, error: exactPhashErr } = await serviceClient
        .from('blocked_media_hashes')
        .select('id, category, source')
        .eq('perceptual_hash', perceptualHash)
        .limit(1)
        .maybeSingle();

      if (exactPhashErr) {
        log.error('Error querying exact perceptual hash blocklist', exactPhashErr);
      }

      if (exactPerceptualRow) {
        return {
          matched: true,
          category: exactPerceptualRow.category,
          source: exactPerceptualRow.source,
          referenceId: exactPerceptualRow.id,
        };
      }

      const PAGE_SIZE = 500;
      const MAX_PAGES = 20;
      for (let page = 0; page < MAX_PAGES; page++) {
        const from = page * PAGE_SIZE;
        const to = from + PAGE_SIZE - 1;
        const { data: perceptualRows, error: phashPageErr } = await serviceClient
          .from('blocked_media_hashes')
          .select('id, category, source, perceptual_hash')
          .not('perceptual_hash', 'is', null)
          .order('id', { ascending: true })
          .range(from, to);

        if (phashPageErr) {
          log.error('Error querying fuzzy perceptual hash blocklist page', phashPageErr, { page });
          break;
        }

        if (!Array.isArray(perceptualRows) || perceptualRows.length === 0) {
          break;
        }

        for (const row of perceptualRows) {
          if (
            typeof row.perceptual_hash === 'string' &&
            hammingDistanceHex(perceptualHash, row.perceptual_hash) <= 4
          ) {
            return {
              matched: true,
              category: row.category,
              source: row.source,
              referenceId: row.id,
            };
          }
        }

        if (perceptualRows.length < PAGE_SIZE) {
          break;
        }
      }
    }

    return { matched: false };
  };

  // 11. Run SafetyPipelineOrchestrator on primary asset and optional video poster
  const orchestrator = new SafetyPipelineOrchestrator({ hashBlocklistLookup });
  const primaryOutcome = await orchestrator.scanMedia({
    bytes,
    mimeType: normalizedMime,
    mediaKind,
    signedUrl,
    posterBytes,
  });

  const posterOutcome = posterBytes
    ? await orchestrator.scanMedia({
        bytes: posterBytes,
        mimeType: normalizedPosterMime,
        mediaKind: 'image',
      })
    : null;

  const outcome = combineOutcomes(primaryOutcome, posterOutcome);
  const nowIso = new Date().toISOString();

  const baseAssetMetadata = {
    detector_provider: outcome.detectorProvider,
    detector_reference_id: outcome.detectorReferenceId ?? null,
    degraded_reason: outcome.degradedReason ?? null,
    decision: outcome.evaluation.decision,
    priority: outcome.evaluation.priority,
    max_dimension: outcome.evaluation.maxDimension,
    max_score: outcome.evaluation.maxScore,
    poster_quarantine_path: posterQuarantinePath ?? null,
  };

  async function saveMediaAsset(fields: Record<string, unknown>): Promise<string> {
    if (existingAsset?.id) {
      const { data: updated, error: updErr } = await serviceClient!
        .from('media_assets')
        .update({
          ...fields,
          updated_at: nowIso,
        })
        .eq('id', existingAsset.id)
        .select('id')
        .single();

      if (updErr || !updated?.id) {
        throw new Error(updErr?.message || 'Failed to update media_assets record');
      }
      return updated.id;
    }

    const { data: inserted, error: insErr } = await serviceClient!
      .from('media_assets')
      .insert({
        owner_id: userId,
        surface: normalizedSurface,
        media_kind: mediaKind,
        original_file_name: resolvedFileName,
        mime_type: normalizedMime,
        size_bytes: bytes.byteLength,
        storage_path: quarantinePath,
        target_bucket: targetBucket,
        provider: 'supabase_storage',
        ...fields,
      })
      .select('id')
      .single();

    if (insErr || !inserted?.id) {
      throw new Error(insErr?.message || 'Failed to insert media_assets record');
    }
    return inserted.id;
  }

  // 12. Execute outcome branch: ALLOW -> promote; REVIEW -> hold + case; RESTRICT -> lock (+ CSAM dossier)
  try {
    if (outcome.evaluation.decision === 'allow') {
      const targetStorage = serviceClient.storage.from(targetBucket);
      const { error: uploadErr } = await targetStorage.upload(quarantinePath, bytes, {
        contentType: normalizedMime,
        cacheControl: '31536000, immutable',
        upsert: false,
      });

      if (uploadErr) {
        log.error('Failed to promote clean media to public bucket', uploadErr, {
          userId,
          targetBucket,
          quarantinePath,
        });
        return NextResponse.json(
          { status: 'rejected', error: 'Failed to promote scanned media asset.' },
          { status: 500 }
        );
      }

      let posterUrl: string | undefined;
      if (posterBytes && posterQuarantinePath) {
        const { error: posterUploadErr } = await targetStorage.upload(posterQuarantinePath, posterBytes, {
          contentType: normalizedPosterMime,
          cacheControl: '31536000, immutable',
          upsert: false,
        });

        if (posterUploadErr) {
          await targetStorage.remove([quarantinePath]).catch(() => {});
          log.error('Failed to promote clean video poster to public bucket', posterUploadErr, {
            userId,
            targetBucket,
            posterQuarantinePath,
          });
          return NextResponse.json(
            { status: 'rejected', error: 'Failed to promote scanned poster thumbnail.' },
            { status: 500 }
          );
        }

        const { data: posterPubData } = targetStorage.getPublicUrl(posterQuarantinePath);
        posterUrl = posterPubData?.publicUrl;
      }

      const { data: pubData } = targetStorage.getPublicUrl(quarantinePath);
      const publicUrl = pubData?.publicUrl || '';

      let assetId: string;
      try {
        assetId = await saveMediaAsset({
          stage: 'ready',
          promoted_storage_path: quarantinePath,
          public_url: publicUrl,
          sha256_hex: outcome.sha256Hex,
          perceptual_hash: outcome.perceptualHash,
          safety_signals: outcome.signals,
          scanned_at: nowIso,
          legal_hold_until: null,
          quarantine_reason: null,
          metadata: {
            ...baseAssetMetadata,
            poster_public_url: posterUrl ?? null,
          },
        });
      } catch (dbErr) {
        const promotedToCleanup = posterQuarantinePath
          ? [quarantinePath, posterQuarantinePath]
          : [quarantinePath];
        await targetStorage.remove(promotedToCleanup).catch(() => {});
        throw dbErr;
      }

      const quarantineToRemove = posterQuarantinePath
        ? [quarantinePath, posterQuarantinePath]
        : [quarantinePath];
      await quarantineBucket.remove(quarantineToRemove).catch(() => {});

      log.info('Media scan allowed and promoted', {
        userId,
        assetId,
        targetBucket,
        surface: normalizedSurface,
        degradedReason: outcome.degradedReason,
      });

      return NextResponse.json(
        {
          status: 'ready',
          assetId,
          url: publicUrl,
          path: quarantinePath,
          ...(posterUrl ? { posterUrl } : {}),
        },
        { status: 200 }
      );
    }

    if (outcome.evaluation.decision === 'review') {
      const assetId = await saveMediaAsset({
        stage: 'quarantined',
        quarantine_reason:
          outcome.degradedReason || `automated_review:${outcome.evaluation.maxDimension || 'safety'}`,
        promoted_storage_path: null,
        public_url: null,
        sha256_hex: outcome.sha256Hex,
        perceptual_hash: outcome.perceptualHash,
        safety_signals: outcome.signals,
        scanned_at: nowIso,
        legal_hold_until: null,
        metadata: baseAssetMetadata,
      });

      const { error: reviewCaseErr } = await serviceClient.from('moderation_cases').insert({
        target_type: 'media_asset',
        target_id: assetId,
        signals: outcome.signals,
        ai_recommendation: 'escalate',
        priority: outcome.evaluation.priority,
        status: 'queued',
        source: 'automated_scan',
        is_csam_redacted: false,
      });

      if (reviewCaseErr) {
        log.error('Failed to insert moderation_cases record for review hold', reviewCaseErr, {
          userId,
          assetId,
        });
        console.error('[api/v1/media/scan] review moderation_cases insert error:', reviewCaseErr);
        return NextResponse.json(
          {
            status: 'rejected',
            assetId,
            error: 'Failed to queue media for safety review.',
          },
          { status: 500 }
        );
      }

      const { error: reviewAuditErr } = await serviceClient.from('audit_logs').insert({
        actor_id: userId,
        action: 'media.quarantined_review',
        entity_type: 'media_asset',
        entity_id: assetId,
        metadata: {
          quarantine_path: quarantinePath,
          target_bucket: targetBucket,
          surface: normalizedSurface,
          sha256_hex: outcome.sha256Hex,
          detector_provider: outcome.detectorProvider,
          degraded_reason: outcome.degradedReason ?? null,
        },
      });

      if (reviewAuditErr) {
        log.error('Failed to insert audit_logs record for review hold', reviewAuditErr, {
          userId,
          assetId,
        });
        console.error('[api/v1/media/scan] review audit_logs insert error:', reviewAuditErr);
      }

      log.warn('Media held in quarantine for moderator review', {
        userId,
        assetId,
        surface: normalizedSurface,
        priority: outcome.evaluation.priority,
      });

      return NextResponse.json(
        {
          status: 'quarantined_review',
          assetId,
          message: 'Your upload has been held for safety review before it can be published.',
        },
        { status: 202 }
      );
    }

    // RESTRICT branch (standard severe rejection OR statutory CSAM lockdown)
    const csamDetected = Boolean(outcome.csamDetected);
    const legalHoldUntil = csamDetected
      ? new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString()
      : null;

    const assetId = await saveMediaAsset({
      stage: 'quarantined',
      quarantine_reason: csamDetected
        ? 'csam_statutory_hold'
        : `automated_restrict:${outcome.detectorProvider.slice(0, 40)}`,
      promoted_storage_path: null,
      public_url: null,
      sha256_hex: outcome.sha256Hex,
      perceptual_hash: outcome.perceptualHash,
      safety_signals: outcome.signals,
      scanned_at: nowIso,
      legal_hold_until: legalHoldUntil,
      metadata: baseAssetMetadata,
    });

    const { data: caseRow, error: restrictCaseErr } = await serviceClient
      .from('moderation_cases')
      .insert({
        target_type: 'media_asset',
        target_id: assetId,
        signals: outcome.signals,
        ai_recommendation: 'remove',
        priority: outcome.evaluation.priority,
        status: 'queued',
        source: 'automated_scan',
        is_csam_redacted: csamDetected,
      })
      .select('id')
      .single();

    if (restrictCaseErr) {
      log.error('Failed to insert moderation_cases record for restricted media', restrictCaseErr, {
        userId,
        assetId,
      });
      console.error('[api/v1/media/scan] restrict moderation_cases insert error:', restrictCaseErr);
    }

    const moderationCaseId = caseRow?.id ?? null;

    if (csamDetected) {
      const csamArtifacts =
        posterOutcome?.csamDetected && posterQuarantinePath
          ? [
              {
                sha256Hex: posterOutcome.sha256Hex,
                perceptualHash: posterOutcome.perceptualHash,
                path: posterQuarantinePath,
                mime: normalizedPosterMime,
                size: posterBytes?.byteLength ?? 0,
                outcome: posterOutcome,
              },
              ...(primaryOutcome.csamDetected
                ? [
                    {
                      sha256Hex: primaryOutcome.sha256Hex,
                      perceptualHash: primaryOutcome.perceptualHash,
                      path: quarantinePath,
                      mime: normalizedMime,
                      size: bytes.byteLength,
                      outcome: primaryOutcome,
                    },
                  ]
                : []),
            ]
          : [
              {
                sha256Hex: primaryOutcome.sha256Hex,
                perceptualHash: primaryOutcome.perceptualHash,
                path: quarantinePath,
                mime: normalizedMime,
                size: bytes.byteLength,
                outcome: primaryOutcome,
              },
            ];

      const primaryCsam = csamArtifacts[0];
      const normalizedSource = primaryCsam.outcome.detectorProvider.startsWith('hash_blocklist:')
        ? primaryCsam.outcome.detectorProvider.replace('hash_blocklist:', '')
        : primaryCsam.outcome.detectorProvider || 'automated_scan';

      for (const artifact of csamArtifacts) {
        const { error: hashUpsertErr } = await serviceClient.from('blocked_media_hashes').upsert(
          {
            sha256_hex: artifact.sha256Hex,
            perceptual_hash: artifact.perceptualHash,
            category: 'csam',
            source: normalizedSource.slice(0, 60),
            notes: `Automated CSAM detection during upload scan for asset ${assetId}`,
          },
          { onConflict: 'sha256_hex' }
        );
        if (hashUpsertErr) {
          log.error('Failed to upsert blocked_media_hashes record', hashUpsertErr, {
            userId,
            assetId,
            sha256Hex: artifact.sha256Hex,
          });
          console.error('[api/v1/media/scan] blocked_media_hashes upsert error:', hashUpsertErr);
        }
      }

      const forwardedFor = request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || '';
      const clientIp = forwardedFor.split(',')[0]?.trim();
      const ipHash = clientIp ? computeSha256Hex(new TextEncoder().encode(clientIp)) : null;

      const { error: csamReportErr } = await serviceClient.from('csam_incident_reports').insert({
        media_asset_id: assetId,
        moderation_case_id: moderationCaseId,
        subject_profile_id: userId,
        quarantine_bucket: 'media-quarantine',
        quarantine_path: primaryCsam.path,
        sha256_hex: primaryCsam.sha256Hex,
        perceptual_hash: primaryCsam.perceptualHash,
        detector_provider: primaryCsam.outcome.detectorProvider.slice(0, 40),
        detector_reference_id: primaryCsam.outcome.detectorReferenceId ?? null,
        confidence_score: Math.min(
          1,
          Math.max(0, Number(primaryCsam.outcome.signals.csam ?? primaryCsam.outcome.evaluation.maxScore ?? 1))
        ),
        incident_metadata: {
          subject_profile_id: userId,
          surface: normalizedSurface,
          target_bucket: targetBucket,
          mime_type: primaryCsam.mime,
          size_bytes: primaryCsam.size,
          original_file_name: resolvedFileName,
          uploaded_at: nowIso,
          ip_hash: ipHash,
          user_agent: request.headers.get('user-agent')?.slice(0, 256) || null,
          poster_quarantine_path: posterQuarantinePath ?? null,
        },
        legal_hold_until: legalHoldUntil,
        ncmec_status: 'pending_submission',
      });

      if (csamReportErr) {
        log.error('Failed to insert csam_incident_reports record', csamReportErr, {
          userId,
          assetId,
        });
        console.error('[api/v1/media/scan] csam_incident_reports insert error:', csamReportErr);
      }

      // Suspend uploader account atomically without race conditions (preserving existing role if row exists)
      const suspensionNotes = `Automatic statutory CSAM suspension on ${nowIso} (asset ${assetId})`;
      const { data: updatedAccounts, error: accountUpdateErr } = await serviceClient
        .from('accounts')
        .update({
          status: 'suspended',
          notes: suspensionNotes,
        })
        .or(`profile_id.eq.${userId},id.eq.${userId}`)
        .select('id');

      if (accountUpdateErr) {
        log.error('Failed to update accounts status to suspended', accountUpdateErr, {
          userId,
          assetId,
        });
        console.error('[api/v1/media/scan] accounts update error:', accountUpdateErr);
      }

      if (accountUpdateErr || !Array.isArray(updatedAccounts) || updatedAccounts.length === 0) {
        const { error: accountUpsertErr } = await serviceClient.from('accounts').upsert(
          {
            profile_id: userId,
            role: 'user',
            status: 'suspended',
            notes: suspensionNotes,
          },
          { onConflict: 'profile_id' }
        );
        if (accountUpsertErr) {
          log.error('Failed to upsert suspended accounts record', accountUpsertErr, {
            userId,
            assetId,
          });
          console.error('[api/v1/media/scan] accounts upsert error:', accountUpsertErr);
        }
      }

      let sessionJwt = bearerToken;
      if (!sessionJwt) {
        try {
          const supabaseServer = await createSupabaseServerClient();
          if (typeof supabaseServer?.auth?.getSession === 'function') {
            const sessionRes = await supabaseServer.auth.getSession();
            sessionJwt = sessionRes?.data?.session?.access_token;
          }
        } catch {
          // Ignore if server session reader is unavailable in non-cookie contexts
        }
      }

      try {
        const adminAuth = serviceClient.auth?.admin;
        if (adminAuth && typeof adminAuth.updateUserById === 'function') {
          await adminAuth.updateUserById(userId, { ban_duration: '876000h' });
        }
        if (adminAuth && typeof adminAuth.signOut === 'function') {
          await adminAuth.signOut(sessionJwt || userId, 'global');
        }
      } catch {
        // Best-effort session revocation; non-fatal in mocked or partial environments
      }
    }

    const { error: restrictAuditErr } = await serviceClient.from('audit_logs').insert({
      actor_id: userId,
      action: csamDetected ? 'media.csam_quarantined' : 'media.safety_rejected',
      entity_type: 'media_asset',
      entity_id: assetId,
      metadata: {
        quarantine_path: quarantinePath,
        target_bucket: targetBucket,
        surface: normalizedSurface,
        sha256_hex: outcome.sha256Hex,
        detector_provider: outcome.detectorProvider,
        csam_detected: csamDetected,
        moderation_case_id: moderationCaseId,
        legal_hold_until: legalHoldUntil,
      },
    });

    if (restrictAuditErr) {
      log.error('Failed to insert audit_logs record for restricted media', restrictAuditErr, {
        userId,
        assetId,
      });
      console.error('[api/v1/media/scan] restrict audit_logs insert error:', restrictAuditErr);
    }

    log.warn('Media upload rejected and locked in quarantine', {
      userId,
      assetId,
      csamDetected,
      detectorProvider: outcome.detectorProvider,
    });

    return NextResponse.json(
      {
        status: 'rejected',
        assetId,
        error: 'Upload violates Tukubi Safety Policies.',
      },
      { status: 422 }
    );
  } catch (err) {
    log.error('Unhandled error during media safety scan persistence', err, {
      userId,
      quarantinePath,
      targetBucket,
    });
    return NextResponse.json(
      { status: 'rejected', error: 'Media verification encountered an internal error.' },
      { status: 500 }
    );
  }
}
