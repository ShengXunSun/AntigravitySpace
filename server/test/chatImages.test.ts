import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { ClientCommandSchema, type ServerEvent } from '@antigravity-space/shared';
import type { AcpProcessLike } from '../src/acp/client.js';
import { CompanionStoryLog } from '../src/companion/storyLog.js';
import { startBridgeServer } from '../src/ws/gateway.js';

// Tiny 1x1 PNG base64 payload for multimodal tests.
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const TINY_PNG_THUMB = `data:image/png;base64,${TINY_PNG_BASE64}`;

interface RecordedPromptCall {
  readonly sessionId: string;
  readonly prompt: Array<{
    readonly type: string;
    readonly text?: string;
    readonly mimeType?: string;
    readonly data?: string;
  }>;
}

function createRecordingAcp(options: {
  readonly sessionId: string;
  readonly replyText: string;
}) {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const emitter = new EventEmitter();
  const prompts: RecordedPromptCall[] = [];

  let buf = '';
  stdin.on('data', (chunk: Buffer) => {
    buf += chunk.toString();
    const lines = buf.split('\n');
    buf = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.trim()) continue;
      const msg = JSON.parse(line) as {
        id?: number;
        method?: string;
        params?: Record<string, unknown>;
      };
      if (msg.method === 'initialize') {
        stdout.write(
          JSON.stringify({
            jsonrpc: '2.0',
            id: msg.id,
            result: {
              protocolVersion: 1,
              agentCapabilities: { promptCapabilities: { image: true, audio: true } },
            },
          }) + '\n',
        );
      } else if (msg.method === 'session/new') {
        stdout.write(
          JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { sessionId: options.sessionId } }) +
            '\n',
        );
      } else if (msg.method === 'session/prompt' && msg.id !== undefined) {
        const params = msg.params as unknown as RecordedPromptCall;
        prompts.push(params);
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
        stdout.write(
          JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } }) + '\n',
        );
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

  return { proc, prompts };
}

function waitForEvent(
  events: ServerEvent[],
  predicate: (ev: ServerEvent) => boolean,
  timeoutMs = 5000,
): Promise<ServerEvent> {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + timeoutMs;
    const tick = () => {
      const hit = events.find(predicate);
      if (hit) return resolve(hit);
      if (Date.now() > deadline) {
        return reject(new Error(`Timed out waiting for event. Seen: ${events.map((e) => e.kind).join(', ')}`));
      }
      setTimeout(tick, 15);
    };
    tick();
  });
}

describe('Multimodal chat image attachments (Gemini + Character Talk)', () => {
  it('validates image schemas and rejects >4 images or invalid thumbnail data URLs', () => {
    const valid = ClientCommandSchema.safeParse({
      kind: 'prompt',
      text: '',
      images: [
        {
          name: 'clip.png',
          mimeType: 'image/png',
          data: TINY_PNG_BASE64,
          thumbnailDataUrl: TINY_PNG_THUMB,
          width: 640,
          height: 480,
        },
      ],
    });
    expect(valid.success).toBe(true);

    const tooMany = ClientCommandSchema.safeParse({
      kind: 'companion_prompt',
      text: 'hi',
      images: Array.from({ length: 5 }, (_, i) => ({
        name: `img-${i}.png`,
        mimeType: 'image/png' as const,
        data: TINY_PNG_BASE64,
      })),
    });
    expect(tooMany.success).toBe(false);

    const badThumb = ClientCommandSchema.safeParse({
      kind: 'prompt',
      text: 'hi',
      images: [
        {
          name: 'evil.png',
          mimeType: 'image/png',
          data: TINY_PNG_BASE64,
          thumbnailDataUrl: 'javascript:alert(1)',
        },
      ],
    });
    expect(badThumb.success).toBe(false);
  });

  it('forwards image content blocks to Gemini ACP and Companion ACP, supports image-only messages, and persists only compressed thumbnails in JSONL', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agyspace-images-'));
    const geminiMock = createRecordingAcp({
      sessionId: 'gem-img-1',
      replyText: 'I see a screenshot of your layout.',
    });
    const companionMock = createRecordingAcp({
      sessionId: 'comp-img-1',
      replyText:
        '[mood:happy]\n[cue:glad]\n[SPEAK]わあ、すごい画像だね！[/SPEAK]\n[SUBTITLE]Whoa, nice picture![/SUBTITLE]\n<memory_summary>Looked at an attached screenshot together.</memory_summary>',
    });

    const bridge = await startBridgeServer({
      port: 0,
      cwd: dir,
      dataDir: dir,
      acpSpawner: () => geminiMock.proc,
      companionAcpSpawner: () => companionMock.proc,
    });

    const ws = new WebSocket(`ws://127.0.0.1:${bridge.port}/ws`, {
      headers: { Origin: bridge.url },
    });
    const events: ServerEvent[] = [];
    ws.on('message', (raw) => {
      events.push(JSON.parse(raw.toString()) as ServerEvent);
    });

    try {
      await new Promise<void>((resolve, reject) => {
        ws.once('open', () => resolve());
        ws.once('error', reject);
      });
      await waitForEvent(events, (e) => e.kind === 'session_ready');

      // 1. Gemini Assistant: image-only message (empty text).
      ws.send(
        JSON.stringify({
          kind: 'prompt',
          text: '',
          images: [
            {
              name: 'screen.png',
              mimeType: 'image/png',
              data: TINY_PNG_BASE64,
              thumbnailDataUrl: TINY_PNG_THUMB,
              width: 1200,
              height: 800,
            },
          ],
        }),
      );
      await waitForEvent(events, (e) => e.kind === 'turn_complete');
      expect(geminiMock.prompts).toHaveLength(1);
      const gemParts = geminiMock.prompts[0]!.prompt;
      expect(gemParts[0]?.type).toBe('text');
      expect(gemParts[0]?.text).toContain('inspect and interpret');
      expect(gemParts[1]).toEqual({
        type: 'image',
        mimeType: 'image/png',
        data: TINY_PNG_BASE64,
      });

      // 2. Character Talk: text + image, with distinct raw data vs compressed thumbnail.
      const distinctRawData = Buffer.from('RAW_FULL_RES_IMAGE_BYTES_SENT_TO_ACP_ONLY').toString('base64');
      ws.send(
        JSON.stringify({
          kind: 'companion_prompt',
          text: 'What do you think of this?',
          images: [
            {
              name: 'poster.webp',
              mimeType: 'image/webp',
              data: distinctRawData,
              thumbnailDataUrl: TINY_PNG_THUMB,
              width: 1920,
              height: 1080,
            },
          ],
        }),
      );
      await waitForEvent(events, (e) => e.kind === 'companion_turn_complete');

      expect(companionMock.prompts).toHaveLength(1);
      const compParts = companionMock.prompts[0]!.prompt;
      expect(compParts[0]?.type).toBe('text');
      expect(compParts[0]?.text).toContain('What do you think of this?');
      expect(compParts[0]?.text).toContain('[User attached 1 image.');
      expect(compParts[1]).toEqual({
        type: 'image',
        mimeType: 'image/webp',
        data: distinctRawData,
      });

      // 3. Verify compressed thumbnail persisted in JSONL story log, without raw full-res base64.
      const logPath = join(dir, 'companion', 'stories', 'kotone-default.jsonl');
      const rawJsonl = readFileSync(logPath, 'utf8');
      expect(rawJsonl).not.toContain(distinctRawData);
      expect(rawJsonl).toContain(TINY_PNG_THUMB);

      const log = new CompanionStoryLog(join(dir, 'companion'));
      const turns = log.readTurns('kotone-default');
      expect(turns).toHaveLength(1);
      expect(turns[0]?.images).toEqual([
        {
          name: 'poster.webp',
          mimeType: 'image/webp',
          thumbnailDataUrl: TINY_PNG_THUMB,
          width: 1920,
          height: 1080,
        },
      ]);

      // Resume formatting keeps lightweight text marker without dumping base64.
      const resumeText = log.formatForResume(turns, 'Fujita Kotone', 'Producer', {
        recentFullFloors: 6,
        maxResumeTokens: 16_000,
        summaryLengthHint: 120,
      });
      expect(resumeText).toContain('[Attached 1 image]');
      expect(resumeText).not.toContain('data:image/');

      // 4. Empty text + no images returns a clean error without crashing.
      const beforeErrors = events.filter((e) => e.kind === 'error').length;
      ws.send(JSON.stringify({ kind: 'prompt', text: '   ' }));
      await waitForEvent(
        events,
        (e) => e.kind === 'error' && events.filter((x) => x.kind === 'error').length > beforeErrors,
      );
    } finally {
      ws.close();
      await bridge.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
