import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  COMPANION_CUE_IDS,
  CUE_LABELS,
  CharacterProfileSchema,
  IDOL_ROSTER,
  REACTION_CUE_POOLS,
  diversifyCueChoice,
  getAllowedCuesForIdol,
  getClickZoneCuesForIdol,
  getEmotionSuffixForTurn,
  getIdolByCardId,
  getIdolById,
  getIdolByVoiceId,
  getIdolVoiceBase,
  getMoodCuesForIdol,
  getSituationCuePoolForIdol,
  getVoicesForBase,
  resolveConfiguredVoiceForRequest,
  resolveVoiceForEmotion,
  resolveVoiceVariant,
  sanitizeCueForIdol,
  type AvatarMood,
  type ReactionCueSituation,
} from '../src/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const libraryPath = resolve(here, '../../third_party/gakumas-stage/library.json');

describe('IDOL_ROSTER', () => {
  it('matches all 16 3D characters in gakumas-stage library.json with unique IDs', () => {
    const library = JSON.parse(readFileSync(libraryPath, 'utf8')) as {
      idols: Array<{ id: string; name: string }>;
    };
    expect(IDOL_ROSTER).toHaveLength(16);
    expect(IDOL_ROSTER.map((e) => e.idolId)).toEqual(library.idols.map((e) => e.id));

    const cardIds = new Set(IDOL_ROSTER.map((e) => e.cardId));
    expect(cardIds.size).toBe(16);

    const voiceIds = IDOL_ROSTER.map((e) => e.voiceId).filter((v): v is string => v !== null);
    expect(voiceIds).toHaveLength(15);
    expect(new Set(voiceIds).size).toBe(15);
  });

  it('keeps Fujita Kotone cardId as kotone-default for existing history', () => {
    const fktn = getIdolById('fktn');
    expect(fktn?.cardId).toBe('kotone-default');
    expect(fktn?.voiceId).toBe('kotone');
    expect(fktn?.userAddress).toBe('プロデューサー');
    expect(getIdolByCardId('kotone-default')?.idolId).toBe('fktn');
    expect(getIdolByVoiceId('kotone_happy')?.idolId).toBe('fktn');
  });

  it('assigns local voices to nasr and krnh while keeping hkne unvoiced', () => {
    expect(getIdolById('nasr')?.voiceId).toBe('asari');
    expect(getIdolById('krnh')?.voiceId).toBe('rinha');
    expect(getIdolByVoiceId('asari_excited')?.idolId).toBe('nasr');
    expect(getIdolByVoiceId('rinha_gentle')?.idolId).toBe('krnh');
    expect(getIdolById('hkne')?.voiceId).toBeNull();
  });

  it('uses verified canon Producer addresses and second-person pronouns', () => {
    expect(getIdolById('fktn')?.userAddress).toBe('プロデューサー');
    expect(getIdolById('ssmk')?.userAddress).toBe('Pっち');
    expect(getIdolById('kcna')?.userAddress).toBe('先生');
    expect(getIdolById('kllj')?.userAddress).toBe('センパイ');
    expect(getIdolById('hume')?.userAddress).toBe('プロデューサーさん');
    expect(getIdolById('hrnm')?.userAddress).toBe('プロデューサーくん');
    expect(getIdolById('nasr')?.userAddress).toBe('プロデューサーくん');
    expect(getIdolById('hkne')?.userAddress).toBe('プロデューサーさん');
    expect(getIdolById('atbm')?.secondPerson).toBe('貴様');
    expect(getIdolById('amao')?.secondPerson).toBe('キミ');
    expect(getIdolById('hrnm')?.secondPerson).toBe('きみ');
    expect(getIdolById('hski')?.secondPerson).toBe('あなた');
    expect(getIdolById('jsna')?.secondPerson).toBe('あなた');
    expect(getIdolById('hmsz')?.secondPerson).toBe('あなた');
  });
});

describe('per-character motion rules', () => {
  it('defines labels for all 35 cues and keeps every idol click and mood pool inside allowedCues', () => {
    expect(COMPANION_CUE_IDS).toHaveLength(35);
    const valid = new Set(COMPANION_CUE_IDS);
    for (const cue of COMPANION_CUE_IDS) {
      expect(CUE_LABELS[cue]).toBeTruthy();
    }
    const moods: AvatarMood[] = ['neutral', 'happy', 'thinking', 'surprised', 'apologetic'];
    for (const entry of IDOL_ROSTER) {
      const allowed = new Set(entry.allowedCues);
      expect(allowed.size).toBe(entry.allowedCues.length);
      expect(allowed.has('sit')).toBe(false);
      for (const cue of entry.allowedCues) expect(valid.has(cue)).toBe(true);
      expect(entry.headCues.length).toBeGreaterThanOrEqual(3);
      expect(entry.bodyCues.length).toBeGreaterThanOrEqual(4);
      for (const cue of [...entry.headCues, ...entry.bodyCues]) {
        expect(allowed.has(cue)).toBe(true);
      }
      for (const mood of moods) {
        const pool = getMoodCuesForIdol(entry.idolId, mood);
        expect(pool.length).toBeGreaterThan(0);
        for (const cue of pool) expect(allowed.has(cue)).toBe(true);
      }
    }
  });

  it('gates kime and signature dedicated cues strictly to their owners', () => {
    const ownersOf = (cue: (typeof COMPANION_CUE_IDS)[number]) =>
      IDOL_ROSTER.filter((e) => e.allowedCues.includes(cue)).map((e) => e.idolId);
    expect(ownersOf('kime')).toEqual(['fktn', 'ssmk']);
    expect(ownersOf('takawarai')).toEqual(['kcna', 'hski', 'atbm']);
    expect(ownersOf('niramu')).toEqual(['ttmr']);
    expect(ownersOf('yarukinashi')).toEqual(['ssmk']);
    expect(ownersOf('tanoshimu')).toEqual(['shro', 'ssmk']);
    expect(ownersOf('kakutou')).toEqual(['amao']);
    expect(ownersOf('tameiki')).toEqual(['fktn', 'ssmk', 'jsna']);
  });

  it('blocks piece and kobiru for Tsubame and remaps them to allowed in-character cues', () => {
    const tsubameAllowed = new Set(getAllowedCuesForIdol('atbm'));
    expect(tsubameAllowed.has('piece')).toBe(false);
    expect(tsubameAllowed.has('kobiru')).toBe(false);
    expect(tsubameAllowed.has('kime')).toBe(false);
    expect(tsubameAllowed.has('takawarai')).toBe(true);
    expect(tsubameAllowed.has(sanitizeCueForIdol('atbm', 'piece', 'happy'))).toBe(true);
    expect(tsubameAllowed.has(sanitizeCueForIdol('atbm', 'kobiru', 'happy'))).toBe(true);
    expect(tsubameAllowed.has(sanitizeCueForIdol('atbm', 'sit', 'neutral'))).toBe(true);
    expect(getClickZoneCuesForIdol('atbm', 'body')).not.toContain('piece');
    expect(getClickZoneCuesForIdol('atbm', 'body')).not.toContain('kobiru');
    expect(getClickZoneCuesForIdol('fktn', 'body')).toContain('piece');
    // Unknown/custom card keeps requested cue.
    expect(sanitizeCueForIdol('custom-idol', 'piece', 'happy')).toBe('piece');
  });

  it('builds non-empty in-character situation cue pools for all 16 idols and diversifies repeated cues', () => {
    const situations = Object.keys(REACTION_CUE_POOLS) as ReactionCueSituation[];
    expect(situations.length).toBeGreaterThanOrEqual(8);
    for (const entry of IDOL_ROSTER) {
      const allowed = new Set(entry.allowedCues);
      for (const situation of situations) {
        const pool = getSituationCuePoolForIdol(entry.idolId, situation, 'neutral');
        expect(pool.length, `${entry.idolId} ${situation}`).toBeGreaterThanOrEqual(2);
        for (const cue of pool) {
          expect(allowed.has(cue), `${entry.idolId} ${situation} ${cue}`).toBe(true);
        }
      }
    }

    // Back-to-back repeated cue gets diversified to another allowed cue in the pool.
    const fktnGoalPool = getSituationCuePoolForIdol('fktn', 'goal_done', 'happy');
    const c1 = diversifyCueChoice('clap', fktnGoalPool, [], () => 0);
    const c2 = diversifyCueChoice('clap', fktnGoalPool, [c1], () => 0);
    const c3 = diversifyCueChoice('clap', fktnGoalPool, [c1, c2], () => 0);
    expect(new Set([c1, c2, c3]).size).toBe(3);
  });
});

describe('voice emotion resolution', () => {
  it('maps moods and cues to expected emotion suffixes', () => {
    expect(getEmotionSuffixForTurn('neutral', 'idle')).toBe('');
    expect(getEmotionSuffixForTurn('happy', null)).toBe('happy');
    expect(getEmotionSuffixForTurn('happy', 'yaruki')).toBe('excited');
    expect(getEmotionSuffixForTurn('thinking', null)).toBe('gentle');
    expect(getEmotionSuffixForTurn('apologetic', 'ojigi')).toBe('soft');
  });

  it('falls back to the nearest available preset when a suffix is missing', () => {
    const hiroVoices = ['hiro', 'hiro_happy', 'hiro_gentle', 'hiro_soft'];
    expect(resolveVoiceVariant('hiro', 'excited', hiroVoices)).toBe('hiro_happy');
    expect(resolveVoiceForEmotion('hiro', 'happy', 'koufun', hiroVoices)).toBe('hiro_happy');
    expect(resolveVoiceVariant('hiro', 'soft', ['hiro'])).toBe('hiro');
    expect(resolveVoiceForEmotion(null, 'happy', 'glad', hiroVoices)).toBe('');
  });

  it('honors emotion overrides for base voices while keeping pinned presets and blocking stale voices', () => {
    const loaded = ['kotone', 'kotone_excited', 'saki', 'saki_soft', 'hiro', 'hiro_happy'];
    expect(resolveConfiguredVoiceForRequest('kotone', 'kotone_excited', loaded)).toBe('kotone_excited');
    expect(resolveConfiguredVoiceForRequest('hiro', 'hiro_excited', loaded)).toBe('hiro_happy');
    expect(resolveConfiguredVoiceForRequest('saki_soft', 'saki_happy', loaded)).toBe('saki_soft');
    expect(resolveConfiguredVoiceForRequest('saki', 'kotone_excited', loaded)).toBe('saki');
    expect(resolveConfiguredVoiceForRequest('', 'kotone_happy', loaded)).toBe('');
  });

  it('resolves card voice bases and groups presets per speaker', () => {
    expect(getIdolVoiceBase({ id: 'idol-hski' })).toBe('saki');
    expect(getIdolVoiceBase({ id: 'idol-nasr' })).toBe('asari');
    expect(getIdolVoiceBase({ id: 'idol-krnh' })).toBe('rinha');
    expect(getIdolVoiceBase({ id: 'idol-hkne' })).toBeNull();
    expect(getIdolVoiceBase({ id: 'idol-nasr', voiceId: 'custom_asari' })).toBe('custom_asari');
    expect(getIdolVoiceBase({ id: 'custom-card' })).toBeUndefined();
    expect(getVoicesForBase('saki_soft', ['saki', 'saki_soft', 'sena'])).toEqual(['saki', 'saki_soft']);
  });
});

describe('CharacterProfileSchema', () => {
  it('accepts optional idolId and nullable voiceId', () => {
    const parsed = CharacterProfileSchema.parse({
      id: 'idol-nasr',
      name: 'Neo Asari',
      idolId: 'nasr',
      voiceId: null,
      description: 'Teacher',
      personality: 'Warm',
      scenario: 'Office',
      firstMessage: 'おはよう',
      messageExample: '',
      systemPrompt: '',
      postHistoryInstructions: '',
      authorsNote: '',
      authorsNoteEnabled: false,
      updatedAt: new Date(0).toISOString(),
    });
    expect(parsed.idolId).toBe('nasr');
    expect(parsed.voiceId).toBeNull();
  });
});
