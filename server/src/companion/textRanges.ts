// Adapted from Tavern-In-AGY (Apache-2.0, commit 6def2f03) `src/core/text-ranges.ts`.

export interface TextSpan {
  start: number;
  end: number;
}

export interface ProtectedScanOptions {
  readonly cotBlocks?: boolean;
  readonly fencedCode?: boolean;
  readonly inlineCode?: boolean;
}

const COT_BLOCK_RE =
  /<((?:[a-z0-9_-]*(?:think|thought|reason|scratchpad)[a-z0-9_-]*)|cot)(?:\s[^>]*)?>[\s\S]*?<\/\1>/gi;

export function mergeSpans(spans: readonly TextSpan[]): TextSpan[] {
  const valid = spans.filter((s) => s.end > s.start);
  if (valid.length === 0) return [];
  const first = valid[0];
  if (valid.length === 1 && first) return [{ start: first.start, end: first.end }];

  const sorted = [...valid].sort((a, b) => a.start - b.start || a.end - b.end);
  const head = sorted[0];
  if (!head) return [];
  const merged: TextSpan[] = [{ start: head.start, end: head.end }];
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i];
    const prev = merged[merged.length - 1];
    if (!cur || !prev) continue;
    if (cur.start <= prev.end) {
      if (cur.end > prev.end) prev.end = cur.end;
    } else {
      merged.push({ start: cur.start, end: cur.end });
    }
  }
  return merged;
}

function isOffsetInSpans(offset: number, merged: readonly TextSpan[]): boolean {
  let lo = 0;
  let hi = merged.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const span = merged[mid];
    if (!span) break;
    if (offset < span.start) hi = mid - 1;
    else if (offset >= span.end) lo = mid + 1;
    else return true;
  }
  return false;
}

export function removeSpans(text: string, spans: readonly TextSpan[]): string {
  const merged = mergeSpans(spans);
  if (merged.length === 0) return text;
  const parts: string[] = [];
  let cursor = 0;
  for (const span of merged) {
    if (span.start > cursor) parts.push(text.slice(cursor, span.start));
    cursor = Math.max(cursor, span.end);
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts.join('');
}

export function blankSpans(text: string, spans: readonly TextSpan[]): string {
  const merged = mergeSpans(spans);
  if (merged.length === 0) return text;
  const parts: string[] = [];
  let cursor = 0;
  for (const span of merged) {
    if (span.start > cursor) parts.push(text.slice(cursor, span.start));
    const len = span.end - span.start;
    if (len > 0) parts.push(' '.repeat(len));
    cursor = span.end;
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts.join('');
}

export function findProtectedSpans(text: string, opts: ProtectedScanOptions): TextSpan[] {
  if (!text) return [];
  const rawSpans: TextSpan[] = [];

  if (opts.cotBlocks) {
    COT_BLOCK_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = COT_BLOCK_RE.exec(text)) !== null) {
      rawSpans.push({ start: m.index, end: m.index + m[0].length });
    }
  }

  if (opts.fencedCode) {
    const fenceRe =
      /(^|\r?\n)([ \t]*)(`{3,}|~{3,})[^\r\n]*\r?\n[\s\S]*?\r?\n\2\3[ \t]*(?=\r?\n|$)|(`{3,}|~{3,})[\s\S]*?\4/g;
    let m: RegExpExecArray | null;
    while ((m = fenceRe.exec(text)) !== null) {
      const lead = m[1] ? m[1].length : 0;
      rawSpans.push({ start: m.index + lead, end: m.index + m[0].length });
    }
  }

  if (opts.inlineCode) {
    const preMerged = mergeSpans(rawSpans);
    const inlineRe = /`[^`\r\n]{1,160}`/g;
    let m: RegExpExecArray | null;
    while ((m = inlineRe.exec(text)) !== null) {
      if (!isOffsetInSpans(m.index, preMerged)) {
        rawSpans.push({ start: m.index, end: m.index + m[0].length });
      }
    }
  }

  return mergeSpans(rawSpans);
}

export function findNestedTagSpans(text: string, tagName: string): TextSpan[] {
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const tokenRe = new RegExp(`<(\\/)?${escaped}\\b[^>]*>`, 'gi');
  const spans: TextSpan[] = [];
  let depth = 0;
  let outerStart = -1;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(text)) !== null) {
    if (!m[1]) {
      if (depth === 0) outerStart = m.index;
      depth += 1;
    } else if (depth > 0) {
      depth -= 1;
      if (depth === 0 && outerStart !== -1) {
        spans.push({ start: outerStart, end: m.index + m[0].length });
        outerStart = -1;
      }
    }
  }
  return spans;
}
