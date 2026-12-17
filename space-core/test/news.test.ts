import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_NEWS_TTL_MS,
  MAX_FEED_BYTES,
  fetchNewsHeadlines,
  isPublicFeedUrl,
  isSafeHttpUrl,
  parseFeedXml,
  type NewsLink,
} from '@daily-space/core/browser';

describe('isSafeHttpUrl', () => {
  it('allows only http and https URLs', () => {
    expect(isSafeHttpUrl('https://www.bbc.com/news')).toBe(true);
    expect(isSafeHttpUrl('http://example.com/path?a=1')).toBe(true);
    expect(isSafeHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeHttpUrl('file:///C:/Windows/System32')).toBe(false);
    expect(isSafeHttpUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeHttpUrl('/relative/path')).toBe(false);
    expect(isSafeHttpUrl('')).toBe(false);
  });
});

describe('parseFeedXml', () => {
  it('parses RSS 2.0 items, strips CDATA and inline tags, decodes entities, and filters unsafe URLs', () => {
    const rss = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0">
        <channel>
          <item>
            <title><![CDATA[<b>Breaking</b>: Markets &amp; A &lt; B &gt; C]]></title>
            <link>https://example.com/story-1?a=1&amp;b=2</link>
            <pubDate>Thu, 17 Dec 2026 08:00:00 GMT</pubDate>
          </item>
          <item>
            <title>Unsafe JS link</title>
            <link>javascript:alert(1)</link>
          </item>
          <item>
            <title>Unsafe file link</title>
            <link>file:///etc/passwd</link>
          </item>
          <item>
            <title>Numeric &#x27;quotes&#39; &amp;amp; literal</title>
            <link>https://example.com/story-2</link>
          </item>
          <item>
            <title>Duplicate URL</title>
            <link>https://example.com/story-1?a=1&amp;b=2</link>
          </item>
        </channel>
      </rss>`;

    const items = parseFeedXml(rss, { id: 'ex', name: 'Example' });
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      sourceId: 'ex',
      sourceName: 'Example',
      title: 'Breaking: Markets & A < B > C',
      url: 'https://example.com/story-1?a=1&b=2',
      publishedAt: '2026-12-17T08:00:00.000Z',
    });
    expect(items[1]).toMatchObject({
      title: "Numeric 'quotes' &amp; literal",
      url: 'https://example.com/story-2',
      publishedAt: null,
    });
  });

  it('parses Atom entries preferring rel="alternate" links', () => {
    const atom = `<?xml version="1.0" encoding="utf-8"?>
      <feed xmlns="http://www.w3.org/2005/Atom">
        <entry>
          <title>Atom Release</title>
          <link rel="self" href="https://example.com/feed/1" />
          <link rel="alternate" href="https://example.com/posts/1" />
          <updated>2026-12-17T07:30:00Z</updated>
        </entry>
      </feed>`;

    const items = parseFeedXml(atom, { id: 'atom', name: 'Atom Blog' });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      title: 'Atom Release',
      url: 'https://example.com/posts/1',
      publishedAt: '2026-12-17T07:30:00.000Z',
    });
  });

  it('does not crash on malformed or empty XML', () => {
    expect(parseFeedXml('', { id: 'x', name: 'X' })).toEqual([]);
    expect(parseFeedXml('<rss><item><title>Unclosed', { id: 'x', name: 'X' })).toEqual([]);
    expect(parseFeedXml('<<<not xml at all &#999999999;>>>', { id: 'x', name: 'X' })).toEqual([]);
  });

  it('handles 40k unclosed <item> tags in linear time', () => {
    const start = performance.now();
    const result = parseFeedXml('<item>'.repeat(40_000), { id: 't', name: 't' });
    const elapsedMs = performance.now() - start;
    expect(result).toEqual([]);
    expect(elapsedMs).toBeLessThan(100);
  });
});

describe('isPublicFeedUrl', () => {
  it('rejects loopback, private, link-local, metadata, credentials, single-label, and obfuscated URLs', () => {
    const rejected = [
      'http://127.0.0.1/rss',
      'http://localhost:8080/rss',
      'http://169.254.169.254/latest/meta-data',
      'http://10.0.0.1/rss',
      'http://172.16.0.1/rss',
      'http://192.168.1.1/rss',
      'http://100.64.0.1/rss',
      'http://0.0.0.0/rss',
      'http://224.0.0.1/rss',
      'http://[::1]/rss',
      'http://[::]/rss',
      'http://[fc00::1]/rss',
      'http://[fd12::1]/rss',
      'http://[fe80::1]/rss',
      'http://[::ffff:127.0.0.1]/rss',
      'https://user:pass@example.com/rss',
      'http://intranet/rss',
      'http://service.local/rss',
      'http://service.internal/rss',
      'http://2130706433/rss',
      'http://0x7f000001/rss',
      'http://0177.0.0.1/rss',
    ];
    for (const url of rejected) {
      expect(isPublicFeedUrl(url), url).toBe(false);
    }
    expect(isPublicFeedUrl('https://feeds.bbci.co.uk/news/rss.xml')).toBe(true);
  });
});

describe('fetchNewsHeadlines', () => {
  const links: NewsLink[] = [
    {
      id: 'ok-feed',
      name: 'OK Feed',
      url: 'https://ok.example.com',
      rssUrl: 'https://ok.example.com/rss.xml',
      category: 'Tech',
    },
    {
      id: 'bad-feed',
      name: 'Bad Feed',
      url: 'https://bad.example.com',
      rssUrl: 'https://bad.example.com/rss.xml',
      category: 'World',
    },
    {
      id: 'no-rss',
      name: 'No RSS',
      url: 'https://norss.example.com',
      rssUrl: null,
      category: 'World',
    },
  ];

  it('isolates per-feed errors and respects cache TTL', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('ok.example.com')) {
        return new Response(
          '<rss><channel><item><title>Good story</title><link>https://ok.example.com/1</link></item></channel></rss>',
          { status: 200 },
        );
      }
      return new Response('server error', { status: 503 });
    });

    const t0 = new Date('2026-12-17T02:00:00.000Z');
    const first = await fetchNewsHeadlines(links, { fetchImpl, now: t0 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(first.fromCache).toBe(false);
    expect(first.headlines).toHaveLength(1);
    expect(first.headlines[0]?.title).toBe('Good story');
    expect(first.errors).toHaveLength(1);
    expect(first.errors[0]?.sourceId).toBe('bad-feed');

    const cached = await fetchNewsHeadlines(links, {
      fetchImpl,
      now: new Date(t0.getTime() + DEFAULT_NEWS_TTL_MS - 1000),
      cached: first.headlines,
      cachedAt: first.fetchedAt,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(cached.fromCache).toBe(true);
    expect(cached.headlines).toHaveLength(1);
  });

  it('rejects unsafe rssUrl and unsafe redirect hops without fetching loopback', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () => {
      return new Response(null, {
        status: 302,
        headers: { location: 'http://127.0.0.1/secret' },
      });
    });

    const unsafeLinks: NewsLink[] = [
      {
        id: 'local-feed',
        name: 'Local Feed',
        url: 'https://example.com',
        rssUrl: 'http://127.0.0.1/rss.xml',
        category: 'Tech',
      },
      {
        id: 'redirect-feed',
        name: 'Redirect Feed',
        url: 'https://example.com',
        rssUrl: 'https://public.example.com/rss.xml',
        category: 'Tech',
      },
    ];

    const result = await fetchNewsHeadlines(unsafeLinks, { fetchImpl });
    expect(result.headlines).toEqual([]);
    expect(result.errors.map((err) => err.sourceId).sort()).toEqual([
      'local-feed',
      'redirect-feed',
    ]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(String(fetchImpl.mock.calls[0]?.[0])).toBe('https://public.example.com/rss.xml');
  });

  it('rejects a feed response larger than MAX_FEED_BYTES', async () => {
    const oversized = 'a'.repeat(MAX_FEED_BYTES + 1);
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(oversized, { status: 200 }));

    const result = await fetchNewsHeadlines(
      [
        {
          id: 'huge-feed',
          name: 'Huge Feed',
          url: 'https://huge.example.com',
          rssUrl: 'https://huge.example.com/rss.xml',
          category: 'Tech',
        },
      ],
      { fetchImpl },
    );

    expect(result.headlines).toEqual([]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.sourceId).toBe('huge-feed');
  });
});
