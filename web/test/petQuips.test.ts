import { describe, expect, it } from 'vitest';
import {
  IDOL_ROSTER,
  hasJapaneseText,
  isVoiceEmotionSuffix,
  stripIrodoriTags,
} from '@antigravity-space/shared';
import {
  BODY_POKE_QUIPS,
  HEAD_PAT_QUIPS,
  IDOL_ZONE_QUIPS,
  PET_QUIPS,
  pickNextPetQuip,
  pickNextZoneQuip,
} from '../src/avatar/petQuips.js';

const ASCII_LETTER_PATTERN = /[A-Za-z]/;
const LEADING_TAG_PATTERN = /^\[[^\]]+\]/;
const PRODUCER_ADDRESS_PATTERN = /プロデューサー(?:さま|さん|くん)?/g;
const NON_PRODUCER_TITLES = ['センパイ', 'Pっち'] as const;

function assertExactUserAddress(text: string, userAddress: string, label: string): void {
  expect(text, label).toContain(userAddress);
  for (const [match] of text.matchAll(PRODUCER_ADDRESS_PATTERN)) {
    expect(match, `${label} must not contain mismatched プロデューサー address`).toBe(userAddress);
  }
  for (const title of NON_PRODUCER_TITLES) {
    if (title !== userAddress) {
      expect(text, `${label} must not contain mismatched address ${title}`).not.toContain(title);
    }
  }
}

describe('pickNextPetQuip', () => {
  it('never picks the same line twice in a row and keeps all TTS lines in Japanese calling the user プロデューサー', () => {
    for (const line of PET_QUIPS) {
      expect(line.length).toBeGreaterThan(3);
      expect(line.length).toBeLessThanOrEqual(48);
      expect(hasJapaneseText(line)).toBe(true);
      expect(line).toContain('プロデューサー');
    }

    const fixed = pickNextPetQuip(2, () => 2 / PET_QUIPS.length);
    expect(fixed.index).not.toBe(2);
    expect(PET_QUIPS).toContain(fixed.text);
  });
});

describe('IDOL_ZONE_QUIPS and pickNextZoneQuip', () => {
  it('covers all 16 roster idols with valid emotion suffixes, tags, Japanese speech, and exact userAddress', () => {
    expect(IDOL_ROSTER).toHaveLength(16);
    expect(Object.keys(IDOL_ZONE_QUIPS).sort()).toEqual(IDOL_ROSTER.map((e) => e.idolId).sort());
    expect(IDOL_ZONE_QUIPS.fktn?.head).toBe(HEAD_PAT_QUIPS);
    expect(IDOL_ZONE_QUIPS.fktn?.body).toBe(BODY_POKE_QUIPS);

    for (const idol of IDOL_ROSTER) {
      const entry = IDOL_ZONE_QUIPS[idol.idolId];
      expect(entry, `missing quips for ${idol.idolId}`).toBeDefined();
      if (!entry) continue;

      const expectedCount = idol.idolId === 'fktn' ? 6 : 3;
      expect(entry.head, `${idol.idolId}.head`).toHaveLength(expectedCount);
      expect(entry.body, `${idol.idolId}.body`).toHaveLength(expectedCount);

      for (const zone of ['head', 'body'] as const) {
        const pool = entry[zone];
        const spokenSet = new Set<string>();
        for (const [idx, item] of pool.entries()) {
          const label = `${idol.idolId}.${zone}[${idx}]`;
          expect(isVoiceEmotionSuffix(item.emotion), `${label} emotion`).toBe(true);
          expect(item.spoken, `${label} leading tag`).toMatch(LEADING_TAG_PATTERN);
          expect(hasJapaneseText(item.spoken), `${label} Japanese text`).toBe(true);
          const spokenWithoutTagsAndAddress = stripIrodoriTags(item.spoken)
            .split(idol.userAddress)
            .join('');
          expect(
            ASCII_LETTER_PATTERN.test(spokenWithoutTagsAndAddress),
            `${label} no English outside tags`,
          ).toBe(false);
          assertExactUserAddress(item.spoken, idol.userAddress, `${label} spoken`);
          expect(item.subtitle.trim().length, `${label} subtitle`).toBeGreaterThan(0);
          assertExactUserAddress(item.subtitle, idol.userAddress, `${label} subtitle`);
          expect(item.styleCaption.trim().length, `${label} styleCaption`).toBeGreaterThan(4);
          spokenSet.add(item.spoken);
        }
        expect(spokenSet.size, `${idol.idolId}.${zone} distinct spoken lines`).toBe(pool.length);

        const next = pickNextZoneQuip(zone, 0, idol.idolId, () => 0);
        expect(next.index, `${idol.idolId}.${zone} no repeat`).not.toBe(0);
        expect(next.text).toBe(next.spoken);
        expect(isVoiceEmotionSuffix(next.emotion)).toBe(true);
        expect(next.spoken).toContain(idol.userAddress);
      }
    }
  });

  it('keeps Kotone-specific braids quip only on fktn and falls back cleanly for unknown idol IDs', () => {
    const fktnLines = [...HEAD_PAT_QUIPS, ...BODY_POKE_QUIPS];
    expect(
      fktnLines.some((q) => q.spoken.includes('三つ編み') || q.subtitle.toLowerCase().includes('braid')),
    ).toBe(true);

    for (const idol of IDOL_ROSTER) {
      if (idol.idolId === 'fktn') continue;
      const entry = IDOL_ZONE_QUIPS[idol.idolId];
      if (!entry) continue;
      for (const item of [...entry.head, ...entry.body]) {
        expect(item.spoken, `${idol.idolId} should not mention braids`).not.toContain('三つ編み');
        expect(item.subtitle.toLowerCase(), `${idol.idolId} should not mention braids`).not.toContain(
          'braid',
        );
      }
    }

    const head = pickNextZoneQuip('head', 0, 'fktn', () => 0);
    expect(head.index).toBe(1);
    expect(head.spoken).toContain('プロデューサー');

    for (const unknownId of ['custom-idol', 'toString']) {
      for (const zone of ['head', 'body'] as const) {
        const first = pickNextZoneQuip(zone, -1, unknownId, () => 0);
        const second = pickNextZoneQuip(zone, first.index, unknownId, () => 0);
        expect(second.index).not.toBe(first.index);
        expect(isVoiceEmotionSuffix(first.emotion)).toBe(true);
        expect(first.spoken).toMatch(LEADING_TAG_PATTERN);
        expect(hasJapaneseText(first.spoken)).toBe(true);
        expect(first.spoken).not.toContain('三つ編み');
        expect(first.subtitle.toLowerCase()).not.toContain('braid');
      }
    }
  });
});
