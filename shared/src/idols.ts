import type { CompanionCue } from './cues.js';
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
  readonly defaultOutfit: string;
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
    defaultOutfit: 'Pastel windbreaker and yellow Spring tee',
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
    defaultOutfit: 'Casual outfit (CASL)',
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
    defaultOutfit: 'Casual outfit (CASL)',
  },
  {
    idolId: 'kcna',
    cardId: 'idol-kcna',
    voiceId: 'china',
    name: 'Kuramoto China',
    shortName: 'China',
    jpName: '倉本千奈',
    zhName: '仓本千奈',
    userAddress: 'プロデューサーさま',
    defaultOutfit: 'Casual outfit (CASL)',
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
    defaultOutfit: 'Casual outfit (CASL)',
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
    defaultOutfit: 'Hatsuboshi Academy uniform (SCHL-0000)',
  },
  {
    idolId: 'hume',
    cardId: 'idol-hume',
    voiceId: 'ume',
    name: 'Hanami Ume',
    shortName: 'Ume',
    jpName: '花海佑芽',
    zhName: '花海佑芽',
    userAddress: 'プロデューサー',
    defaultOutfit: 'Hatsuboshi Academy uniform (SCHL-0000)',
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
    defaultOutfit: 'Hatsuboshi Academy uniform (SCHL-0000)',
  },
  {
    idolId: 'ssmk',
    cardId: 'idol-ssmk',
    voiceId: 'sumika',
    name: 'Shiun Sumika',
    shortName: 'Sumika',
    jpName: '紫雲清夏',
    zhName: '紫云清夏',
    userAddress: 'プロデューサー',
    defaultOutfit: 'Hatsuboshi Academy uniform (SCHL-0000)',
  },
  {
    idolId: 'kllj',
    cardId: 'idol-kllj',
    voiceId: 'lilja',
    name: 'Katsuragi Lilja',
    shortName: 'Lilja',
    jpName: '葛城リーリヤ',
    zhName: '葛城莉莉娅',
    userAddress: 'プロデューサーさん',
    defaultOutfit: 'Hatsuboshi Academy uniform (SCHL-0000)',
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
    defaultOutfit: 'Hatsuboshi Academy uniform (SCHL-0000)',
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
    defaultOutfit: 'Hatsuboshi Academy uniform (SCHL-0000)',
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
    defaultOutfit: 'Hatsuboshi Academy uniform (SCHL-0000)',
  },
  {
    idolId: 'nasr',
    cardId: 'idol-nasr',
    voiceId: null,
    name: 'Neo Asari',
    shortName: 'Asari-sensei',
    jpName: '根緒亜紗里',
    zhName: '亚纱里老师',
    userAddress: 'プロデューサーくん',
    defaultOutfit: 'Faculty casual outfit (CASL-0000)',
  },
  {
    idolId: 'krnh',
    cardId: 'idol-krnh',
    voiceId: null,
    name: 'Kaya Rinha',
    shortName: 'Rinha',
    jpName: '賀陽燐羽',
    zhName: '贺阳燐羽',
    userAddress: 'プロデューサー',
    defaultOutfit: 'Casual outfit (CASL)',
  },
  {
    idolId: 'hkne',
    cardId: 'idol-hkne',
    voiceId: null,
    name: 'Hiwatari Kanae',
    shortName: 'Kanae',
    jpName: '氷渡香名江',
    zhName: '冰渡香名江',
    userAddress: 'プロデューサー',
    defaultOutfit: 'Maid uniform (OTHR-0004)',
  },
];

const IDOL_BY_ID = new Map<string, IdolRosterEntry>(IDOL_ROSTER.map((e) => [e.idolId, e]));
const IDOL_BY_CARD_ID = new Map<string, IdolRosterEntry>(IDOL_ROSTER.map((e) => [e.cardId, e]));
const IDOL_BY_VOICE_ID = new Map<string, IdolRosterEntry>(
  IDOL_ROSTER.filter((e): e is IdolRosterEntry & { readonly voiceId: string } => e.voiceId !== null).map(
    (e) => [e.voiceId, e],
  ),
);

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

const EXCITED_CUES = new Set<CompanionCue>(['koufun', 'yaruki', 'doya', 'kime', 'piece']);
const HAPPY_CUES = new Set<CompanionCue>(['glad', 'clap', 'bye', 'kobiru', 'tereru']);
const GENTLE_CUES = new Set<CompanionCue>(['think', 'ask', 'anshin']);
const SOFT_CUES = new Set<CompanionCue>(['sad', 'cry', 'ojigi', 'kuyashigaru', 'akubi']);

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
