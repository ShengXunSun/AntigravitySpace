import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { IrodoriLauncher, type LauncherProcessLike } from '../src/tts/irodoriLauncher.js';

function makeMockProc(pid = 4242): {
  proc: LauncherProcessLike;
  stdout: PassThrough;
  stderr: PassThrough;
  killed: () => boolean;
} {
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const emitter = new EventEmitter();
  let wasKilled = false;
  const proc: LauncherProcessLike = {
    pid,
    stdout,
    stderr,
    kill() {
      wasKilled = true;
      emitter.emit('exit', 0);
      return true;
    },
    on(event: 'exit' | 'error', listener: (...args: unknown[]) => void) {
      emitter.on(event, listener);
    },
  };
  return { proc, stdout, stderr, killed: () => wasKilled };
}

function makeFakeSpeechDir(root: string): void {
  const bin = process.platform === 'win32' ? 'speech.exe' : 'speech';
  writeFileSync(join(root, bin), 'stub');
  mkdirSync(join(root, 'models'), { recursive: true });
  mkdirSync(join(root, 'voices'), { recursive: true });
  writeFileSync(join(root, 'models', 'Irodori-TTS-1.3B-v5-F16.gguf'), 'gguf');
  writeFileSync(join(root, 'voices', 'kotone.voice.gguf'), 'voice');
  writeFileSync(join(root, 'voices', 'kotone_happy.voice.gguf'), 'voice');
}

describe('IrodoriLauncher', () => {
  it('reports not_installed when speech.cpp binary or model is missing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'agyspace-launcher-empty-'));
    try {
      const launcher = new IrodoriLauncher({
        getConfig: () => ({
          backend: 'speech_cpp',
          serverDir: dir,
          endpointUrl: 'http://127.0.0.1:18999',
          modelFile: 'Irodori-TTS-1.3B-v5-F16.gguf',
          device: 'auto',
          autoStart: true,
        }),
        cacheDir: join(dir, 'cache'),
        healthCheck: async () => false,
      });
      const st = launcher.getStatus();
      expect(st.state).toBe('not_installed');
      expect(st.installed).toBe(false);
      expect(st.hasKotoneVoice).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('transitions stopped -> starting -> ready, caps logs at 60 lines, and stops only its spawned child', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agyspace-launcher-ok-'));
    makeFakeSpeechDir(dir);
    let checks = 0;
    const mock = makeMockProc(9001);
    let capturedArgs: string[] = [];

    try {
      const launcher = new IrodoriLauncher({
        getConfig: () => ({
          backend: 'speech_cpp',
          serverDir: dir,
          endpointUrl: 'http://127.0.0.1:18998',
          modelFile: 'Irodori-TTS-1.3B-v5-F16.gguf',
          device: 'Vulkan0',
          autoStart: true,
        }),
        cacheDir: join(dir, 'cache'),
        pollIntervalMs: 5,
        startupTimeoutMs: 2000,
        spawner: (_cmd, args) => {
          capturedArgs = args;
          for (let i = 0; i < 80; i++) {
            mock.stdout.write(`line-${i}\n`);
          }
          mock.stderr.write('Authorization: Bearer secret-token-should-not-log\n');
          return mock.proc;
        },
        healthCheck: async () => {
          checks += 1;
          return checks >= 3;
        },
      });

      expect(launcher.getStatus().installed).toBe(true);
      expect(launcher.getStatus().hasKotoneVoice).toBe(true);
      expect(launcher.getStatus().voiceCount).toBe(2);
      expect(launcher.getAvailableVoices()).toEqual(['kotone', 'kotone_happy']);
      expect(launcher.getStatus().availableModels).toEqual(['Irodori-TTS-1.3B-v5-F16.gguf']);

      const ready = await launcher.start();
      expect(ready.state).toBe('ready');
      expect(ready.pid).toBe(9001);
      expect(capturedArgs).toContain('serve');
      expect(capturedArgs).toContain('Vulkan0');
      expect(capturedArgs).toContain('kotone=voices/kotone.voice.gguf');
      expect(ready.logs.length).toBeLessThanOrEqual(60);
      expect(ready.logs.join('\n')).not.toContain('secret-token-should-not-log');

      const stopped = await launcher.stop();
      expect(stopped.state).toBe('stopped');
      expect(stopped.pid).toBeNull();
      expect(mock.killed()).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('attaches to an already-running external server without spawning or killing it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agyspace-launcher-ext-'));
    let spawns = 0;
    try {
      const launcher = new IrodoriLauncher({
        getConfig: () => ({
          backend: 'speech_cpp',
          serverDir: dir,
          endpointUrl: 'http://127.0.0.1:18997',
          modelFile: 'Irodori-TTS-1.3B-v5-F16.gguf',
          device: 'auto',
          autoStart: true,
        }),
        cacheDir: join(dir, 'cache'),
        spawner: () => {
          spawns += 1;
          return makeMockProc().proc;
        },
        healthCheck: async () => true,
      });

      const ready = await launcher.start();
      expect(ready.state).toBe('ready');
      expect(ready.pid).toBeNull();
      expect(spawns).toBe(0);

      const stopped = await launcher.stop();
      expect(stopped.pid).toBeNull();
      expect(spawns).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
