// Adapted from Tavern-In-AGY (Apache-2.0, commit 6def2f03) `src/core/card-parser.ts`.
// Explicitly discards tavern_helper scripts, regex_scripts, customExtensions, and resourceOrigins.
import { createHash } from 'node:crypto';
import type { CharacterProfile, MemoryEntry } from '@antigravity-space/shared';
import { safeFileKey } from './atomicFs.js';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_CARD_BYTES = 10 * 1024 * 1024;
const MAX_LOREBOOK_ENTRIES = 500;

export interface ImportedCardResult {
  readonly card: CharacterProfile;
  readonly entries: readonly MemoryEntry[];
  readonly strippedScriptCount: number;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function toStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((v) => String(v ?? '').trim())
      .filter((s) => s.length > 0 && s.length <= 120)
      .slice(0, 40);
  }
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && s.length <= 120)
      .slice(0, 40);
  }
  return [];
}

function clampText(value: unknown, maxLen = 24_000): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLen) : '';
}

function parseEmbeddedEntries(rawBook: unknown, nowIso: string): MemoryEntry[] {
  const book = asRecord(rawBook);
  if (!book) return [];
  const rawEntries = book.entries;
  const rows: Array<[string, Record<string, unknown>]> = [];

  if (Array.isArray(rawEntries)) {
    for (let i = 0; i < rawEntries.length && rows.length < MAX_LOREBOOK_ENTRIES; i++) {
      const rec = asRecord(rawEntries[i]);
      if (rec) rows.push([String(rec.uid ?? rec.id ?? i), rec]);
    }
  } else {
    const obj = asRecord(rawEntries);
    if (obj) {
      for (const [k, v] of Object.entries(obj)) {
        if (rows.length >= MAX_LOREBOOK_ENTRIES) break;
        const rec = asRecord(v);
        if (rec) rows.push([k, rec]);
      }
    }
  }

  return rows
    .map(([key, rec], idx): MemoryEntry | null => {
      const content = clampText(rec.content, 8000);
      if (!content) return null;
      const disabled = 'disable' in rec ? Boolean(rec.disable) : 'enabled' in rec ? !rec.enabled : false;
      const orderNum = Number(rec.order ?? rec.insertion_order ?? 100);
      const depthNum = Number(rec.scanDepth ?? rec.scan_depth);
      return {
        id: `mem-${safeFileKey(key, String(idx))}-${idx}`,
        title: clampText(rec.comment ?? rec.name ?? `Entry ${idx + 1}`, 120) || `Entry ${idx + 1}`,
        content,
        constant: Boolean(rec.constant),
        keys: toStringList(rec.key ?? rec.keys),
        secondaryKeys: toStringList(rec.keysecondary ?? rec.secondary_keys),
        enabled: !disabled,
        order: Number.isFinite(orderNum) ? orderNum : 100,
        ...(Number.isFinite(depthNum) && depthNum > 0 ? { scanDepth: Math.min(20, Math.floor(depthNum)) } : {}),
        updatedAt: nowIso,
      };
    })
    .filter((entry): entry is MemoryEntry => entry !== null);
}

export function parseCharacterCardJson(
  raw: unknown,
  fallbackName = 'Imported Character',
): ImportedCardResult {
  const root = asRecord(raw);
  if (!root) throw new Error('Character card JSON must be an object');
  const data = asRecord(root.data) ?? root;
  const nowIso = new Date().toISOString();

  const name = clampText(data.name ?? root.name ?? fallbackName, 100) || fallbackName;
  const suffix = createHash('sha256').update(`${name}:${Date.now()}`).digest('hex').slice(0, 6);
  const id = `${safeFileKey(name.toLowerCase(), 'card')}-${suffix}`;

  const ext = asRecord(data.extensions);
  let strippedScriptCount = 0;
  if (ext) {
    if (Array.isArray(ext.regex_scripts)) strippedScriptCount += ext.regex_scripts.length;
    if (ext.tavern_helper || ext.TavernHelper) strippedScriptCount += 1;
  }

  const card: CharacterProfile = {
    id,
    name,
    description: clampText(data.description, 24_000),
    personality: clampText(data.personality, 12_000),
    scenario: clampText(data.scenario, 12_000),
    firstMessage: clampText(data.first_mes ?? data.firstMessage, 8000),
    messageExample: clampText(data.mes_example ?? data.messageExample, 16_000),
    systemPrompt: clampText(data.system_prompt ?? data.systemPrompt, 12_000),
    postHistoryInstructions: clampText(
      data.post_history_instructions ?? data.postHistoryInstructions,
      8000,
    ),
    authorsNote: '',
    authorsNoteEnabled: false,
    updatedAt: nowIso,
  };

  const entries = parseEmbeddedEntries(data.character_book, nowIso);
  return { card, entries, strippedScriptCount };
}

export function parseCharacterCardPng(
  buffer: Buffer,
  fallbackName = 'Imported Character',
): ImportedCardResult {
  if (buffer.length > MAX_CARD_BYTES) {
    throw new Error('Character card exceeds 10 MiB limit');
  }
  if (buffer.length < 8 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('Invalid PNG file: missing PNG signature');
  }

  const textChunks = new Map<string, string>();
  let offset = 8;
  while (offset + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > buffer.length) break;

    if (type === 'tEXt') {
      const chunkData = buffer.subarray(dataStart, dataEnd);
      const nullIdx = chunkData.indexOf(0);
      if (nullIdx !== -1) {
        const keyword = chunkData.toString('latin1', 0, nullIdx).toLowerCase();
        const text = chunkData.toString('latin1', nullIdx + 1);
        textChunks.set(keyword, text);
      }
    }
    if (type === 'IEND') break;
    offset = dataEnd + 4;
  }

  const payload = textChunks.get('ccv3') ?? textChunks.get('chara');
  if (!payload) {
    throw new Error('PNG contains no SillyTavern ccv3 or chara metadata chunk');
  }
  const decoded = Buffer.from(payload, 'base64').toString('utf8');
  if (decoded.length > MAX_CARD_BYTES) {
    throw new Error('Decoded character card metadata exceeds 10 MiB limit');
  }
  return parseCharacterCardJson(JSON.parse(decoded), fallbackName);
}
