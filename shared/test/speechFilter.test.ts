import { describe, expect, it } from 'vitest';
import {
  CompanionReplyStreamParser,
  sanitizeForSpeech,
  splitSpokenChunks,
  stripIrodoriTags,
} from '../src/speechFilter.js';

describe('Japanese, Irodori tags, and CompanionReplyStreamParser', () => {
  it('strips markdown formatting cleanly from speech text', () => {
    expect(sanitizeForSpeech('**Meeting** at [Calendar](https://calendar.google.com) `3pm`')).toBe(
      'Meeting at Calendar',
    );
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

  it('parses chunk-split [style:...] captions, clamps length, ignores them inside <memory_summary>, and strips from output', () => {
    const parser = new CompanionReplyStreamParser();
    const chunks = [
      '[mood:happy]\n[cue:tereru]\n[st',
      'yle:少し照れて慌てつつ、最後は小さくやさしく感謝する話し方。]\n',
      '[SPEAK][shy, flustered]も、もうっ、プロデューサー！[/SPEAK]\n',
      '[SUBTITLE]H-hey, プロデューサー![/SUBTITLE]\n',
      '<memory_summary>Keep [style:ignored inside memory] untouched.</memory_summary>',
    ];

    const styles: string[] = [];
    let display = '';
    const utterances: string[] = [];
    for (const chunk of chunks) {
      const delta = parser.push(chunk);
      styles.push(...delta.styleCaptions);
      display += delta.displayDelta;
      utterances.push(...delta.speakableUtterances);
    }
    const final = parser.flush();

    expect(styles).toEqual(['少し照れて慌てつつ、最後は小さくやさしく感謝する話し方。']);
    expect(final.styleCaption).toBe('少し照れて慌てつつ、最後は小さくやさしく感謝する話し方。');
    expect(display).toBe('H-hey, プロデューサー!');
    expect(utterances).toEqual(['[shy, flustered]も、もうっ、プロデューサー！']);
    expect(final.memorySummary).toContain('[style:ignored inside memory]');
    expect(sanitizeForSpeech('[style:bright and fast]おはよう！')).toBe('おはよう！');
  });

  it('splits long Japanese dialogue on sentence boundaries while preserving delivery tags and text', () => {
    expect(splitSpokenChunks('[cheerful] 短い挨拶だよ！', 260)).toEqual(['[cheerful] 短い挨拶だよ！']);
    expect(splitSpokenChunks('[cheerful]   ', 260)).toEqual([]);

    const s1 = 'おはよう、プロデューサー！今日はとってもいい天気だね。';
    const s2 = '午前中のレッスンも、午後からのミーティングも、一緒にがんばろうね！';
    const s3 = '無理しすぎないで、ちゃんと休憩も取ってよ？';
    const full = `[cheerful, animated] ${s1}${s2}${s3}`;
    const chunks = splitSpokenChunks(full, 65);
    expect(chunks.length).toBeGreaterThanOrEqual(3);
    for (const chunk of chunks) {
      expect(chunk.startsWith('[cheerful, animated] ')).toBe(true);
      expect(chunk.length).toBeLessThanOrEqual(65);
    }
    const rejoined = chunks.map((c) => stripIrodoriTags(c)).join('');
    expect(rejoined).toBe(`${s1}${s2}${s3}`);

    const noPunct = `[soft] ${'あ'.repeat(180)}`;
    const hardChunks = splitSpokenChunks(noPunct, 60);
    expect(hardChunks.length).toBeGreaterThanOrEqual(4);
    expect(hardChunks.map((c) => stripIrodoriTags(c)).join('')).toBe('あ'.repeat(180));
  });
});
