import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import {
  COMPANION_CUE_IDS,
  IDOL_ROSTER,
  getAllowedCuesForIdol,
  hasJapaneseText,
  makeAutomationOccurrenceKey,
  stripIrodoriTags,
  type ServerEvent,
} from '@antigravity-space/shared';
import type { AcpClient, AcpProcessLike } from '../src/acp/client.js';
import { CompanionService } from '../src/companion/companionService.js';
import { buildAutomationNoticeSpeech } from '../src/companion/reminderSpeech.js';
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

describe('16-idol automation notices, isolated character slots, and gateway dispatch', () => {
  it('provides distinct, canon, strictly Japanese ok and error notices for all 16 idols', () => {
    expect(IDOL_ROSTER).toHaveLength(16);
    const okLines = new Set<string>();
    const errLines = new Set<string>();
    const validCueSet = new Set<string>(COMPANION_CUE_IDS);

    for (const idol of IDOL_ROSTER) {
      const card = { id: `idol-${idol.idolId}`, name: idol.name, idolId: idol.idolId };
      const allowed = new Set<string>(getAllowedCuesForIdol(idol.idolId));

      for (const status of ['ok', 'error'] as const) {
        const en = buildAutomationNoticeSpeech({
          jobName: 'Morning Brief',
          status,
          card,
          subtitleLanguage: 'en',
        });
        const stripped = stripIrodoriTags(en.spokenText);
        expect(hasJapaneseText(stripped), `${idol.idolId} ${status} Japanese`).toBe(true);
        expect(stripped, `${idol.idolId} ${status} userAddress`).toContain(idol.userAddress);
        const withoutAddr = stripped.replaceAll(idol.userAddress, '');
        expect(/[A-Za-z]/.test(withoutAddr), `${idol.idolId} ${status} no raw ASCII: ${stripped}`).toBe(false);
        expect(validCueSet.has(en.cue), `${idol.idolId} ${status} valid cue ${en.cue}`).toBe(true);
        expect(allowed.has(en.cue), `${idol.idolId} ${status} allowed cue ${en.cue}`).toBe(true);
        expect(en.subtitle).toContain('Morning Brief');

        const zh = buildAutomationNoticeSpeech({
          jobName: '朝チェック',
          status,
          card,
          subtitleLanguage: 'zh',
        });
        expect(stripIrodoriTags(zh.spokenText)).toContain('「朝チェック」');
        expect(zh.subtitle).toContain('朝チェック');

        if (status === 'ok') okLines.add(stripped);
        else errLines.add(stripped);
      }
    }

    expect(okLines.size).toBe(16);
    expect(errLines.size).toBe(16);
  });

  it('runs character automations in isolated per-job slots with MCP enabled and cleans up on delete', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agyspace-auto-slot-'));
    try {
      const calls: Array<{
        prompt: string;
        opts: Record<string, unknown> | undefined;
      }> = [];
      let replyIdx = 0;
      const replies = [
        '[mood:happy]\n[cue:glad]\n[style:明るく元気に挨拶。]\n[SPEAK][cheerful] おはよう、プロデューサー！一番目の挨拶だよ！[/SPEAK]\n[SUBTITLE]Morning, プロデューサー! First greeting![/SUBTITLE]\n<memory_summary>Greeted user first time in slot A with token ALPHA-SLOT-A.</memory_summary>',
        '[mood:happy]\n[cue:glad]\n[style:明るく元気に挨拶。]\n[SPEAK][cheerful] プロデューサー、また来たよ！[/SPEAK]\n[SUBTITLE]Back again in slot A![/SUBTITLE]\n<memory_summary>Second greeting in slot A.</memory_summary>',
        '[mood:neutral]\n[cue:henji]\n[style:穏やかに挨拶。]\n[SPEAK][warm] プロデューサー、スロットBだよ。[/SPEAK]\n[SUBTITLE]Hello from slot B![/SUBTITLE]\n<memory_summary>First turn in slot B.</memory_summary>',
      ];
      const setSystemPromptSpy = vi.fn();
      const closeActiveSpy = vi.fn();
      const onCreated = vi.fn();
      const onClosed = vi.fn();

      const fakeClient = {
        setActiveIdolId: vi.fn(),
        setActiveVoiceBase: vi.fn(),
        setPreferredModel: vi.fn(),
        setPreferredThoughtLevel: vi.fn(),
        setSystemPromptAppend: setSystemPromptSpy,
        closeActiveSession: closeActiveSpy,
        getContextUsage: () => ({ used: 0, size: 1000 }),
        getModelConfig: () => ({ model: 'gemini-test-model', thoughtLevel: 'medium' }),
        runSerializedBackgroundPrompt: async (prompt: string, opts?: Record<string, unknown>) => {
          calls.push({ prompt, opts });
          const sid = `bg-${replyIdx + 1}`;
          (opts?.onSessionCreated as ((s: string) => void) | undefined)?.(sid);
          const output = replies[replyIdx++] ?? '';
          (opts?.onSessionClosed as ((s: string) => void) | undefined)?.(sid);
          return { output, sessionId: sid, model: 'gemini-test-model' };
        },
      } as unknown as AcpClient;

      const emitted: unknown[] = [];
      const svc = new CompanionService({
        dataDir: dir,
        client: fakeClient,
        onEvent: (ev) => emitted.push(ev),
        getDailySummary: () => 'Today summary: Ship release.',
      });

      const snapBefore = svc.getSnapshot();
      const r1 = await svc.runAutomationPrompt({
        jobId: 'job-a',
        jobName: 'Check-In A',
        prompt: 'Say hi A1',
        onSessionCreated: onCreated,
        onSessionClosed: onClosed,
      });
      expect(r1.spokenText).toContain('一番目の挨拶だよ！');
      expect(r1.subtitle).toContain('First greeting!');
      expect(calls[0]?.opts?.disableMcp).toBe(false);
      expect(calls[0]?.opts?.reuseSession).toBe(false);
      expect(calls[0]?.opts?.preserveTags).toBe(true);
      expect(calls[0]?.opts?.model).toBe('gemini-test-model');
      expect(calls[0]?.opts?.thoughtLevel).toBe('medium');
      expect(calls[0]?.prompt).toContain('Today summary: Ship release.');

      await svc.runAutomationPrompt({
        jobId: 'job-a',
        jobName: 'Check-In A',
        prompt: 'Say hi A2',
      });
      await svc.runAutomationPrompt({
        jobId: 'job-b',
        jobName: 'Check-In B',
        prompt: 'Say hi B1',
      });

      // Second run of job-a sees run 1 of job-a; job-b does NOT see job-a.
      expect(calls[1]?.prompt).toContain('First greeting!');
      expect(calls[2]?.prompt).not.toContain('First greeting!');
      expect(calls[2]?.prompt).not.toContain('ALPHA-SLOT-A');

      // Character chat history, slots, rotation counters, and active session remain untouched.
      expect(svc.getSnapshot().turns).toHaveLength(0);
      expect(svc.getSnapshot().turnsSinceRotation).toBe(snapBefore.turnsSinceRotation);
      expect(svc.listAllConversations().every((c) => c.totalTurns === 0)).toBe(true);
      expect(setSystemPromptSpy).not.toHaveBeenCalled();
      expect(closeActiveSpy).not.toHaveBeenCalled();
      expect(emitted).toHaveLength(0);
      expect(onCreated).toHaveBeenCalledWith('bg-1');
      expect(onClosed).toHaveBeenCalledWith('bg-1');

      const slotAPath = join(dir, 'companion-automations', 'stories', 'job-a.jsonl');
      const slotBPath = join(dir, 'companion-automations', 'stories', 'job-b.jsonl');
      expect(existsSync(slotAPath)).toBe(true);
      expect(existsSync(slotBPath)).toBe(true);

      svc.deleteAutomationSlot('job-a');
      expect(existsSync(slotAPath)).toBe(false);
      expect(existsSync(slotBPath)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('dispatches short 16-idol notices for gemini jobs, full spokenChunks for character jobs, and enforces mute and voice gates', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agyspace-auto-gw-'));
    const notifications: ReminderNotifyPayload[] = [];
    const events: ServerEvent[] = [];
    let geminiError = false;
    let bridge: Awaited<ReturnType<typeof startBridgeServer>> | null = null;
    let ws: WebSocket | null = null;

    try {
      writeFileSync(
        join(dir, 'tts-config.json'),
        JSON.stringify({ provider: 'irodori_http', autoStart: false, voice: 'kotone' }),
        'utf8',
      );
      const longSentence = 'おはよう、プロデューサー！今日も元気に一日をはじめようね。';
      const longReply = `${longSentence.repeat(12)}`;
      bridge = await startBridgeServer({
        port: 0,
        cwd: dir,
        dataDir: dir,
        acpSpawner: () =>
          createFakeAcpProc(() =>
            geminiError
              ? { error: 'Gemini tool timeout' }
              : { text: 'Very long Gemini summary report that should not be read verbatim aloud.' },
          ).proc,
        companionAcpSpawner: () =>
          createFakeAcpProc(() => ({
            text: `[mood:happy]\n[cue:glad]\n[style:元気に話す。]\n[SPEAK][cheerful] ${longReply}[/SPEAK]\n[SUBTITLE]Long character greeting![/SUBTITLE]`,
          })).proc,
        onReminderNotify: (n) => notifications.push(n),
      });

      ws = new WebSocket(`ws://127.0.0.1:${bridge.port}/ws`);
      await new Promise<void>((res, rej) => {
        ws!.once('open', () => res());
        ws!.once('error', rej);
      });
      ws.on('message', (raw) => events.push(JSON.parse(raw.toString()) as ServerEvent));

      const send = (cmd: unknown) => ws!.send(JSON.stringify(cmd));

      // Create 1 gemini job (announceAudio: true), 1 silent gemini job, and 1 character job.
      send({
        kind: 'loop_create',
        job: {
          name: 'Morning Brief',
          runner: 'gemini',
          cron: '0 8 * * *',
          timezone: 'UTC',
          prompt: 'Summarize morning',
          enabled: false,
          announceAudio: true,
        },
      });
      send({
        kind: 'loop_create',
        job: {
          name: 'Silent Audit',
          runner: 'gemini',
          cron: '0 9 * * *',
          timezone: 'UTC',
          prompt: 'Audit',
          enabled: false,
          announceAudio: false,
        },
      });
      send({
        kind: 'loop_create',
        job: {
          name: 'Two-Hour Hi',
          runner: 'character',
          cron: '0 */2 * * *',
          timezone: 'UTC',
          prompt: 'Say hi',
          enabled: false,
          announceAudio: true,
        },
      });

      const latestLoops = await waitFor(() => {
        const last = [...events].reverse().find((e) => e.kind === 'loops_updated');
        return last && last.kind === 'loops_updated' && last.loops.length === 3 ? last.loops : false;
      });
      const gemJob = latestLoops.find((j) => j.name === 'Morning Brief')!;
      const silentJob = latestLoops.find((j) => j.name === 'Silent Audit')!;
      const charJob = latestLoops.find((j) => j.name === 'Two-Hour Hi')!;

      // 1. Gemini job success -> short character notice (NOT verbatim output) + Windows pop-up.
      send({ kind: 'loop_run_now', id: gemJob.id });
      const gemEv = await waitFor(() =>
        events.find((e) => e.kind === 'space_reminder_fired' && e.title === 'Automation: Morning Brief'),
      );
      expect(gemEv.kind === 'space_reminder_fired' && gemEv.willSpeak).toBe(true);
      expect(gemEv.kind === 'space_reminder_fired' && gemEv.spokenText).toContain('プロデューサー');
      expect(gemEv.kind === 'space_reminder_fired' && gemEv.spokenText).not.toContain('verbatim');
      expect(notifications.some((n) => n.title === 'Automation: Morning Brief' && n.willSpeak)).toBe(true);

      // 2. Gemini job failure -> Automation failed pop-up + Windows pop-up.
      geminiError = true;
      send({ kind: 'loop_run_now', id: gemJob.id });
      await waitFor(() =>
        events.find((e) => e.kind === 'space_reminder_fired' && e.title === 'Automation failed: Morning Brief'),
      );
      expect(notifications.some((n) => n.title === 'Automation failed: Morning Brief')).toBe(true);
      geminiError = false;

      // 3. Silent gemini job -> pop-up fires, spokenText omitted so no bubble/TTS.
      send({ kind: 'loop_run_now', id: silentJob.id });
      const silentEv = await waitFor(() =>
        events.find((e) => e.kind === 'space_reminder_fired' && e.title === 'Automation: Silent Audit'),
      );
      expect(silentEv.kind === 'space_reminder_fired' && silentEv.willSpeak).toBe(false);
      expect(silentEv.kind === 'space_reminder_fired' && silentEv.spokenText).toBeUndefined();
      expect(notifications.some((n) => n.title === 'Automation: Silent Audit' && !n.willSpeak)).toBe(true);

      // 4. Character job -> full dialogue chunked into multiple spokenChunks.
      send({ kind: 'loop_run_now', id: charJob.id });
      const charEv = await waitFor(() =>
        events.find((e) => e.kind === 'space_reminder_fired' && e.title === 'Automation: Two-Hour Hi'),
      );
      expect(charEv.kind === 'space_reminder_fired' && charEv.willSpeak).toBe(true);
      expect(
        charEv.kind === 'space_reminder_fired' ? (charEv.spokenChunks?.length ?? 0) : 0,
      ).toBeGreaterThanOrEqual(2);
      expect(existsSync(join(dir, 'companion-automations', 'stories', `${charJob.id}.jsonl`))).toBe(true);

      // 5. Muting charJob suppresses notification on subsequent run; deleting charJob removes slot and mute key.
      const countBefore = notifications.length;
      const charOcc = makeAutomationOccurrenceKey(charJob.id);
      await bridge.setReminderMuted(charOcc, true);
      send({ kind: 'loop_run_now', id: charJob.id });
      await waitFor(
        () => events.filter((e) => e.kind === 'loop_fired' && e.jobId === charJob.id).length >= 2,
      );
      expect(notifications.length).toBe(countBefore);

      send({ kind: 'loop_delete', id: charJob.id });
      await waitFor(() => !existsSync(join(dir, 'companion-automations', 'stories', `${charJob.id}.jsonl`)));
      await waitFor(() => {
        const last = [...events].reverse().find((e) => e.kind === 'space_reminder_state');
        return last && last.kind === 'space_reminder_state' && !last.mutedKeys.includes(charOcc);
      });

      // 6. Per-item notification override on automation (notifyOnFinish: false) silences completion alerts.
      const beforeDisabled = events.filter(
        (e) => e.kind === 'space_reminder_fired' && e.title === 'Automation: Morning Brief',
      ).length;
      send({
        kind: 'loop_update',
        id: gemJob.id,
        patch: { notification: { notifyOnFinish: false, preRunLeadMinutes: [] } },
      });
      await waitFor(() => {
        const last = [...events].reverse().find((e) => e.kind === 'loops_updated');
        return (
          last &&
          last.kind === 'loops_updated' &&
          last.loops.find((j) => j.id === gemJob.id)?.notification?.notifyOnFinish === false
        );
      });
      const firedBefore = events.filter(
        (e) => e.kind === 'loop_fired' && e.jobId === gemJob.id,
      ).length;
      send({ kind: 'loop_run_now', id: gemJob.id });
      await waitFor(
        () =>
          events.filter((e) => e.kind === 'loop_fired' && e.jobId === gemJob.id).length >
          firedBefore,
      );
      expect(
        events.filter(
          (e) => e.kind === 'space_reminder_fired' && e.title === 'Automation: Morning Brief',
        ).length,
      ).toBe(beforeDisabled);

      // 7. Per-event calendar notification command updates space_reminder_state.calendarNotifications.
      send({
        kind: 'space_set_calendar_notification',
        eventId: 'evt-99',
        startIso: '2026-12-22T18:00:00Z',
        notification: { leadMinutes: [15, 0], windowsPopup: false },
      });
      await waitFor(() => {
        const last = [...events].reverse().find((e) => e.kind === 'space_reminder_state');
        return (
          last &&
          last.kind === 'space_reminder_state' &&
          last.calendarNotifications['evt-99:2026-12-22T18:00:00Z']?.notification.leadMinutes.join(
            ',',
          ) === '15,0'
        );
      });
    } finally {
      ws?.close();
      await bridge?.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
