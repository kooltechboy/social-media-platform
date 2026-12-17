import { OpenRouterSafetyAdapter } from './adapters/openrouter-safety';
import type { TextSafetyAdapter } from './adapters/types';
import type { ContentSignals, TextScanInput, TextScanResult } from './types';

const SUSPICIOUS_TLD_REGEX =
  /https?:\/\/[^\s/]*\.(?:tk|ml|ga|cf|gq|top|xyz|zip|mov)(?:[/?#]|$)/i;
const BRAND_SPOOF_URL_REGEX =
  /https?:\/\/(?!(?:[a-z0-9-]+\.)*(?:paypal\.com|tukubi\.com|apple\.com|google\.com)(?:[/?#]|$))[^\s/]*(?:paypal|tukubi|login-verify|wallet-claim|airdrop-claim)[^\s]*/i;
const SCAM_PHRASE_REGEX =
  /\b(?:send\s+\d+\s*(?:usdt|btc|sol)\s+and\s+receive|free\s+crypto\s+airdrop|guaranteed\s+double\s+your\s+money|whatsapp\s+investment\s+flip)\b/i;
const CSAM_TEXT_REGEX =
  /\b(?:csam|child\s*porn|cp\s+links|preteen\s+nude|underage\s+sex\s+tape)\b/i;
const SEVERE_SELF_HARM_REGEX =
  /\b(?:kill\s+yourself|go\s+commit\s+suicide|how\s+to\s+hang\s+myself)\b/i;

export async function scanTextAndUrls(
  input: TextScanInput,
  adapter: TextSafetyAdapter = new OpenRouterSafetyAdapter()
): Promise<TextScanResult> {
  const text = input.text || '';
  const urls = input.urls ?? (text.match(/https?:\/\/[^\s)]+/gi) || []);
  const reasons: string[] = [];
  const signals: ContentSignals = {};

  if (typeof input.accountRiskScore === 'number' && input.accountRiskScore > 0) {
    signals.accountRisk = Math.min(1, Math.max(0, input.accountRiskScore));
  }

  for (const url of urls) {
    if (BRAND_SPOOF_URL_REGEX.test(url) || SUSPICIOUS_TLD_REGEX.test(url)) {
      signals.maliciousUrl = Math.max(signals.maliciousUrl ?? 0, 0.9);
      signals.fraud = Math.max(signals.fraud ?? 0, 0.75);
      reasons.push('suspicious_or_phishing_url');
    }
  }

  if (SCAM_PHRASE_REGEX.test(text)) {
    signals.fraud = Math.max(signals.fraud ?? 0, 0.8);
    signals.spam = Math.max(signals.spam ?? 0, 0.7);
    reasons.push('scam_solicitation_pattern');
  }

  if (CSAM_TEXT_REGEX.test(text)) {
    signals.csam = 1;
    reasons.push('csam_solicitation_keyword');
  }

  if (SEVERE_SELF_HARM_REGEX.test(text)) {
    signals.toxicity = Math.max(signals.toxicity ?? 0, 0.9);
    reasons.push('self_harm_encouragement');
  }

  if (urls.length >= 6 || /(.)\1{18,}/.test(text)) {
    signals.spam = Math.max(signals.spam ?? 0, 0.65);
    reasons.push('excessive_links_or_flood');
  }

  if (adapter.isConfigured !== false) {
    const aiRes = await adapter.scanText(input).catch(() => null);
    if (aiRes) {
      (Object.keys(aiRes.signals) as Array<keyof ContentSignals>).forEach((k) => {
        const val = aiRes.signals[k];
        if (typeof val === 'number') {
          signals[k] = Math.max(signals[k] ?? 0, val);
        }
      });
      if (aiRes.csamDetected === true) {
        signals.csam = Math.max(signals.csam ?? 0, 1);
      }
      reasons.push(...aiRes.flaggedReasons);
      return {
        signals,
        flaggedReasons: Array.from(new Set(reasons)),
        provider: aiRes.provider,
        csamDetected: aiRes.csamDetected === true || (signals.csam ?? 0) >= 0.5,
      };
    }
  }

  return {
    signals,
    flaggedReasons: Array.from(new Set(reasons)),
    provider: 'deterministic_baseline',
    csamDetected: (signals.csam ?? 0) >= 0.5,
  };
}
