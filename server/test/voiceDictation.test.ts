import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import type { AcpProcessLike } from '../src/acp/client.js';
import {
  buildVoiceDictationPrompt,
  cleanDictationOutput,
  normalizeAudioMimeType,
} from '../src/companion/voiceDictation.js';
import { startBridgeServer } from '../src/ws/gateway.js';

interface CapturedPrompt {
  readonly sessionId: string;
  readonly prompt: Array<{ type?: string; text?: string; mimeType?: string; data?: string }>;
}

function createFakeMultimodalAcpProc(replyForPrompt: (captured: CapturedPrompt) => string) {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const emitter = new EventEmitter();
  let seq = 0;
  let buf = '';
  const prompts: CapturedPrompt[] = [];
  const closedSessions: string[] = [];
  const createdSessions: Array<{ sessionId: string; mcpServers: unknown[] }> = [];

  stdin.on('data', (chunk: Buffer) => {
    buf += chunk.toString();
    const lines = buf.split('\n');
    buf = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.trim()) continue;
      const msg = JSON.parse(line) as {
        id?: number;
        method?: string;
        params?: {
          sessionId?: string;
          mcpServers?: unknown[];
          prompt?: Array<{ type?: string; text?: string; mimeType?: string; data?: string }>;
        };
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
        seq += 1;
        const sid = `s-${seq}`;
        createdSessions.push({ sessionId: sid, mcpServers: msg.params?.mcpServers ?? [] });
        stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { sessionId: sid } }) + '\n');
      } else if (msg.method === 'session/list') {
        stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { sessions: [] } }) + '\n');
      } else if (msg.method === 'session/close') {
        if (msg.params?.sessionId) closedSessions.push(msg.params.sessionId);
        stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: {} }) + '\n');
      } else if (msg.method === 'session/set_config_option') {
        stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: {} }) + '\n');
      } else if (msg.method === 'session/prompt') {
        const sid = msg.params?.sessionId ?? `s-${seq}`;
        const captured: CapturedPrompt = {
          sessionId: sid,
          prompt: msg.params?.prompt ?? [],
        };
        prompts.push(captured);
        const reply = replyForPrompt(captured);
        stdout.write(
          JSON.stringify({
            jsonrpc: '2.0',
            method: 'session/update',
            params: {
              sessionId: sid,
              update: {
                sessionUpdate: 'agent_message_chunk',
                content: { type: 'text', text: reply },
              },
            },
          }) + '\n',
        );
        stdout.write(
          JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } }) + '\n',
        );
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
  return { proc, prompts, closedSessions, createdSessions };
}

function makeDummyWavBase64(): string {
  const buf = Buffer.alloc(44 + 640);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + 640, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(16000, 24);
  buf.writeUInt32LE(32000, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(640, 40);
  return buf.toString('base64');
}

describe('Multimodal ACP voice dictation', () => {
  it('cleans model wrappers, handles [NO_SPEECH], normalizes audio MIME types, and includes context', () => {
    expect(normalizeAudioMimeType('audio/x-wav; codecs=1')).toBe('audio/wav');
    expect(normalizeAudioMimeType('audio/mp3')).toBe('audio/mpeg');
    expect(cleanDictationOutput('```text\n"Transcript: Schedule a review for tomorrow."\n```')).toBe(
      'Schedule a review for tomorrow.',
    );
    expect(cleanDictationOutput('[NO_SPEECH]')).toBe('');
    expect(cleanDictationOutput('「明天下午三点开会。」')).toBe('明天下午三点开会。');

    const prompt = buildVoiceDictationPrompt({
      channel: 'companion',
      characterName: 'Fujita Kotone',
      userAddress: 'プロデューサー',
      existingDraft: 'Hey Kotone,',
      recentContext: 'User: Check my goals',
    });
    expect(prompt).toContain('Fujita Kotone');
    expect(prompt).toContain('プロデューサー');
    expect(prompt).toContain('Hey Kotone,');
    expect(prompt).toContain('Check my goals');
  });

  it('sends ACP audio attachments via POST /api/voice/dictate on throwaway MCP-free sessions for both channels and enforces origin & MIME checks', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agyspace-dictate-'));
    const geminiFake = createFakeMultimodalAcpProc((cap) => {
      const hasAudio = cap.prompt.some((b) => b.type === 'audio' && b.mimeType === 'audio/wav');
      const promptText = cap.prompt[0]?.text ?? '';
      if (!hasAudio) return 'missing audio';
      return promptText.includes('talking to companion character')
        ? 'Kotone, let us plan tomorrow morning!'
        : 'Schedule a team review for tomorrow at 3 PM.';
    });
    const companionFake = createFakeMultimodalAcpProc((cap) => {
      const hasAudio = cap.prompt.some((b) => b.type === 'audio' && b.mimeType === 'audio/wav');
      return hasAudio ? 'Kotone, let us plan tomorrow morning!' : 'missing audio';
    });

    const bridge = await startBridgeServer({
      port: 0,
      cwd: dir,
      dataDir: dir,
      autoStartTts: false,
      acpSpawner: () => geminiFake.proc,
      companionAcpSpawner: () => companionFake.proc,
    });

    try {
      const wavBase64 = makeDummyWavBase64();

      // 1. Gemini channel dictation.
      const geminiRes = await fetch(`${bridge.url}/api/voice/dictate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: bridge.url,
        },
        body: JSON.stringify({
          audioBase64: wavBase64,
          mimeType: 'audio/wav',
          channel: 'gemini',
          existingDraft: 'Please',
        }),
      });
      expect(geminiRes.status).toBe(200);
      const geminiBody = (await geminiRes.json()) as { ok: boolean; text: string; empty: boolean };
      expect(geminiBody.ok).toBe(true);
      expect(geminiBody.empty).toBe(false);
      expect(geminiBody.text).toBe('Schedule a team review for tomorrow at 3 PM.');
      expect(geminiFake.prompts).toHaveLength(1);
      expect(geminiFake.prompts[0]?.prompt).toHaveLength(2);
      expect(geminiFake.prompts[0]?.prompt[1]).toEqual({
        type: 'audio',
        mimeType: 'audio/wav',
        data: wavBase64,
      });
      // Throwaway session had MCP disabled and was closed immediately after the turn.
      const lastGeminiSess = geminiFake.createdSessions.at(-1);
      expect(lastGeminiSess?.mcpServers).toEqual([]);
      expect(geminiFake.closedSessions).toContain(lastGeminiSess?.sessionId);

      // 2. Companion channel dictation.
      const compRes = await fetch(`${bridge.url}/api/voice/dictate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: bridge.url,
        },
        body: JSON.stringify({
          audioBase64: wavBase64,
          mimeType: 'audio/wav',
          channel: 'companion',
        }),
      });
      expect(compRes.status).toBe(200);
      const compBody = (await compRes.json()) as { ok: boolean; text: string };
      expect(compBody.ok).toBe(true);
      expect(compBody.text).toBe('Kotone, let us plan tomorrow morning!');
      const allPrompts = [...geminiFake.prompts, ...companionFake.prompts];
      expect(allPrompts).toHaveLength(2);
      expect(allPrompts[1]?.prompt[0]?.text).toContain('Fujita Kotone');
      expect(allPrompts[1]?.prompt[1]?.type).toBe('audio');

      // 3. Rejects foreign origins with 403 and unsupported MIME with 400.
      const badOrigin = await fetch(`${bridge.url}/api/voice/dictate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://evil.example.com',
        },
        body: JSON.stringify({ audioBase64: wavBase64, mimeType: 'audio/wav' }),
      });
      expect(badOrigin.status).toBe(403);

      const badMime = await fetch(`${bridge.url}/api/voice/dictate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: bridge.url,
        },
        body: JSON.stringify({ audioBase64: wavBase64, mimeType: 'application/pdf' }),
      });
      expect(badMime.status).toBe(400);
    } finally {
      await bridge.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
