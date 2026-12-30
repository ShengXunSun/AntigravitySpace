// Adapted from Tavern-In-AGY (Apache-2.0, commit 6def2f03) `src/core/story-log.ts`.
// Extended `estimateContextTokens` to count Hiragana and Katakana alongside Kanji.
import {
  appendFileSync,
  closeSync,
  existsSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve, sep } from 'node:path';
import {
  stripIrodoriTags,
  type CompanionSlotSummary,
  type CompanionTurn,
} from '@antigravity-space/shared';
import { ensureDirSync, safeFileKey, writeFileAtomicSync } from './atomicFs.js';
import {
  buildFallbackSummary,
  splitTurnsByRecentFloors,
  stripMemorySummaryTags,
} from './memoryEngine.js';

export function resolveStoryKey(cardId: string, slotId = 'default'): string {
  const base = safeFileKey(cardId, 'default');
  const slot = safeFileKey(slotId, 'default');
  if (!slot || slot === 'default') return base;
  return `${base}__slot_${slot}`;
}

export function estimateContextTokens(text: string): number {
  if (!text) return 0;
  let cjk = 0;
  let other = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3040 && code <= 0x309f) ||
      (code >= 0x30a0 && code <= 0x30ff) ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      cjk += 1;
    } else {
      other += 1;
    }
  }
  return Math.ceil(cjk * 1.1 + other / 3.8);
}

export interface ResumeFormatOptions {
  readonly recentFullFloors: number;
  readonly maxResumeTokens: number;
  readonly summaryLengthHint: number;
  readonly maxResumeBytes?: number;
}

export interface QueryTurnsOptions {
  readonly limit?: number;
  readonly beforeIndex?: number;
  readonly query?: string;
}

export interface QueryTurnsResult {
  readonly turns: CompanionTurn[];
  readonly totalTurns: number;
  readonly matchedTurns: number;
  readonly hasMore: boolean;
}

function buildTurnPreview(turn: CompanionTurn): string {
  const raw =
    stripMemorySummaryTags(turn.displayText || '') ||
    stripIrodoriTags(stripMemorySummaryTags(turn.spokenText || '')) ||
    turn.userMessage ||
    (turn.images && turn.images.length > 0 ? `[Image${turn.images.length > 1 ? ` x${turn.images.length}` : ''}]` : '');
  const collapsed = raw.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= 120) return collapsed;
  return `${collapsed.slice(0, 119).trimEnd()}…`;
}

export class CompanionStoryLog {
  private readonly storiesDir: string;

  public constructor(companionDataDir: string) {
    this.storiesDir = resolve(join(companionDataDir, 'stories'));
    ensureDirSync(this.storiesDir);
  }

  private filePath(storyKey: string): string {
    const candidate = resolve(join(this.storiesDir, `${safeFileKey(storyKey)}.jsonl`));
    if (!candidate.startsWith(this.storiesDir + sep)) {
      throw new Error('Invalid story key path');
    }
    return candidate;
  }

  public listSlots(cardId: string, activeSlotId = 'default'): CompanionSlotSummary[] {
    const safeCard = safeFileKey(cardId, 'default');
    const prefix = `${safeCard}__slot_`;
    const files = existsSync(this.storiesDir) ? readdirSync(this.storiesDir) : [];
    const slotIds = new Set<string>(['default']);
    if (activeSlotId && existsSync(this.filePath(resolveStoryKey(cardId, activeSlotId)))) {
      slotIds.add(activeSlotId);
    }
    for (const file of files) {
      if (!file.endsWith('.jsonl')) continue;
      const stem = file.slice(0, -6);
      if (stem === safeCard) slotIds.add('default');
      else if (stem.startsWith(prefix)) slotIds.add(stem.slice(prefix.length));
    }

    const ordered = [...slotIds].sort((a, b) => {
      if (a === 'default') return -1;
      if (b === 'default') return 1;
      return a.localeCompare(b);
    });

    let extraIndex = 2;
    return ordered.map((slotId) => {
      const storyKey = resolveStoryKey(cardId, slotId);
      const turns = this.readTurns(storyKey);
      const file = this.filePath(storyKey);
      const lastTurn = turns[turns.length - 1];
      const updatedAt =
        lastTurn?.createdAt ??
        (existsSync(file) ? statSync(file).mtime.toISOString() : '');
      const countText = turns.length === 1 ? '1 turn' : `${turns.length} turns`;
      const label =
        slotId === 'default'
          ? `Slot 1 (${countText})`
          : `Slot ${extraIndex++} (${countText})`;
      const preview = lastTurn ? buildTurnPreview(lastTurn) : undefined;
      return {
        slotId,
        storyKey,
        label,
        turnCount: turns.length,
        updatedAt,
        ...(preview ? { preview } : {}),
      };
    });
  }

  public createSlot(cardId: string): { readonly slotId: string; readonly storyKey: string } {
    const slotId = `${Date.now()}`;
    const storyKey = resolveStoryKey(cardId, slotId);
    const file = this.filePath(storyKey);
    ensureDirSync(this.storiesDir);
    if (!existsSync(file)) writeFileSync(file, '', 'utf8');
    return { slotId, storyKey };
  }

  public deleteSlot(storyKey: string): void {
    const file = this.filePath(storyKey);
    if (existsSync(file)) unlinkSync(file);
  }

  public readTurns(storyKey: string): CompanionTurn[] {
    const file = this.filePath(storyKey);
    if (!existsSync(file)) return [];
    const lines = readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
    const turns: CompanionTurn[] = [];
    for (const line of lines) {
      try {
        const parsed = JSON.parse(line) as CompanionTurn;
        if (parsed && typeof parsed.turnId === 'string') {
          turns.push(parsed);
        }
      } catch {
        // Skip corrupt trailing line.
      }
    }
    return turns;
  }

  public queryTurns(storyKey: string, opts?: QueryTurnsOptions): QueryTurnsResult {
    const all = this.readTurns(storyKey);
    const totalTurns = all.length;
    const limit = Math.max(1, Math.min(200, Math.floor(opts?.limit ?? 100)));
    const needle = (opts?.query ?? '').trim().toLowerCase();
    const matched = needle
      ? all.filter((t) => {
          const hay = [
            t.userMessage,
            stripIrodoriTags(t.spokenText),
            t.displayText,
            t.memorySummary ?? '',
          ]
            .join('\n')
            .toLowerCase();
          return hay.includes(needle);
        })
      : all;
    const matchedTurns = matched.length;
    const beforeIndex =
      typeof opts?.beforeIndex === 'number' && Number.isFinite(opts.beforeIndex)
        ? Math.floor(opts.beforeIndex)
        : null;
    const eligible =
      beforeIndex !== null ? matched.filter((t) => t.index < beforeIndex) : matched;
    const start = Math.max(0, eligible.length - limit);
    return {
      turns: eligible.slice(start),
      totalTurns,
      matchedTurns,
      hasMore: start > 0,
    };
  }

  public appendTurn(
    storyKey: string,
    input: Omit<CompanionTurn, 'index' | 'createdAt'>,
  ): CompanionTurn {
    const existing = this.readTurns(storyKey);
    const turn: CompanionTurn = {
      ...input,
      index: existing.length + 1,
      createdAt: new Date().toISOString(),
    };
    const file = this.filePath(storyKey);
    ensureDirSync(this.storiesDir);
    let prefix = '';
    if (existsSync(file)) {
      const st = statSync(file);
      if (st.size > 0) {
        const fd = openSync(file, 'r');
        try {
          const buf = Buffer.alloc(1);
          readSync(fd, buf, 0, 1, st.size - 1);
          if (buf[0] !== 0x0a) prefix = '\n';
        } finally {
          closeSync(fd);
        }
      }
    }
    appendFileSync(file, `${prefix}${JSON.stringify(turn)}\n`, 'utf8');
    return turn;
  }

  public editTurnSummary(storyKey: string, turnId: string, summary: string): CompanionTurn[] {
    const turns = this.readTurns(storyKey);
    const cleaned = summary.trim();
    const next = turns.map((t) => {
      if (t.turnId !== turnId) return t;
      if (cleaned) return { ...t, memorySummary: cleaned };
      const { memorySummary: _drop, ...rest } = t;
      return rest;
    });
    this.rewrite(storyKey, next);
    return next;
  }

  public rollbackToTurn(storyKey: string, turnId: string, inclusive: boolean): CompanionTurn[] {
    const turns = this.readTurns(storyKey);
    const idx = turns.findIndex((t) => t.turnId === turnId);
    if (idx === -1) return turns;
    const kept = inclusive ? turns.slice(0, idx + 1) : turns.slice(0, idx);
    const reindexed = kept.map((t, i) => ({ ...t, index: i + 1 }));
    this.rewrite(storyKey, reindexed);
    return reindexed;
  }

  public formatForResume(
    turns: readonly CompanionTurn[],
    charName: string,
    defaultUserName: string,
    options: ResumeFormatOptions,
  ): string {
    if (turns.length === 0) return '';
    const maxTokens = Math.max(1000, options.maxResumeTokens);
    const maxBytes = options.maxResumeBytes ?? 240_000;
    const split = splitTurnsByRecentFloors(turns, options.recentFullFloors);

    const fullBlocks: string[] = [];
    let usedTokens = 0;
    let usedBytes = 0;

    for (let i = split.fullEntries.length - 1; i >= 0; i--) {
      const entry = split.fullEntries[i];
      if (!entry) continue;
      const { turn, includeUserFull } = entry;
      const parts: string[] = [];
      const imgTag =
        turn.images && turn.images.length > 0
          ? `[Attached ${turn.images.length} ${turn.images.length === 1 ? 'image' : 'images'}]`
          : '';
      const userLine = [turn.userMessage, imgTag].filter(Boolean).join(' ');
      if (includeUserFull && userLine) {
        parts.push(`Turn ${turn.index} (${turn.userName || defaultUserName}): ${userLine}`);
      }
      const aiText = stripMemorySummaryTags(turn.displayText || turn.spokenText);
      const jaNote =
        turn.spokenText && turn.displayText && turn.spokenText !== turn.displayText
          ? ` [JA: ${turn.spokenText}]`
          : '';
      parts.push(`Turn ${turn.index} (${charName}): ${aiText}${jaNote}`);
      const block = parts.join('\n');
      const tokens = estimateContextTokens(block);
      const bytes = Buffer.byteLength(block, 'utf8');
      if (fullBlocks.length > 0 && (usedTokens + tokens > maxTokens || usedBytes + bytes > maxBytes)) {
        break;
      }
      fullBlocks.push(block);
      usedTokens += tokens;
      usedBytes += bytes;
    }
    fullBlocks.reverse();

    const summaryLines: string[] = [];
    const boundary = split.fullEntries[0];
    if (boundary && !boundary.includeUserFull && boundary.turn.userMessage) {
      const bLine = `- [Turn #${boundary.turn.index}] ${boundary.turn.userName || defaultUserName}: ${boundary.turn.userMessage}`;
      const bt = estimateContextTokens(bLine);
      const bb = Buffer.byteLength(bLine, 'utf8');
      if (usedTokens + bt <= maxTokens && usedBytes + bb <= maxBytes) {
        summaryLines.push(bLine);
        usedTokens += bt;
        usedBytes += bb;
      }
    }

    for (let i = split.summarizedTurns.length - 1; i >= 0; i--) {
      const turn = split.summarizedTurns[i];
      if (!turn) continue;
      const sum =
        (turn.memorySummary && turn.memorySummary.trim()) ||
        buildFallbackSummary(turn.userMessage, turn.displayText || turn.spokenText, options.summaryLengthHint);
      const line = `- [Turn #${turn.index}] ${sum}`;
      const lt = estimateContextTokens(line);
      const lb = Buffer.byteLength(line, 'utf8');
      if (usedTokens + lt > maxTokens || usedBytes + lb > maxBytes) {
        break;
      }
      summaryLines.push(line);
      usedTokens += lt;
      usedBytes += lb;
    }
    summaryLines.reverse();

    const sections: string[] = [];
    if (summaryLines.length > 0) {
      sections.push(
        `[Earlier Companion Memory (${summaryLines.length} condensed entries)]\n${summaryLines.join('\n')}`,
      );
    }
    if (fullBlocks.length > 0) {
      sections.push(
        `[Recent Conversation (latest ${split.fullFloorCount} floors verbatim)]\n${fullBlocks.join('\n\n')}`,
      );
    }
    return sections.join('\n\n');
  }

  private rewrite(storyKey: string, turns: readonly CompanionTurn[]): void {
    const body = turns.map((t) => JSON.stringify(t)).join('\n') + (turns.length ? '\n' : '');
    writeFileAtomicSync(this.filePath(storyKey), body);
  }
}
