import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { SpaceStore, type SpaceSnapshot } from '@daily-space/core';
import {
  COMPANION_CUE_IDS,
  IDOL_ROSTER,
  getAllowedCuesForIdol,
  hasJapaneseText,
  stripIrodoriTags,
  type ServerEvent,
} from '@antigravity-space/shared';
import type { AcpProcessLike } from '../src/acp/client.js';
import {
  buildGoalReactionContext,
  buildGoalReactionPrompt,
  buildTemplateGoalReaction,
  generateGoalReaction,
} from '../src/companion/goalReaction.js';
import { createDefaultIdolCard } from '../src/companion/idolCards.js';
import type { BackgroundPromptRunner } from '../src/companion/reminderSpeech.js';
import { createSpaceMcpHandler } from '../src/mcp/spaceMcp.js';
import { SpaceService } from '../src/space/spaceService.js';
import { startBridgeServer, type ReminderNotifyPayload } from '../src/ws/gateway.js';

function createFakeAcpProc(replyForPrompt: (prompt: string) => { text?: string; error?: string }) {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const emitter = new EventEmitter();
  let seq = 0;
  let buf = '';
  const prompts: string[] = [];

  stdin.on('data', (chunk: Buffer) => {
    buf += chunk.toString();
    const lines = buf.split('\n');
    buf = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.trim()) continue;
      const msg = JSON.parse(line) as {
        id?: number;
        method?: string;
        params?: { sessionId?: string; prompt?: Array<{ text?: string }> };
      };
      if (msg.method === 'initialize') {
        stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1 } }) + '\n');
      } else if (msg.method === 'session/new') {
        seq += 1;
        stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { sessionId: `s-${seq}` } }) + '\n');
      } else if (msg.method === 'session/list') {
        stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { sessions: [] } }) + '\n');
      } else if (msg.method === 'session/close' || msg.method === 'session/set_config_option') {
        stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: {} }) + '\n');
      } else if (msg.method === 'session/prompt') {
        const sid = msg.params?.sessionId ?? `s-${seq}`;
        const text = msg.params?.prompt?.map((p) => p.text ?? '').join('') ?? '';
        prompts.push(text);
        const outcome = replyForPrompt(text);
        if (outcome.error) {
          stdout.write(
            JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: outcome.error } }) + '\n',
          );
        } else {
          stdout.write(
            JSON.stringify({
              jsonrpc: '2.0',
              method: 'session/update',
              params: {
                sessionId: sid,
                update: {
                  sessionUpdate: 'agent_message_chunk',
                  content: { type: 'text', text: outcome.text ?? '' },
                },
              },
            }) + '\n',
          );
          stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } }) + '\n');
        }
      }
    }
  });

  const proc: AcpProcessLike = Object.assign(emitter, {
    stdin,
    stdout,
    stderr,
    kill: () => {
      emitter.emit('exit', 0);
      return true;
    },
  });
  return { proc, prompts };
}

async function waitFor<T>(fn: () => T | undefined | false, timeoutMs = 5000): Promise<T> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const val = fn();
    if (val) return val;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('Timed out waiting for condition');
}

async function buildSampleGoalSnapshot(dir: string): Promise<SpaceSnapshot> {
  const store = new SpaceStore(dir);
  await store.mutate({
    kind: 'update_settings',
    settings: { timezone: 'UTC', tempUnit: 'C', locationName: 'Tokyo', latitude: 35.68, longitude: 139.76 },
  });
  await store.mutate({
    kind: 'upsert_goal',
    goal: {
      id: 'g-main',
      title: 'Finish AntigravitySpace v2.6',
      priority: 'high',
      status: 'done',
      targetDate: '2026-12-20',
      notes: 'Persistent goals with celebrations',
    },
  });
  await store.mutate({
    kind: 'upsert_goal',
    goal: {
      id: 'g-next',
      title: 'Record custom voice pack',
      priority: 'medium',
      status: 'active',
      notes: 'Add missing 3 characters',
    },
  });
  await store.mutate({
    kind: 'upsert_goal',
    goal: {
      id: 'g-future',
      title: 'Mobile sync companion',
      priority: 'low',
      status: 'future',
      targetDate: '2027-02-01',
      notes: 'Android companion later',
    },
  });
  await store.mutate({
    kind: 'upsert_block',
    date: '2026-12-19',
    block: {
      id: 'b1',
      startTime: '16:00',
      endTime: '17:00',
      title: 'Final QA sweep',
      instruction: 'Verify build',
      status: 'planned',
      goalId: 'g-main',
    },
  });
  await store.saveCache({
    schemaVersion: 1,
    weather: {
      locationName: 'Tokyo',
      latitude: 35.68,
      longitude: 139.76,
      temperatureC: 11,
      apparentTemperatureC: 9,
      highC: 14,
      lowC: 5,
      weatherCode: 0,
      conditionLabel: 'Clear sky',
      icon: 'sun',
      windSpeedKmh: 8,
      humidityPercent: 45,
      isDay: true,
      fetchedAt: '2026-12-19T14:30:00Z',
      stale: false,
    },
    news: { fetchedAt: null, headlines: [], errors: [] },
  });
  return store.getSnapshot({ date: '2026-12-19', now: new Date('2026-12-19T15:00:00Z') });
}

async function callMcpTool(
  handler: ReturnType<typeof createSpaceMcpHandler>,
  name: string,
  args: Record<string, unknown>,
) {
  const reqBody = JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name, arguments: args },
  });
  const req = new PassThrough() as unknown as Parameters<typeof handler>[0];
  req.method = 'POST';
  req.headers = {};
  let resBody = '';
  const res = {
    writeHead: () => {},
    end: (chunk?: string) => {
      resBody += chunk ?? '';
    },
  } as unknown as Parameters<typeof handler>[1];
  const p = handler(req, res);
  (req as unknown as PassThrough).end(reqBody);
  await p;
  return JSON.parse(resBody) as {
    result: { isError?: boolean; content: Array<{ text: string }>; structuredContent?: SpaceSnapshot };
  };
}

describe('Persistent goals, MCP tools, and goal celebration reactions', () => {
  it('provides distinct, canon, strictly Japanese templates for all 16 idols across goal_done (remaining and allCleared) and goal_future', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agyspace-greact-tpl-'));
    try {
      const snap = await buildSampleGoalSnapshot(dir);
      const validCues = new Set<string>(COMPANION_CUE_IDS);
      expect(IDOL_ROSTER).toHaveLength(16);

      const doneMoreCtx = buildGoalReactionContext({
        snapshot: snap,
        goalId: 'g-main',
        previousStatus: 'active',
        action: 'goal_done',
        now: new Date('2026-12-19T15:00:00Z'),
      })!;
      const doneAllCtx = {
        ...doneMoreCtx,
        counts: { ...doneMoreCtx.counts, activeCount: 0, allActiveCleared: true },
        topRemainingActiveGoals: [],
      };
      const futureCtx = buildGoalReactionContext({
        snapshot: snap,
        goalId: 'g-future',
        previousStatus: 'active',
        action: 'goal_future',
        now: new Date('2026-12-19T15:00:00Z'),
      })!;
      const jpSnap: SpaceSnapshot = {
        ...snap,
        goals: snap.goals.map((g) => (g.id === 'g-main' ? { ...g, title: 'ボイス設定完了' } : g)),
      };
      const jpCtx = buildGoalReactionContext({
        snapshot: jpSnap,
        goalId: 'g-main',
        previousStatus: 'active',
        action: 'goal_done',
        now: new Date('2026-12-19T15:00:00Z'),
      })!;

      const doneMoreLines = new Set<string>();
      const doneAllLines = new Set<string>();
      const futureLines = new Set<string>();

      for (const idol of IDOL_ROSTER) {
        const card = createDefaultIdolCard(idol.idolId);
        const allowed = new Set<string>(getAllowedCuesForIdol(idol.idolId));

        for (const [label, ctx, bucket] of [
          ['doneMore', doneMoreCtx, doneMoreLines],
          ['doneAll', doneAllCtx, doneAllLines],
          ['future', futureCtx, futureLines],
        ] as const) {
          const res = buildTemplateGoalReaction(ctx, card, 'en');
          const stripped = stripIrodoriTags(res.spokenText);
          expect(hasJapaneseText(stripped), `${idol.idolId} ${label} Japanese`).toBe(true);
          expect(stripped, `${idol.idolId} ${label} userAddress`).toContain(idol.userAddress);
          const withoutAddr = stripped.replaceAll(idol.userAddress, '');
          expect(
            /[A-Za-z]/.test(withoutAddr),
            `${idol.idolId} ${label} no raw ASCII: ${stripped}`,
          ).toBe(false);
          expect(validCues.has(res.cue), `${idol.idolId} ${label} valid cue`).toBe(true);
          expect(allowed.has(res.cue), `${idol.idolId} ${label} allowed cue ${res.cue}`).toBe(true);
          expect(res.subtitle).toContain(ctx.goal.title);
          expect(res.spokenChunks.length).toBeGreaterThan(0);
          bucket.add(stripped);
        }

        const jpRes = buildTemplateGoalReaction(jpCtx, card, 'zh');
        expect(stripIrodoriTags(jpRes.spokenText)).toContain('「ボイス設定完了」');
        expect(jpRes.subtitle).toContain('ボイス設定完了');
      }

      expect(doneMoreLines.size).toBe(16);
      expect(doneAllLines.size).toBe(16);
      expect(futureLines.size).toBe(16);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('builds full-context goal prompts, sanitizes disallowed cues, and exposes persistent goal MCP tools', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agyspace-greact-mcp-'));
    try {
      const snap = await buildSampleGoalSnapshot(dir);
      const ctx = buildGoalReactionContext({
        snapshot: snap,
        goalId: 'g-main',
        previousStatus: 'active',
        action: 'goal_done',
        now: new Date('2026-12-19T15:00:00Z'),
      })!;
      expect(ctx.linkedBlockTitles).toEqual(['Final QA sweep']);
      expect(ctx.topRemainingActiveGoals[0]?.title).toBe('Record custom voice pack');
      expect(ctx.spaceSummary).toContain('<-- JUST COMPLETED');
      expect(ctx.spaceSummary).toContain('Mobile sync companion');
      expect(ctx.spaceSummary).toContain('Clear sky');

      const prompt = buildGoalReactionPrompt({
        context: ctx,
        card: createDefaultIdolCard('atbm'),
        subtitleLanguage: 'en',
      });
      expect(prompt).toContain('CELEBRATION!');
      expect(prompt).toContain('Persistent goals with celebrations');
      expect(prompt).toContain('Record custom voice pack');

      const allowedAtbm = new Set<string>(getAllowedCuesForIdol('atbm'));
      const runner: BackgroundPromptRunner = {
        runSerializedBackgroundPrompt: async (_p, opts) => {
          expect(opts?.disableMcp).toBe(true);
          expect(opts?.reuseSession).toBe(false);
          expect(opts?.thoughtLevel).toBe('low');
          return {
            output:
              '[mood:happy]\n[cue:piece]\n[style:威厳をもって祝う。]\n[SPEAK][excited, energetic] 見事だプロデューサー！よく成し遂げたな、祝杯を挙げよ！[/SPEAK]\n[SUBTITLE]Splendid, プロデューサー! Well accomplished![/SUBTITLE]',
            sessionId: 'bg-goal-1',
            model: 'gemini-test',
          };
        },
      };
      const llmRes = await generateGoalReaction({
        context: ctx,
        card: createDefaultIdolCard('atbm'),
        client: runner,
      });
      expect(llmRes.via).toBe('llm');
      expect(allowedAtbm.has(llmRes.cue)).toBe(true);
      expect(llmRes.cue).not.toBe('piece');

      // Test upgraded space-daily MCP tools directly.
      const svc = new SpaceService({ dataDir: dir });
      const handler = createSpaceMcpHandler({ space: svc });

      const upsertRes = await callMcpTool(handler, 'space_upsert_goal', {
        goal: {
          id: 'g-new',
          title: 'Polish icons',
          priority: 'high',
          status: 'active',
          targetDate: '2026-12-22',
        },
      });
      expect(upsertRes.result.isError).toBeUndefined();
      expect(upsertRes.result.content[0]?.text).toContain('Active Goals:');
      expect(upsertRes.result.content[0]?.text).toContain('Polish icons');
      expect(upsertRes.result.content[0]?.text).toContain('Future Goals:');

      // Append split sub-goals with replace: false without losing existing goals.
      const appendRes = await callMcpTool(handler, 'space_set_goals', {
        replace: false,
        goals: [
          { title: 'Icon step 1', priority: 'medium' },
          { title: 'Icon step 2', priority: 'low', status: 'future' },
        ],
      });
      const goalsAfterAppend = appendRes.result.structuredContent?.goals ?? [];
      expect(goalsAfterAppend.some((g) => g.id === 'g-new')).toBe(true);
      expect(goalsAfterAppend.some((g) => g.title === 'Icon step 1')).toBe(true);
      expect(goalsAfterAppend.some((g) => g.title === 'Icon step 2' && g.status === 'future')).toBe(true);

      // Push g-new to future, then delete it.
      const deferRes = await callMcpTool(handler, 'space_set_goal_status', {
        goalId: 'g-new',
        status: 'future',
        targetDate: '2027-01-10',
      });
      const deferred = deferRes.result.structuredContent?.goals.find((g) => g.id === 'g-new');
      expect(deferred?.status).toBe('future');
      expect(deferred?.targetDate).toBe('2027-01-10');

      const delRes = await callMcpTool(handler, 'space_delete_goal', { goalId: 'g-new' });
      expect(delRes.result.structuredContent?.goals.some((g) => g.id === 'g-new')).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('triggers celebration and future reactions over WS space_mutate, stays silent on Reopen/Activate/priority, respects toggle, and stays ephemeral', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agyspace-greact-gw-'));
    const notifications: ReminderNotifyPayload[] = [];
    const events: ServerEvent[] = [];
    let bridge: Awaited<ReturnType<typeof startBridgeServer>> | null = null;
    let ws: WebSocket | null = null;

    try {
      writeFileSync(
        join(dir, 'tts-config.json'),
        JSON.stringify({ provider: 'irodori_http', autoStart: false, voice: 'kotone' }),
        'utf8',
      );
      const geminiFake = createFakeAcpProc(() => ({ text: 'ok' }));
      const companionFake = createFakeAcpProc((prompt) => {
        if (prompt.includes('to future')) {
          return {
            text: '[mood:neutral]\n[cue:anshin]\n[style:優しく安心させる声。]\n[SPEAK][warm, gentle] おっけープロデューサー、未来リストにしっかり残しておくね！[/SPEAK]\n[SUBTITLE]Got it プロデューサー, keeping it safe in Future![/SUBTITLE]',
          };
        }
        return {
          text: '[mood:happy]\n[cue:clap]\n[style:盛大にお祝いする声。]\n[SPEAK][excited, energetic] やったねプロデューサー！！目標達成おめでとう、盛大にお祝いしよっ！！[/SPEAK]\n[SUBTITLE]You did it プロデューサー! Huge congratulations![/SUBTITLE]',
        };
      });

      bridge = await startBridgeServer({
        port: 0,
        cwd: dir,
        dataDir: dir,
        autoStartTts: false,
        scheduleReactionDebounceMs: 60,
        acpSpawner: () => geminiFake.proc,
        companionAcpSpawner: () => companionFake.proc,
        onReminderNotify: (payload) => notifications.push(payload),
      });

      ws = new WebSocket(`ws://127.0.0.1:${bridge.port}/ws`, {
        headers: { origin: `http://127.0.0.1:${bridge.port}` },
      });
      await new Promise<void>((resolve, reject) => {
        ws!.once('open', () => resolve());
        ws!.once('error', reject);
      });
      ws.on('message', (raw) => {
        events.push(JSON.parse(raw.toString()) as ServerEvent);
      });
      await waitFor(() => events.some((e) => e.kind === 'space_reminder_state'));

      const send = (payload: unknown) => ws!.send(JSON.stringify(payload));
      send({
        kind: 'space_mutate',
        mutation: {
          kind: 'upsert_goal',
          goal: { id: 'g1', title: 'Ship v2.6', priority: 'high', notes: 'Persistent goals' },
        },
      });
      send({
        kind: 'space_mutate',
        mutation: {
          kind: 'upsert_goal',
          goal: { id: 'g2', title: 'Android sync', priority: 'low' },
        },
      });
      await waitFor(() =>
        events.some((e) => e.kind === 'space_updated' && e.snapshot.goals.length === 2),
      );

      // 1. Mark g1 Done -> fires celebration companion_reaction.
      send({
        kind: 'space_mutate',
        mutation: { kind: 'set_goal_status', goalId: 'g1', status: 'done' },
      });
      const celebEvent = await waitFor(() =>
        events.find((e) => e.kind === 'companion_reaction' && e.source === 'goal_action'),
      );
      expect(celebEvent.kind).toBe('companion_reaction');
      if (celebEvent.kind === 'companion_reaction') {
        expect(celebEvent.action).toBe('goal_done');
        expect(celebEvent.celebrate).toBe(true);
        expect(celebEvent.goalId).toBe('g1');
        expect(celebEvent.goalTitle).toBe('Ship v2.6');
        expect(celebEvent.willSpeak).toBe(true);
      }

      // 2. Push g2 to Future -> fires non-celebratory goal_future reaction.
      const countAfterDone = events.filter((e) => e.kind === 'companion_reaction').length;
      send({
        kind: 'space_mutate',
        mutation: { kind: 'set_goal_status', goalId: 'g2', status: 'future' },
      });
      const futureEvent = await waitFor(() => {
        const list = events.filter((e) => e.kind === 'companion_reaction');
        return list.length > countAfterDone ? list[list.length - 1] : undefined;
      });
      if (futureEvent.kind === 'companion_reaction') {
        expect(futureEvent.action).toBe('goal_future');
        expect(futureEvent.celebrate).toBe(false);
        expect(futureEvent.goalId).toBe('g2');
      }

      // 3. Reopen g1, Activate g2, and change priority stay completely silent.
      const countBeforeSilent = events.filter((e) => e.kind === 'companion_reaction').length;
      send({
        kind: 'space_mutate',
        mutation: { kind: 'set_goal_status', goalId: 'g1', status: 'active' },
      });
      send({
        kind: 'space_mutate',
        mutation: { kind: 'set_goal_status', goalId: 'g2', status: 'active' },
      });
      send({
        kind: 'space_mutate',
        mutation: { kind: 'set_goal_priority', goalId: 'g2', priority: 'high' },
      });
      await new Promise((r) => setTimeout(r, 140));
      expect(events.filter((e) => e.kind === 'companion_reaction')).toHaveLength(countBeforeSilent);

      // 4. Ephemeral: 0 chat turns and 0 Windows pop-ups.
      send({ kind: 'companion_get_state' });
      const latestComp = await waitFor(() => {
        const list = events.filter((e) => e.kind === 'companion_state');
        return list.length >= 2 ? list[list.length - 1] : undefined;
      });
      if (latestComp.kind === 'companion_state') {
        expect(latestComp.state.turns).toHaveLength(0);
      }
      expect(notifications).toHaveLength(0);
    } finally {
      ws?.close();
      await bridge?.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rotates cues across 3 consecutive goal completions for both template and repeated-cue LLM output', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agyspace-greact-variety-'));
    try {
      const snap = await buildSampleGoalSnapshot(dir);
      const ctx = buildGoalReactionContext({
        snapshot: snap,
        goalId: 'g-main',
        previousStatus: 'active',
        action: 'goal_done',
        now: new Date('2026-12-19T15:00:00Z'),
      })!;

      for (const idolId of ['fktn', 'atbm'] as const) {
        const card = createDefaultIdolCard(idolId);
        const allowed = new Set<string>(getAllowedCuesForIdol(idolId));
        const recent: string[] = [];
        const picked: string[] = [];
        for (let i = 0; i < 3; i += 1) {
          const tpl = buildTemplateGoalReaction(ctx, card, 'en', recent);
          expect(allowed.has(tpl.cue)).toBe(true);
          picked.push(tpl.cue);
          recent.push(tpl.cue);
        }
        expect(new Set(picked).size, `${idolId} template goal_done variety`).toBe(3);

        // Even if the LLM outputs [cue:clap] 3 times in a row, post-parse diversification rotates cues.
        const llmRecent: string[] = [];
        const llmPicked: string[] = [];
        const repeatRunner: BackgroundPromptRunner = {
          runSerializedBackgroundPrompt: async () => ({
            output:
              '[mood:happy]\n[cue:clap]\n[SPEAK][excited] プロデューサー、目標達成おめでとう！やったね！[/SPEAK]\n[SUBTITLE]Congrats プロデューサー![/SUBTITLE]',
            sessionId: 'bg-rep',
            model: 'gemini-test',
          }),
        };
        for (let i = 0; i < 3; i += 1) {
          const res = await generateGoalReaction({
            context: ctx,
            card,
            recentCues: llmRecent,
            client: repeatRunner,
          });
          expect(allowed.has(res.cue)).toBe(true);
          llmPicked.push(res.cue);
          llmRecent.push(res.cue);
        }
        expect(new Set(llmPicked).size, `${idolId} LLM goal_done variety`).toBe(3);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
