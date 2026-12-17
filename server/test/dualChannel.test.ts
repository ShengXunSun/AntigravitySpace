import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { GeminiServerEvent, ServerEvent } from '@antigravity-space/shared';
import type { AcpProcessLike } from '../src/acp/client.js';
import { startBridgeServer } from '../src/ws/gateway.js';

function createControlledAcp(options: {
  readonly sessionId: string;
  readonly holdPrompt?: boolean;
  readonly replyText: string;
  readonly listSessions?: ReadonlyArray<{ sessionId: string; title: string }>;
  readonly requestPermission?: boolean;
}) {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const emitter = new EventEmitter();
  let pendingPromptId: number | undefined;
  let permissionOutcome: unknown = null;

  const finishPrompt = (id: number) => {
    stdout.write(
      JSON.stringify({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          sessionId: options.sessionId,
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text: options.replyText },
          },
        },
      }) + '\n',
    );
    stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result: { stopReason: 'end_turn' } }) + '\n');
  };

  let buf = '';
  stdin.on('data', (chunk: Buffer) => {
    buf += chunk.toString();
    const lines = buf.split('\n');
    buf = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.trim()) continue;
      const msg = JSON.parse(line) as { id?: number; method?: string; result?: unknown };
      if (msg.method === 'initialize') {
        stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1 } }) + '\n');
      } else if (msg.method === 'session/new') {
        stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { sessionId: options.sessionId } }) + '\n');
      } else if (msg.method === 'session/list') {
        stdout.write(
          JSON.stringify({
            jsonrpc: '2.0',
            id: msg.id,
            result: { sessions: options.listSessions ?? [] },
          }) + '\n',
        );
      } else if (msg.method === 'session/prompt' && msg.id !== undefined) {
        if (options.requestPermission) {
          pendingPromptId = msg.id;
          stdout.write(
            JSON.stringify({
              jsonrpc: '2.0',
              id: 777,
              method: 'session/request_permission',
              params: {
                toolCall: { title: 'Run Shell', kind: 'bash' },
                options: [
                  { optionId: 'allow_once', name: 'Allow', kind: 'allow_once' },
                  { optionId: 'reject_once', name: 'Deny', kind: 'reject_once' },
                ],
              },
            }) + '\n',
          );
        } else if (options.holdPrompt) {
          pendingPromptId = msg.id;
          emitter.emit('held');
        } else {
          finishPrompt(msg.id);
        }
      } else if (msg.id === 777 && msg.result) {
        permissionOutcome = msg.result;
        if (pendingPromptId !== undefined) {
          finishPrompt(pendingPromptId);
          pendingPromptId = undefined;
        }
      } else if (msg.id !== undefined) {
        stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: {} }) + '\n');
      }
    }
  });

  const proc: AcpProcessLike = {
    stdin,
    stdout,
    stderr,
    kill() {
      emitter.emit('exit', 0);
      return true;
    },
    on: ((event: 'exit' | 'error', listener: (...args: unknown[]) => void) => {
      emitter.on(event, listener);
    }) as AcpProcessLike['on'],
  };

  return {
    proc,
    releasePrompt() {
      if (pendingPromptId !== undefined) {
        const id = pendingPromptId;
        pendingPromptId = undefined;
        finishPrompt(id);
      }
    },
    waitHeld: () => new Promise<void>((r) => emitter.once('held', () => r())),
    getPermissionOutcome: () => permissionOutcome,
  };
}

describe('dual-channel ACP isolation', () => {
  it('enforces compile-time silence on GeminiServerEvent', () => {
    const invalid: GeminiServerEvent = {
      channel: 'gemini',
      // @ts-expect-error GeminiServerEvent cannot carry companion_speakable_utterance
      kind: 'companion_speakable_utterance',
      turnId: 't1',
      text: 'nope',
      mood: 'happy',
    };
    const invalidCue: GeminiServerEvent = {
      channel: 'gemini',
      // @ts-expect-error GeminiServerEvent cannot carry companion_motion_cue
      kind: 'companion_motion_cue',
      turnId: 't1',
      cue: 'piece',
      source: 'model',
    };
    expect(invalid).toBeDefined();
    expect(invalidCue).toBeDefined();
  });

  it('spawns companion lazily, runs concurrently with stalled gemini, relays companion permissions independently, and enforces separate turbo toggles', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agyspace-dual-'));
    let geminiSpawns = 0;
    let companionSpawns = 0;

    const geminiMock = createControlledAcp({
      sessionId: 'gem-1',
      holdPrompt: true,
      replyText: 'Gemini done silently.',
      listSessions: [
        { sessionId: 'gem-1', title: 'Coding' },
        { sessionId: 'comp-1', title: 'Kotone secret' },
      ],
    });
    const companionMock = createControlledAcp({
      sessionId: 'comp-1',
      requestPermission: true,
      replyText:
        '[mood:happy]\n[cue:glad]\n[SPEAK]おはよう！[/SPEAK]\n[SUBTITLE]Morning![/SUBTITLE]\n<memory_summary>Greeted.</memory_summary>',
    });

    const bridge = await startBridgeServer({
      port: 0,
      cwd: dir,
      dataDir: dir,
      acpSpawner: () => {
        geminiSpawns += 1;
        return geminiMock.proc;
      },
      companionAcpSpawner: () => {
        companionSpawns += 1;
        return companionMock.proc;
      },
    });

    const events: ServerEvent[] = [];
    const ws = new WebSocket(`ws://127.0.0.1:${bridge.port}/ws`, {
      headers: { Origin: bridge.url },
    });

    try {
      const waitFor = (pred: (ev: ServerEvent) => boolean) =>
        new Promise<ServerEvent>((resolve) => {
          const existing = events.find(pred);
          if (existing) {
            resolve(existing);
            return;
          }
          const handler = (raw: WebSocket.RawData) => {
            const ev = JSON.parse(raw.toString()) as ServerEvent;
            if (pred(ev)) {
              ws.off('message', handler);
              resolve(ev);
            }
          };
          ws.on('message', handler);
        });

      ws.on('message', (raw) => {
        events.push(JSON.parse(raw.toString()) as ServerEvent);
      });
      const readyPromise = waitFor((e) => e.kind === 'session_ready');
      await new Promise<void>((resolve, reject) => {
        ws.on('open', () => resolve());
        ws.on('error', reject);
      });
      await readyPromise;
      expect(geminiSpawns).toBe(1);
      expect(companionSpawns).toBe(0);

      const held = geminiMock.waitHeld();
      ws.send(JSON.stringify({ kind: 'prompt', text: 'Long gemini task' }));
      await held;

      ws.send(JSON.stringify({ kind: 'companion_prompt', text: 'Hi Kotone!' }));
      const permEv = await waitFor((e) => e.kind === 'companion_permission_request');
      expect(companionSpawns).toBe(1);
      expect(events.some((e) => e.kind === 'turn_complete')).toBe(false);
      expect(events.some((e) => e.kind === 'permission_request')).toBe(false);
      if (permEv.kind === 'companion_permission_request') {
        expect(permEv.request.channel).toBe('companion');
        ws.send(
          JSON.stringify({
            kind: 'permission_response',
            requestId: permEv.request.requestId,
            optionId: 'reject_once',
          }),
        );
      }
      const compDone = await waitFor((e) => e.kind === 'companion_turn_complete');
      expect(companionMock.getPermissionOutcome()).toEqual({
        outcome: { outcome: 'selected', optionId: 'reject_once' },
      });
      if (compDone.kind === 'companion_turn_complete') {
        expect(compDone.displayText).toBe('Morning!');
        expect(compDone.summary).toBe('Greeted.');
      }
      expect(
        events
          .filter((e) => e.kind === 'companion_speakable_utterance')
          .map((e) => e.text),
      ).toEqual(['おはよう！']);
      expect(
        events
          .filter((e) => e.kind === 'companion_motion_cue')
          .map((e) => ({ cue: e.cue, source: e.source })),
      ).toEqual([{ cue: 'glad', source: 'model' }]);

      const sessionsUpdated = waitFor((e) => e.kind === 'sessions_updated');
      const gemDone = waitFor((e) => e.kind === 'turn_complete');
      geminiMock.releasePrompt();
      await gemDone;
      const su = await sessionsUpdated;
      if (su.kind === 'sessions_updated') {
        expect(su.sessions.map((s) => s.sessionId)).toEqual(['gem-1']);
      }
      expect(events.filter((e) => e.kind === 'companion_speakable_utterance')).toHaveLength(1);
      expect(events.filter((e) => e.kind === 'companion_motion_cue')).toHaveLength(1);

      // Enable turbo ONLY for companion and confirm it auto-approves while gemini stays off.
      const permUpdate = waitFor(
        (e) => e.kind === 'permissions_updated' && e.permissions.companionTurbo === true,
      );
      ws.send(
        JSON.stringify({
          kind: 'set_channel_permissions',
          patch: { companionTurbo: true },
        }),
      );
      const updated = await permUpdate;
      if (updated.kind === 'permissions_updated') {
        expect(updated.permissions).toEqual({ geminiTurbo: false, companionTurbo: true });
      }
      const beforePermCount = events.filter((e) => e.kind === 'companion_permission_request').length;
      const beforeDoneCount = events.filter((e) => e.kind === 'companion_turn_complete').length;
      ws.send(JSON.stringify({ kind: 'companion_prompt', text: 'Run it now!' }));
      await new Promise<void>((resolve) => {
        const handler = (raw: WebSocket.RawData) => {
          const ev = JSON.parse(raw.toString()) as ServerEvent;
          if (ev.kind === 'companion_turn_complete') {
            ws.off('message', handler);
            resolve();
          }
        };
        if (events.filter((e) => e.kind === 'companion_turn_complete').length > beforeDoneCount) {
          resolve();
          return;
        }
        ws.on('message', handler);
      });
      expect(events.filter((e) => e.kind === 'companion_permission_request')).toHaveLength(beforePermCount);
      expect(companionMock.getPermissionOutcome()).toEqual({
        outcome: { outcome: 'selected', optionId: 'allow_once' },
      });

      const persisted = JSON.parse(readFileSync(join(dir, 'agent-permissions.json'), 'utf8')) as {
        geminiTurbo: boolean;
        companionTurbo: boolean;
      };
      expect(persisted).toEqual({ geminiTurbo: false, companionTurbo: true });
    } finally {
      ws.close();
      await bridge.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
