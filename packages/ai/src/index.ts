// CaribAI Multi-Model Provider Abstraction via OpenRouter API

export interface OpenRouterConfig {
  apiKey?: string;
  defaultModel?: string;
}

export class CaribAIEngine {
  private apiKey: string;
  private defaultModel: string;

  constructor(config: OpenRouterConfig = {}) {
    this.apiKey = config.apiKey || process.env.OPENROUTER_API_KEY || '';
    // Default to OpenRouter high-performance free model
    this.defaultModel = config.defaultModel || process.env.OPENROUTER_DEFAULT_MODEL || 'meta-llama/llama-3.3-70b-instruct:free';
  }

  /**
   * Translates content across Caribbean languages & dialects (Patois, Haitian Creole, Papiamento, Spanish, French, English)
   */
  public async translateContent(text: string, targetLanguage: string): Promise<string> {
    const prompt = `You are CaribAI, an expert in Caribbean linguistic nuances and regional cultural dialects. 
Translate the following text into ${targetLanguage}, preserving cultural context, emotional tone, and idiomatic expressions:

Text: "${text}"`;

    return this.callOpenRouter(prompt);
  }

  /**
   * Assesses content for spam, toxicity, and fraud risk score (0.0 to 1.0)
   */
  public async classifyContentRisk(text: string): Promise<{ score: number; flagReason?: string; degraded?: boolean }> {
    const prompt = `Analyze this Caribbean social platform post for toxicity, hate speech, spam, or scam indicators. 
Return JSON in format {"score": number, "flagReason": string} where score is between 0.0 (safe) and 1.0 (extremely harmful).

Text: "${text}"`;

    try {
      const response = await this.callOpenRouter(prompt);
      const cleaned = response
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
      const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : cleaned);
      const score = typeof parsed.score === 'number' ? parsed.score : Number(parsed.score);
      if (!Number.isFinite(score)) {
        return { score: 0, flagReason: 'safety_service_unavailable', degraded: true };
      }
      return { score: Math.min(Math.max(score, 0), 1), flagReason: parsed.flagReason };
    } catch {
      return { score: 0, flagReason: 'safety_service_unavailable', degraded: true };
    }
  }

  public async complete(prompt: string): Promise<string> {
    return this.callOpenRouter(prompt);
  }

  private async callOpenRouter(prompt: string, timeoutMs = 15_000): Promise<string> {
    if (!this.apiKey) {
      throw new Error('CARIBAI_NOT_CONFIGURED');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${this.apiKey}`,
          "HTTP-Referer": "https://tukubi.com",
          "X-Title": "TUKUBI",
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: this.defaultModel,
          messages: [{ role: "user", content: prompt }]
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        throw new Error(`CARIBAI_HTTP_${res.status}`);
      }

      const data = await res.json();
      return data.choices?.[0]?.message?.content || "";
    } finally {
      clearTimeout(timer);
    }
  }
}

// ---------------------------------------------------------------------------
// Ask Caribbean: natural-language query planning over the Caribbean Graph.
// Answers are retrieval-grounded with citations; inference is never presented as fact.

export type AskCaribbeanEntity =
  | 'events' | 'businesses' | 'communities' | 'creators' | 'profiles'
  | 'posts' | 'podcasts' | 'videos' | 'products' | 'locations';

export type CaribAILocale = 'en' | 'es' | 'fr' | 'ht' | 'nl' | 'pap';

export interface AskQueryPlan {
  term: string;
  entities: AskCaribbeanEntity[];
  locationHints: string[];
  locale: CaribAILocale;
  timeWindowDays: number | null;
}

const LOCATION_HINTS = [
  'miami', 'new york', 'toronto', 'montreal', 'london', 'amsterdam',
  'kingston', 'santo domingo', 'port of spain', 'bridgetown', 'nassau', 'port-au-prince',
  'montego bay', 'brooklyn', 'caribbean',
];

const LOCALE_MARKERS: Record<CaribAILocale, RegExp> = {
  en: /\b(in english)\b/i,
  es: /\b(en español)\b/i,
  fr: /\b(en français)\b/i,
  ht: /\b(an kreyòl)\b/i,
  nl: /\b(in het nederlands)\b/i,
  pap: /\b(na papiamento)\b/i,
};

export class AskCaribbeanPlanner {
  public plan(term: string, defaultLocale: CaribAILocale = 'en'): AskQueryPlan {
    const normalized = term.trim();
    const entities = new Set<AskCaribbeanEntity>(['profiles', 'posts']);
    const locationHints: string[] = [];

    for (const hint of LOCATION_HINTS) {
      if (normalized.toLowerCase().includes(hint)) locationHints.push(hint);
    }
    if (/\b(restaurants?|food|eat|eating|menu|kitchen|café|cafe)\b/i.test(normalized)) {
      entities.add('businesses');
      entities.add('products');
    }
    if (/\b(events?|parties|party|festivals?|carnival|concerts?|fete|weekend|tonight)\b/i.test(normalized)) entities.add('events');
    if (/\b(creators?|artists?|musicians?|djs?|influencers?)\b/i.test(normalized)) entities.add('creators');
    if (/\b(podcasts?|episodes?|listen|shows?)\b/i.test(normalized)) entities.add('podcasts');
    if (/\b(videos?|watch|reels?|streams?)\b/i.test(normalized)) entities.add('videos');
    if (/\b(communities?|groups?|join|members?)\b/i.test(normalized)) entities.add('communities');
    if (/\b(buy|shop|price|prices|order|products?)\b/i.test(normalized)) entities.add('products');

    let locale = defaultLocale;
    for (const [candidate, marker] of Object.entries(LOCALE_MARKERS) as Array<[CaribAILocale, RegExp]>) {
      if (marker.test(normalized)) locale = candidate;
    }

    const weekendMatch = /\b(this|next)?\s*(weekend|week)\b/i.test(normalized);
    const todayMatch = /\b(today|tonight)\b/i.test(normalized);
    const timeWindowDays = todayMatch ? 1 : weekendMatch ? 7 : null;

    return {
      term: normalized,
      entities: [...entities],
      locationHints,
      locale,
      timeWindowDays,
    };
  }
}

export interface GroundedAnswer {
  answer: string;
  citations: Array<{ entityType: AskCaribbeanEntity; entityId: string; title: string }>;
}

export function isGrounded(answer: GroundedAnswer): boolean {
  return answer.citations.length > 0;
}

// ---------------------------------------------------------------------------
// "Ask This Business" AI Assistant: Grounded strictly on verified business facts.
// Operates on business data (hours, menu, pricing, inventory, policies) with zero hallucination.
// ---------------------------------------------------------------------------

export interface BusinessGroundingContext {
  businessName: string;
  category: string;
  location: string;
  hours?: string;
  website?: string;
  deliveryPolicies?: string;
  returnPolicies?: string;
  products?: Array<{
    title: string;
    priceFormatted: string;
    kind: string;
    inStock: boolean;
  }>;
  faqs?: Array<{ question: string; answer: string }>;
}

export interface BusinessAIResponse {
  answer: string;
  confidence: 'high' | 'medium' | 'fallback';
  groundedFacts: string[];
}

export class BusinessAIAssistant {
  /**
   * Generates a grounded response for customer queries to a business storefront.
   * If facts are absent in the context, it gracefully clarifies rather than inventing data.
   */
  public answerCustomerQuery(query: string, context: BusinessGroundingContext): BusinessAIResponse {
    const normalized = query.toLowerCase().trim();
    const groundedFacts: string[] = [];

    // 1. Inquiries about Opening Hours / Location
    if (/\b(hours|open|closed|when|timing|schedule)\b/i.test(normalized)) {
      groundedFacts.push(`Operating location: ${context.location}`);
      if (context.hours) {
        return {
          answer: `${context.businessName} is located in ${context.location}. Operating hours: ${context.hours}.`,
          confidence: 'high',
          groundedFacts,
        };
      }
      return {
        answer: `${context.businessName} is located in ${context.location}. Opening hours have not been published yet — please contact the business directly for their schedule.`,
        confidence: 'fallback',
        groundedFacts,
      };
    }

    // 2. Inquiries about Delivery / Shipping
    if (/\b(deliver|delivery|ship|shipping|dispatch|international)\b/i.test(normalized)) {
      if (context.deliveryPolicies) {
        groundedFacts.push('Delivery policy verified');
        return {
          answer: `Delivery information for ${context.businessName}: ${context.deliveryPolicies}`,
          confidence: 'high',
          groundedFacts,
        };
      }
      return {
        answer: `${context.businessName} has not published a delivery policy yet. Please ask the business directly about shipping options.`,
        confidence: 'fallback',
        groundedFacts,
      };
    }

    // 3. Inquiries about Products / Menu / Pricing
    if (/\b(sell|price|cost|how much|buy|menu|products|catalog|items|stock)\b/i.test(normalized)) {
      if (context.products && context.products.length > 0) {
        const matching = context.products.filter((p) =>
          normalized.includes(p.title.toLowerCase()) || normalized.includes(p.kind)
        );
        const list = matching.length > 0 ? matching : context.products.slice(0, 4);
        const formattedList = list
          .map((p) => `• ${p.title} (${p.priceFormatted}) — ${p.inStock ? 'In Stock' : 'Out of stock'}`)
          .join('\n');

        groundedFacts.push(`${list.length} products verified from store catalog`);
        return {
          answer: `Here are available items from ${context.businessName}:\n\n${formattedList}\n\nYou can order instantly with Tukubi buyer protection!`,
          confidence: 'high',
          groundedFacts,
        };
      }
    }

    // 4. Inquiries matching custom FAQs
    if (context.faqs && context.faqs.length > 0) {
      for (const faq of context.faqs) {
        if (normalized.includes(faq.question.toLowerCase()) || faq.question.toLowerCase().includes(normalized)) {
          groundedFacts.push(`FAQ Match: ${faq.question}`);
          return {
            answer: faq.answer,
            confidence: 'high',
            groundedFacts,
          };
        }
      }
    }

    // 5. Default Grounded Summary
    groundedFacts.push('General business overview');
    return {
      answer: `Welcome to ${context.businessName} (${context.category}) in ${context.location}. Feel free to ask about our verified products, opening hours, delivery, or place an order via Tukubi Checkout!`,
      confidence: 'medium',
      groundedFacts,
    };
  }
}

// ---------------------------------------------------------------------------
// AI Creator Assistant: Captions, Hashtags, Script Ideas & Caribbean Dialects
// ---------------------------------------------------------------------------

export interface CreatorAssistInput {
  topic: string;
  category: 'social' | 'carnival' | 'music' | 'food' | 'business' | 'tech';
  dialect?: 'standard_english' | 'jamaican_patois' | 'trini_creole' | 'dominican_spanish' | 'haitian_kreyol';
}

export interface CreatorAssistResult {
  captions: string[];
  hashtags: string[];
  hookIdea: string;
}

export function generateCreatorContentPlan(input: CreatorAssistInput): CreatorAssistResult {
  const hashtags = ['#Tukubi', '#CaribbeanCreators', '#CaribbeanEcosystem'];
  if (input.category === 'carnival') hashtags.push('#CarnivalVibes', '#SocaMusic', '#MasLife');
  if (input.category === 'food') hashtags.push('#CaribbeanFood', '#IslandFlavors', '#IslandEats');
  if (input.category === 'music') hashtags.push('#SoundSystemCulture', '#Dubplate', '#ReggaeVibes');
  if (input.category === 'tech') hashtags.push('#CaribTech', '#Founders', '#DiasporaTech');

  const topicCapitalized = input.topic.trim();

  let captions: string[] = [];
  let hookIdea = '';

  switch (input.dialect) {
    case 'jamaican_patois':
      captions = [
        `Big vibes pon di network! Check out ${topicCapitalized} right now. Big up di whole diaspora! 🇯🇲🔊`,
        `Wah gwaan! Fresh updates pon ${topicCapitalized}. Drop a comment and let wi know! ✨`,
      ];
      hookIdea = `Wait till yuh see how wi do ${topicCapitalized} inna Kingston! 🇯🇲`;
      break;
    case 'trini_creole':
      captions = [
        `Lime start already! Check out ${topicCapitalized} and let's go on di road! 🇹🇹✨`,
        `Pure energy and vibes for ${topicCapitalized}. Who ready for Carnival? 🎭`,
      ];
      hookIdea = `Yuh thought yuh knew ${topicCapitalized}? Watch this! 🇹🇹`;
      break;
    case 'dominican_spanish':
      captions = [
        `¡De lo mío! Descubre ${topicCapitalized} con sabor auténtico del Caribe. 🇩🇴✨`,
        `Orgullo caribeño siempre en alto con ${topicCapitalized}. ¡Actívate en Tukubi! 🌴🚀`,
      ];
      hookIdea = `¡No te pierdas lo que trajimos con ${topicCapitalized}! 🇩🇴`;
      break;
    case 'haitian_kreyol':
      captions = [
        `Bèl vibrasyon pou kominote nou an! Dekouvri ${topicCapitalized} kounye a sou Tukubi. 🇭🇹✨`,
        `Nou fò ansanm! Gade ${topicCapitalized} epi pataje avèk dyaspora a. 🌴`,
      ];
      hookIdea = `Gade kòman nou selebre ${topicCapitalized}! 🇭🇹`;
      break;
    default:
      captions = [
        `Connecting the Caribbean and our global diaspora through ${topicCapitalized}. 🌴✨`,
        `Fresh from the islands: ${topicCapitalized}. Available now with instant buyer protection! 🚀`,
      ];
      hookIdea = `The untold story behind ${topicCapitalized} you need to experience!`;
  }

  return {
    captions,
    hashtags,
    hookIdea,
  };
}

export * from './router';
export * from './repurposing';

