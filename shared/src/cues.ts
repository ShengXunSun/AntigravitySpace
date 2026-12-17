import { z } from 'zod';
import type { AvatarMood } from './types.js';

export const COMPANION_CUE_IDS = [
  'idle',
  'glad',
  'koufun',
  'yaruki',
  'doya',
  'tereru',
  'piece',
  'kime',
  'ojigi',
  'yes',
  'no',
  'think',
  'ask',
  'henji',
  'anshin',
  'odoroku',
  'angry',
  'akireru',
  'sad',
  'cry',
  'kuyashigaru',
  'kobiru',
  'yubisasi',
  'kohon',
  'clap',
  'bye',
  'akubi',
  'sit',
] as const;

export const CompanionCueSchema = z.enum(COMPANION_CUE_IDS);
export type CompanionCue = z.infer<typeof CompanionCueSchema>;

export const CompanionCueSourceSchema = z.enum(['model', 'mood_fallback', 'interaction']);
export type CompanionCueSource = z.infer<typeof CompanionCueSourceSchema>;

export const CUE_LABELS: Readonly<Record<CompanionCue, string>> = {
  idle: 'Idle',
  glad: 'Happy',
  koufun: 'Excited',
  yaruki: 'Pumped',
  doya: 'Proud',
  tereru: 'Shy',
  piece: 'Peace sign',
  kime: 'Pose',
  ojigi: 'Bow',
  yes: 'Nod',
  no: 'Shake head',
  think: 'Think',
  ask: 'Ask',
  henji: 'Reply',
  anshin: 'Relieved',
  odoroku: 'Surprised',
  angry: 'Angry',
  akireru: 'Speechless',
  sad: 'Sad',
  cry: 'Cry',
  kuyashigaru: 'Frustrated',
  kobiru: 'Playful',
  yubisasi: 'Point',
  kohon: 'Clear throat',
  clap: 'Clap',
  bye: 'Wave bye',
  akubi: 'Yawn',
  sit: 'Sit',
};

export const MOOD_TO_DEFAULT_CUES: Readonly<Record<AvatarMood, readonly CompanionCue[]>> = {
  neutral: ['henji', 'yes', 'anshin', 'idle'],
  happy: ['glad', 'yaruki', 'piece', 'koufun', 'doya'],
  thinking: ['think', 'ask'],
  surprised: ['odoroku'],
  apologetic: ['ojigi', 'tereru', 'sad'],
};

export type AvatarClickZone = 'head' | 'body';

export const CLICK_ZONE_CUES: Readonly<Record<AvatarClickZone, readonly CompanionCue[]>> = {
  head: ['tereru', 'glad', 'anshin'],
  body: ['odoroku', 'doya', 'piece', 'yaruki', 'kime', 'kobiru'],
};

export const CUE_TO_MOUTH_HINT: Readonly<Partial<Record<CompanionCue, string>>> = {
  glad: 'egao1',
  koufun: 'egao2',
  yaruki: 'egao1',
  doya: 'egao1',
  piece: 'egao2',
  kime: 'egao1',
  clap: 'egao2',
  bye: 'egao1',
  tereru: 'smile-small',
  anshin: 'smile-small',
  angry: 'ikari1',
  kuyashigaru: 'kuishibari',
  sad: 'yowaki1',
  cry: 'yowaki2',
  odoroku: 'maruguchi2',
  ask: 'maruguchi1',
  kobiru: 'neko',
};

export function pickCueFromPool(
  pool: readonly CompanionCue[],
  avoid?: CompanionCue | null,
  random: () => number = Math.random,
): CompanionCue {
  if (pool.length === 0) return 'idle';
  if (pool.length === 1) return pool[0]!;
  const filtered = avoid ? pool.filter((c) => c !== avoid) : pool;
  const source = filtered.length > 0 ? filtered : pool;
  const idx = Math.floor(Math.max(0, Math.min(0.999999, random())) * source.length);
  return source[idx] ?? pool[0]!;
}

const EXCITED_CUES = new Set<CompanionCue>(['koufun', 'yaruki', 'doya', 'kime', 'piece']);
const HAPPY_CUES = new Set<CompanionCue>(['glad', 'clap', 'bye', 'kobiru', 'tereru']);
const GENTLE_CUES = new Set<CompanionCue>(['think', 'ask', 'anshin']);
const SOFT_CUES = new Set<CompanionCue>(['sad', 'cry', 'ojigi', 'kuyashigaru', 'akubi']);

export function resolveKotoneVoiceForEmotion(
  mood: AvatarMood,
  cue: CompanionCue | null,
): string {
  if (cue && EXCITED_CUES.has(cue)) return 'kotone_excited';
  if (cue && SOFT_CUES.has(cue)) return 'kotone_soft';
  if (cue && GENTLE_CUES.has(cue)) return 'kotone_gentle';
  if (cue && HAPPY_CUES.has(cue)) return 'kotone_happy';
  if (mood === 'happy') return 'kotone_happy';
  if (mood === 'thinking') return 'kotone_gentle';
  if (mood === 'apologetic') return 'kotone_soft';
  return 'kotone';
}
