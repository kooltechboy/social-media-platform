import type { AppealRecord, AppealState } from './types';

function collectPriorModerators(appeal: AppealRecord): Set<string> {
  const moderators = new Set<string>();
  if (appeal.originalModeratorId) {
    moderators.add(appeal.originalModeratorId);
  }
  if (Array.isArray(appeal.priorModeratorIds)) {
    for (const id of appeal.priorModeratorIds) {
      if (id) moderators.add(id);
    }
  }
  return moderators;
}

export class AppealPolicy {
  public canSubmitAppeal(params: {
    appealState: AppealState | string | null;
    isCsamRedacted?: boolean;
  }): boolean {
    if (params.isCsamRedacted) return false;
    return !params.appealState || params.appealState === 'none';
  }

  public canAssignReviewer(appeal: AppealRecord, moderatorId: string): boolean {
    if (appeal.isCsamRedacted) return false;
    if (appeal.state !== 'submitted') return false;
    if (!moderatorId) return false;
    if (appeal.appellantId && moderatorId === appeal.appellantId) return false;
    if (collectPriorModerators(appeal).has(moderatorId)) return false;
    return true;
  }

  public resolve(appeal: AppealRecord, overturn: boolean, reviewerId?: string): AppealRecord {
    if (appeal.isCsamRedacted) {
      throw new Error('CSAM legal-hold cases cannot be overturned via user appeal');
    }
    const effectiveReviewer = reviewerId ?? appeal.reviewModeratorId ?? undefined;
    if (effectiveReviewer && appeal.appellantId && effectiveReviewer === appeal.appellantId) {
      throw new Error('Appellant cannot adjudicate their own appeal');
    }
    if (effectiveReviewer && collectPriorModerators(appeal).has(effectiveReviewer)) {
      throw new Error('Appeal must be adjudicated by an independent moderator');
    }
    if (appeal.state !== 'under_review') {
      throw new Error('Appeal must be under_review to resolve');
    }
    return {
      ...appeal,
      reviewModeratorId: reviewerId ?? appeal.reviewModeratorId,
      state: overturn ? 'overturned' : 'upheld',
    };
  }
}
