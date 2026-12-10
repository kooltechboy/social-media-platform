import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  FacebookProvider,
  InstagramProvider,
  GenericWebProvider,
  decodeHtmlEntities,
} from '../index';

describe('Content Resolver — HTML Entity Decoding & Facebook/Instagram OG Resolution', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('decodes named, decimal, and hex HTML entities including emoji codepoints', () => {
    const raw =
      'Caribbean Lineage . 28,136 followers &#xb7; 24,857 talking about this. &#x1f334; Connecting Caribbean People to Their History, Heritage &amp; Identity &#x1f4dc; Hidden History | &#x1f30d; Ancestry | &#x1f3dd;&#xfe0f; Culture &#064;caribbean';
    const decoded = decodeHtmlEntities(raw);
    expect(decoded).toContain('·');
    expect(decoded).toContain('🌴');
    expect(decoded).toContain('📜');
    expect(decoded).toContain('🌍');
    expect(decoded).toContain('🏝️');
    expect(decoded).toContain('& Identity');
    expect(decoded).toContain('@caribbean');
    expect(decoded).not.toContain('&#x');
    expect(decoded).not.toContain('&amp;');
  });

  it('decodes &amp; in Facebook og:image signed CDN URLs and avoids treating "share" as authorName', async () => {
    const mockHtml = `<!doctype html><html><head>
      <meta property="og:title" content="Caribbean Lineage" />
      <meta property="og:description" content="Caribbean Lineage . 28,136 followers &#xb7; &#x1f334; Heritage &amp; Identity" />
      <meta property="og:image" content="https://scontent-lga3-2.xx.fbcdn.net/v/t39.30808-1/test.jpg?stp=dst-jpg&amp;oh=00_ABC&amp;oe=6B2066CE" />
    </head><body></body></html>`;

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(mockHtml, {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      })
    );

    const provider = new FacebookProvider();
    const result = await provider.resolve(
      new URL('https://www.facebook.com/share/1AbCdEfGh/'),
      { allowPrivateIps: true }
    );

    expect(result).not.toBeNull();
    expect(result!.thumbnailUrl).toBe(
      'https://scontent-lga3-2.xx.fbcdn.net/v/t39.30808-1/test.jpg?stp=dst-jpg&oh=00_ABC&oe=6B2066CE'
    );
    expect(result!.thumbnailUrl).not.toContain('&amp;');
    expect(result!.description).toContain('·');
    expect(result!.description).toContain('🌴');
    expect(result!.description).not.toContain('&#xb7;');
    expect(result!.authorName).toBeUndefined();
  });

  it('extracts og:image when content attribute precedes property attribute', async () => {
    const mockHtml = `<!doctype html><html><head>
      <meta content="Reversed Attrs Post" property="og:title" />
      <meta content="https://scontent.xx.fbcdn.net/v/photo.jpg?a=1&amp;b=2" property="og:image" />
    </head><body></body></html>`;

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(mockHtml, {
        status: 200,
        headers: { 'content-type': 'text/html' },
      })
    );

    const provider = new FacebookProvider();
    const result = await provider.resolve(
      new URL('https://www.facebook.com/TrinidadCarnival/posts/123456'),
      { allowPrivateIps: true }
    );

    expect(result?.title).toBe('Reversed Attrs Post');
    expect(result?.thumbnailUrl).toBe('https://scontent.xx.fbcdn.net/v/photo.jpg?a=1&b=2');
    expect(result?.authorName).toBe('TrinidadCarnival');
  });

  it('classifies Facebook /share/r/ as reel and /share/v/ as video', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response('<html><head><meta property="og:title" content="Island Reel" /></head></html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      })
    );

    const provider = new FacebookProvider();
    const reel = await provider.resolve(new URL('https://www.facebook.com/share/r/123abc/'), {
      allowPrivateIps: true,
    });
    expect(reel?.contentType).toBe('video');
    expect(reel?.aspectRatio).toBe('9:16');
    expect(reel?.authorName).toBeUndefined();

    const video = await provider.resolve(new URL('https://www.facebook.com/share/v/456def/'), {
      allowPrivateIps: true,
    });
    expect(video?.contentType).toBe('video');
    expect(video?.aspectRatio).toBe('16:9');
    expect(video?.authorName).toBeUndefined();
  });

  it('decodes &amp; in Instagram and GenericWebProvider og:image URLs', async () => {
    const igHtml = `<html><head>
      <meta property="og:title" content="Instagram (&#064;instagram) &#x2022; Photos" />
      <meta property="og:image" content="https://scontent.cdninstagram.com/v/img.jpg?efg=1&amp;oh=abc&amp;oe=def" />
    </head></html>`;

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(igHtml, { status: 200, headers: { 'content-type': 'text/html' } })
    );

    const ig = new InstagramProvider();
    const igRes = await ig.resolve(new URL('https://www.instagram.com/instagram/'), {
      allowPrivateIps: true,
    });
    expect(igRes?.title).toContain('@instagram');
    expect(igRes?.title).toContain('•');
    expect(igRes?.thumbnailUrl).toBe(
      'https://scontent.cdninstagram.com/v/img.jpg?efg=1&oh=abc&oe=def'
    );

    const generic = new GenericWebProvider();
    const genRes = generic.parseHtmlMetadata(
      `<html><head>
        <meta property="og:title" content="News &#x2014; Today" />
        <meta property="og:image" content="https://cdn.example.com/img.jpg?w=1200&amp;q=80" />
      </head></html>`,
      new URL('https://example.com/article')
    );
    expect(genRes.title).toBe('News — Today');
    expect(genRes.thumbnailUrl).toBe('https://cdn.example.com/img.jpg?w=1200&q=80');
  });
});
