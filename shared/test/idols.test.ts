import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CharacterProfileSchema,
  IDOL_ROSTER,
  getEmotionSuffixForTurn,
  getIdolByCardId,
  getIdolById,
  getIdolByVoiceId,
  getIdolVoiceBase,
  getVoicesForBase,
  resolveConfiguredVoiceForRequest,
  resolveVoiceForEmotion,
  resolveVoiceVariant,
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
    expect(voiceIds).toHaveLength(13);
    expect(new Set(voiceIds).size).toBe(13);
  });

  it('keeps Fujita Kotone cardId as kotone-default for existing history', () => {
    const fktn = getIdolById('fktn');
    expect(fktn?.cardId).toBe('kotone-default');
    expect(fktn?.voiceId).toBe('kotone');
    expect(fktn?.userAddress).toBe('プロデューサー');
    expect(getIdolByCardId('kotone-default')?.idolId).toBe('fktn');
    expect(getIdolByVoiceId('kotone_happy')?.idolId).toBe('fktn');
  });

  it('marks nasr, krnh, and hkne as having no local voice sample', () => {
    for (const id of ['nasr', 'krnh', 'hkne']) {
      expect(getIdolById(id)?.voiceId).toBeNull();
    }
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
    expect(getIdolVoiceBase({ id: 'idol-nasr' })).toBeNull();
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
