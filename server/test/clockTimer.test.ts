import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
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
  buildTemplateClockSpeech,
  buildTemplateClockStartSpeech,
  generateClockSpeech,
} from '../src/companion/reminderSpeech.js';
import {
  ClockTimerService,
  type DueClockReminder,
} from '../src/scheduler/clockTimerService.js';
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
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error('Timed out waiting for condition');
}

describe('ClockTimerService, 16-idol clock speech, MCP tools, and gateway dispatch', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('defaults Countdown to Time up only, fires exact multi-reminders in order, and supports pause/resume/reset', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-24T12:00:00Z'));

    const fired: DueClockReminder[] = [];
    const clock = new ClockTimerService({
      now: () => Date.now(),
      onCheckpointFired: (ev) => fired.push(ev),
    });

    const init = clock.getSnapshot();
    expect(init.countdown.status).toBe('idle');
    expect(init.countdown.reminders).toHaveLength(1);
    expect(init.countdown.reminders[0]?.atSec).toBe(0);
    expect(init.stopwatch.reminders).toHaveLength(0);

    clock.configureCountdown({ label: 'Laundry', durationSec: 1200 }); // 20m
    clock.addCountdownReminder(600); // 10m left
    clock.addCountdownReminder(300); // 5m left
    clock.addCountdownReminder(30, 'Get basket ready'); // 30s left
    expect(clock.getSnapshot().countdown.reminders.map((r) => r.atSec)).toEqual([600, 300, 30, 0]);

    clock.controlCountdown('start');

    // Advance 10 minutes -> 10m left fires
    vi.advanceTimersByTime(600_000);
    expect(fired.map((f) => f.atSec)).toEqual([600]);
    expect(fired[0]?.label).toBe('Laundry');

    // Pause for 2 minutes -> should not fire while paused
    clock.controlCountdown('pause');
    vi.advanceTimersByTime(120_000);
    expect(fired.map((f) => f.atSec)).toEqual([600]);

    // Resume and advance 5 minutes -> 5m left fires
    clock.controlCountdown('resume');
    vi.advanceTimersByTime(300_000);
    expect(fired.map((f) => f.atSec)).toEqual([600, 300]);

    // Advance 4m30s -> 30s left fires with note
    vi.advanceTimersByTime(270_000);
    expect(fired.map((f) => f.atSec)).toEqual([600, 300, 30]);
    expect(fired[2]?.note).toBe('Get basket ready');

    // Advance final 30s -> Time up fires and status becomes finished
    vi.advanceTimersByTime(30_000);
    expect(fired.map((f) => f.atSec)).toEqual([600, 300, 30, 0]);
    expect(clock.getSnapshot().countdown.status).toBe('finished');
    expect(clock.getSnapshot().countdown.remainingMs).toBe(0);

    // Reset clears fired flags and restores full duration
    clock.controlCountdown('reset');
    expect(clock.getSnapshot().countdown.status).toBe('idle');
    expect(clock.getSnapshot().countdown.reminders.every((r) => !r.fired)).toBe(true);

    clock.stop();
  });

  it('fires Stopwatch preset elapsed milestones, records laps, and coalesces sleep/wake misses', () => {
    vi.useFakeTimers();
    let fakeNow = Date.parse('2026-12-24T12:00:00Z');
    vi.setSystemTime(fakeNow);

    const fired: DueClockReminder[] = [];
    const clock = new ClockTimerService({
      now: () => fakeNow,
      onCheckpointFired: (ev) => fired.push(ev),
    });

    clock.configureStopwatch({ label: 'Oven test' });
    clock.addStopwatchReminder(30);
    clock.addStopwatchReminder(120, 'Check crust');
    clock.controlStopwatch('start');

    // Advance 30s -> first milestone fires
    fakeNow += 30_000;
    vi.advanceTimersByTime(30_000);
    expect(fired.map((f) => ({ mode: f.mode, atSec: f.atSec }))).toEqual([
      { mode: 'stopwatch', atSec: 30 },
    ]);

    // Lap at 45s
    fakeNow += 15_000;
    vi.advanceTimersByTime(15_000);
    clock.controlStopwatch('lap');
    expect(clock.getSnapshot().stopwatch.laps).toHaveLength(1);
    expect(clock.getSnapshot().stopwatch.laps[0]?.elapsedMs).toBe(45_000);

    // Advance to 120s -> second milestone fires
    fakeNow += 75_000;
    vi.advanceTimersByTime(75_000);
    expect(fired.map((f) => f.atSec)).toEqual([30, 120]);
    expect(fired[1]?.note).toBe('Check crust');

    // Sleep/wake coalescing test on countdown: skip past 300s, 30s, and 0s -> only 0s fires once
    fired.length = 0;
    clock.configureCountdown({ durationSec: 600 });
    clock.addCountdownReminder(300);
    clock.addCountdownReminder(30);
    clock.controlCountdown('start');
    fakeNow += 650_000;
    clock.handleSystemResume();
    expect(fired.map((f) => f.atSec)).toEqual([0]);
    expect(clock.getSnapshot().countdown.status).toBe('finished');

    clock.stop();
  });

  it('provides distinct canon strictly-Japanese clock templates for all 16 idols and supports real-time AI generation', async () => {
    expect(IDOL_ROSTER).toHaveLength(16);
    const validCueSet = new Set<string>(COMPANION_CUE_IDS);
    for (const idol of IDOL_ROSTER) {
      const card = {
        id: `idol-${idol.idolId}`,
        name: idol.name,
        idolId: idol.idolId,
        personality: '',
        postHistoryInstructions: '',
      };
      const allowed = new Set<string>(getAllowedCuesForIdol(idol.idolId));
      for (const spec of [
        { mode: 'countdown' as const, atSec: 300 },
        { mode: 'countdown' as const, atSec: 0 },
        { mode: 'stopwatch' as const, atSec: 900 },
      ]) {
        const res = buildTemplateClockSpeech({
          ...spec,
          label: 'Laundry',
          card,
          subtitleLanguage: 'en',
        });
        const stripped = stripIrodoriTags(res.spokenText);
        expect(hasJapaneseText(stripped), `${idol.idolId} ${spec.mode}:${spec.atSec}`).toBe(true);
        expect(stripped, `${idol.idolId} addr`).toContain(idol.userAddress);
        const withoutAddr = stripped.replaceAll(idol.userAddress, '');
        expect(/[A-Za-z]/.test(withoutAddr), `${idol.idolId} no raw ASCII: ${stripped}`).toBe(false);
        expect(validCueSet.has(res.cue)).toBe(true);
        expect(allowed.has(res.cue)).toBe(true);
        expect(res.subtitle).toContain('Laundry');
      }
    }

    // Real-time AI generation test with mocked BackgroundPromptRunner
    const aiRes = await generateClockSpeech({
      mode: 'countdown',
      atSec: 30,
      durationSec: 600,
      label: 'Oven',
      note: 'Check crust',
      card: {
        id: 'idol-fktn',
        name: 'Fujita Kotone',
        idolId: 'fktn',
        personality: '',
        postHistoryInstructions: '',
      },
      speechMode: 'llm',
      subtitleLanguage: 'en',
      client: {
        runSerializedBackgroundPrompt: async (prompt) => {
          expect(prompt).toContain('Oven');
          expect(prompt).toContain('30s');
          expect(prompt).toContain('Check crust');
          return {
            output: [
              '[mood:happy]',
              '[cue:glad]',
              '[style:明るく元気に知らせる話し方]',
              '[SPEAK][cheerful, animated] プロデューサー！オーブンあと30秒だよ！焼き色見てあげてね！[/SPEAK]',
              '[SUBTITLE]プロデューサー! 30 seconds left on the Oven — check the crust![/SUBTITLE]',
            ].join('\n'),
            sessionId: 'clock-s1',
            model: 'test-model',
          };
        },
      },
    });
    expect(aiRes.via).toBe('llm');
    expect(aiRes.spokenText).toContain('オーブンあと30秒');
    expect(aiRes.subtitle).toContain('Oven');
  });

  it('exposes space_clock_get, space_clock_set_timer, and space_clock_set_stopwatch over MCP', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'agyspace-clock-mcp-'));
    const space = new SpaceService({ dataDir });
    await space.init();
    const clock = new ClockTimerService();
    const handler = createSpaceMcpHandler({ space, clock });

    const callRpc = async (method: string, params?: unknown) => {
      const req = new PassThrough();
      req.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }));
      let status = 0;
      let body = '';
      const res = {
        writeHead: (code: number) => {
          status = code;
        },
        end: (chunk?: string) => {
          body += chunk ?? '';
        },
      };
      await handler(
        Object.assign(req, { method: 'POST', headers: {} }) as unknown as Parameters<typeof handler>[0],
        res as unknown as Parameters<typeof handler>[1],
      );
      return { status, json: JSON.parse(body) as { result: { structuredContent?: unknown; content?: Array<{ text: string }> } } };
    };

    try {
      const list = await callRpc('tools/list');
      const names = ((list.json.result as { tools: Array<{ name: string }> }).tools ?? []).map((t) => t.name);
      expect(names).toContain('space_clock_get');
      expect(names).toContain('space_clock_set_timer');
      expect(names).toContain('space_clock_set_stopwatch');

      const setTimer = await callRpc('tools/call', {
        name: 'space_clock_set_timer',
        arguments: {
          label: 'Oven',
          durationSec: 600,
          reminders: [{ atSec: 120 }, { atSec: 30 }, { atSec: 0 }],
          action: 'start',
        },
      });
      expect(setTimer.status).toBe(200);
      const snapAfterTimer = clock.getSnapshot();
      expect(snapAfterTimer.countdown.label).toBe('Oven');
      expect(snapAfterTimer.countdown.durationSec).toBe(600);
      expect(snapAfterTimer.countdown.status).toBe('running');
      expect(snapAfterTimer.countdown.reminders.map((r) => r.atSec)).toEqual([120, 30, 0]);

      await callRpc('tools/call', {
        name: 'space_clock_set_stopwatch',
        arguments: {
          label: 'Study',
          reminders: [{ atSec: 900 }],
          action: 'start',
        },
      });
      expect(clock.getSnapshot().stopwatch.status).toBe('running');
      expect(clock.getSnapshot().stopwatch.reminders.map((r) => r.atSec)).toEqual([900]);

      const readBack = await callRpc('tools/call', { name: 'space_clock_get', arguments: {} });
      expect(readBack.json.result.content?.[0]?.text).toContain('Oven');
      expect(readBack.json.result.content?.[0]?.text).toContain('Study');
    } finally {
      clock.stop();
      rmSync(dataDir, { recursive: true, force: true });
    }
  });

  it('dispatches real-time AI clock speech and Windows pop-up over WebSocket gateway and starts clean on restart', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'agyspace-clock-gw-'));
    const toasts: ReminderNotifyPayload[] = [];
    const companionPrompts: string[] = [];

    const bridge = await startBridgeServer({
      port: 0,
      cwd: dataDir,
      dataDir,
      autoStartTts: false,
      acpSpawner: () => createFakeAcpProc(() => ({ text: 'ok' })).proc,
      companionAcpSpawner: () => {
        const fake = createFakeAcpProc((prompt) => {
          companionPrompts.push(prompt);
          return {
            text: [
              '[mood:happy]',
              '[cue:yaruki]',
              '[style:元気に時間終了を知らせる話し方]',
              '[SPEAK][excited, energetic] プロデューサー！洗濯のタイマー終わったよー！取り出そっか！[/SPEAK]',
              '[SUBTITLE]プロデューサー! Your Laundry timer is done![/SUBTITLE]',
            ].join('\n'),
          };
        });
        return fake.proc;
      },
      onReminderNotify: (payload) => toasts.push(payload),
    });

    const events: ServerEvent[] = [];
    const ws = new WebSocket(`${bridge.url.replace('http', 'ws')}/ws`);
    ws.on('message', (buf) => {
      events.push(JSON.parse(buf.toString()) as ServerEvent);
    });

    try {
      await waitFor(() => events.some((e) => e.kind === 'clock_state'));

      // Configure a 1-second countdown labeled Laundry and start it over WS
      ws.send(
        JSON.stringify({
          kind: 'clock_countdown_configure',
          label: 'Laundry',
          durationSec: 1,
        }),
      );
      ws.send(JSON.stringify({ kind: 'clock_countdown_control', action: 'start' }));

      const firedEv = await waitFor(() =>
        events.find((e) => e.kind === 'space_reminder_fired' && e.source === 'clock'),
      );
      expect(firedEv.kind === 'space_reminder_fired' && firedEv.title).toContain('Laundry');
      expect(toasts.length).toBeGreaterThanOrEqual(1);

      const speechReady = await waitFor(() =>
        events.find((e) => e.kind === 'space_reminder_speech_ready'),
      );
      expect(speechReady.kind === 'space_reminder_speech_ready' && speechReady.spokenText).toContain(
        '洗濯のタイマー',
      );
      expect(companionPrompts.some((p) => p.includes('Laundry'))).toBe(true);
    } finally {
      ws.close();
      await bridge.close();
    }

    // Reopen a fresh server with the same dataDir -> clock state remembers nothing (one-time only).
    const bridge2 = await startBridgeServer({
      port: 0,
      cwd: dataDir,
      dataDir,
      autoStartTts: false,
      acpSpawner: () => createFakeAcpProc(() => ({ text: 'ok' })).proc,
    });
    const events2: ServerEvent[] = [];
    const ws2 = new WebSocket(`${bridge2.url.replace('http', 'ws')}/ws`);
    ws2.on('message', (buf) => {
      events2.push(JSON.parse(buf.toString()) as ServerEvent);
    });
    try {
      const clockEv = await waitFor(() => events2.find((e) => e.kind === 'clock_state'));
      expect(clockEv.kind === 'clock_state' && clockEv.clock.countdown.status).toBe('idle');
      expect(clockEv.kind === 'clock_state' && clockEv.clock.countdown.label).toBe('');
      expect(clockEv.kind === 'clock_state' && clockEv.clock.countdown.reminders).toHaveLength(1);
      expect(clockEv.kind === 'clock_state' && clockEv.clock.countdown.reminders[0]?.atSec).toBe(0);
    } finally {
      ws2.close();
      await bridge2.close();
      rmSync(dataDir, { recursive: true, force: true });
    }
  });

  it('triggers in-character companion_reaction when starting Countdown or Stopwatch (all 16 idols) without Windows pop-ups', async () => {
    const validCueSet = new Set<string>(COMPANION_CUE_IDS);
    for (const idol of IDOL_ROSTER) {
      const card = {
        id: `idol-${idol.idolId}`,
        name: idol.name,
        idolId: idol.idolId,
        personality: '',
        postHistoryInstructions: '',
      };
      const allowed = new Set<string>(getAllowedCuesForIdol(idol.idolId));
      for (const mode of ['countdown', 'stopwatch'] as const) {
        const res = buildTemplateClockStartSpeech({
          mode,
          durationSec: 1200,
          label: 'Laundry',
          card,
          subtitleLanguage: 'en',
        });
        const stripped = stripIrodoriTags(res.spokenText);
        expect(hasJapaneseText(stripped), `${idol.idolId} ${mode} start`).toBe(true);
        expect(stripped, `${idol.idolId} ${mode} addr`).toContain(idol.userAddress);
        const withoutAddr = stripped.replaceAll(idol.userAddress, '');
        expect(/[A-Za-z]/.test(withoutAddr), `${idol.idolId} ${mode} no ASCII: ${stripped}`).toBe(false);
        expect(validCueSet.has(res.cue)).toBe(true);
        expect(allowed.has(res.cue)).toBe(true);
        expect(res.subtitle).toContain('Laundry');
      }
    }

    const dataDir = mkdtempSync(join(tmpdir(), 'agyspace-clock-start-'));
    const toasts: ReminderNotifyPayload[] = [];
    const bridge = await startBridgeServer({
      port: 0,
      cwd: dataDir,
      dataDir,
      autoStartTts: false,
      scheduleReactionDebounceMs: 10,
      acpSpawner: () => createFakeAcpProc(() => ({ text: 'ok' })).proc,
      companionAcpSpawner: () =>
        createFakeAcpProc((prompt) => {
          if (prompt.includes('stopwatch')) {
            return {
              text: [
                '[mood:happy]',
                '[cue:piece]',
                '[style:元気に正计时をスタートする話し方]',
                '[SPEAK][cheerful, animated] よーしプロデューサー！ワークアウト計測スタートだよっ！[/SPEAK]',
                '[SUBTITLE]プロデューサー! Starting your Workout stopwatch![/SUBTITLE]',
              ].join('\n'),
            };
          }
          return {
            text: [
              '[mood:happy]',
              '[cue:yaruki]',
              '[style:明るくタイマーを始める話し方]',
              '[SPEAK][cheerful, animated] はーいプロデューサー！オーブン20分タイマースタートだよ！[/SPEAK]',
              '[SUBTITLE]プロデューサー! Starting your 20m Oven timer![/SUBTITLE]',
            ].join('\n'),
          };
        }).proc,
      onReminderNotify: (payload) => toasts.push(payload),
    });

    const events: ServerEvent[] = [];
    const ws = new WebSocket(`${bridge.url.replace('http', 'ws')}/ws`);
    ws.on('message', (buf) => {
      events.push(JSON.parse(buf.toString()) as ServerEvent);
    });

    try {
      await waitFor(() => events.some((e) => e.kind === 'clock_state'));

      // Start Countdown -> emits companion_reaction (clock_countdown_start) with zero Windows pop-up
      ws.send(JSON.stringify({ kind: 'clock_countdown_configure', label: 'Oven', durationSec: 1200 }));
      ws.send(JSON.stringify({ kind: 'clock_countdown_control', action: 'start' }));

      const cdReact = await waitFor(() =>
        events.find(
          (e) =>
            e.kind === 'companion_reaction' &&
            e.source === 'clock_start' &&
            e.action === 'clock_countdown_start',
        ),
      );
      expect(cdReact.kind === 'companion_reaction' && cdReact.clockLabel).toBe('Oven');
      expect(cdReact.kind === 'companion_reaction' && cdReact.spokenText).toContain('オーブン');
      expect(toasts).toHaveLength(0);

      // Pause & Resume must NOT emit another start reaction
      const beforePauseCount = events.filter((e) => e.kind === 'companion_reaction').length;
      ws.send(JSON.stringify({ kind: 'clock_countdown_control', action: 'pause' }));
      ws.send(JSON.stringify({ kind: 'clock_countdown_control', action: 'resume' }));
      await new Promise((r) => setTimeout(r, 80));
      expect(events.filter((e) => e.kind === 'companion_reaction').length).toBe(beforePauseCount);

      // Start Stopwatch -> emits companion_reaction (clock_stopwatch_start)
      ws.send(JSON.stringify({ kind: 'clock_stopwatch_configure', label: 'Workout' }));
      ws.send(JSON.stringify({ kind: 'clock_stopwatch_control', action: 'start' }));

      const swReact = await waitFor(() =>
        events.find(
          (e) =>
            e.kind === 'companion_reaction' &&
            e.source === 'clock_start' &&
            e.action === 'clock_stopwatch_start',
        ),
      );
      expect(swReact.kind === 'companion_reaction' && swReact.clockLabel).toBe('Workout');
      expect(swReact.kind === 'companion_reaction' && swReact.spokenText).toContain('ワークアウト');
      expect(toasts).toHaveLength(0);
    } finally {
      ws.close();
      await bridge.close();
      rmSync(dataDir, { recursive: true, force: true });
    }
  });
});
