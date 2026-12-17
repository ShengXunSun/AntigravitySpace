// Adapted from Tavern-In-AGY (Apache-2.0, commit 6def2f03) `src/core/lorebook-engine.ts`.
// Uses plain case-insensitive substring matching by default to avoid unbounded RegExp ReDoS.
import type { MemoryEntry } from '@antigravity-space/shared';
import { estimateContextTokens } from './storyLog.js';

export interface MemoryScanOptions {
  readonly recentMessages: readonly string[];
  readonly currentTurn: number;
  readonly cooldownTurns: number;
  readonly injectedTurns: Readonly<Record<string, number>>;
  readonly tokenBudget: number;
  readonly defaultScanDepth?: number;
  readonly ignoreCooldown?: boolean;
}

export interface MemoryScanResult {
  readonly pinned: readonly MemoryEntry[];
  readonly triggered: readonly MemoryEntry[];
  readonly skippedByCooldown: readonly string[];
  readonly estimatedTokens: number;
}

function matchesSubstring(haystackLower: string, keyword: string): boolean {
  const needle = keyword.trim().toLowerCase();
  if (needle.length === 0 || needle.length > 120) return false;
  return haystackLower.includes(needle);
}

function matchesEntry(haystackLower: string, entry: MemoryEntry): boolean {
  if (!entry.enabled || entry.content.trim().length === 0 || entry.keys.length === 0) {
    return false;
  }
  const primaryHit = entry.keys.some((k) => matchesSubstring(haystackLower, k));
  if (!primaryHit) return false;
  if (entry.secondaryKeys.length === 0) return true;
  return entry.secondaryKeys.some((k) => matchesSubstring(haystackLower, k));
}

export function scanMemoryEntries(
  entries: readonly MemoryEntry[],
  options: MemoryScanOptions,
): MemoryScanResult {
  const pinned: MemoryEntry[] = [];
  const candidates: MemoryEntry[] = [];
  const defaultDepth = Math.max(1, options.defaultScanDepth ?? 4);
  const haystackCache = new Map<number, string>();

  const getHaystack = (depth: number): string => {
    const cached = haystackCache.get(depth);
    if (cached !== undefined) return cached;
    const built = options.recentMessages.slice(-depth).join('\n').toLowerCase();
    haystackCache.set(depth, built);
    return built;
  };

  for (const entry of entries) {
    if (!entry.enabled || entry.content.trim().length === 0) continue;
    if (entry.constant) {
      pinned.push(entry);
      continue;
    }
    const depth = entry.scanDepth && entry.scanDepth > 0 ? Math.min(20, entry.scanDepth) : defaultDepth;
    if (matchesEntry(getHaystack(depth), entry)) {
      candidates.push(entry);
    }
  }

  pinned.sort((a, b) => b.order - a.order || a.title.localeCompare(b.title));
  candidates.sort((a, b) => b.order - a.order || a.title.localeCompare(b.title));

  const budget = Math.max(256, options.tokenBudget);
  const triggered: MemoryEntry[] = [];
  const skippedByCooldown: string[] = [];
  let usedTokens = 0;

  for (const entry of candidates) {
    if (!options.ignoreCooldown && options.cooldownTurns > 0) {
      const lastTurn = options.injectedTurns[entry.id];
      if (lastTurn !== undefined && options.currentTurn - lastTurn < options.cooldownTurns) {
        skippedByCooldown.push(entry.id);
        continue;
      }
    }
    const cost = estimateContextTokens(entry.content);
    if (triggered.length > 0 && usedTokens + cost > budget) {
      continue;
    }
    triggered.push(entry);
    usedTokens += cost;
  }

  return { pinned, triggered, skippedByCooldown, estimatedTokens: usedTokens };
}
