import { PassThrough } from 'node:stream';
import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import type { ServerEvent } from '@antigravity-space/shared';
import { AcpClient, type AcpProcessLike } from '../src/acp/client.js';

function createMockAcpProcess() {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const emitter = new EventEmitter();
  const received: Array<{ id?: number; method?: string; params?: unknown; result?: unknown }> = [];
  let sessionSeq = 0;

  let buffer = '';
  stdin.on('data', (chunk: Buffer) => {
    buffer += chunk.toString();
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.trim()) continue;
      const msg = JSON.parse(line) as { id?: number; method?: string; params?: unknown; result?: unknown };
      received.push(msg);

      if (msg.method === 'initialize') {
        stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1 } }) + '\n');
      } else if (msg.method === 'session/new') {
        sessionSeq += 1;
        stdout.write(
          JSON.stringify({
            jsonrpc: '2.0',
            id: msg.id,
            result: {
              sessionId: `sess-${sessionSeq}`,
              configOptions: [
                {
                  id: 'model',
                  currentValue: 'gemini-4-hydrogen',
                  options: [
                    { value: 'gemini-4-hydrogen', name: 'Gemini 4 Hydrogen' },
                    { value: 'gemini-4-neon', name: 'Gemini 4 Neon' },
                  ],
                },
                {
                  id: 'thought_level',
                  currentValue: 'low',
                  options: [
                    { value: 'low', name: 'Low' },
                    { value: 'high', name: 'High' },
                  ],
                },
              ],
            },
          }) + '\n',
        );
      } else if (msg.method === 'session/set_config_option') {
        stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: {} }) + '\n');
      } else if (msg.method === 'session/prompt') {
        stdout.write(
          JSON.stringify({
            jsonrpc: '2.0',
            id: 900,
            method: 'session/request_permission',
            params: {
              toolCall: { title: 'Create Calendar Event', kind: 'gcalendar' },
              options: [
                { optionId: 'allow_once', name: 'Allow once' },
                { optionId: 'reject_once', name: 'Deny' },
              ],
            },
          }) + '\n',
        );
        const promptId = msg.id;
        emitter.once('perm_answered', () => {
          stdout.write(
            JSON.stringify({
              jsonrpc: '2.0',
              method: 'session/update',
              params: {
                sessionId: 'sess-1',
                update: {
                  sessionUpdate: 'agent_message_chunk',
                  content: {
                    type: 'text',
                    text: '[mood:happy] 準備ばっちりだよ、プロデューサー！予定を追加したね。',
                  },
                },
              },
            }) + '\n',
          );
          stdout.write(
            JSON.stringify({
              jsonrpc: '2.0',
              id: promptId,
              result: { stopReason: 'end_turn' },
            }) + '\n',
          );
        });
      } else if (msg.id === 900 && msg.result) {
        emitter.emit('perm_answered', msg.result);
      } else if (msg.method === 'session/close') {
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
    on(event: 'exit' | 'error', listener: (...args: unknown[]) => void) {
      emitter.on(event, listener);
    },
  };

  return { proc, received };
}

describe('AcpClient', () => {
  it('relays permission requests on the gemini channel and emits zero speech events', async () => {
    const events: ServerEvent[] = [];
    const mock = createMockAcpProcess();

    const client = new AcpClient({
      cwd: process.cwd(),
      channel: 'gemini',
      spawner: () => mock.proc,
      onEvent: (ev) => {
        events.push(ev);
        if (ev.kind === 'permission_request') {
          client.respondToPermission(ev.request.requestId, 'allow_once');
        }
      },
    });

    await client.start();
    await client.prompt('Book a meeting');

    expect(events.some((e) => e.kind === 'permission_request')).toBe(true);
    expect(events.some((e) => e.kind === 'companion_speakable_utterance')).toBe(false);
    expect(events.some((e) => e.kind === 'companion_mood_change')).toBe(false);
    expect(events.some((e) => e.kind === 'turn_complete' && e.stopReason === 'end_turn')).toBe(
      true,
    );

    await client.stop();
  });

  it('auto-denies permission requests and emits mood and speakable utterances on the companion channel', async () => {
    const events: ServerEvent[] = [];
    const mock = createMockAcpProcess();

    const client = new AcpClient({
      cwd: process.cwd(),
      channel: 'companion',
      denyUnexpectedPermissions: true,
      spawner: () => mock.proc,
      onEvent: (ev) => {
        events.push(ev);
      },
    });

    await client.start();
    await client.prompt('Hello Kotone');

    expect(events.some((e) => e.kind === 'permission_request')).toBe(false);
    expect(events.some((e) => e.kind === 'companion_mood_change' && e.mood === 'happy')).toBe(true);
    expect(
      events
        .filter((e) => e.kind === 'companion_speakable_utterance')
        .map((e) => e.text),
    ).toEqual(['準備ばっちりだよ、プロデューサー！予定を追加したね。']);
    expect(
      events.some((e) => e.kind === 'companion_turn_complete' && e.stopReason === 'end_turn'),
    ).toBe(true);

    await client.stop();
  });

  it('preserves preferred model and thinking level before session start and across createNewSession', async () => {
    const mock = createMockAcpProcess();
    let spawns = 0;
    const client = new AcpClient({
      cwd: process.cwd(),
      channel: 'companion',
      spawner: () => {
        spawns += 1;
        return mock.proc;
      },
      onEvent: () => {},
    });

    // Updating before start must not spawn agy and must record preferred values.
    await client.setModel('gemini-4-neon');
    await client.setThoughtLevel('high');
    expect(spawns).toBe(0);
    expect(client.getModelConfig()).toEqual({ model: 'gemini-4-neon', thoughtLevel: 'high' });

    await client.start();
    expect(client.getModelConfig()).toEqual({ model: 'gemini-4-neon', thoughtLevel: 'high' });

    await client.createNewSession();
    expect(client.getModelConfig()).toEqual({ model: 'gemini-4-neon', thoughtLevel: 'high' });

    const setCalls = mock.received
      .filter((m) => m.method === 'session/set_config_option')
      .map((m) => m.params as { sessionId: string; configId: string; value: string });
    expect(setCalls).toEqual([
      { sessionId: 'sess-1', configId: 'model', value: 'gemini-4-neon' },
      { sessionId: 'sess-1', configId: 'thought_level', value: 'high' },
      { sessionId: 'sess-2', configId: 'model', value: 'gemini-4-neon' },
      { sessionId: 'sess-2', configId: 'thought_level', value: 'high' },
    ]);

    await client.stop();
  });
});
