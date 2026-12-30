import {
  CLICK_ZONE_CUES,
  COMPANION_CUE_IDS,
  CORE_COMPANION_CUES,
  CUE_FALLBACK_CHAIN,
  MOOD_TO_DEFAULT_CUES,
  REACTION_CUE_POOLS,
  type AvatarClickZone,
  type CompanionCue,
  type ReactionCueSituation,
} from './cues.js';
import type { AvatarMood } from './types.js';

export const VOICE_EMOTION_SUFFIXES = ['', 'happy', 'excited', 'gentle', 'soft'] as const;
export type VoiceEmotionSuffix = (typeof VOICE_EMOTION_SUFFIXES)[number];

export interface IdolRosterEntry {
  readonly idolId: string;
  readonly cardId: string;
  readonly voiceId: string | null;
  readonly name: string;
  readonly shortName: string;
  readonly jpName: string;
  readonly zhName: string;
  readonly userAddress: string;
  readonly secondPerson: string | null;
  readonly defaultOutfit: string;
  readonly allowedCues: readonly CompanionCue[];
  readonly headCues: readonly CompanionCue[];
  readonly bodyCues: readonly CompanionCue[];
}

function withCore(...extras: readonly CompanionCue[]): readonly CompanionCue[] {
  return [...CORE_COMPANION_CUES, ...extras];
}

export const IDOL_ROSTER: readonly IdolRosterEntry[] = [
  {
    idolId: 'fktn',
    cardId: 'kotone-default',
    voiceId: 'kotone',
    name: 'Fujita Kotone',
    shortName: 'Kotone',
    jpName: '藤田ことね',
    zhName: '藤田琴音',
    userAddress: 'プロデューサー',
    secondPerson: null,
    defaultOutfit: 'Pastel windbreaker and yellow Spring tee',
    allowedCues: withCore(
      'koufun',
      'yaruki',
      'doya',
      'tereru',
      'piece',
      'kime',
      'ojigi',
      'angry',
      'akireru',
      'cry',
      'kuyashigaru',
      'kobiru',
      'yubisasi',
      'clap',
      'akubi',
      'tameiki',
      'komaru',
    ),
    headCues: ['tereru', 'glad', 'anshin'],
    bodyCues: ['odoroku', 'doya', 'piece', 'yaruki', 'kime', 'kobiru'],
  },
  {
    idolId: 'amao',
    cardId: 'idol-amao',
    voiceId: 'mao',
    name: 'Arimura Mao',
    shortName: 'Mao',
    jpName: '有村麻央',
    zhName: '有村麻央',
    userAddress: 'プロデューサー',
    secondPerson: 'キミ',
    defaultOutfit: 'Casual outfit (CASL)',
    allowedCues: withCore(
      'yaruki',
      'tereru',
      'ojigi',
      'angry',
      'akireru',
      'kuyashigaru',
      'yubisasi',
      'kohon',
      'clap',
      'kakutou',
      'komaru',
    ),
    headCues: ['tereru', 'odoroku', 'glad'],
    bodyCues: ['yaruki', 'kohon', 'henji', 'yubisasi', 'kakutou'],
  },
  {
    idolId: 'ttmr',
    cardId: 'idol-ttmr',
    voiceId: 'temari',
    name: 'Tsukimura Temari',
    shortName: 'Temari',
    jpName: '月村手毬',
    zhName: '月村手毬',
    userAddress: 'プロデューサー',
    secondPerson: null,
    defaultOutfit: 'Casual outfit (CASL)',
    allowedCues: withCore(
      'yaruki',
      'tereru',
      'angry',
      'akireru',
      'cry',
      'kuyashigaru',
      'yubisasi',
      'kohon',
      'akubi',
      'niramu',
      'komaru',
    ),
    headCues: ['tereru', 'odoroku', 'angry'],
    bodyCues: ['odoroku', 'kohon', 'akireru', 'niramu', 'yubisasi'],
  },
  {
    idolId: 'kcna',
    cardId: 'idol-kcna',
    voiceId: 'china',
    name: 'Kuramoto China',
    shortName: 'China',
    jpName: '倉本千奈',
    zhName: '仓本千奈',
    userAddress: '先生',
    secondPerson: null,
    defaultOutfit: 'Casual outfit (CASL)',
    allowedCues: withCore(
      'koufun',
      'yaruki',
      'doya',
      'tereru',
      'piece',
      'ojigi',
      'angry',
      'cry',
      'kuyashigaru',
      'kohon',
      'clap',
      'takawarai',
      'komaru',
    ),
    headCues: ['tereru', 'glad', 'anshin'],
    bodyCues: ['odoroku', 'doya', 'piece', 'yaruki', 'takawarai'],
  },
  {
    idolId: 'shro',
    cardId: 'idol-shro',
    voiceId: 'hiro',
    name: 'Shinosawa Hiro',
    shortName: 'Hiro',
    jpName: '篠澤広',
    zhName: '筱泽广',
    userAddress: 'プロデューサー',
    secondPerson: null,
    defaultOutfit: 'Casual outfit (CASL)',
    allowedCues: withCore(
      'tereru',
      'ojigi',
      'angry',
      'akireru',
      'clap',
      'akubi',
      'tanoshimu',
      'komaru',
    ),
    headCues: ['tereru', 'anshin', 'ask'],
    bodyCues: ['odoroku', 'ask', 'tanoshimu', 'glad', 'think'],
  },
  {
    idolId: 'hski',
    cardId: 'idol-hski',
    voiceId: 'saki',
    name: 'Hanami Saki',
    shortName: 'Saki',
    jpName: '花海咲季',
    zhName: '花海咲季',
    userAddress: 'プロデューサー',
    secondPerson: 'あなた',
    defaultOutfit: 'Hatsuboshi Academy uniform (SCHL-0000)',
    allowedCues: withCore(
      'koufun',
      'yaruki',
      'doya',
      'tereru',
      'ojigi',
      'angry',
      'akireru',
      'cry',
      'kuyashigaru',
      'yubisasi',
      'kohon',
      'takawarai',
      'komaru',
    ),
    headCues: ['tereru', 'odoroku', 'kohon'],
    bodyCues: ['doya', 'yaruki', 'yubisasi', 'takawarai', 'odoroku'],
  },
  {
    idolId: 'hume',
    cardId: 'idol-hume',
    voiceId: 'ume',
    name: 'Hanami Ume',
    shortName: 'Ume',
    jpName: '花海佑芽',
    zhName: '花海佑芽',
    userAddress: 'プロデューサーさん',
    secondPerson: null,
    defaultOutfit: 'Hatsuboshi Academy uniform (SCHL-0000)',
    allowedCues: withCore(
      'koufun',
      'yaruki',
      'doya',
      'tereru',
      'piece',
      'ojigi',
      'angry',
      'cry',
      'kuyashigaru',
      'kobiru',
      'yubisasi',
      'clap',
      'komaru',
    ),
    headCues: ['glad', 'tereru', 'koufun'],
    bodyCues: ['yaruki', 'doya', 'piece', 'koufun'],
  },
  {
    idolId: 'hrnm',
    cardId: 'idol-hrnm',
    voiceId: 'rinami',
    name: 'Himesaki Rinami',
    shortName: 'Rinami',
    jpName: '姫崎莉波',
    zhName: '姬崎莉波',
    userAddress: 'プロデューサーくん',
    secondPerson: 'きみ',
    defaultOutfit: 'Hatsuboshi Academy uniform (SCHL-0000)',
    allowedCues: withCore('yaruki', 'tereru', 'piece', 'ojigi', 'cry', 'kohon', 'clap', 'komaru'),
    headCues: ['tereru', 'glad', 'anshin'],
    bodyCues: ['odoroku', 'glad', 'clap', 'henji'],
  },
  {
    idolId: 'ssmk',
    cardId: 'idol-ssmk',
    voiceId: 'sumika',
    name: 'Shiun Sumika',
    shortName: 'Sumika',
    jpName: '紫雲清夏',
    zhName: '紫云清夏',
    userAddress: 'Pっち',
    secondPerson: null,
    defaultOutfit: 'Hatsuboshi Academy uniform (SCHL-0000)',
    allowedCues: withCore(
      'koufun',
      'yaruki',
      'doya',
      'tereru',
      'piece',
      'kime',
      'angry',
      'akireru',
      'kuyashigaru',
      'kobiru',
      'yubisasi',
      'clap',
      'akubi',
      'yarukinashi',
      'tanoshimu',
      'tameiki',
      'komaru',
    ),
    headCues: ['tereru', 'glad', 'odoroku'],
    bodyCues: ['piece', 'kime', 'doya', 'kobiru', 'tanoshimu'],
  },
  {
    idolId: 'kllj',
    cardId: 'idol-kllj',
    voiceId: 'lilja',
    name: 'Katsuragi Lilja',
    shortName: 'Lilja',
    jpName: '葛城リーリヤ',
    zhName: '葛城莉莉娅',
    userAddress: 'センパイ',
    secondPerson: null,
    defaultOutfit: 'Hatsuboshi Academy uniform (SCHL-0000)',
    allowedCues: withCore(
      'koufun',
      'yaruki',
      'tereru',
      'piece',
      'ojigi',
      'cry',
      'kuyashigaru',
      'clap',
      'komaru',
    ),
    headCues: ['tereru', 'odoroku', 'anshin'],
    bodyCues: ['odoroku', 'yaruki', 'glad', 'ojigi'],
  },
  {
    idolId: 'jsna',
    cardId: 'idol-jsna',
    voiceId: 'sena',
    name: 'Juo Sena',
    shortName: 'Sena',
    jpName: '十王星南',
    zhName: '十王星南',
    userAddress: 'プロデューサー',
    secondPerson: 'あなた',
    defaultOutfit: 'Hatsuboshi Academy uniform (SCHL-0000)',
    allowedCues: withCore(
      'yaruki',
      'doya',
      'tereru',
      'ojigi',
      'angry',
      'akireru',
      'kuyashigaru',
      'yubisasi',
      'kohon',
      'clap',
      'tameiki',
      'komaru',
    ),
    headCues: ['tereru', 'kohon', 'anshin'],
    bodyCues: ['doya', 'yubisasi', 'kohon', 'glad'],
  },
  {
    idolId: 'hmsz',
    cardId: 'idol-hmsz',
    voiceId: 'misuzu',
    name: 'Hataya Misuzu',
    shortName: 'Misuzu',
    jpName: '秦谷美鈴',
    zhName: '秦谷美铃',
    userAddress: 'プロデューサー',
    secondPerson: 'あなた',
    defaultOutfit: 'Hatsuboshi Academy uniform (SCHL-0000)',
    allowedCues: withCore('tereru', 'ojigi', 'angry', 'akireru', 'cry', 'clap', 'akubi', 'komaru'),
    headCues: ['anshin', 'tereru', 'glad'],
    bodyCues: ['odoroku', 'glad', 'akubi', 'anshin'],
  },
  {
    idolId: 'atbm',
    cardId: 'idol-atbm',
    voiceId: 'tsubame',
    name: 'Amaya Tsubame',
    shortName: 'Tsubame',
    jpName: '雨夜燕',
    zhName: '雨夜燕',
    userAddress: 'プロデューサー',
    secondPerson: '貴様',
    defaultOutfit: 'Hatsuboshi Academy uniform (SCHL-0000)',
    allowedCues: withCore(
      'yaruki',
      'doya',
      'angry',
      'akireru',
      'kuyashigaru',
      'yubisasi',
      'kohon',
      'takawarai',
    ),
    headCues: ['odoroku', 'kohon', 'no', 'angry'],
    bodyCues: ['doya', 'takawarai', 'yubisasi', 'kohon', 'yaruki'],
  },
  {
    idolId: 'nasr',
    cardId: 'idol-nasr',
    voiceId: 'asari',
    name: 'Neo Asari',
    shortName: 'Asari-sensei',
    jpName: '根緒亜紗里',
    zhName: '亚纱里老师',
    userAddress: 'プロデューサーくん',
    secondPerson: 'きみ',
    defaultOutfit: 'Faculty casual outfit (CASL-0000)',
    allowedCues: withCore(
      'koufun',
      'yaruki',
      'tereru',
      'piece',
      'ojigi',
      'akireru',
      'yubisasi',
      'kohon',
      'clap',
      'komaru',
    ),
    headCues: ['odoroku', 'tereru', 'glad'],
    bodyCues: ['odoroku', 'glad', 'clap', 'yubisasi'],
  },
  {
    idolId: 'krnh',
    cardId: 'idol-krnh',
    voiceId: 'rinha',
    name: 'Kaya Rinha',
    shortName: 'Rinha',
    jpName: '賀陽燐羽',
    zhName: '贺阳燐羽',
    userAddress: 'プロデューサー',
    secondPerson: 'あなた',
    defaultOutfit: 'Casual outfit (CASL)',
    allowedCues: withCore('yaruki', 'angry', 'akireru', 'kuyashigaru', 'yubisasi', 'kohon'),
    headCues: ['akireru', 'no', 'angry'],
    bodyCues: ['akireru', 'kohon', 'no', 'yubisasi'],
  },
  {
    idolId: 'hkne',
    cardId: 'idol-hkne',
    voiceId: null,
    name: 'Hiwatari Kanae',
    shortName: 'Kanae',
    jpName: '氷渡香名江',
    zhName: '冰渡香名江',
    userAddress: 'プロデューサーさん',
    secondPerson: 'あなた',
    defaultOutfit: 'Maid uniform (OTHR-0004)',
    allowedCues: withCore('yaruki', 'tereru', 'ojigi', 'akireru', 'kohon', 'clap', 'komaru'),
    headCues: ['odoroku', 'tereru', 'ojigi'],
    bodyCues: ['odoroku', 'ojigi', 'kohon', 'henji'],
  },
];

const IDOL_BY_ID = new Map<string, IdolRosterEntry>(IDOL_ROSTER.map((e) => [e.idolId, e]));
const IDOL_BY_CARD_ID = new Map<string, IdolRosterEntry>(IDOL_ROSTER.map((e) => [e.cardId, e]));
const IDOL_BY_VOICE_ID = new Map<string, IdolRosterEntry>(
  IDOL_ROSTER.filter((e): e is IdolRosterEntry & { readonly voiceId: string } => e.voiceId !== null).map(
    (e) => [e.voiceId, e],
  ),
);
const ALLOWED_CUE_SET_BY_ID = new Map<string, ReadonlySet<CompanionCue>>(
  IDOL_ROSTER.map((e) => [e.idolId, new Set(e.allowedCues)]),
);
const DEFAULT_CUSTOM_CUES: readonly CompanionCue[] = COMPANION_CUE_IDS.filter((c) => c !== 'sit');

const SUFFIX_SET = new Set<string>(VOICE_EMOTION_SUFFIXES);
const SUFFIX_PATTERN = /_(happy|excited|gentle|soft)$/;

export function isVoiceEmotionSuffix(value: string): value is VoiceEmotionSuffix {
  return SUFFIX_SET.has(value);
}

export function getIdolById(idolId: string | null | undefined): IdolRosterEntry | undefined {
  if (!idolId) return undefined;
  return IDOL_BY_ID.get(idolId.trim().toLowerCase());
}

export function getIdolByCardId(cardId: string | null | undefined): IdolRosterEntry | undefined {
  if (!cardId) return undefined;
  return IDOL_BY_CARD_ID.get(cardId.trim());
}

export function getIdolByVoiceId(voiceId: string | null | undefined): IdolRosterEntry | undefined {
  if (!voiceId) return undefined;
  const trimmed = voiceId.trim().toLowerCase();
  if (!trimmed) return undefined;
  return IDOL_BY_VOICE_ID.get(trimmed) ?? IDOL_BY_VOICE_ID.get(trimmed.replace(SUFFIX_PATTERN, ''));
}

export function getIdolVoiceBase(
  card: { readonly id?: string; readonly idolId?: string; readonly voiceId?: string | null } | null | undefined,
  fallbackIdolId?: string | null,
): string | null | undefined {
  if (card && card.voiceId !== undefined) {
    return card.voiceId;
  }
  const entry =
    getIdolById(card?.idolId) ??
    getIdolByCardId(card?.id) ??
    getIdolById(fallbackIdolId);
  return entry ? entry.voiceId : undefined;
}

export function getAllowedCuesForIdol(idolId: string | null | undefined): readonly CompanionCue[] {
  const entry = getIdolById(idolId);
  return entry ? entry.allowedCues : DEFAULT_CUSTOM_CUES;
}

export function getClickZoneCuesForIdol(
  idolId: string | null | undefined,
  zone: AvatarClickZone,
): readonly CompanionCue[] {
  const entry = getIdolById(idolId);
  if (!entry) return CLICK_ZONE_CUES[zone];
  return zone === 'head' ? entry.headCues : entry.bodyCues;
}

export function getMoodCuesForIdol(
  idolId: string | null | undefined,
  mood: AvatarMood,
): readonly CompanionCue[] {
  const entry = getIdolById(idolId);
  if (!entry) return MOOD_TO_DEFAULT_CUES[mood];
  const allowed = ALLOWED_CUE_SET_BY_ID.get(entry.idolId);
  if (!allowed) return MOOD_TO_DEFAULT_CUES[mood];
  const filtered = MOOD_TO_DEFAULT_CUES[mood].filter((c) => allowed.has(c));
  return filtered.length > 0 ? filtered : ['henji', 'yes', 'idle'];
}

export function sanitizeCueForIdol(
  idolId: string | null | undefined,
  cue: CompanionCue,
  mood: AvatarMood = 'neutral',
): CompanionCue {
  const entry = getIdolById(idolId);
  if (!entry) return cue;
  const allowed = ALLOWED_CUE_SET_BY_ID.get(entry.idolId);
  if (!allowed || allowed.has(cue)) return cue;
  const fallbacks = CUE_FALLBACK_CHAIN[cue];
  if (fallbacks) {
    for (const candidate of fallbacks) {
      if (allowed.has(candidate)) return candidate;
    }
  }
  return getMoodCuesForIdol(entry.idolId, mood)[0] ?? 'idle';
}

export function getSituationCuePoolForIdol(
  idolId: string | null | undefined,
  situation: ReactionCueSituation,
  fallbackMood: AvatarMood = 'neutral',
): CompanionCue[] {
  const basePool = REACTION_CUE_POOLS[situation];
  const allowed = idolId ? ALLOWED_CUE_SET_BY_ID.get(idolId) : undefined;
  if (!allowed) return [...basePool];
  const filtered = basePool.filter((cue) => allowed.has(cue));
  if (filtered.length >= 2) return filtered;
  const moodExtras = getMoodCuesForIdol(idolId, fallbackMood).filter(
    (cue) => cue !== 'idle' && !filtered.includes(cue),
  );
  const combined = [...filtered, ...moodExtras];
  return combined.length > 0 ? combined : ['henji', 'yes'];
}

const EXCITED_CUES = new Set<CompanionCue>([
  'koufun',
  'yaruki',
  'doya',
  'kime',
  'piece',
  'takawarai',
  'kakutou',
]);
const HAPPY_CUES = new Set<CompanionCue>(['glad', 'clap', 'bye', 'kobiru', 'tereru', 'tanoshimu']);
const GENTLE_CUES = new Set<CompanionCue>(['think', 'ask', 'anshin', 'komaru']);
const SOFT_CUES = new Set<CompanionCue>([
  'sad',
  'cry',
  'ojigi',
  'kuyashigaru',
  'akubi',
  'tameiki',
  'yarukinashi',
]);

const SUFFIX_FALLBACK_ORDER: Readonly<Record<VoiceEmotionSuffix, readonly VoiceEmotionSuffix[]>> = {
  '': [''],
  happy: ['happy', 'excited', ''],
  excited: ['excited', 'happy', ''],
  gentle: ['gentle', 'soft', ''],
  soft: ['soft', 'gentle', ''],
};

export function getEmotionSuffixForTurn(
  mood: AvatarMood,
  cue: CompanionCue | null,
): VoiceEmotionSuffix {
  if (cue && EXCITED_CUES.has(cue)) return 'excited';
  if (cue && SOFT_CUES.has(cue)) return 'soft';
  if (cue && GENTLE_CUES.has(cue)) return 'gentle';
  if (cue && HAPPY_CUES.has(cue)) return 'happy';
  if (mood === 'happy') return 'happy';
  if (mood === 'thinking') return 'gentle';
  if (mood === 'apologetic') return 'soft';
  return '';
}

export function resolveVoiceVariant(
  baseVoiceId: string | null | undefined,
  suffix: VoiceEmotionSuffix,
  availableVoices?: readonly string[],
): string {
  const base = baseVoiceId?.trim() ?? '';
  if (!base) return '';
  if (!availableVoices || availableVoices.length === 0) {
    return suffix ? `${base}_${suffix}` : base;
  }
  const available = new Set(availableVoices);
  for (const candidateSuffix of SUFFIX_FALLBACK_ORDER[suffix]) {
    const candidate = candidateSuffix ? `${base}_${candidateSuffix}` : base;
    if (available.has(candidate)) return candidate;
  }
  return base;
}

export function resolveVoiceForEmotion(
  baseVoiceId: string | null | undefined,
  mood: AvatarMood,
  cue: CompanionCue | null,
  availableVoices?: readonly string[],
): string {
  const base = baseVoiceId?.trim() ?? '';
  if (!base) return '';
  return resolveVoiceVariant(base, getEmotionSuffixForTurn(mood, cue), availableVoices);
}

export function resolveConfiguredVoiceForRequest(
  configuredVoice: string,
  requestedVoice: string | undefined,
  availableVoices?: readonly string[],
): string {
  const cfg = configuredVoice.trim();
  if (!cfg) return '';
  const req = requestedVoice?.trim() ?? '';
  if (!req || req === cfg) return cfg;
  if (req.startsWith(`${cfg}_`)) {
    const suffix = req.slice(cfg.length + 1);
    if (isVoiceEmotionSuffix(suffix)) {
      return resolveVoiceVariant(cfg, suffix, availableVoices);
    }
    if (!availableVoices || availableVoices.length === 0 || availableVoices.includes(req)) {
      return req;
    }
    return cfg;
  }
  return cfg;
}

export function getVoicesForBase(
  baseVoiceId: string | null | undefined,
  availableVoices: readonly string[],
): string[] {
  const base = baseVoiceId?.trim() ?? '';
  if (!base) return [];
  const root = base.replace(SUFFIX_PATTERN, '');
  return availableVoices.filter((v) => v === root || v.startsWith(`${root}_`));
}
