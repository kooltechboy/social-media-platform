export type RiskDimension =
  | 'spam'
  | 'bot'
  | 'toxicity'
  | 'fraud'
  | 'maliciousUrl'
  | 'imageSafety'
  | 'videoSafety'
  | 'csam'
  | 'copyright'
  | 'accountRisk';

export interface ContentSignals {
  spam?: number;
  bot?: number;
  toxicity?: number;
  fraud?: number;
  maliciousUrl?: number;
  imageSafety?: number;
  videoSafety?: number;
  csam?: number;
  copyright?: number;
  accountRisk?: number;
}

export type ModerationDecision = 'allow' | 'review' | 'restrict';
export type ModerationPriority = 'critical' | 'high' | 'medium' | 'low';
export type ModeratorAction = 'remove' | 'restrict' | 'allow' | 'escalate';

export interface RiskEngineThresholds {
  reviewThreshold: number;
  restrictThreshold: number;
}

export interface RiskEvaluation {
  decision: ModerationDecision;
  priority: ModerationPriority;
  maxDimension: RiskDimension | null;
  maxScore: number;
  autoRestricted: boolean;
  csamDetected: boolean;
}

export type AppealState = 'none' | 'submitted' | 'under_review' | 'upheld' | 'overturned';

export interface AppealRecord {
  id: string;
  caseId: string;
  appellantId: string;
  originalModeratorId: string | null;
  priorModeratorIds?: string[];
  reviewModeratorId: string | null;
  state: AppealState;
  isCsamRedacted?: boolean;
}

export type ReportReason =
  | 'spam'
  | 'harassment'
  | 'hate_speech'
  | 'scam_fraud'
  | 'misinformation'
  | 'impersonation'
  | 'self_harm'
  | 'child_safety'
  | 'copyright'
  | 'other';

export type ReportTargetType =
  | 'post'
  | 'comment'
  | 'profile'
  | 'message'
  | 'community'
  | 'livestream'
  | 'video'
  | 'story'
  | 'product'
  | 'sound'
  | 'podcast';

export type BlockedHashCategory = 'csam' | 'ncii' | 'terror_extremism' | 'malware';

export interface HashBlocklistMatch {
  matched: boolean;
  category?: BlockedHashCategory;
  source?: string;
  referenceId?: string;
}

export type HashBlocklistLookup = (query: {
  sha256Hex: string;
  perceptualHash?: string | null;
}) => Promise<HashBlocklistMatch>;

export interface MediaScanRequest {
  bytes: Uint8Array;
  mimeType: string;
  mediaKind: 'image' | 'video' | 'audio';
  signedUrl?: string;
  posterBytes?: Uint8Array;
}

export interface MediaScanOutcome {
  sha256Hex: string;
  perceptualHash: string | null;
  signals: ContentSignals;
  evaluation: RiskEvaluation;
  csamDetected: boolean;
  detectorProvider: string;
  detectorReferenceId?: string;
  degradedReason?: string;
}

export interface TextScanInput {
  text: string;
  urls?: string[];
  accountRiskScore?: number;
}

export interface TextScanResult {
  signals: ContentSignals;
  flaggedReasons: string[];
  provider: string;
  csamDetected?: boolean;
}
