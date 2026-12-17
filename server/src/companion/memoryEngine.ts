// Adapted from Tavern-In-AGY (Apache-2.0, commit 6def2f03) `src/core/memory-engine.ts`.
import {
  blankSpans,
  findNestedTagSpans,
  findProtectedSpans,
  removeSpans,
  type TextSpan,
} from './textRanges.js';

const MEMORY_SUMMARY_RE =
  /<memory_summary\b[^>]*>((?:(?!<memory_summary\b)[\s\S])*?)<\/memory_summary>/gi;

export interface ExtractedMemorySummary {
  readonly summary: string;
  readonly strippedText: string;
}

export function extractMemorySummary(text: string): ExtractedMemorySummary {
  if (!text) return { summary: '', strippedText: '' };
  const protectedSpans = findProtectedSpans(text, {
    cotBlocks: true,
    fencedCode: true,
    inlineCode: true,
  });
  const detailSpans = findNestedTagSpans(blankSpans(text, protectedSpans), 'details');
  const scannable = blankSpans(text, [...protectedSpans, ...detailSpans]);

  let lastSummary = '';
  const ownSpans: TextSpan[] = [];
  for (const m of scannable.matchAll(MEMORY_SUMMARY_RE)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    ownSpans.push({ start, end });
    const openEnd = scannable.indexOf('>', start) + 1;
    const closeStart = end - '</memory_summary>'.length;
    const inner = text.slice(openEnd, closeStart).trim();
    if (inner) lastSummary = inner;
  }

  if (ownSpans.length === 0) {
    return { summary: '', strippedText: text };
  }

  const strippedText = removeSpans(text, ownSpans).replace(/\n{3,}/g, '\n\n').trim();
  return { summary: lastSummary, strippedText };
}

export function stripMemorySummaryTags(text: string): string {
  return extractMemorySummary(text).strippedText;
}

export function buildFallbackSummary(
  userMessage: string,
  assistantText: string,
  maxChars = 180,
): string {
  const clean = (s: string) =>
    s
      .replace(/<(?:think|thought|memory_summary)\b[^>]*>[\s\S]*?<\/(?:think|thought|memory_summary)>/gi, '')
      .replace(/\[\/?(?:SPEAK|SUBTITLE)\]/gi, ' ')
      .replace(/\[mood:[a-z]+\]/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const u = clean(userMessage);
  const a = clean(assistantText);
  const userPart = u ? `User: ${u.slice(0, 60)}${u.length > 60 ? '...' : ''}. ` : '';
  const remain = Math.max(40, maxChars - userPart.length);
  const aiPart = a.length > remain ? `${a.slice(0, remain)}...` : a;
  return `${userPart}${aiPart}`.trim() || '(no summary)';
}

export interface FloorWindowSplit<T> {
  readonly summarizedTurns: readonly T[];
  readonly fullEntries: ReadonlyArray<{ readonly turn: T; readonly includeUserFull: boolean }>;
  readonly totalFloors: number;
  readonly fullFloorCount: number;
  readonly summarizedFloorCount: number;
}

export function splitTurnsByRecentFloors<T extends { readonly userMessage?: string }>(
  turns: readonly T[],
  recentFullFloors: number,
): FloorWindowSplit<T> {
  const limit = Math.max(1, Math.min(200, Math.floor(recentFullFloors)));
  let totalFloors = 0;
  for (const t of turns) {
    totalFloors += (t.userMessage ? 1 : 0) + 1;
  }

  let remaining = limit;
  const fullRev: Array<{ readonly turn: T; readonly includeUserFull: boolean }> = [];
  const summarizedRev: T[] = [];
  let fullFloorCount = 0;

  for (let i = turns.length - 1; i >= 0; i--) {
    const turn = turns[i];
    if (!turn) continue;
    if (remaining <= 0) {
      summarizedRev.push(turn);
      continue;
    }
    remaining -= 1;
    fullFloorCount += 1;

    let includeUserFull = false;
    if (turn.userMessage && remaining > 0) {
      includeUserFull = true;
      remaining -= 1;
      fullFloorCount += 1;
    }
    fullRev.push({ turn, includeUserFull });
  }

  return {
    summarizedTurns: summarizedRev.reverse(),
    fullEntries: fullRev.reverse(),
    totalFloors,
    fullFloorCount,
    summarizedFloorCount: Math.max(0, totalFloors - fullFloorCount),
  };
}
