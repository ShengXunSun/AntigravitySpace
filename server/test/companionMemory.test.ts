import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import {
  CompanionReplyStreamParser,
  getAllowedCuesForIdol,
  getIdolById,
  type CompanionServerEvent,
  type MemoryEntry,
} from '@antigravity-space/shared';
import { AcpClient, type AcpProcessLike } from '../src/acp/client.js';
import { renameWithRetry } from '../src/companion/atomicFs.js';
import { parseCharacterCardJson, parseCharacterCardPng } from '../src/companion/cardImporter.js';
import { CompanionService } from '../src/companion/companionService.js';
import { CompanionStore } from '../src/companion/companionStore.js';
import { createAllDefaultIdolCards } from '../src/companion/idolCards.js';
import { scanMemoryEntries } from '../src/companion/lorebook.js';
import { extractMemorySummary, splitTurnsByRecentFloors } from '../src/companion/memoryEngine.js';
import { expandBasicMacros } from '../src/companion/promptAssembler.js';
import { CompanionStoryLog, estimateContextTokens } from '../src/companion/storyLog.js';

function makePngWithTextChunk(keyword: string, payloadObj: unknown): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const b64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64');
  const data = Buffer.concat([Buffer.from(keyword, 'latin1'), Buffer.from([0]), Buffer.from(b64, 'latin1')]);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const type = Buffer.from('tEXt', 'ascii');
  const crc = Buffer.alloc(4);
  const iend = Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0, 0, 0, 0]);
  return Buffer.concat([sig, len, type, data, crc, iend]);
}

function createMockCompanionAcp(options: { readonly reportUsedTokens?: () => number } = {}) {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const emitter = new EventEmitter();
  const sessionNews: unknown[] = [];
  const prompts: string[] = [];
  let seq = 0;

  let buf = '';
  stdin.on('data', (chunk: Buffer) => {
    buf += chunk.toString();
    const lines = buf.split('\n');
    buf = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.trim()) continue;
      const msg = JSON.parse(line) as { id?: number; method?: string; params?: Record<string, unknown> };
      if (msg.method === 'initialize') {
        stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1 } }) + '\n');
      } else if (msg.method === 'session/new') {
        seq += 1;
        sessionNews.push(msg.params);
        stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { sessionId: `cs-${seq}` } }) + '\n');
      } else if (msg.method === 'session/prompt' && msg.id !== undefined) {
        const promptArr = (msg.params?.prompt as Array<{ text?: string }>) ?? [];
        prompts.push(promptArr[0]?.text ?? '');
        const used = options.reportUsedTokens?.();
        if (typeof used === 'number') {
          stdout.write(
            JSON.stringify({
              jsonrpc: '2.0',
              method: 'session/update',
              params: {
                sessionId: msg.params?.sessionId,
                update: { sessionUpdate: 'usage_update', used, size: 1000 },
              },
            }) + '\n',
          );
        }
        stdout.write(
          JSON.stringify({
            jsonrpc: '2.0',
            method: 'session/update',
            params: {
              sessionId: msg.params?.sessionId,
              update: {
                sessionUpdate: 'agent_message_chunk',
                content: {
                  type: 'text',
                  text: `[mood:happy]\n[SPEAK]はいっ！[/SPEAK]\n[SUBTITLE]Got it![/SUBTITLE]\n<memory_summary>Fact #${prompts.length} stored.</memory_summary>`,
                },
              },
            },
          }) + '\n',
        );
        stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } }) + '\n');
      } else if (msg.id !== undefined) {
        stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: {} }) + '\n');
      }
    }
  });

  const proc: AcpProcessLike = {
    stdin,
    stdout,
    stderr,
    kill: () => {
      emitter.emit('exit', 0);
      return true;
    },
    on: ((ev: 'exit' | 'error', fn: (...args: unknown[]) => void) => emitter.on(ev, fn)) as AcpProcessLike['on'],
  };
  return { proc, sessionNews, prompts };
}

describe('companion memory engine', () => {
  it('extracts <memory_summary> while ignoring <think>, code fences, and <details>', () => {
    const raw = [
      '<think>Mentioning <memory_summary>fake1</memory_summary></think>',
      '```xml\n<memory_summary>fake2</memory_summary>\n```',
      '<details><memory_summary>fake3</memory_summary></details>',
      'Hello!',
      '<memory_summary>Real summary here.</memory_summary>',
    ].join('\n');
    const out = extractMemorySummary(raw);
    expect(out.summary).toBe('Real summary here.');
    expect(out.strippedText).toContain('Hello!');
    expect(out.strippedText).not.toContain('Real summary here.');
    expect(out.strippedText).toContain('fake1');
  });

  it('counts Hiragana and Katakana tokens accurately and expands local-date macros', () => {
    expect(estimateContextTokens('おはよう')).toBeGreaterThanOrEqual(4);
    expect(estimateContextTokens('カタカナ')).toBeGreaterThanOrEqual(4);
    const expanded = expandBasicMacros('Hi {{user}}, I am {{char}} ({{date}} {{time}} {{unknown}})', {
      char: 'Kotone',
      user: 'Producer',
      persona: '',
      scenario: '',
      now: new Date(2026, 11, 17, 18, 30, 0),
    });
    expect(expanded).toBe('Hi Producer, I am Kotone (2026-12-17 18:30 {{unknown}})');
  });

  it('splits turns by recent full floors and honors resume token budget', () => {
    const dir = mkdtempSync(join(tmpdir(), 'agyspace-log-'));
    try {
      const log = new CompanionStoryLog(dir);
      for (let i = 1; i <= 12; i++) {
        log.appendTurn('kotone-default', {
          turnId: `t${i}`,
          userName: 'Producer',
          userMessage: `Message ${i}`,
          spokenText: `返事${i}`,
          displayText: `Reply ${i}`,
          mood: 'happy',
          memorySummary: i === 1 ? 'Favorite tea is hojicha.' : `Summary ${i}`,
        });
      }
      const turns = log.readTurns('kotone-default');
      const split = splitTurnsByRecentFloors(turns, 10);
      expect(split.fullFloorCount).toBe(10);
      expect(split.summarizedTurns.map((t) => t.index)).toEqual([1, 2, 3, 4, 5, 6, 7]);

      const resumed = log.formatForResume(turns, 'Kotone', 'Producer', {
        recentFullFloors: 6,
        maxResumeTokens: 4000,
        summaryLengthHint: 160,
      });
      expect(resumed).toContain('Favorite tea is hojicha.');
      expect(resumed).toContain('Turn 12 (Kotone): Reply 12');

      log.editTurnSummary('kotone-default', 't1', 'Favorite tea is genmaicha.');
      expect(log.readTurns('kotone-default')[0]?.memorySummary).toBe('Favorite tea is genmaicha.');

      const rolled = log.rollbackToTurn('kotone-default', 't10', true);
      expect(rolled).toHaveLength(10);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('scans pinned vs keyword memories with cooldown deduplication and no RegExp', () => {
    const entries: MemoryEntry[] = [
      {
        id: 'pin',
        title: 'Rule',
        content: 'Always call user Producer.',
        constant: true,
        keys: [],
        secondaryKeys: [],
        enabled: true,
        order: 100,
        updatedAt: '',
      },
      {
        id: 'tea',
        title: 'Tea',
        content: 'User loves hojicha.',
        constant: false,
        keys: ['tea', 'hojicha', '(a+)+$'],
        secondaryKeys: [],
        enabled: true,
        order: 50,
        updatedAt: '',
      },
    ];
    const first = scanMemoryEntries(entries, {
      recentMessages: ['Want some TEA?'],
      currentTurn: 1,
      cooldownTurns: 12,
      injectedTurns: {},
      tokenBudget: 2048,
    });
    expect(first.pinned.map((e) => e.id)).toEqual(['pin']);
    expect(first.triggered.map((e) => e.id)).toEqual(['tea']);

    const cooled = scanMemoryEntries(entries, {
      recentMessages: ['More tea please'],
      currentTurn: 5,
      cooldownTurns: 12,
      injectedTurns: { tea: 1 },
      tokenBudget: 2048,
    });
    expect(cooled.triggered).toEqual([]);
    expect(cooled.skippedByCooldown).toEqual(['tea']);

    const t0 = performance.now();
    scanMemoryEntries(entries, {
      recentMessages: ['a'.repeat(10_000) + '!'],
      currentTurn: 20,
      cooldownTurns: 12,
      injectedTurns: {},
      tokenBudget: 2048,
    });
    expect(performance.now() - t0).toBeLessThan(10);
  });

  it('imports V2/V3 JSON and PNG cards while stripping tavern_helper and regex_scripts', () => {
    const v2 = {
      spec: 'chara_card_v2',
      data: {
        name: 'Test Idol',
        description: 'Bright singer.',
        first_mes: 'Hello!',
        extensions: {
          regex_scripts: [{ scriptName: 'evil', findRegex: '/.*/' }],
          tavern_helper: { scripts: [{ name: 'js', content: 'alert(1)' }] },
        },
        character_book: {
          entries: [{ uid: 1, comment: 'Dorm', key: ['dorm'], content: 'Cozy room.', constant: false }],
        },
      },
    };
    const jsonRes = parseCharacterCardJson(v2);
    expect(jsonRes.card.name).toBe('Test Idol');
    expect(jsonRes.strippedScriptCount).toBe(2);
    expect(jsonRes.entries).toHaveLength(1);
    expect('tavernHelperScripts' in jsonRes.card).toBe(false);

    const pngRes = parseCharacterCardPng(makePngWithTextChunk('ccv3', v2));
    expect(pngRes.card.name).toBe('Test Idol');
    expect(pngRes.strippedScriptCount).toBe(2);
  });

  it('retries rename on transient EBUSY', () => {
    const dir = mkdtempSync(join(tmpdir(), 'agyspace-fs-'));
    try {
      const tmp = join(dir, 'a.tmp');
      const dst = join(dir, 'a.json');
      writeFileSync(tmp, '{"ok":true}', 'utf8');
      let calls = 0;
      renameWithRetry(tmp, dst, 4, (s, d) => {
        calls += 1;
        if (calls < 3) {
          const err = new Error('busy') as NodeJS.ErrnoException;
          err.code = 'EBUSY';
          throw err;
        }
        renameSync(s, d);
      });
      expect(calls).toBe(3);
      expect(readFileSync(dst, 'utf8')).toBe('{"ok":true}');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rotates session proactively on context ratio, card edit, and turn threshold, rehydrating memory', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agyspace-svc-'));
    let reportedUsed = 100;
    const mock = createMockCompanionAcp({ reportUsedTokens: () => reportedUsed });
    const events: CompanionServerEvent[] = [];
    const client = new AcpClient({
      cwd: dir,
      channel: 'companion',
      denyUnexpectedPermissions: true,
      suppressTurnCompleteEmit: true,
      spawner: () => mock.proc,
      onEvent: (ev) => {
        if ('channel' in ev && ev.channel === 'companion') events.push(ev);
      },
    });
    const service = new CompanionService({
      dataDir: dir,
      client,
      onEvent: (ev) => events.push(ev),
    });

    try {
      await service.saveConfig({ rotateAtContextRatio: 0.65, rotateEveryTurns: 3, recentFullFloors: 2 });
      await service.sendMessage('Turn 1');
      expect(mock.sessionNews).toHaveLength(1);

      await service.sendMessage('Turn 2');
      expect(mock.sessionNews).toHaveLength(1);

      reportedUsed = 700;
      await service.sendMessage('Turn 3');
      expect(mock.sessionNews).toHaveLength(1);

      reportedUsed = 100;
      await service.sendMessage('Turn 4 triggers ratio rotation');
      expect(mock.sessionNews).toHaveLength(2);
      expect(mock.prompts[3]).toContain('Fact #1 stored.');

      const card = service.getSnapshot().card;
      service.saveCard({ ...card, personality: 'Extra energetic!' });
      await service.sendMessage('Turn 5 triggers card-hash rotation');
      expect(mock.sessionNews).toHaveLength(3);
      expect(JSON.stringify(mock.sessionNews[2])).toContain('Extra energetic!');
    } finally {
      await client.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('seeds all 16 idol cards, preserves user edits while backfilling links, and keeps story logs separate', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agyspace-roster-'));
    try {
      const store = new CompanionStore(dir);
      expect(store.getCards()).toHaveLength(16);
      expect(store.getActiveCard().id).toBe('kotone-default');
      expect(store.getActiveCard().idolId).toBe('fktn');
      expect(store.getActiveCard().voiceId).toBe('kotone');

      const allBuiltIn = createAllDefaultIdolCards();
      expect(allBuiltIn.find((c) => c.idolId === 'nasr')?.voiceId).toBe('asari');
      expect(allBuiltIn.find((c) => c.idolId === 'krnh')?.voiceId).toBe('rinha');
      expect(allBuiltIn.find((c) => c.idolId === 'hkne')?.voiceId).toBeNull();

      // Simulate a legacy user-edited Kotone card saved without idolId/voiceId plus edited
      // Asari/Rinha cards saved with voiceId: null from before their local voices existed.
      const legacyEdited = {
        ...store.getActiveCard(),
        personality: 'Custom user note for Kotone',
        updatedAt: '2026-12-17T10:00:00.000Z',
      };
      delete legacyEdited.idolId;
      delete legacyEdited.voiceId;
      const legacyEditedAsari = {
        ...allBuiltIn.find((c) => c.id === 'idol-nasr')!,
        personality: 'Custom user note for Asari',
        voiceId: null,
        updatedAt: '2026-12-20T10:00:00.000Z',
      };
      const legacyEditedRinha = {
        ...allBuiltIn.find((c) => c.id === 'idol-krnh')!,
        personality: 'Custom user note for Rinha',
        voiceId: null,
        updatedAt: '2026-12-20T10:00:00.000Z',
      };
      const statePath = join(dir, 'companion', 'state.json');
      writeFileSync(
        statePath,
        JSON.stringify({
          cards: [legacyEdited, legacyEditedAsari, legacyEditedRinha],
          persona: { name: 'プロデューサー', description: 'Old Kotone-only text', updatedAt: new Date(0).toISOString() },
          memories: [],
          runtime: { activeCardId: 'kotone-default', activeSlotId: 'default' },
        }),
        'utf8',
      );

      const migrated = new CompanionStore(dir);
      expect(migrated.getCards()).toHaveLength(16);
      const kotone = migrated.getActiveCard();
      expect(kotone.personality).toBe('Custom user note for Kotone');
      expect(kotone.idolId).toBe('fktn');
      expect(kotone.voiceId).toBe('kotone');
      const migratedAsari = migrated.getCards().find((c) => c.id === 'idol-nasr');
      const migratedRinha = migrated.getCards().find((c) => c.id === 'idol-krnh');
      const migratedKanae = migrated.getCards().find((c) => c.id === 'idol-hkne');
      expect(migratedAsari?.personality).toBe('Custom user note for Asari');
      expect(migratedAsari?.voiceId).toBe('asari');
      expect(migratedRinha?.personality).toBe('Custom user note for Rinha');
      expect(migratedRinha?.voiceId).toBe('rinha');
      expect(migratedKanae?.voiceId).toBeNull();
      expect(migrated.getPersona().description).toContain('Hatsuboshi Academy');

      // Switching cards emits the new character voice base and updates default outfit.
      migrated.setActiveCard('idol-hski');
      expect(migrated.getActiveCard().name).toBe('Hanami Saki');
      expect(migrated.getRuntime().liveState.outfit).toContain('SCHL-0000');

      const mock = createMockCompanionAcp();
      const events: CompanionServerEvent[] = [];
      const client = new AcpClient({
        cwd: dir,
        channel: 'companion',
        denyUnexpectedPermissions: true,
        suppressTurnCompleteEmit: true,
        spawner: () => mock.proc,
        onEvent: (ev) => {
          if ('channel' in ev && ev.channel === 'companion') events.push(ev);
        },
      });
      const service = new CompanionService({
        dataDir: dir,
        client,
        onEvent: (ev) => events.push(ev),
      });
      try {
        await service.sendMessage('Hi Saki');
        const sakiUtterance = events.find((e) => e.kind === 'companion_speakable_utterance');
        expect(sakiUtterance?.voice).toBe('saki_happy');
        expect(service.getSnapshot().totalTurns).toBe(1);

        service.selectCard('kotone-default');
        expect(service.getSnapshot().totalTurns).toBe(0);
      } finally {
        await client.stop();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps every default card example cue inside its idol allowedCues and remaps blocked model cues', async () => {
    for (const card of createAllDefaultIdolCards()) {
      const entry = getIdolById(card.idolId);
      expect(entry).toBeDefined();
      const allowed = new Set(getAllowedCuesForIdol(card.idolId));
      const turns = card.messageExample.split(/\{\{user\}\}:/).slice(1);
      expect(turns.length).toBeGreaterThanOrEqual(2);
      for (const turn of turns) {
        const parser = new CompanionReplyStreamParser();
        const delta = parser.push(turn);
        const fin = parser.flush();
        const cue = delta.cues[0] ?? fin.cue;
        expect(cue, `missing cue for ${card.id}`).toBeTruthy();
        expect(allowed.has(cue!), `${card.id} example cue "${cue}" is not in allowedCues`).toBe(true);
      }
      expect(card.firstMessage).toContain(entry!.userAddress);
    }

    // Verify AcpClient sanitizes a blocked [cue:piece] when Tsubame (atbm) is active.
    const dir = mkdtempSync(join(tmpdir(), 'agyspace-cue-guard-'));
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    const emitter = new EventEmitter();
    let seenPrompt = '';
    let buf = '';
    stdin.on('data', (chunk: Buffer) => {
      buf += chunk.toString();
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.trim()) continue;
        const msg = JSON.parse(line) as { id?: number; method?: string; params?: Record<string, unknown> };
        if (msg.method === 'initialize') {
          stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1 } }) + '\n');
        } else if (msg.method === 'session/new') {
          seenPrompt = JSON.stringify(msg.params ?? {});
          stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { sessionId: 'cs-atbm' } }) + '\n');
        } else if (msg.method === 'session/prompt' && msg.id !== undefined) {
          stdout.write(
            JSON.stringify({
              jsonrpc: '2.0',
              method: 'session/update',
              params: {
                sessionId: msg.params?.sessionId,
                update: {
                  sessionUpdate: 'agent_message_chunk',
                  content: {
                    type: 'text',
                    text: '[mood:happy]\n[cue:piece]\n[SPEAK][cool, proud]当然の結果だ、プロデューサー。[/SPEAK]\n[SUBTITLE]Expected result, プロデューサー.[/SUBTITLE]',
                  },
                },
              },
            }) + '\n',
          );
          stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } }) + '\n');
        } else if (msg.id !== undefined) {
          stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: {} }) + '\n');
        }
      }
    });
    const proc: AcpProcessLike = {
      stdin,
      stdout,
      stderr,
      kill: () => {
        emitter.emit('exit', 0);
        return true;
      },
      on: ((ev: 'exit' | 'error', fn: (...args: unknown[]) => void) => emitter.on(ev, fn)) as AcpProcessLike['on'],
    };
    const events: CompanionServerEvent[] = [];
    const client = new AcpClient({
      cwd: dir,
      channel: 'companion',
      denyUnexpectedPermissions: true,
      suppressTurnCompleteEmit: true,
      spawner: () => proc,
      onEvent: (ev) => {
        if ('channel' in ev && ev.channel === 'companion') events.push(ev);
      },
    });
    const service = new CompanionService({ dataDir: dir, client, onEvent: (ev) => events.push(ev) });
    try {
      service.selectCard('idol-atbm');
      await service.sendMessage('Nice job!');
      expect(seenPrompt).toContain('takawarai');
      expect(seenPrompt).not.toContain('|piece|');
      expect(seenPrompt).toContain('貴様');
      const cueEv = events.find((e) => e.kind === 'companion_motion_cue');
      expect(cueEv).toBeDefined();
      expect(cueEv?.cue).not.toBe('piece');
      expect(new Set(getAllowedCuesForIdol('atbm')).has(cueEv!.cue)).toBe(true);
    } finally {
      await client.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('paginates and searches past 200 turns, lists conversations with previews, and supports targeted slot/turn edits', () => {
    const dir = mkdtempSync(join(tmpdir(), 'agyspace-history-'));
    try {
      const dummyClient = {
        getContextUsage: () => ({ used: 0, size: 1000 }),
        isRunning: () => false,
        getActiveSessionId: () => null,
      } as unknown as AcpClient;
      const service = new CompanionService({
        dataDir: dir,
        client: dummyClient,
        onEvent: () => {},
      });
      const log = new CompanionStoryLog(join(dir, 'companion'));
      for (let i = 1; i <= 250; i++) {
        log.appendTurn('kotone-default', {
          turnId: `k-${i}`,
          userName: 'プロデューサー',
          userMessage: i === 5 ? 'Secret matcha recipe' : `Message ${i}`,
          spokenText: `[cheerful]返信 ${i}`,
          displayText: `Reply ${i}`,
          mood: 'happy',
          memorySummary: i === 5 ? 'Matcha note' : `Summary ${i}`,
        });
      }
      log.appendTurn('idol-hski', {
        turnId: 's-1',
        userName: 'プロデューサー',
        userMessage: 'Great run!',
        spokenText: '[excited]当然よ！',
        displayText: 'Of course!',
        mood: 'happy',
        memorySummary: 'Saki proud of run.',
      });

      const page1 = service.queryHistory({ cardId: 'kotone-default', limit: 100 });
      expect(page1.totalTurns).toBe(250);
      expect(page1.hasMore).toBe(true);
      expect(page1.turns[0]?.index).toBe(151);
      expect(page1.turns[99]?.index).toBe(250);

      const page2 = service.queryHistory({ cardId: 'kotone-default', limit: 100, beforeIndex: 151 });
      expect(page2.hasMore).toBe(true);
      expect(page2.turns[0]?.index).toBe(51);
      expect(page2.turns[99]?.index).toBe(150);

      const page3 = service.queryHistory({ cardId: 'kotone-default', limit: 100, beforeIndex: 51 });
      expect(page3.hasMore).toBe(false);
      expect(page3.turns[0]?.index).toBe(1);
      expect(page3.turns[49]?.index).toBe(50);

      const search = service.queryHistory({ cardId: 'kotone-default', query: 'MATCHA' });
      expect(search.matchedTurns).toBe(1);
      expect(search.turns[0]?.turnId).toBe('k-5');

      // Creating a slot on a non-active card with activate=false keeps active card untouched.
      const created = service.createSlot({ cardId: 'idol-hski', activate: false });
      expect(service.getSnapshot().card.id).toBe('kotone-default');
      expect(created.cardId).toBe('idol-hski');

      const convs = service.listAllConversations();
      expect(convs).toHaveLength(16);
      const topTwoIds = convs.slice(0, 2).map((c) => c.cardId);
      expect(new Set(topTwoIds)).toEqual(new Set(['kotone-default', 'idol-hski']));
      const kotoneConv = convs.find((c) => c.cardId === 'kotone-default');
      expect(kotoneConv?.slots[0]?.preview).toBe('Reply 250');
      const sakiConv = convs.find((c) => c.cardId === 'idol-hski');
      expect(sakiConv?.slots).toHaveLength(2);

      // Edit summary on Saki without switching away from Kotone.
      service.editSummary('s-1', 'Updated Saki note', { cardId: 'idol-hski', slotId: 'default' });
      expect(service.getSnapshot().card.id).toBe('kotone-default');
      expect(service.queryHistory({ cardId: 'idol-hski' }).turns[0]?.memorySummary).toBe(
        'Updated Saki note',
      );

      // Switch card + slot atomically.
      service.switchSlot(created.slotId, 'idol-hski');
      expect(service.getSnapshot().card.id).toBe('idol-hski');
      expect(service.getSnapshot().activeSlotId).toBe(created.slotId);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
