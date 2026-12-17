import { CompanionCueSchema, type CompanionCue } from './cues.js';
import { AvatarMoodSchema, type AvatarMood } from './types.js';

export interface SpeechChunkOutput {
  readonly displayText: string;
  readonly speakableSentences: readonly string[];
  readonly moods: readonly AvatarMood[];
}

export interface SanitizeSpeechOptions {
  readonly preserveIrodoriTags?: boolean;
}

export interface CompanionStreamDelta {
  readonly moods: readonly AvatarMood[];
  readonly cues: readonly CompanionCue[];
  readonly displayDelta: string;
  readonly spokenPreviewDelta: string;
  readonly speakableUtterances: readonly string[];
}

export interface CompanionStreamFinal {
  readonly mood: AvatarMood;
  readonly cue: CompanionCue | null;
  readonly spokenText: string;
  readonly displayText: string;
  readonly memorySummary: string;
  readonly speakableUtterances: readonly string[];
}

const MOOD_TAG_PATTERN = /\[mood:([a-z]+)\]\s*/gi;
const CUE_TAG_PATTERN = /\[cue:[^\]\r\n]{0,48}\]\s*/gi;
const SENTENCE_END_PATTERN = /^([\s\S]*?(?:\.\.\.|……|[.!?。！？\n]+))(\s+|$)/;
const SPEAKABLE_CHAR_PATTERN = /[A-Za-z0-9\u3040-\u30ff\u4e00-\u9fff]/;
const JAPANESE_CHAR_PATTERN = /[\u3040-\u309f\u30a0-\u30ff\u4e00-\u9fff]/;
const MEMORY_SUMMARY_PATTERN = /<memory_summary\b[^>]*>[\s\S]*?<\/memory_summary>/gi;
const IRODORI_SCOPED_TAG_PATTERN =
  /<(\/?)(whisper|emphasis|soft|fast|slow|stress|forceful)\s*>/gi;
const STRUCTURAL_TAG_PATTERN = /\[\/?(?:SPEAK|SUBTITLE)\]/gi;
const IRODORI_FREEFORM_TAG_PATTERN = /\[[^\[\]\r\n]{1,64}\]/g;

export function stripIrodoriTags(text: string): string {
  return text
    .replace(IRODORI_SCOPED_TAG_PATTERN, '')
    .replace(IRODORI_FREEFORM_TAG_PATTERN, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizeForSpeech(
  raw: string,
  options: SanitizeSpeechOptions = {},
): string {
  let out = raw
    .replace(MEMORY_SUMMARY_PATTERN, ' ')
    .replace(MOOD_TAG_PATTERN, ' ')
    .replace(CUE_TAG_PATTERN, ' ')
    .replace(STRUCTURAL_TAG_PATTERN, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/gi, ' ');

  if (options.preserveIrodoriTags) {
    const placeholders: string[] = [];
    out = out.replace(IRODORI_SCOPED_TAG_PATTERN, (match) => {
      const idx = placeholders.length;
      placeholders.push(match.toLowerCase().replace(/\s+/g, ''));
      return `\u0001ITAG${idx}\u0002`;
    });
    out = out.replace(/<[^>]+>/g, ' ').replace(/[*_~#>|]/g, ' ');
    out = out.replace(/\u0001ITAG(\d+)\u0002/g, (_m, rawIdx: string) => {
      return placeholders[Number(rawIdx)] ?? '';
    });
  } else {
    out = out.replace(/[*_~#>|]/g, ' ');
  }

  return out.replace(/\s+/g, ' ').trim();
}

export function hasJapaneseText(raw: string): boolean {
  return JAPANESE_CHAR_PATTERN.test(stripIrodoriTags(raw));
}

export function splitEnglishWordToSyllables(word: string): readonly string[] {
  const cleaned = word.replace(/[^A-Za-z0-9]/g, '');
  if (cleaned.length <= 3) {
    return cleaned.length > 0 ? [cleaned] : [];
  }
  if (/^\d+$/.test(cleaned)) {
    return [cleaned];
  }

  const parts = cleaned
    .replace(/([aeiouyAEIOUY]+)([^aeiouyAEIOUY]+)(?=[aeiouyAEIOUY])/g, '$1|$2')
    .split('|')
    .filter((p) => p.length > 0);

  if (parts.length === 0) return [cleaned];

  const merged: string[] = [];
  for (const part of parts) {
    const prev = merged[merged.length - 1];
    if (prev !== undefined && (part.length === 1 || !/[aeiouy]/i.test(part))) {
      merged[merged.length - 1] = prev + part;
    } else {
      merged.push(part);
    }
  }

  return merged.slice(0, 6);
}

export function tokenizeForBibibobo(
  text: string,
  options: { readonly splitEnglishSyllables: boolean },
): readonly string[] {
  const cleanedText = stripIrodoriTags(text);
  const rawTokens = cleanedText.match(/[A-Za-z0-9']+|[\u3040-\u30ff\u4e00-\u9fff]/g) ?? [];
  if (!options.splitEnglishSyllables) {
    return rawTokens.map((t) => t.replace(/'/g, '')).filter((t) => t.length > 0);
  }

  const out: string[] = [];
  for (const token of rawTokens) {
    if (/^[\u3040-\u30ff\u4e00-\u9fff]$/.test(token)) {
      out.push(token);
      continue;
    }
    const normalized = token.replace(/'/g, '');
    const syllables = splitEnglishWordToSyllables(normalized);
    for (const s of syllables) {
      out.push(s);
    }
  }
  return out;
}

export class DualChannelStreamParser {
  private pendingSpeech = '';
  private inCodeFence = false;
  private fenceCarry = '';
  private moodCarry = '';

  public push(chunk: string): SpeechChunkOutput {
    const combined = this.moodCarry + chunk;
    this.moodCarry = '';

    const lastBracket = combined.lastIndexOf('[');
    let ready = combined;
    if (lastBracket !== -1 && combined.indexOf(']', lastBracket) === -1) {
      const tail = combined.slice(lastBracket);
      if (tail.length <= 24 && /^\[(?:m(?:o(?:o(?:d(?::[a-z]*)?)?)?)?)?$/i.test(tail)) {
        this.moodCarry = tail;
        ready = combined.slice(0, lastBracket);
      }
    }

    const moods: AvatarMood[] = [];
    const displayText = ready.replace(MOOD_TAG_PATTERN, (_full, rawMood: string) => {
      const parsed = AvatarMoodSchema.safeParse(rawMood.toLowerCase());
      if (parsed.success) {
        moods.push(parsed.data);
      }
      return '';
    });

    const filteredForSpeech = this.stripCodeFences(displayText);
    this.pendingSpeech += filteredForSpeech;

    const speakableSentences: string[] = [];
    while (true) {
      const match = SENTENCE_END_PATTERN.exec(this.pendingSpeech);
      if (!match) break;
      const candidate = match[1] ?? '';
      this.pendingSpeech = this.pendingSpeech.slice(match[0].length);
      const clean = sanitizeForSpeech(candidate);
      if (clean.length > 0 && SPEAKABLE_CHAR_PATTERN.test(clean)) {
        speakableSentences.push(clean);
      }
    }

    return { displayText, speakableSentences, moods };
  }

  public flush(): readonly string[] {
    const tail = this.pendingSpeech + (this.inCodeFence ? '' : this.fenceCarry) + this.moodCarry;
    this.pendingSpeech = '';
    this.fenceCarry = '';
    this.moodCarry = '';
    this.inCodeFence = false;

    const clean = sanitizeForSpeech(tail);
    if (clean.length > 0 && SPEAKABLE_CHAR_PATTERN.test(clean)) {
      return [clean];
    }
    return [];
  }

  public reset(): void {
    this.pendingSpeech = '';
    this.inCodeFence = false;
    this.fenceCarry = '';
    this.moodCarry = '';
  }

  private stripCodeFences(input: string): string {
    const text = this.fenceCarry + input;
    this.fenceCarry = '';

    let out = '';
    let i = 0;
    while (i < text.length) {
      if (text.startsWith('```', i)) {
        this.inCodeFence = !this.inCodeFence;
        i += 3;
        continue;
      }
      if (i >= text.length - 2 && text[i] === '`') {
        this.fenceCarry = text.slice(i);
        break;
      }
      if (!this.inCodeFence) {
        out += text[i];
      }
      i += 1;
    }
    return out;
  }
}

type CompanionParseMode = 'free' | 'speak' | 'subtitle' | 'memory';

const MARKER_PREFIXES = [
  '[mood:',
  '[cue:',
  '[speak]',
  '[/speak]',
  '[subtitle]',
  '[/subtitle]',
  '<memory_summary>',
  '<memory_summary ',
  '</memory_summary>',
] as const;

function findPartialMarkerStart(buf: string): number {
  const lower = buf.toLowerCase();
  const maxCheck = Math.min(buf.length, 48);
  const startFloor = buf.length - maxCheck;
  for (let i = startFloor; i < buf.length; i++) {
    const ch = lower[i];
    if (ch !== '[' && ch !== '<') continue;
    const tail = lower.slice(i);
    if (tail.startsWith('[mood:') && !tail.includes(']') && tail.length <= 24) {
      return i;
    }
    if (tail.startsWith('[cue:') && !tail.includes(']') && tail.length <= 48) {
      return i;
    }
    if (tail.startsWith('<memory_summary') && !tail.includes('>') && tail.length <= 32) {
      return i;
    }
    for (const prefix of MARKER_PREFIXES) {
      if (prefix.startsWith(tail)) {
        return i;
      }
    }
  }
  return buf.length;
}

export class CompanionReplyStreamParser {
  private mode: CompanionParseMode = 'free';
  private carry = '';
  private currentMood: AvatarMood = 'neutral';
  private currentCue: CompanionCue | null = null;
  private sawStructuredTag = false;
  private spokenRaw = '';
  private spokenEmitted = false;
  private subtitleRaw = '';
  private freeRaw = '';
  private memoryRaw = '';

  public push(chunk: string): CompanionStreamDelta {
    const moods: AvatarMood[] = [];
    const cues: CompanionCue[] = [];
    const speakableUtterances: string[] = [];
    let displayDelta = '';
    let spokenPreviewDelta = '';

    let buf = this.carry + chunk;
    this.carry = '';

    while (buf.length > 0) {
      const nextIdx = this.findNextMarker(buf);
      if (nextIdx === -1) {
        const safeEnd = findPartialMarkerStart(buf);
        const emit = buf.slice(0, safeEnd);
        this.carry = buf.slice(safeEnd);
        if (emit.length > 0) {
          const out = this.appendContent(emit);
          displayDelta += out.display;
          spokenPreviewDelta += out.spokenPreview;
        }
        break;
      }

      if (nextIdx > 0) {
        const emit = buf.slice(0, nextIdx);
        const out = this.appendContent(emit);
        displayDelta += out.display;
        spokenPreviewDelta += out.spokenPreview;
        buf = buf.slice(nextIdx);
      }

      const lower = buf.toLowerCase();
      if (lower.startsWith('[mood:')) {
        const close = buf.indexOf(']');
        if (close === -1) {
          this.carry = buf;
          break;
        }
        const rawMood = buf.slice(6, close).trim().toLowerCase();
        const parsed = AvatarMoodSchema.safeParse(rawMood);
        if (parsed.success) {
          this.currentMood = parsed.data;
          moods.push(parsed.data);
        }
        let nextPos = close + 1;
        while (nextPos < buf.length && (buf[nextPos] === ' ' || buf[nextPos] === '\r' || buf[nextPos] === '\n')) {
          nextPos += 1;
        }
        buf = buf.slice(nextPos);
        continue;
      }

      if (lower.startsWith('[cue:')) {
        const close = buf.indexOf(']');
        if (close === -1) {
          this.carry = buf;
          break;
        }
        const rawCue = buf.slice(5, close).trim().toLowerCase();
        const parsed = CompanionCueSchema.safeParse(rawCue);
        if (parsed.success) {
          this.currentCue = parsed.data;
          cues.push(parsed.data);
        }
        let nextPos = close + 1;
        while (nextPos < buf.length && (buf[nextPos] === ' ' || buf[nextPos] === '\r' || buf[nextPos] === '\n')) {
          nextPos += 1;
        }
        buf = buf.slice(nextPos);
        continue;
      }

      if (lower.startsWith('[speak]')) {
        this.sawStructuredTag = true;
        this.mode = 'speak';
        buf = buf.slice('[speak]'.length);
        continue;
      }
      if (lower.startsWith('[/speak]')) {
        this.sawStructuredTag = true;
        this.mode = 'free';
        buf = buf.slice('[/speak]'.length);
        const utt = this.finalizeSpokenIfReady();
        if (utt) speakableUtterances.push(utt);
        continue;
      }
      if (lower.startsWith('[subtitle]')) {
        this.sawStructuredTag = true;
        this.mode = 'subtitle';
        buf = buf.slice('[subtitle]'.length);
        continue;
      }
      if (lower.startsWith('[/subtitle]')) {
        this.sawStructuredTag = true;
        this.mode = 'free';
        buf = buf.slice('[/subtitle]'.length);
        continue;
      }
      if (lower.startsWith('<memory_summary')) {
        const close = buf.indexOf('>');
        if (close === -1) {
          this.carry = buf;
          break;
        }
        this.mode = 'memory';
        buf = buf.slice(close + 1);
        continue;
      }
      if (lower.startsWith('</memory_summary>')) {
        this.mode = 'free';
        buf = buf.slice('</memory_summary>'.length);
        continue;
      }

      const single = buf[0] ?? '';
      const out = this.appendContent(single);
      displayDelta += out.display;
      spokenPreviewDelta += out.spokenPreview;
      buf = buf.slice(1);
    }

    return { moods, cues, displayDelta, spokenPreviewDelta, speakableUtterances };
  }

  public flush(): CompanionStreamFinal {
    if (this.carry.length > 0) {
      if (this.mode !== 'memory') {
        this.appendContent(this.carry);
      }
      this.carry = '';
    }

    const speakableUtterances: string[] = [];
    const fromSpeak = this.finalizeSpokenIfReady();
    if (fromSpeak) {
      speakableUtterances.push(fromSpeak);
    } else if (!this.sawStructuredTag) {
      const fallback = sanitizeForSpeech(this.freeRaw, { preserveIrodoriTags: true });
      if (fallback.length > 0 && hasJapaneseText(fallback)) {
        speakableUtterances.push(fallback);
        this.spokenRaw = fallback;
      }
    }

    const spokenClean = sanitizeForSpeech(this.spokenRaw, { preserveIrodoriTags: true });
    const displayText = this.sawStructuredTag
      ? (this.subtitleRaw.trim() || stripIrodoriTags(spokenClean))
      : this.freeRaw.trim();

    return {
      mood: this.currentMood,
      cue: this.currentCue,
      spokenText: spokenClean,
      displayText,
      memorySummary: this.memoryRaw.trim(),
      speakableUtterances,
    };
  }

  public reset(): void {
    this.mode = 'free';
    this.carry = '';
    this.currentMood = 'neutral';
    this.currentCue = null;
    this.sawStructuredTag = false;
    this.spokenRaw = '';
    this.spokenEmitted = false;
    this.subtitleRaw = '';
    this.freeRaw = '';
    this.memoryRaw = '';
  }

  private finalizeSpokenIfReady(): string | null {
    if (this.spokenEmitted) return null;
    const cleaned = sanitizeForSpeech(this.spokenRaw, { preserveIrodoriTags: true });
    if (cleaned.length > 0 && hasJapaneseText(cleaned)) {
      this.spokenEmitted = true;
      return cleaned;
    }
    return null;
  }

  private appendContent(text: string): { display: string; spokenPreview: string } {
    if (this.mode === 'memory') {
      this.memoryRaw += text;
      return { display: '', spokenPreview: '' };
    }
    if (this.mode === 'speak') {
      this.spokenRaw += text;
      return { display: '', spokenPreview: text };
    }
    if (this.mode === 'subtitle') {
      this.subtitleRaw += text;
      return { display: text, spokenPreview: '' };
    }
    this.freeRaw += text;
    if (this.sawStructuredTag) {
      return { display: '', spokenPreview: '' };
    }
    return { display: text, spokenPreview: '' };
  }

  private findNextMarker(buf: string): number {
    const lower = buf.toLowerCase();
    if (this.mode === 'memory') {
      return lower.indexOf('</memory_summary>');
    }
    let best = -1;
    const consider = (idx: number) => {
      if (idx !== -1 && (best === -1 || idx < best)) {
        best = idx;
      }
    };

    consider(lower.indexOf('[mood:'));
    consider(lower.indexOf('[cue:'));
    consider(lower.indexOf('[speak]'));
    consider(lower.indexOf('[/speak]'));
    consider(lower.indexOf('[subtitle]'));
    consider(lower.indexOf('[/subtitle]'));
    consider(lower.indexOf('</memory_summary>'));

    const memIdx = lower.indexOf('<memory_summary');
    if (memIdx !== -1) {
      const after = lower[memIdx + '<memory_summary'.length];
      if (after === '>' || after === ' ' || after === '\t' || after === '\n') {
        consider(memIdx);
      }
    }
    return best;
  }
}
