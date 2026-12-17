import { describe, expect, it } from 'vitest';
import {
  CompanionReplyStreamParser,
  DualChannelStreamParser,
  sanitizeForSpeech,
  splitEnglishWordToSyllables,
  stripIrodoriTags,
  tokenizeForBibibobo,
} from '../src/speechFilter.js';

describe('DualChannelStreamParser', () => {
  it('extracts mood cues, strips code fences and URLs, and splits sentences across chunks', () => {
    const parser = new DualChannelStreamParser();

    const first = parser.push('[mood:happy] Hello! Check https://docs.google.com/doc/1 for ');
    expect(first.moods).toEqual(['happy']);
    expect(first.displayText).toBe('Hello! Check https://docs.google.com/doc/1 for ');
    expect(first.speakableSentences).toEqual(['Hello!']);

    const second = parser.push('details.\n```ts\nconst secret = 42;\n```\nReady for tomorrow? See you soon');
    expect(second.speakableSentences).toEqual(['Check for details.', 'Ready for tomorrow?']);

    const flushed = parser.flush();
    expect(flushed).toEqual(['See you soon']);
  });

  it('splits multi-syllable English words when syllable splitter is enabled and keeps contractions intact', () => {
    expect(splitEnglishWordToSyllables('congratulations').length).toBeGreaterThanOrEqual(4);
    expect(splitEnglishWordToSyllables('cat')).toEqual(['cat']);

    const stock = tokenizeForBibibobo("I don't know congratulations", {
      splitEnglishSyllables: false,
    });
    expect(stock).toEqual(['I', 'dont', 'know', 'congratulations']);

    const syllabic = tokenizeForBibibobo("I don't know congratulations", {
      splitEnglishSyllables: true,
    });
    expect(syllabic.length).toBeGreaterThan(stock.length);
  });

  it('strips markdown formatting cleanly from speech text', () => {
    expect(sanitizeForSpeech('**Meeting** at [Calendar](https://calendar.google.com) `3pm`')).toBe(
      'Meeting at Calendar',
    );
  });
});

describe('Japanese, Irodori tags, and CompanionReplyStreamParser', () => {
  it('keeps pure-kana Japanese lines and handles split mood tags in DualChannelStreamParser', () => {
    const parser = new DualChannelStreamParser();
    const a = parser.push('[mo');
    const b = parser.push('od:happy] おはよう！カタカナ。');
    expect(a.moods).toEqual([]);
    expect(b.moods).toEqual(['happy']);
    expect(b.speakableSentences).toEqual(['おはよう！カタカナ。']);
    expect(tokenizeForBibibobo('おはよう', { splitEnglishSyllables: false })).toEqual([
      'お',
      'は',
      'よ',
      'う',
    ]);
  });

  it('preserves Irodori free-form and scoped tags when preserveIrodoriTags is enabled', () => {
    const raw = '[soft breathy giggle] ねえ、<whisper>ひみつだよ</whisper> <b>ok</b>';
    expect(sanitizeForSpeech(raw, { preserveIrodoriTags: true })).toBe(
      '[soft breathy giggle] ねえ、<whisper>ひみつだよ</whisper> ok',
    );
    expect(stripIrodoriTags('[cheerful]おはよう！<whisper>またね</whisper>')).toBe(
      'おはよう！またね',
    );
  });

  it('parses [mood], [SPEAK], [SUBTITLE], and suppresses chunk-split <memory_summary>', () => {
    const parser = new CompanionReplyStreamParser();
    const chunks = [
      '[mo',
      'od:happy]\n[SP',
      'EAK][cheerful]おはよう！',
      '<whisper>がんばろうね</whisper>[/SPE',
      'AK]\n[SUB',
      'TITLE]Morning! Let us do our best![/SUB',
      'TITLE]\n<memory_',
      'summary>User greeted Kotone [mood:neutral] in the morning.</memory_',
      'summary>',
    ];

    let display = '';
    const utterances: string[] = [];
    const moods: string[] = [];
    for (const chunk of chunks) {
      const delta = parser.push(chunk);
      display += delta.displayDelta;
      utterances.push(...delta.speakableUtterances);
      moods.push(...delta.moods);
    }
    const final = parser.flush();

    expect(moods).toEqual(['happy']);
    expect(display).toBe('Morning! Let us do our best!');
    expect(display).not.toContain('memory_summary');
    expect(display).not.toContain('User greeted');
    expect(utterances).toEqual(['[cheerful]おはよう！<whisper>がんばろうね</whisper>']);
    expect(final.mood).toBe('happy');
    expect(final.displayText).toBe('Morning! Let us do our best!');
    expect(final.memorySummary).toBe('User greeted Kotone [mood:neutral] in the morning.');
  });

  it('extracts chunk-split and mixed-case [cue:...] tags, drops unknown cues, and keeps [SPEAK]/[SUBTITLE] clean', () => {
    const parser = new CompanionReplyStreamParser();
    const chunks = [
      '[mood:happy]\n[cu',
      'e:piece]\n[CUE:Ter',
      'eru]\n[cue:secret_dance]\n',
      '[SPEAK][cheerful]えへへ、やったね！[/SPEAK]\n',
      '[SUBTITLE]Hehe, we did it![/SUBTITLE]\n<memory_summary>Ignored [cue:cry] tag.</memory_summary>',
    ];

    let display = '';
    const utterances: string[] = [];
    const cues: string[] = [];
    for (const chunk of chunks) {
      const delta = parser.push(chunk);
      display += delta.displayDelta;
      utterances.push(...delta.speakableUtterances);
      cues.push(...delta.cues);
    }
    const final = parser.flush();

    expect(cues).toEqual(['piece', 'tereru']);
    expect(final.cue).toBe('tereru');
    expect(display).toBe('Hehe, we did it!');
    expect(display).not.toContain('cue:');
    expect(display).not.toContain('secret_dance');
    expect(utterances).toEqual(['[cheerful]えへへ、やったね！']);
    expect(utterances.join(' ')).not.toContain('cue:');
    expect(utterances.join(' ')).not.toContain('secret_dance');
  });

  it('suppresses English-only text from companion speakableUtterances so TTS stays Japanese-only', () => {
    const parser1 = new CompanionReplyStreamParser();
    const d1 = parser1.push('Hello Producer, how are you doing today?');
    const f1 = parser1.flush();
    expect(d1.speakableUtterances).toEqual([]);
    expect(f1.speakableUtterances).toEqual([]);
    expect(f1.displayText).toBe('Hello Producer, how are you doing today?');

    const parser2 = new CompanionReplyStreamParser();
    const d2 = parser2.push('[SPEAK][cheerful]Hello there![/SPEAK][SUBTITLE]Hello there![/SUBTITLE]');
    const f2 = parser2.flush();
    expect(d2.speakableUtterances).toEqual([]);
    expect(f2.speakableUtterances).toEqual([]);
    expect(f2.displayText).toBe('Hello there!');
  });
});
