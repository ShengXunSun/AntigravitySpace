import {
  isSafeHttpUrl,
  type NewsFeedError,
  type NewsHeadline,
  type NewsLink,
} from './schema.js';

export { isSafeHttpUrl };

export const DEFAULT_NEWS_TTL_MS = 20 * 60 * 1000;
export const MAX_FEED_BYTES = 1_048_576;
export const MAX_FEEDS_PER_FETCH = 25;
export const MAX_FEED_REDIRECTS = 3;
const DEFAULT_TIMEOUT_MS = 8000;
const DEFAULT_MAX_ITEMS_PER_FEED = 10;
const MAX_TITLE_LENGTH = 400;
const FEED_ACCEPT_HEADER =
  'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8';
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const BLOCK_TAGS = new Set(['br', 'p', 'div', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

const ENTITY_PATTERN = /&(?:#x([0-9a-fA-F]+)|#(\d+)|([a-zA-Z]+));/g;
const NUMERIC_LABEL = /^(?:0x[0-9a-f]+|\d+)$/i;

function hasObfuscatedNumericParts(host: string): boolean {
  const parts = host.split('.');
  if (!parts.every((part) => NUMERIC_LABEL.test(part))) {
    return false;
  }
  return parts.length !== 4 || parts.some((part) => /^0x/i.test(part) || /^0\d/.test(part));
}

// DNS rebinding is outside this browser-safe URL check.
export function isPublicFeedUrl(raw: string): boolean {
  if (!isSafeHttpUrl(raw)) {
    return false;
  }
  const trimmed = raw.trim();
  const parsed = new URL(trimmed);
  if (parsed.username.length > 0 || parsed.password.length > 0) {
    return false;
  }

  const rawAuthority = trimmed.replace(/^https?:\/\//i, '').split(/[/?#]/, 1)[0] ?? '';
  if (!rawAuthority.startsWith('[')) {
    const rawHost = rawAuthority.replace(/:\d+$/, '').replace(/\.+$/, '');
    if (rawHost.length > 0 && hasObfuscatedNumericParts(rawHost)) {
      return false;
    }
  }

  let host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  if (host.startsWith('[') && host.endsWith(']')) {
    host = host.slice(1, -1);
  }
  if (host.length === 0) {
    return false;
  }

  if (host.includes(':')) {
    const v6 = host.split('%', 1)[0] ?? '';
    if (
      v6 === '::1' ||
      v6.startsWith('::ffff:') ||
      v6.replaceAll('0', '').replaceAll(':', '').length === 0
    ) {
      return false;
    }
    const firstHex = v6.split(':', 1)[0] ?? '';
    if (firstHex.length > 0) {
      const head = Number.parseInt(firstHex, 16);
      if ((head & 0xfe00) === 0xfc00 || (head & 0xffc0) === 0xfe80) {
        return false;
      }
    }
    return true;
  }

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    !host.includes('.') ||
    hasObfuscatedNumericParts(host)
  ) {
    return false;
  }

  const parts = host.split('.');
  if (parts.length === 4 && parts.every((part) => /^\d+$/.test(part))) {
    const a = Number(parts[0]);
    const b = Number(parts[1]);
    const c = Number(parts[2]);
    const d = Number(parts[3]);
    if (a > 255 || b > 255 || c > 255 || d > 255) {
      return false;
    }
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return false;
    }
  }

  return true;
}

function decodeXmlEntities(input: string): string {
  return input.replace(ENTITY_PATTERN, (match, hex?: string, dec?: string, named?: string) => {
    if (hex !== undefined) {
      const codePoint = Number.parseInt(hex, 16);
      if (Number.isFinite(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff) {
        return String.fromCodePoint(codePoint);
      }
      return match;
    }
    if (dec !== undefined) {
      const codePoint = Number.parseInt(dec, 10);
      if (Number.isFinite(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff) {
        return String.fromCodePoint(codePoint);
      }
      return match;
    }
    if (named !== undefined) {
      return NAMED_ENTITIES[named.toLowerCase()] ?? match;
    }
    return match;
  });
}

function stripCdata(raw: string): string {
  let cursor = 0;
  let out = '';
  while (cursor < raw.length) {
    const start = raw.indexOf('<![CDATA[', cursor);
    if (start === -1) {
      return cursor === 0 ? raw : out + raw.slice(cursor);
    }
    const end = raw.indexOf(']]>', start + 9);
    if (end === -1) {
      return cursor === 0 ? raw : out + raw.slice(cursor);
    }
    out += raw.slice(cursor, start) + raw.slice(start + 9, end);
    cursor = end + 3;
  }
  return out;
}

function stripXmlTags(input: string): string {
  let cursor = 0;
  let out = '';
  while (cursor < input.length) {
    const lt = input.indexOf('<', cursor);
    if (lt === -1) {
      return cursor === 0 ? input : out + input.slice(cursor);
    }
    const gt = input.indexOf('>', lt + 1);
    if (gt === -1) {
      return cursor === 0 ? input : out + input.slice(cursor);
    }
    const first = input[lt + 1];
    const nameStart = first === '/' ? lt + 2 : lt + 1;
    const inner = input.slice(nameStart, gt);
    const nameEnd = inner.search(/[\s/]/);
    const name = (nameEnd === -1 ? inner : inner.slice(0, nameEnd)).toLowerCase();
    const firstChar = name[0];
    if (firstChar === undefined || firstChar < 'a' || firstChar > 'z') {
      out += input.slice(cursor, lt + 1);
      cursor = lt + 1;
      continue;
    }
    out += input.slice(cursor, lt) + (BLOCK_TAGS.has(name) ? ' ' : '');
    cursor = gt + 1;
  }
  return out;
}

function cleanXmlText(raw: string): string {
  const withoutCdata = stripCdata(raw);
  const withoutTags = stripXmlTags(withoutCdata);
  return decodeXmlEntities(withoutTags).replace(/\s+/g, ' ').trim();
}

function cleanXmlUrl(raw: string): string {
  return decodeXmlEntities(stripCdata(raw)).trim();
}

function isTagDelimiter(ch: string | undefined): boolean {
  return ch === undefined || ch === '>' || ch === '/' || ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';
}

function extractTagBlocks(xml: string, tagName: string, maxBlocks: number): string[] {
  const lower = xml.toLowerCase();
  const openPrefix = `<${tagName.toLowerCase()}`;
  const closeTag = `</${tagName.toLowerCase()}>`;
  const blocks: string[] = [];
  let cursor = 0;

  while (cursor < lower.length && blocks.length < maxBlocks) {
    const openIdx = lower.indexOf(openPrefix, cursor);
    if (openIdx === -1) {
      break;
    }
    if (!isTagDelimiter(lower[openIdx + openPrefix.length])) {
      cursor = openIdx + openPrefix.length;
      continue;
    }
    const openEnd = lower.indexOf('>', openIdx + openPrefix.length);
    if (openEnd === -1) {
      break;
    }
    if (lower[openEnd - 1] === '/') {
      cursor = openEnd + 1;
      continue;
    }
    const closeIdx = lower.indexOf(closeTag, openEnd + 1);
    if (closeIdx === -1) {
      break;
    }
    blocks.push(xml.slice(openEnd + 1, closeIdx));
    cursor = closeIdx + closeTag.length;
  }

  return blocks;
}

function extractTagContent(block: string, tagName: string): string | null {
  return extractTagBlocks(block, tagName, 1)[0] ?? null;
}

function readXmlAttribute(tag: string, attributeName: string): string | null {
  const pattern = new RegExp(`\\b${attributeName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const match = pattern.exec(tag);
  return match?.[1] ?? match?.[2] ?? null;
}

function extractAtomLink(entryBlock: string): string | null {
  const lower = entryBlock.toLowerCase();
  let fallbackHref: string | null = null;
  let cursor = 0;

  while (cursor < lower.length) {
    const start = lower.indexOf('<link', cursor);
    if (start === -1) {
      break;
    }
    if (!isTagDelimiter(lower[start + 5])) {
      cursor = start + 5;
      continue;
    }
    const end = lower.indexOf('>', start + 5);
    if (end === -1) {
      break;
    }
    const tag = entryBlock.slice(start, end + 1);
    cursor = end + 1;

    const href = readXmlAttribute(tag, 'href');
    if (!href) {
      continue;
    }
    const rel = readXmlAttribute(tag, 'rel')?.toLowerCase();
    if (!rel || rel === 'alternate') {
      return cleanXmlUrl(href);
    }
    if (fallbackHref === null) {
      fallbackHref = cleanXmlUrl(href);
    }
  }

  const inlineLink = extractTagContent(entryBlock, 'link');
  if (inlineLink !== null) {
    return cleanXmlUrl(inlineLink);
  }
  return fallbackHref;
}

function parsePublishedAt(raw: string | null): string | null {
  if (raw === null) {
    return null;
  }
  const cleaned = cleanXmlText(raw);
  if (cleaned.length === 0) {
    return null;
  }
  const timestamp = Date.parse(cleaned);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

function hashString(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export interface FeedSourceInfo {
  readonly id: string;
  readonly name: string;
}

export function parseFeedXml(
  xml: string,
  source: FeedSourceInfo,
  maxItems: number = DEFAULT_MAX_ITEMS_PER_FEED,
): NewsHeadline[] {
  const bounded = xml.length > MAX_FEED_BYTES ? xml.slice(0, MAX_FEED_BYTES) : xml;
  if (bounded.trim().length === 0 || maxItems <= 0) {
    return [];
  }

  const maxBlocks = Math.max(maxItems * 4, maxItems);
  const rssItems = extractTagBlocks(bounded, 'item', maxBlocks);
  const isAtom = rssItems.length === 0;
  const blocks = isAtom ? extractTagBlocks(bounded, 'entry', maxBlocks) : rssItems;

  const headlines: NewsHeadline[] = [];
  const seenUrls = new Set<string>();

  for (const block of blocks) {
    if (headlines.length >= maxItems) {
      break;
    }

    const rawTitle = extractTagContent(block, 'title');
    if (rawTitle === null) {
      continue;
    }
    const title = cleanXmlText(rawTitle).slice(0, MAX_TITLE_LENGTH).trim();
    if (title.length === 0) {
      continue;
    }

    let url: string | null = null;
    if (isAtom) {
      url = extractAtomLink(block);
    } else {
      const rawLink = extractTagContent(block, 'link');
      const rawGuid = extractTagContent(block, 'guid');
      const candidate = rawLink !== null ? cleanXmlUrl(rawLink) : null;
      url = candidate && isSafeHttpUrl(candidate)
        ? candidate
        : rawGuid !== null
          ? cleanXmlUrl(rawGuid)
          : null;
    }

    if (url === null || !isSafeHttpUrl(url) || seenUrls.has(url)) {
      continue;
    }

    const rawDate = isAtom
      ? (extractTagContent(block, 'published') ?? extractTagContent(block, 'updated'))
      : (extractTagContent(block, 'pubDate') ?? extractTagContent(block, 'dc:date'));
    const publishedAt = parsePublishedAt(rawDate);

    seenUrls.add(url);
    headlines.push({
      id: `${source.id}:${hashString(url)}`,
      sourceId: source.id,
      sourceName: source.name,
      title,
      url,
      publishedAt,
    });
  }

  return headlines;
}

export interface FetchNewsOptions {
  readonly fetchImpl?: typeof fetch;
  readonly now?: Date;
  readonly cached?: readonly NewsHeadline[] | null;
  readonly cachedAt?: string | null;
  readonly ttlMs?: number;
  readonly maxItemsPerFeed?: number;
  readonly force?: boolean;
  readonly timeoutMs?: number;
}

export interface FetchNewsResult {
  readonly fetchedAt: string;
  readonly headlines: NewsHeadline[];
  readonly errors: NewsFeedError[];
  readonly fromCache: boolean;
}

async function readResponseTextBounded(response: Response, maxBytes: number): Promise<string> {
  const lengthHeader = response.headers?.get('content-length');
  if (lengthHeader !== null && lengthHeader !== undefined) {
    const declared = Number(lengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      void response.body?.cancel().catch(() => undefined);
      throw new Error(`Feed exceeds ${maxBytes} bytes`);
    }
  }
  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let total = 0;
    let out = '';
    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) {
          break;
        }
        total += chunk.value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => undefined);
          throw new Error(`Feed exceeds ${maxBytes} bytes`);
        }
        out += decoder.decode(chunk.value, { stream: true });
      }
      return out + decoder.decode();
    } finally {
      reader.releaseLock();
    }
  }
  const text = await response.text();
  if (new TextEncoder().encode(text).byteLength > maxBytes) {
    throw new Error(`Feed exceeds ${maxBytes} bytes`);
  }
  return text;
}

async function fetchFeedXml(
  initialUrl: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<string> {
  let currentUrl = initialUrl.trim();
  if (!isPublicFeedUrl(currentUrl)) {
    throw new Error('Blocked non-public feed URL');
  }
  const signal = AbortSignal.timeout(timeoutMs);
  for (let hop = 0; hop <= MAX_FEED_REDIRECTS; hop += 1) {
    const response = await fetchImpl(currentUrl, {
      headers: { accept: FEED_ACCEPT_HEADER },
      redirect: 'manual',
      signal,
    });
    if (REDIRECT_STATUSES.has(response.status)) {
      void response.body?.cancel().catch(() => undefined);
      if (hop === MAX_FEED_REDIRECTS) {
        throw new Error('Too many redirects');
      }
      const location = response.headers?.get('location');
      if (!location) {
        throw new Error('Redirect missing Location header');
      }
      let nextUrl: string;
      try {
        nextUrl = new URL(location, currentUrl).href;
      } catch {
        throw new Error('Invalid redirect URL');
      }
      if (!isPublicFeedUrl(nextUrl)) {
        throw new Error('Blocked redirect to non-public URL');
      }
      currentUrl = nextUrl;
      continue;
    }
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return readResponseTextBounded(response, MAX_FEED_BYTES);
  }
  throw new Error('Too many redirects');
}

export async function fetchNewsHeadlines(
  links: readonly NewsLink[],
  options: FetchNewsOptions = {},
): Promise<FetchNewsResult> {
  const now = options.now ?? new Date();
  const ttlMs = options.ttlMs ?? DEFAULT_NEWS_TTL_MS;

  if (!options.force && options.cached && options.cachedAt) {
    const ageMs = now.getTime() - Date.parse(options.cachedAt);
    if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs < ttlMs) {
      return {
        fetchedAt: options.cachedAt,
        headlines: [...options.cached],
        errors: [],
        fromCache: true,
      };
    }
  }

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const maxItemsPerFeed = options.maxItemsPerFeed ?? DEFAULT_MAX_ITEMS_PER_FEED;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const feedLinks = links
    .filter((link): link is NewsLink & { readonly rssUrl: string } => {
      return link.rssUrl !== null && link.rssUrl.trim().length > 0;
    })
    .slice(0, MAX_FEEDS_PER_FETCH);

  const settled = await Promise.allSettled(
    feedLinks.map(async (link) => {
      const xml = await fetchFeedXml(link.rssUrl, fetchImpl, timeoutMs);
      return parseFeedXml(xml, { id: link.id, name: link.name }, maxItemsPerFeed);
    }),
  );

  const headlines: NewsHeadline[] = [];
  const errors: NewsFeedError[] = [];

  for (let i = 0; i < settled.length; i += 1) {
    const result = settled[i];
    const link = feedLinks[i];
    if (!result || !link) {
      continue;
    }
    if (result.status === 'fulfilled') {
      headlines.push(...result.value);
    } else {
      const message =
        result.reason instanceof Error ? result.reason.message : String(result.reason);
      errors.push({
        sourceId: link.id,
        sourceName: link.name,
        message,
      });
    }
  }

  headlines.sort((left, right) => {
    if (left.publishedAt === right.publishedAt) {
      return 0;
    }
    if (left.publishedAt === null) {
      return 1;
    }
    if (right.publishedAt === null) {
      return -1;
    }
    return left.publishedAt > right.publishedAt ? -1 : 1;
  });

  return {
    fetchedAt: now.toISOString(),
    headlines,
    errors,
    fromCache: false,
  };
}
