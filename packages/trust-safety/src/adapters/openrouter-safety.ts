import { readEnv } from '../env';
import type { TextScanInput, TextScanResult } from '../types';
import type { TextSafetyAdapter } from './types';

interface OpenRouterChatResponse {
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
}

interface ParsedSafetyScores {
  toxicity?: unknown;
  spam?: unknown;
  fraud?: unknown;
  csam?: unknown;
  reasons?: unknown;
}

export class OpenRouterSafetyAdapter implements TextSafetyAdapter {
  public readonly name = 'openrouter_safety';
  private readonly apiKey: string;
  private readonly model: string;
  private readonly timeoutMs: number;

  public constructor(config: { apiKey?: string; model?: string; timeoutMs?: number } = {}) {
    this.apiKey = config.apiKey || readEnv('OPENROUTER_API_KEY');
    this.model =
      config.model || readEnv('OPENROUTER_DEFAULT_MODEL') || 'meta-llama/llama-3.3-70b-instruct:free';
    this.timeoutMs = config.timeoutMs ?? 10_000;
  }

  public get isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  public async scanText(req: TextScanInput): Promise<TextScanResult | null> {
    if (!this.isConfigured || !req.text.trim()) return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'HTTP-Referer': 'https://tukubi.com',
          'X-Title': 'TUKUBI Trust & Safety',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: this.model,
          messages: [
            {
              role: 'system',
              content:
                'You are a Caribbean-aware Trust & Safety classifier (EN/ES/FR/HT/NL/PAP). Distinguish benign Caribbean slang/Patois/Creole from real harm. Return ONLY JSON: {"toxicity":0..1,"spam":0..1,"fraud":0..1,"csam":0..1,"reasons":[]}',
            },
            { role: 'user', content: req.text.slice(0, 2000) },
          ],
        }),
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const payload = (await res.json()) as OpenRouterChatResponse;
      const raw = String(payload?.choices?.[0]?.message?.content || '').trim();
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (!jsonMatch) return null;
      const parsed = JSON.parse(jsonMatch[0]) as ParsedSafetyScores;
      const clamp = (v: unknown) => Math.min(1, Math.max(0, Number(v) || 0));
      return {
        signals: {
          toxicity: clamp(parsed.toxicity),
          spam: clamp(parsed.spam),
          fraud: clamp(parsed.fraud),
          csam: clamp(parsed.csam),
        },
        flaggedReasons: Array.isArray(parsed.reasons) ? parsed.reasons.map(String) : [],
        provider: this.name,
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}
