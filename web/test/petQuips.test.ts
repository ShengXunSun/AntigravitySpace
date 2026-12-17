import { describe, expect, it } from 'vitest';
import {
  BODY_POKE_QUIPS,
  HEAD_PAT_QUIPS,
  PET_QUIPS,
  pickNextPetQuip,
  pickNextZoneQuip,
} from '../src/avatar/petQuips.js';

const JA_PATTERN = /[\u3040-\u309f\u30a0-\u30ff\u4e00-\u9fff]/;

describe('pickNextPetQuip', () => {
  it('never picks the same line twice in a row and keeps all TTS lines in Japanese calling the user プロデューサー', () => {
    for (const line of PET_QUIPS) {
      expect(line.length).toBeGreaterThan(3);
      expect(line.length).toBeLessThanOrEqual(48);
      expect(JA_PATTERN.test(line)).toBe(true);
      expect(line).toContain('プロデューサー');
    }

    for (const item of [...HEAD_PAT_QUIPS, ...BODY_POKE_QUIPS]) {
      expect(JA_PATTERN.test(item.spoken)).toBe(true);
      expect(item.spoken).toMatch(/^\[[^\]]+\]/);
      expect(item.spoken).toContain('プロデューサー');
      expect(item.subtitle).toContain('プロデューサー');
      expect(item.styleCaption.length).toBeGreaterThan(4);
      expect(item.voice).toMatch(/^kotone(_[a-z]+)?$/);
    }

    const fixed = pickNextPetQuip(2, () => 2 / PET_QUIPS.length);
    expect(fixed.index).not.toBe(2);
    expect(PET_QUIPS).toContain(fixed.text);

    const head = pickNextZoneQuip('head', 0, () => 0);
    expect(head.index).toBe(1);
    expect(head.spoken).toContain('プロデューサー');
  });
});
