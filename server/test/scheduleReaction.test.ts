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
import { createDefaultIdolCard } from '../src/companion/idolCards.js';
import {
  buildScheduleReactionContext,
  buildScheduleReactionPrompt,
  buildTemplateScheduleReaction,
  generateScheduleReaction,
} from '../src/companion/scheduleReaction.js';
import type { BackgroundPromptRunner } from '../src/companion/reminderSpeech.js';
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

async function buildSampleSnapshot(dir: string): Promise<SpaceSnapshot> {
  const store = new SpaceStore(dir);
  await store.mutate({
    kind: 'update_settings',
    settings: {
      timezone: 'UTC',
      tempUnit: 'C',
      locationName: 'Tokyo',
      latitude: 35.68,
      longitude: 139.76,
    },
  });
  await store.mutate({
    kind: 'upsert_goal',
    date: '2026-12-19',
    goal: {
      id: 'g-ship',
      title: 'Ship AntigravitySpace v2.5',
      priority: 'high',
      done: false,
      notes: 'Verify live reactions before commit',
    },
  });
  await store.mutate({
    kind: 'upsert_goal',
    date: '2026-12-19',
    goal: {
      id: 'g-rest',
      title: 'Evening walk',
      priority: 'low',
      done: true,
      notes: '',
    },
  });
  await store.mutate({
    kind: 'upsert_block',
    date: '2026-12-19',
    block: {
      id: 'blk-1',
      startTime: '14:00',
      endTime: '15:00',
      title: 'Finish release notes',
      instruction: 'Check all changed endpoints and write clear summary bullets.',
      status: 'done',
      goalId: 'g-ship',
      remindLeadMinutes: 10,
      triggerAgentCheckIn: false,
    },
  });
  await store.mutate({
    kind: 'upsert_block',
    date: '2026-12-19',
    block: {
      id: 'blk-2',
      startTime: '16:30',
      endTime: '17:30',
      title: 'Run live Electron check',
      instruction: 'Verify notifications modal and floating toast.',
      status: 'planned',
      goalId: 'g-ship',
      remindLeadMinutes: 10,
      triggerAgentCheckIn: false,
    },
  });
  await store.mutate({
    kind: 'upsert_block',
    date: '2026-12-19',
    block: {
      id: 'blk-3',
      startTime: '17:00',
      endTime: '18:00',
      title: 'Overlap review',
      instruction: '',
      status: 'planned',
      goalId: null,
      remindLeadMinutes: 10,
      triggerAgentCheckIn: false,
    },
  });
  await store.mutate({
    kind: 'sync_calendar',
    date: '2026-12-19',
    events: [
      {
        id: 'cal-1',
        summary: 'Design sync',
        startIso: '2026-12-19T15:30:00Z',
        endIso: '2026-12-19T16:00:00Z',
        allDay: false,
        location: 'Room B',
        htmlLink: '',
      },
    ],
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

describe('Schedule status reactions', () => {
  it('provides distinct, canon, strictly Japanese templates for all 16 idols across active, done, allDone, and skipped', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agyspace-sreact-tpl-'));
    try {
      const snap = await buildSampleSnapshot(dir);
      const validCues = new Set<string>(COMPANION_CUE_IDS);
      expect(IDOL_ROSTER).toHaveLength(16);

      const activeCtx = buildScheduleReactionContext({
        snapshot: snap,
        blockId: 'blk-2',
        previousStatus: 'planned',
        action: 'active',
        now: new Date('2026-12-19T16:30:00Z'),
      })!;
      const doneHasNextCtx = buildScheduleReactionContext({
        snapshot: snap,
        blockId: 'blk-1',
        previousStatus: 'active',
        action: 'done',
        now: new Date('2026-12-19T15:00:00Z'),
      })!;
      const doneAllClosedCtx = {
        ...doneHasNextCtx,
        counts: {
          ...doneHasNextCtx.counts,
          remainingPlannedCount: 0,
          activeCount: 0,
          allBlocksClosed: true,
        },
        nextUpcomingItem: null,
      };
      const skippedCtx = buildScheduleReactionContext({
        snapshot: snap,
        blockId: 'blk-2',
        previousStatus: 'planned',
        action: 'skipped',
        now: new Date('2026-12-19T16:30:00Z'),
      })!;
      const jpBlockSnap: SpaceSnapshot = {
        ...snap,
        plan: {
          ...snap.plan,
          blocks: snap.plan.blocks.map((b) =>
            b.id === 'blk-1' ? { ...b, title: 'リリース確認' } : b,
          ),
        },
      };
      const jpCtx = buildScheduleReactionContext({
        snapshot: jpBlockSnap,
        blockId: 'blk-1',
        previousStatus: 'active',
        action: 'done',
        now: new Date('2026-12-19T15:00:00Z'),
      })!;

      const activeLines = new Set<string>();
      const doneNextLines = new Set<string>();
      const doneAllLines = new Set<string>();
      const skippedLines = new Set<string>();

      for (const idol of IDOL_ROSTER) {
        const card = createDefaultIdolCard(idol.idolId);
        const allowed = new Set<string>(getAllowedCuesForIdol(idol.idolId));

        for (const [label, ctx, bucket] of [
          ['active', activeCtx, activeLines],
          ['doneHasNext', doneHasNextCtx, doneNextLines],
          ['doneAllClosed', doneAllClosedCtx, doneAllLines],
          ['skipped', skippedCtx, skippedLines],
        ] as const) {
          const res = buildTemplateScheduleReaction(ctx, card, 'en');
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
          expect(res.subtitle).toContain(ctx.block.title);
          expect(res.spokenChunks.length).toBeGreaterThan(0);
          bucket.add(stripped);
        }

        const jpRes = buildTemplateScheduleReaction(jpCtx, card, 'zh');
        expect(stripIrodoriTags(jpRes.spokenText)).toContain('「リリース確認」');
        expect(jpRes.subtitle).toContain('リリース確認');
      }

      expect(activeLines.size).toBe(16);
      expect(doneNextLines.size).toBe(16);
      expect(doneAllLines.size).toBe(16);
      expect(skippedLines.size).toBe(16);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('builds full Daily Space context with linked goal, merged next upcoming item, weather, calendar, and conflicts', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agyspace-sreact-ctx-'));
    try {
      const snap = await buildSampleSnapshot(dir);
      const ctx = buildScheduleReactionContext({
        snapshot: snap,
        blockId: 'blk-1',
        previousStatus: 'active',
        action: 'done',
        now: new Date('2026-12-19T15:00:00Z'),
      });
      expect(ctx).not.toBeNull();
      expect(ctx!.linkedGoal?.title).toBe('Ship AntigravitySpace v2.5');
      expect(ctx!.counts).toEqual({
        totalBlocks: 3,
        doneCount: 1,
        skippedCount: 0,
        activeCount: 0,
        remainingPlannedCount: 2,
        allBlocksClosed: false,
      });
      // Google Calendar event at 15:30 is sooner than Schedule block at 16:30.
      expect(ctx!.nextUpcomingItem).toMatchObject({
        kind: 'calendar',
        title: 'Design sync',
        startTime: '15:30',
        minutesUntilStart: 30,
      });
      expect(ctx!.spaceSummary).toContain('Tokyo');
      expect(ctx!.spaceSummary).toContain('Clear sky');
      expect(ctx!.spaceSummary).toContain('Ship AntigravitySpace v2.5');
      expect(ctx!.spaceSummary).toContain('Run live Electron check');
      expect(ctx!.spaceSummary).toContain('Design sync');
      expect(ctx!.spaceSummary).toContain('Conflicts (1):');
      expect(ctx!.spaceSummary).toContain('"Run live Electron check" overlaps "Overlap review"');

      const prompt = buildScheduleReactionPrompt({
        context: ctx!,
        card: createDefaultIdolCard('fktn'),
        persona: { name: 'プロデューサー', description: 'Loves clean releases' },
        pinnedMemories: [
          {
            id: 'm1',
            title: 'Coffee',
            content: 'Prefers iced coffee after big milestones',
            keys: [],
            secondaryKeys: [],
            enabled: true,
            constant: true,
            order: 0,
            updatedAt: new Date(0).toISOString(),
          },
        ],
        subtitleLanguage: 'en',
      });
      expect(prompt).toContain('Check all changed endpoints and write clear summary bullets.');
      expect(prompt).toContain('Linked Daily Goal: "Ship AntigravitySpace v2.5"');
      expect(prompt).toContain('Next upcoming item: Google Calendar "Design sync" at 15:30');
      expect(prompt).toContain('Prefers iced coffee after big milestones');
      expect(prompt).toContain('Loves clean releases');
      expect(prompt).toContain('Address the user strictly as プロデューサー.');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('parses LLM reactions, sanitizes disallowed cues, enforces throwaway options, and falls back on invalid replies', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agyspace-sreact-llm-'));
    try {
      const snap = await buildSampleSnapshot(dir);
      const ctx = buildScheduleReactionContext({
        snapshot: snap,
        blockId: 'blk-1',
        previousStatus: 'active',
        action: 'done',
        now: new Date('2026-12-19T15:00:00Z'),
      })!;
      const tsubame = createDefaultIdolCard('atbm');
      const allowedTsubame = new Set<string>(getAllowedCuesForIdol('atbm'));
      expect(allowedTsubame.has('peace')).toBe(false);

      const capturedOpts: Array<Record<string, unknown> | undefined> = [];
      const onCreated = vi.fn();
      const onClosed = vi.fn();
      const validRunner: BackgroundPromptRunner = {
        runSerializedBackgroundPrompt: async (_prompt, opts) => {
          capturedOpts.push(opts as Record<string, unknown> | undefined);
          opts?.onSessionCreated?.('throwaway-1');
          opts?.onSessionClosed?.('throwaway-1');
          return {
            output:
              '[mood:happy]\n[cue:peace]\n[style:堂々と労う声。]\n[SPEAK][warm, gentle] よくやったな、プロデューサー。次はデザイン会議が控えている、一息入れて備えよ。[/SPEAK]\n[SUBTITLE]Well done, プロデューサー. Design sync is next, so take a breather and prepare.[/SUBTITLE]',
            sessionId: 'throwaway-1',
            model: 'gemini-test',
          };
        },
      };

      const llmRes = await generateScheduleReaction({
        context: ctx,
        card: tsubame,
        subtitleLanguage: 'en',
        model: 'gemini-test',
        client: validRunner,
        onSessionCreated: onCreated,
        onSessionClosed: onClosed,
      });
      expect(llmRes.via).toBe('llm');
      expect(llmRes.spokenText).toContain('よくやったな、プロデューサー');
      expect(llmRes.subtitle).toContain('Design sync is next');
      expect(allowedTsubame.has(llmRes.cue)).toBe(true);
      expect(llmRes.cue).not.toBe('peace');
      expect(capturedOpts[0]?.disableMcp).toBe(true);
      expect(capturedOpts[0]?.reuseSession).toBe(false);
      expect(capturedOpts[0]?.thoughtLevel).toBe('low');
      expect(capturedOpts[0]?.preserveTags).toBe(true);
      expect(onCreated).toHaveBeenCalledWith('throwaway-1');
      expect(onClosed).toHaveBeenCalledWith('throwaway-1');

      // Missing exact userAddress falls back cleanly to canon template.
      const wrongAddrRunner: BackgroundPromptRunner = {
        runSerializedBackgroundPrompt: async () => ({
          output:
            '[mood:happy]\n[cue:clap]\n[SPEAK][warm] お疲れさま、よくやったね！[/SPEAK]\n[SUBTITLE]Great job![/SUBTITLE]',
          sessionId: 'throwaway-2',
          model: 'gemini-test',
        }),
      };
      const fallbackRes = await generateScheduleReaction({
        context: ctx,
        card: tsubame,
        client: wrongAddrRunner,
      });
      expect(fallbackRes.via).toBe('template');
      expect(stripIrodoriTags(fallbackRes.spokenText)).toContain('プロデューサー');

      // Runner exception also falls back cleanly.
      const failingRunner: BackgroundPromptRunner = {
        runSerializedBackgroundPrompt: async () => {
          throw new Error('ACP offline');
        },
      };
      const errFallback = await generateScheduleReaction({
        context: ctx,
        card: tsubame,
        client: failingRunner,
      });
      expect(errFallback.via).toBe('template');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('triggers debounced latest-wins companion_reaction over WS, respects independent toggle, never opens Windows pop-ups, and stays ephemeral', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agyspace-sreact-gw-'));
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
        if (prompt.includes('to skipped')) {
          return {
            text: '[mood:apologetic]\n[cue:komaru]\n[style:優しく労わる声。]\n[SPEAK][soft, gentle] ねぇプロデューサー、予定をスキップしたんだね。無理しないでちょっと休もう？[/SPEAK]\n[SUBTITLE]Hey プロデューサー, skipping is fine. Please take a breather.[/SUBTITLE]',
          };
        }
        return {
          text: '[mood:happy]\n[cue:yaruki]\n[style:元気に背中を押す声。]\n[SPEAK][cheerful, animated] よーしプロデューサー、ばっちりスタートだね！応援してるよ！[/SPEAK]\n[SUBTITLE]Let us go, プロデューサー! Cheering you on![/SUBTITLE]',
        };
      });

      bridge = await startBridgeServer({
        port: 0,
        cwd: dir,
        dataDir: dir,
        autoStartTts: false,
        scheduleReactionDebounceMs: 80,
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
      const today = '2026-12-19';

      // Create two blocks and a calendar event so full context is populated.
      send({
        kind: 'space_mutate',
        snapshotDate: today,
        mutation: {
          kind: 'upsert_block',
          date: today,
          block: {
            id: 'b1',
            startTime: '14:00',
            endTime: '15:00',
            title: 'Draft deck',
            instruction: 'Focus on slides 1 to 5.',
            status: 'planned',
          },
        },
      });
      send({
        kind: 'space_mutate',
        snapshotDate: today,
        mutation: {
          kind: 'upsert_block',
          date: today,
          block: {
            id: 'b2',
            startTime: '16:00',
            endTime: '17:00',
            title: 'Gym session',
            instruction: 'Light cardio.',
            status: 'planned',
          },
        },
      });
      send({
        kind: 'space_mutate',
        snapshotDate: today,
        mutation: {
          kind: 'sync_calendar',
          date: today,
          events: [
            {
              id: 'c1',
              summary: 'Team standup',
              startIso: '2026-12-19T18:00:00Z',
              endIso: '2026-12-19T18:30:00Z',
              allDay: false,
              location: '',
              htmlLink: '',
            },
          ],
        },
      });
      await waitFor(() =>
        events.some(
          (e) =>
            e.kind === 'space_updated' &&
            e.snapshot.plan.blocks.some((b) => b.id === 'b2') &&
            e.snapshot.plan.calendarEvents.length === 1,
        ),
      );

      // Turn master Notifications OFF while keeping scheduleReactionsEnabled ON: must still react!
      send({
        kind: 'space_save_reminder_settings',
        patch: { enabled: false, scheduleReactionsEnabled: true },
      });
      await waitFor(() =>
        events.some(
          (e) =>
            e.kind === 'space_reminder_state' &&
            e.settings.enabled === false &&
            e.settings.scheduleReactionsEnabled === true,
        ),
      );

      // 1. Start b1 -> fires companion_reaction with full Daily Space context in prompt.
      send({
        kind: 'space_mutate',
        snapshotDate: today,
        mutation: { kind: 'set_block_status', date: today, blockId: 'b1', status: 'active' },
      });
      const firstReaction = await waitFor(() =>
        events.find((e) => e.kind === 'companion_reaction'),
      );
      expect(firstReaction.kind).toBe('companion_reaction');
      if (firstReaction.kind === 'companion_reaction') {
        expect(firstReaction.action).toBe('active');
        expect(firstReaction.blockId).toBe('b1');
        expect(firstReaction.willSpeak).toBe(true);
        expect(firstReaction.spokenText).toContain('プロデューサー');
      }
      expect(companionFake.prompts[0]).toContain('Focus on slides 1 to 5.');
      expect(companionFake.prompts[0]).toContain('Team standup');
      expect(companionFake.prompts[0]).toContain('Gym session');
      expect(notifications).toHaveLength(0);

      // 2. Rapid clicks: b1 done then b2 skipped within debounce -> only b2 skipped fires.
      const countBeforeRapid = events.filter((e) => e.kind === 'companion_reaction').length;
      send({
        kind: 'space_mutate',
        snapshotDate: today,
        mutation: { kind: 'set_block_status', date: today, blockId: 'b1', status: 'done' },
      });
      send({
        kind: 'space_mutate',
        snapshotDate: today,
        mutation: { kind: 'set_block_status', date: today, blockId: 'b2', status: 'skipped' },
      });
      const rapidReaction = await waitFor(() => {
        const list = events.filter((e) => e.kind === 'companion_reaction');
        return list.length > countBeforeRapid ? list[list.length - 1] : undefined;
      });
      await new Promise((r) => setTimeout(r, 140));
      const allAfterRapid = events.filter((e) => e.kind === 'companion_reaction');
      expect(allAfterRapid).toHaveLength(countBeforeRapid + 1);
      if (rapidReaction.kind === 'companion_reaction') {
        expect(rapidReaction.blockId).toBe('b2');
        expect(rapidReaction.action).toBe('skipped');
      }

      // 3. Reopen (planned) and no-op repeat (skipped -> skipped) do NOT trigger reactions.
      const countBeforeNoop = allAfterRapid.length;
      send({
        kind: 'space_mutate',
        snapshotDate: today,
        mutation: { kind: 'set_block_status', date: today, blockId: 'b1', status: 'planned' },
      });
      send({
        kind: 'space_mutate',
        snapshotDate: today,
        mutation: { kind: 'set_block_status', date: today, blockId: 'b2', status: 'skipped' },
      });
      await new Promise((r) => setTimeout(r, 150));
      expect(events.filter((e) => e.kind === 'companion_reaction')).toHaveLength(countBeforeNoop);

      // 4. Disabling scheduleReactionsEnabled stops reactions completely.
      send({
        kind: 'space_save_reminder_settings',
        patch: { enabled: true, scheduleReactionsEnabled: false },
      });
      await waitFor(() =>
        events.some(
          (e) =>
            e.kind === 'space_reminder_state' &&
            e.settings.scheduleReactionsEnabled === false,
        ),
      );
      send({
        kind: 'space_mutate',
        snapshotDate: today,
        mutation: { kind: 'set_block_status', date: today, blockId: 'b1', status: 'done' },
      });
      await new Promise((r) => setTimeout(r, 150));
      expect(events.filter((e) => e.kind === 'companion_reaction')).toHaveLength(countBeforeNoop);

      // 5. Ephemeral check: companion chat history remains completely empty and 0 Windows notifications fired.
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

  it('rotates cues across 3 consecutive skipped schedule blocks for fktn, hkne, and atbm without repeating or violating idol constraints', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agyspace-sreact-variety-'));
    try {
      const snap = await buildSampleSnapshot(dir);
      const skippedCtx = buildScheduleReactionContext({
        snapshot: snap,
        blockId: 'blk-2',
        previousStatus: 'planned',
        action: 'skipped',
        now: new Date('2026-12-19T16:30:00Z'),
      })!;

      for (const idolId of ['fktn', 'hkne', 'atbm'] as const) {
        const card = createDefaultIdolCard(idolId);
        const allowed = new Set<string>(getAllowedCuesForIdol(idolId));
        const recent: string[] = [];
        const picked: string[] = [];
        for (let i = 0; i < 3; i += 1) {
          const tpl = buildTemplateScheduleReaction(skippedCtx, card, 'en', recent);
          expect(allowed.has(tpl.cue)).toBe(true);
          picked.push(tpl.cue);
          recent.push(tpl.cue);
        }
        expect(new Set(picked).size, `${idolId} skip template variety`).toBe(3);

        const llmRecent: string[] = [];
        const llmPicked: string[] = [];
        const userAddress = idolId === 'hkne' ? 'プロデューサーさん' : 'プロデューサー';
        const repeatRunner: BackgroundPromptRunner = {
          runSerializedBackgroundPrompt: async () => ({
            output: `[mood:apologetic]\n[cue:komaru]\n[SPEAK][soft] ${userAddress}、無理せず休んでくださいね。[/SPEAK]\n[SUBTITLE]Take a breather, ${userAddress}.[/SUBTITLE]`,
            sessionId: 'bg-skip-rep',
            model: 'gemini-test',
          }),
        };
        for (let i = 0; i < 3; i += 1) {
          const res = await generateScheduleReaction({
            context: skippedCtx,
            card,
            recentCues: llmRecent,
            client: repeatRunner,
          });
          expect(allowed.has(res.cue)).toBe(true);
          llmPicked.push(res.cue);
          llmRecent.push(res.cue);
        }
        expect(new Set(llmPicked).size, `${idolId} skip LLM variety`).toBe(3);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
