/**
 * TUKUBI Universal Content & Media Architecture
 * Base Content Provider Abstract Definition
 */

import {
  ContentProvider,
  ContentProviderName,
  ContentResolutionOptions,
  ContentResolutionStatus,
  ContentType,
  ResolvedContentMetadata,
} from '../types';
import { extractDomain, normalizeUrl } from '../url-detector';
import { isSafePublicUrl } from '../ssrf-guard';

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  mdash: '—',
  ndash: '–',
  middot: '·',
  bull: '•',
  hellip: '…',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  copy: '©',
  reg: '®',
  trade: '™',
};

/**
 * Decodes named, decimal numeric (&#064;), and hexadecimal numeric (&#x1f334;) HTML entities.
 * Safe for both human-facing metadata text and OpenGraph image/media URLs (e.g. Facebook signed CDN URLs).
 */
export function decodeHtmlEntities(input?: string | null): string {
  if (!input || typeof input !== 'string') return '';

  return input.replace(/&(?:#x([0-9a-fA-F]+)|#(\d+)|([a-zA-Z]+));/g, (match, hex, dec, named) => {
    if (hex) {
      const cp = parseInt(hex, 16);
      if (cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff)) {
        try {
          return String.fromCodePoint(cp);
        } catch {
          return match;
        }
      }
      return match;
    }
    if (dec) {
      const cp = parseInt(dec, 10);
      if (cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff)) {
        try {
          return String.fromCodePoint(cp);
        } catch {
          return match;
        }
      }
      return match;
    }
    if (named) {
      const replacement = NAMED_HTML_ENTITIES[named.toLowerCase()];
      if (replacement !== undefined) return replacement;
    }
    return match;
  });
}

export abstract class BaseContentProvider implements ContentProvider {
  abstract readonly name: ContentProviderName;
  abstract readonly displayName: string;

  abstract canHandle(url: URL | string): boolean;
  abstract resolve(
    url: URL,
    options?: ContentResolutionOptions
  ): Promise<ResolvedContentMetadata | null>;

  /**
   * Helper to parse string or URL into a URL object safely.
   */
  protected toURL(input: URL | string): URL | null {
    if (input instanceof URL) return input;
    if (typeof input !== 'string' || !input.trim()) return null;
    try {
      return new URL(input);
    } catch {
      if (input.startsWith('/')) {
        try {
          return new URL(input, 'https://tukubi.com');
        } catch {
          return null;
        }
      }
      return null;
    }
  }

  /**
   * Extracts a <meta> tag's raw content by property or name regardless of attribute order.
   * Callers should pass text through sanitizeText() and URLs through sanitizeMediaUrl().
   */
  protected extractMetaTag(html: string, nameOrProperty: string): string | undefined {
    const escaped = nameOrProperty.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern1 = new RegExp(
      `<meta\\s+[^>]*(?:property|name)=["']${escaped}["'][^>]*content=["']([^"']*)["']`,
      'i'
    );
    const match1 = html.match(pattern1);
    if (match1 && match1[1]) return match1[1].trim();

    const pattern2 = new RegExp(
      `<meta\\s+[^>]*content=["']([^"']*)["'][^>]*(?:property|name)=["']${escaped}["']`,
      'i'
    );
    const match2 = html.match(pattern2);
    if (match2 && match2[1]) return match2[1].trim();

    return undefined;
  }

  /**
   * Decodes HTML entities in an extracted media/thumbnail URL, resolves relative paths,
   * and verifies it is a safe public http/https destination.
   */
  protected sanitizeMediaUrl(rawUrl?: string | null, baseUrl?: URL): string | undefined {
    if (!rawUrl || typeof rawUrl !== 'string') return undefined;
    const decoded = decodeHtmlEntities(rawUrl).trim();
    if (!decoded) return undefined;

    let resolved = decoded;
    if (!/^https?:\/\//i.test(resolved)) {
      if (!baseUrl) return undefined;
      try {
        resolved = new URL(resolved, baseUrl).toString();
      } catch {
        return undefined;
      }
    }

    return isSafePublicUrl(resolved) ? resolved : undefined;
  }

  /**
   * Sanitizes human-facing strings (removes HTML tags, decodes common/numeric/hex entities, truncates safely).
   */
  protected sanitizeText(input?: string | null, maxLength = 300): string {
    if (!input || typeof input !== 'string') return '';

    // Strip raw HTML tags first
    let clean = input.replace(/<\/?[a-zA-Z][^>]*>/g, '');

    // Decode named, decimal, and hex HTML entities
    clean = decodeHtmlEntities(clean);

    // Collapse multiple whitespace
    clean = clean.replace(/\s+/g, ' ').trim();

    if (clean.length > maxLength) {
      return `${clean.slice(0, maxLength - 1).trim()}…`;
    }

    return clean;
  }

  /**
   * Builds a consistent baseline metadata object.
   */
  protected buildBaseMetadata(params: {
    url: URL;
    contentType: ContentType;
    title: string;
    description?: string;
    thumbnailUrl?: string;
    authorName?: string;
    authorUrl?: string;
    durationSeconds?: number;
    embedUrl?: string;
    embedHtml?: string;
    aspectRatio?: string;
    isPlayable?: boolean;
    canEmbed?: boolean;
    extra?: Record<string, unknown>;
    status?: ContentResolutionStatus;
    siteName?: string;
  }): ResolvedContentMetadata {
    const rawUrlStr = params.url.toString();
    const normalized = normalizeUrl(rawUrlStr);

    return {
      url: rawUrlStr,
      normalizedUrl: normalized,
      canonicalUrl: normalized,
      provider: this.name,
      providerDisplayName: this.displayName,
      providerIcon: this.getProviderIcon(),
      contentType: params.contentType,
      title: this.sanitizeText(params.title, 160) || this.displayName,
      description: this.sanitizeText(params.description, 350) || undefined,
      thumbnailUrl: params.thumbnailUrl ? decodeHtmlEntities(params.thumbnailUrl).trim() : undefined,
      authorName: this.sanitizeText(params.authorName, 80) || undefined,
      authorUrl: params.authorUrl,
      durationSeconds: params.durationSeconds,
      durationFormatted: params.durationSeconds
        ? this.formatDuration(params.durationSeconds)
        : undefined,
      siteName: params.siteName || this.displayName,
      faviconUrl: this.getFaviconUrl(params.url),
      embedUrl: params.embedUrl,
      embedHtml: params.embedHtml,
      aspectRatio: params.aspectRatio,
      isPlayable: params.isPlayable ?? false,
      canEmbed: params.canEmbed ?? (Boolean(params.embedUrl) || Boolean(params.embedHtml)),
      extra: params.extra,
      status: params.status || 'resolved',
      resolvedAt: new Date().toISOString(),
    };
  }

  protected getFaviconUrl(url: URL): string {
    return `https://www.google.com/s2/favicons?domain=${url.hostname}&sz=64`;
  }

  protected getProviderIcon(): string | undefined {
    return undefined;
  }

  protected formatDuration(seconds: number): string {
    if (isNaN(seconds) || seconds <= 0) return '';
    const total = Math.floor(seconds);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h > 0) {
      return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    }
    return `${m}:${s.toString().padStart(2, '0')}`;
  }

  /**
   * Generates a clean fallback card for deleted or unresolvable content on this provider.
   */
  public buildFallback(
    url: URL,
    errorMessage?: string,
    status: ContentResolutionStatus = 'fallback'
  ): ResolvedContentMetadata {
    const domain = extractDomain(url.toString());
    const fallbackTitle = this.name === 'generic' ? domain : `${this.displayName} Link`;
    return {
      url: url.toString(),
      normalizedUrl: normalizeUrl(url.toString()),
      provider: this.name,
      providerDisplayName: this.displayName,
      contentType: 'website',
      title: fallbackTitle,
      description: `View content on ${domain}`,
      siteName: this.displayName,
      faviconUrl: this.getFaviconUrl(url),
      isPlayable: false,
      status,
      errorMessage,
      resolvedAt: new Date().toISOString(),
    };
  }
}
