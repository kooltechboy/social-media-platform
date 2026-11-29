import type {
  ContentSignals,
  ModerationPriority,
  ReportReason,
  RiskDimension,
  RiskEngineThresholds,
  RiskEvaluation,
} from './types';

export const DEFAULT_THRESHOLDS: RiskEngineThresholds = {
  reviewThreshold: 0.5,
  restrictThreshold: 0.85,
};

export const AUTO_RESTRICT_DIMENSIONS: RiskDimension[] = ['imageSafety', 'videoSafety', 'csam'];

export const REPORT_REASONS: ReportReason[] = [
  'spam',
  'harassment',
  'hate_speech',
  'scam_fraud',
  'misinformation',
  'impersonation',
  'self_harm',
  'child_safety',
  'copyright',
  'other',
];

export function priorityForReason(reason: ReportReason | string): ModerationPriority {
  switch (reason) {
    case 'child_safety':
    case 'self_harm':
      return 'critical';
    case 'hate_speech':
    case 'harassment':
    case 'scam_fraud':
    case 'impersonation':
      return 'high';
    case 'spam':
    case 'copyright':
    case 'misinformation':
      return 'medium';
    default:
      return 'low';
  }
}

export class ContentRiskEngine {
  private readonly thresholds: RiskEngineThresholds;

  public constructor(thresholds: RiskEngineThresholds = DEFAULT_THRESHOLDS) {
    if (thresholds.reviewThreshold >= thresholds.restrictThreshold) {
      throw new Error('reviewThreshold must be lower than restrictThreshold');
    }
    this.thresholds = thresholds;
  }

  public evaluate(signals: ContentSignals): RiskEvaluation {
    // Zero-tolerance statutory CSAM override
    if (typeof signals.csam === 'number' && signals.csam >= 0.5) {
      return {
        decision: 'restrict',
        priority: 'critical',
        maxDimension: 'csam',
        maxScore: signals.csam,
        autoRestricted: true,
        csamDetected: true,
      };
    }

    let maxDimension: RiskDimension | null = null;
    let maxScore = 0;
    (Object.keys(signals) as Array<keyof ContentSignals>).forEach((key) => {
      const score = signals[key];
      if (typeof score === 'number' && score > maxScore) {
        maxScore = score;
        maxDimension = key as RiskDimension;
      }
    });

    if (
      maxDimension &&
      AUTO_RESTRICT_DIMENSIONS.includes(maxDimension) &&
      maxScore >= this.thresholds.restrictThreshold
    ) {
      return {
        decision: 'restrict',
        priority: 'critical',
        maxDimension,
        maxScore,
        autoRestricted: true,
        csamDetected: false,
      };
    }

    if (maxScore >= this.thresholds.restrictThreshold) {
      return {
        decision: 'review',
        priority: maxScore >= 0.95 ? 'critical' : 'high',
        maxDimension,
        maxScore,
        autoRestricted: false,
        csamDetected: false,
      };
    }

    if (maxScore >= this.thresholds.reviewThreshold) {
      return {
        decision: 'review',
        priority: 'medium',
        maxDimension,
        maxScore,
        autoRestricted: false,
        csamDetected: false,
      };
    }

    return {
      decision: 'allow',
      priority: 'low',
      maxDimension,
      maxScore,
      autoRestricted: false,
      csamDetected: false,
    };
  }
}
