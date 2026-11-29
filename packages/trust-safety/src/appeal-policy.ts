import type { AppealRecord, AppealState } from './types';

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
    if (appeal.originalModeratorId && moderatorId === appeal.originalModeratorId) return false;
    return true;
  }

  public resolve(appeal: AppealRecord, overturn: boolean, reviewerId?: string): AppealRecord {
    if (appeal.isCsamRedacted) {
      throw new Error('CSAM legal-hold cases cannot be overturned via user appeal');
    }
    if (reviewerId && appeal.originalModeratorId && reviewerId === appeal.originalModeratorId) {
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
