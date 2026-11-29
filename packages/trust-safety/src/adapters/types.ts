import type { ContentSignals, MediaScanRequest, TextScanInput, TextScanResult } from '../types';

export interface VisualAdapterResult {
  signals: ContentSignals;
  csamDetected?: boolean;
  referenceId?: string;
}

export interface VisualSafetyAdapter {
  readonly name: string;
  readonly isConfigured?: boolean;
  scanMedia(req: MediaScanRequest): Promise<VisualAdapterResult | null>;
}

export interface TextSafetyAdapter {
  readonly name: string;
  readonly isConfigured?: boolean;
  scanText(req: TextScanInput): Promise<TextScanResult | null>;
}
