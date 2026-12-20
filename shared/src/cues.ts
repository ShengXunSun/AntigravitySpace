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
  'takawarai',
  'niramu',
  'yarukinashi',
  'tanoshimu',
  'kakutou',
  'tameiki',
  'komaru',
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
  takawarai: 'Proud laugh',
  niramu: 'Glare',
  yarukinashi: 'Low energy',
  tanoshimu: 'Enjoy',
  kakutou: 'Fighting stance',
  tameiki: 'Sigh',
  komaru: 'Troubled',
};

export const CORE_COMPANION_CUES: readonly CompanionCue[] = [
  'idle',
  'yes',
  'no',
  'think',
  'ask',
  'henji',
  'anshin',
  'glad',
  'odoroku',
  'sad',
  'bye',
];

export const CUE_FALLBACK_CHAIN: Readonly<Partial<Record<CompanionCue, readonly CompanionCue[]>>> = {
  piece: ['glad', 'doya', 'clap', 'bye', 'kohon', 'yes'],
  kobiru: ['tereru', 'glad', 'henji', 'yes'],
  kime: ['doya', 'yaruki', 'glad', 'yubisasi', 'yes'],
  koufun: ['yaruki', 'glad', 'doya', 'odoroku', 'yes'],
  akubi: ['tameiki', 'anshin', 'idle', 'think'],
  cry: ['sad', 'komaru', 'ojigi', 'anshin'],
  angry: ['niramu', 'kohon', 'akireru', 'no', 'kuyashigaru'],
  doya: ['takawarai', 'glad', 'yaruki', 'kohon', 'yes'],
  yubisasi: ['ask', 'henji', 'yes'],
  tereru: ['komaru', 'kohon', 'odoroku', 'no', 'anshin'],
  ojigi: ['yes', 'henji', 'sad'],
  clap: ['glad', 'yes', 'henji'],
  kohon: ['think', 'akireru', 'henji', 'yes'],
  akireru: ['tameiki', 'komaru', 'think', 'no'],
  kuyashigaru: ['angry', 'sad', 'komaru', 'no'],
  yaruki: ['glad', 'yes', 'henji'],
  sit: ['idle', 'anshin', 'henji'],
  takawarai: ['doya', 'glad', 'yes'],
  niramu: ['angry', 'akireru', 'no'],
  yarukinashi: ['akubi', 'tameiki', 'akireru', 'sad'],
  tanoshimu: ['glad', 'anshin', 'yes'],
  kakutou: ['yaruki', 'doya', 'yes'],
  tameiki: ['akireru', 'komaru', 'sad', 'think'],
  komaru: ['sad', 'think', 'ojigi', 'no'],
};

export const MOOD_TO_DEFAULT_CUES: Readonly<Record<AvatarMood, readonly CompanionCue[]>> = {
  neutral: ['henji', 'yes', 'anshin', 'idle'],
  happy: ['glad', 'tanoshimu', 'yaruki', 'takawarai', 'piece', 'koufun', 'doya'],
  thinking: ['think', 'ask', 'komaru', 'tameiki'],
  surprised: ['odoroku'],
  apologetic: ['ojigi', 'komaru', 'tereru', 'sad', 'kohon'],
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
  takawarai: 'egao2',
  tanoshimu: 'egao1',
  niramu: 'ikari1',
  kakutou: 'ikari1',
  yarukinashi: 'yowaki1',
  tameiki: 'yowaki1',
  komaru: 'yowaki1',
};

export type ReactionCueSituation =
  | 'goal_done_major'
  | 'goal_done'
  | 'goal_future'
  | 'schedule_start'
  | 'schedule_start_late'
  | 'schedule_done_all'
  | 'schedule_done_early'
  | 'schedule_done'
  | 'schedule_skip'
  | 'schedule_skip_tired';

export const REACTION_CUE_POOLS: Readonly<Record<ReactionCueSituation, readonly CompanionCue[]>> = {
  goal_done_major: [
    'koufun',
    'clap',
    'takawarai',
    'doya',
    'kime',
    'piece',
    'glad',
    'yaruki',
    'tanoshimu',
    'tereru',
  ],
  goal_done: [
    'glad',
    'clap',
    'doya',
    'piece',
    'yaruki',
    'yes',
    'tereru',
    'ojigi',
    'tanoshimu',
    'kime',
  ],
  goal_future: ['anshin', 'yes', 'henji', 'ojigi', 'think', 'kohon', 'yubisasi', 'tanoshimu'],
  schedule_start: [
    'yaruki',
    'doya',
    'kime',
    'piece',
    'yubisasi',
    'koufun',
    'glad',
    'kakutou',
    'henji',
    'kohon',
    'yes',
  ],
  schedule_start_late: ['odoroku', 'yaruki', 'ask', 'yubisasi', 'yes', 'kohon', 'henji', 'komaru'],
  schedule_done_all: [
    'clap',
    'koufun',
    'glad',
    'doya',
    'piece',
    'takawarai',
    'anshin',
    'ojigi',
    'bye',
    'tanoshimu',
  ],
  schedule_done_early: ['odoroku', 'doya', 'glad', 'clap', 'piece', 'takawarai', 'kime', 'yaruki'],
  schedule_done: [
    'glad',
    'clap',
    'yes',
    'anshin',
    'henji',
    'ojigi',
    'kohon',
    'yaruki',
    'tereru',
    'doya',
  ],
  schedule_skip: ['komaru', 'anshin', 'ask', 'think', 'ojigi', 'henji', 'tameiki', 'yes'],
  schedule_skip_tired: [
    'sad',
    'komaru',
    'tameiki',
    'anshin',
    'akubi',
    'yarukinashi',
    'think',
    'ojigi',
    'ask',
  ],
};

// Cue families backed by only a single VMD clip in gakumas-motion-map.json;
// rotate away from them more eagerly so back-to-back events never look frozen on 1 clip.
export const SINGLE_CLIP_CUES: ReadonlySet<CompanionCue> = new Set<CompanionCue>([
  'clap',
  'anshin',
  'yarukinashi',
  'kakutou',
]);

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

export function pickVariedCueFromPool(
  pool: readonly CompanionCue[],
  recentCues: readonly CompanionCue[] = [],
  random: () => number = Math.random,
): CompanionCue {
  const uniquePool = [...new Set(pool)];
  if (uniquePool.length === 0) return 'idle';
  if (uniquePool.length === 1) return uniquePool[0]!;

  // Relax the exclusion window progressively (all recent -> last 2 -> last 1) until candidates exist.
  for (let keep = Math.min(recentCues.length, 4); keep >= 1; keep -= 1) {
    const blocked = new Set(recentCues.slice(-keep));
    const fresh = uniquePool.filter((c) => !blocked.has(c));
    if (fresh.length > 0) {
      const idx = Math.floor(Math.max(0, Math.min(0.999999, random())) * fresh.length);
      return fresh[idx] ?? fresh[0]!;
    }
  }
  return pickCueFromPool(uniquePool, recentCues[recentCues.length - 1] ?? null, random);
}

export function diversifyCueChoice(
  preferredCue: CompanionCue,
  situationPool: readonly CompanionCue[],
  recentCues: readonly CompanionCue[] = [],
  random: () => number = Math.random,
): CompanionCue {
  if (recentCues.length === 0) return preferredCue;
  const recentWindow = SINGLE_CLIP_CUES.has(preferredCue) ? recentCues.slice(-4) : recentCues.slice(-3);
  if (!recentWindow.includes(preferredCue)) {
    return preferredCue;
  }
  const alternatives = [...new Set(situationPool)].filter((c) => c !== preferredCue);
  if (alternatives.length === 0) {
    return preferredCue;
  }
  return pickVariedCueFromPool(alternatives, recentCues, random);
}
