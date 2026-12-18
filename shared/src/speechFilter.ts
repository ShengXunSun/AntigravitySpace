import { CompanionCueSchema, type CompanionCue } from './cues.js';
import { AvatarMoodSchema, type AvatarMood } from './types.js';

export interface SanitizeSpeechOptions {
  readonly preserveIrodoriTags?: boolean;
}

export interface CompanionStreamDelta {
  readonly moods: readonly AvatarMood[];
  readonly cues: readonly CompanionCue[];
  readonly styleCaptions: readonly string[];
  readonly displayDelta: string;
  readonly spokenPreviewDelta: string;
  readonly speakableUtterances: readonly string[];
}

export interface CompanionStreamFinal {
  readonly mood: AvatarMood;
  readonly cue: CompanionCue | null;
  readonly styleCaption: string | null;
  readonly spokenText: string;
  readonly displayText: string;
  readonly memorySummary: string;
  readonly speakableUtterances: readonly string[];
}

const MOOD_TAG_PATTERN = /\[mood:([a-z]+)\]\s*/gi;
const CUE_TAG_PATTERN = /\[cue:[^\]\r\n]{0,48}\]\s*/gi;
const STYLE_TAG_PATTERN = /\[style:[^\]\r\n]{0,240}\]\s*/gi;
const MAX_STYLE_CAPTION_CHARS = 180;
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
    .replace(STYLE_TAG_PATTERN, ' ')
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

type CompanionParseMode = 'free' | 'speak' | 'subtitle' | 'memory';

const MARKER_PREFIXES = [
  '[mood:',
  '[cue:',
  '[style:',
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
    if (tail.startsWith('[style:') && !tail.includes(']') && !tail.includes('\n')) {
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
  const styleIdx = lower.lastIndexOf('[style:');
  if (styleIdx !== -1 && buf.length - styleIdx <= 248) {
    const tail = lower.slice(styleIdx);
    if (!tail.includes(']') && !tail.includes('\n')) {
      return styleIdx;
    }
  }
  return buf.length;
}

export class CompanionReplyStreamParser {
  private mode: CompanionParseMode = 'free';
  private carry = '';
  private currentMood: AvatarMood = 'neutral';
  private currentCue: CompanionCue | null = null;
  private currentStyleCaption: string | null = null;
  private sawStructuredTag = false;
  private spokenRaw = '';
  private spokenEmitted = false;
  private subtitleRaw = '';
  private freeRaw = '';
  private memoryRaw = '';

  public push(chunk: string): CompanionStreamDelta {
    const moods: AvatarMood[] = [];
    const cues: CompanionCue[] = [];
    const styleCaptions: string[] = [];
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

      if (lower.startsWith('[style:')) {
        const close = buf.indexOf(']');
        const nl = buf.indexOf('\n');
        if (nl !== -1 && (close === -1 || nl < close)) {
          buf = buf.slice(nl + 1);
          continue;
        }
        if (close === -1) {
          if (buf.length <= 248) {
            this.carry = buf;
            break;
          }
          buf = buf.slice(7);
          continue;
        }
        const rawStyle = buf.slice(7, close).replace(/\s+/g, ' ').trim();
        if (rawStyle.length > 0) {
          const clamped = rawStyle.slice(0, MAX_STYLE_CAPTION_CHARS).trim();
          this.currentStyleCaption = clamped;
          styleCaptions.push(clamped);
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

    return { moods, cues, styleCaptions, displayDelta, spokenPreviewDelta, speakableUtterances };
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
      styleCaption: this.currentStyleCaption,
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
    this.currentStyleCaption = null;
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
    consider(lower.indexOf('[style:'));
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

const LEADING_DELIVERY_TAGS = /^(?:\[[^\[\]\r\n]{1,64}\]\s*)+/;
const SENTENCE_SEGMENT_PATTERN = /[^。！？!?\r\n]+[。！？!?]+[」』）"'\)]*|[^。！？!?\r\n]+/g;

function splitOversizedSegment(segment: string, limit: number): string[] {
  const parts: string[] = [];
  let rest = segment.trim();
  while (rest.length > limit) {
    const slice = rest.slice(0, limit);
    let cut = Math.max(
      slice.lastIndexOf('、'),
      slice.lastIndexOf('，'),
      slice.lastIndexOf(','),
      slice.lastIndexOf(' '),
    );
    if (cut < Math.floor(limit * 0.35)) {
      cut = limit;
    } else {
      cut += 1;
    }
    const head = rest.slice(0, cut).trim();
    if (head.length > 0) parts.push(head);
    rest = rest.slice(cut).trim();
  }
  if (rest.length > 0) parts.push(rest);
  return parts;
}

export function splitSpokenChunks(text: string, maxChars = 260): string[] {
  const trimmed = text.trim();
  if (!trimmed || stripIrodoriTags(trimmed).length === 0) return [];
  const limit = Math.max(40, Math.min(3_500, Math.trunc(maxChars)));
  if (trimmed.length <= limit) return [trimmed];

  const tagMatch = LEADING_DELIVERY_TAGS.exec(trimmed);
  const leadingTag = tagMatch ? tagMatch[0].trim() : '';
  const body = tagMatch ? trimmed.slice(tagMatch[0].length).trim() : trimmed;
  if (!body || stripIrodoriTags(body).length === 0) return [];

  const bodyLimit = Math.max(20, limit - (leadingTag ? leadingTag.length + 1 : 0));
  const rawSegments = body.match(SENTENCE_SEGMENT_PATTERN) ?? [body];
  const segments: string[] = [];
  for (const raw of rawSegments) {
    const clean = raw.trim();
    if (!clean) continue;
    if (clean.length <= bodyLimit) {
      segments.push(clean);
    } else {
      segments.push(...splitOversizedSegment(clean, bodyLimit));
    }
  }

  const packed: string[] = [];
  let current = '';
  for (const seg of segments) {
    if (!current) {
      current = seg;
      continue;
    }
    const joinSep = /[。！？!?、，」』）"'\)]$/.test(current) ? '' : ' ';
    const joined = `${current}${joinSep}${seg}`;
    if (joined.length <= bodyLimit) {
      current = joined;
    } else {
      packed.push(current);
      current = seg;
    }
  }
  if (current) packed.push(current);

  const chunks: string[] = [];
  for (const item of packed) {
    if (stripIrodoriTags(item).length === 0) continue;
    if (leadingTag && !item.startsWith('[')) {
      chunks.push(`${leadingTag} ${item}`);
    } else {
      chunks.push(item);
    }
  }
  return chunks;
}
