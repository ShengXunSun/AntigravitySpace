import {
  execFile,
  execFileSync,
  spawn,
  type ChildProcessWithoutNullStreams,
} from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { IrodoriProcessState, IrodoriProcessStatus, IrodoriTtsConfig } from '@antigravity-space/shared';
import {
  assertLoopbackHttpUrl,
  checkIrodoriHealth,
  fetchSpeechCppModelInfo,
} from './irodori.js';
import {
  DEFAULT_SPEECH_CPP_MODEL_FILE,
  isIrodoriServerDirInstalled,
  isSpeechCppDirInstalled,
} from './ttsConfigStore.js';

const MAX_LOG_LINES = 60;
const STARTUP_TIMEOUT_MS = 120_000;
const POLL_INTERVAL_MS = 400;
const ANSI_PATTERN = /\u001b\[[0-9;]*[a-zA-Z]/g;
const SAFE_ENV_KEYS_FROM_DOTENV = new Set([
  'HF_HOME',
  'HUGGINGFACE_HUB_CACHE',
  'IRODORI_SDPA_CUDNN',
  'HF_HUB_OFFLINE',
  'TRANSFORMERS_OFFLINE',
]);

export interface LauncherProcessLike {
  readonly pid?: number;
  readonly stdout: NodeJS.ReadableStream;
  readonly stderr: NodeJS.ReadableStream;
  kill(signal?: NodeJS.Signals | number): boolean;
  on(event: 'exit', listener: (code: number | null) => void): unknown;
  on(event: 'error', listener: (err: Error) => void): unknown;
}

export type LauncherSpawner = (
  command: string,
  args: string[],
  options: { readonly cwd: string; readonly env: NodeJS.ProcessEnv },
) => LauncherProcessLike;

export type LauncherHealthCheck = (endpointUrl: string) => Promise<boolean>;

export interface IrodoriLauncherOptions {
  readonly getConfig: () => Pick<
    IrodoriTtsConfig,
    'backend' | 'serverDir' | 'endpointUrl' | 'modelFile' | 'device' | 'autoStart'
  >;
  readonly getApiKey?: () => string | undefined;
  readonly cacheDir: string;
  readonly spawner?: LauncherSpawner;
  readonly healthCheck?: LauncherHealthCheck;
  readonly startupTimeoutMs?: number;
  readonly pollIntervalMs?: number;
}

function defaultSpawn(
  command: string,
  args: string[],
  options: { readonly cwd: string; readonly env: NodeJS.ProcessEnv },
): ChildProcessWithoutNullStreams {
  return spawn(command, args, {
    cwd: options.cwd,
    env: options.env,
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
}

function readSafeDotenv(serverDir: string): Record<string, string> {
  const envPath = join(serverDir, '.env');
  if (!existsSync(envPath)) return {};
  const out: Record<string, string> = {};
  try {
    const raw = readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      if (!SAFE_ENV_KEYS_FROM_DOTENV.has(key)) continue;
      let val = trimmed.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (val) out[key] = val;
    }
  } catch {
    // Ignore unreadable .env
  }
  return out;
}

function listGgufModels(serverDir: string): string[] {
  const modelsDir = join(serverDir, 'models');
  if (!existsSync(modelsDir)) return [];
  try {
    return readdirSync(modelsDir)
      .filter((name) => name.toLowerCase().endsWith('.gguf'))
      .sort();
  } catch {
    return [];
  }
}

function listSpeechCppVoices(serverDir: string): Array<{ readonly id: string; readonly path: string }> {
  const voicesDir = join(serverDir, 'voices');
  if (!existsSync(voicesDir)) return [];
  try {
    return readdirSync(voicesDir)
      .filter((name) => name.toLowerCase().endsWith('.voice.gguf'))
      .sort()
      .map((name) => ({
        id: name.slice(0, -'.voice.gguf'.length),
        path: join(voicesDir, name),
      }));
  } catch {
    return [];
  }
}

function hasIrodoriServerKotoneVoice(serverDir: string): boolean {
  const manifestPath = join(serverDir, 'voices', 'voices.json');
  if (!existsSync(manifestPath)) return false;
  try {
    const parsed = JSON.parse(readFileSync(manifestPath, 'utf8')) as unknown;
    return Boolean(parsed && typeof parsed === 'object' && 'kotone' in (parsed as Record<string, unknown>));
  } catch {
    return false;
  }
}

export class IrodoriLauncher {
  private readonly options: IrodoriLauncherOptions;
  private state: IrodoriProcessState = 'stopped';
  private spawnedChild: LauncherProcessLike | null = null;
  private childExited = false;
  private lastError: string | null = null;
  private servedModelId: string | null = null;
  private servedModelDefaultSteps: number | null = null;
  private servedModelFinetune = '';
  private servedModelOptions: ReadonlySet<string> = new Set();
  private readonly logs: string[] = [];
  private startInFlight: Promise<IrodoriProcessStatus> | null = null;
  private stopping = false;

  public constructor(options: IrodoriLauncherOptions) {
    this.options = options;
    const cfg = options.getConfig();
    this.state = this.checkInstalled(cfg.backend, cfg.serverDir) ? 'stopped' : 'not_installed';
  }

  private checkInstalled(backend: IrodoriTtsConfig['backend'], serverDir: string): boolean {
    if (backend === 'speech_cpp') {
      return isSpeechCppDirInstalled(serverDir) && listGgufModels(serverDir).length > 0;
    }
    return isIrodoriServerDirInstalled(serverDir);
  }

  private pushLog(raw: string): void {
    const cleaned = raw.replace(ANSI_PATTERN, '').replace(/\r/g, '');
    for (const line of cleaned.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (/authorization\s*[:=]\s*bearer/i.test(trimmed)) continue;
      this.logs.push(trimmed.slice(0, 400));
      if (this.logs.length > MAX_LOG_LINES) {
        this.logs.splice(0, this.logs.length - MAX_LOG_LINES);
      }
    }
  }

  public getServedModelId(): string | null {
    return this.servedModelId;
  }

  public getSupportedOptions(): ReadonlySet<string> {
    return this.servedModelOptions;
  }

  public shouldPassCustomSteps(): boolean {
    const ft = this.servedModelFinetune.toUpperCase();
    if (ft === 'MF' || ft.includes('PDD')) return false;
    if (this.servedModelDefaultSteps !== null && this.servedModelDefaultSteps <= 4) return false;
    return true;
  }

  public getAvailableVoices(): string[] {
    const cfg = this.options.getConfig();
    if (cfg.backend !== 'speech_cpp') return [];
    return listSpeechCppVoices(cfg.serverDir).map((v) => v.id);
  }

  public getStatus(): IrodoriProcessStatus {
    const cfg = this.options.getConfig();
    const installed = this.checkInstalled(cfg.backend, cfg.serverDir);
    const availableModels = cfg.backend === 'speech_cpp' ? listGgufModels(cfg.serverDir) : [];
    const speechVoices = cfg.backend === 'speech_cpp' ? listSpeechCppVoices(cfg.serverDir) : [];
    const hasKotoneVoice =
      cfg.backend === 'speech_cpp'
        ? speechVoices.some((v) => v.id === 'kotone')
        : hasIrodoriServerKotoneVoice(cfg.serverDir);

    let state = this.state;
    if (!this.spawnedChild && state === 'stopped' && !installed) {
      state = 'not_installed';
    } else if (!this.spawnedChild && state === 'not_installed' && installed) {
      state = 'stopped';
    }

    return {
      state,
      backend: cfg.backend,
      pid: this.spawnedChild && !this.childExited ? (this.spawnedChild.pid ?? null) : null,
      serverDir: cfg.serverDir,
      installed,
      hasKotoneVoice,
      ...(cfg.backend === 'speech_cpp' ? { voiceCount: speechVoices.length } : {}),
      availableModels,
      servedModelId: this.servedModelId,
      autoStart: cfg.autoStart,
      lastError: this.lastError,
      logs: [...this.logs],
    };
  }

  private async isHealthy(endpointUrl: string): Promise<boolean> {
    if (this.options.healthCheck) {
      return this.options.healthCheck(endpointUrl);
    }
    const res = await checkIrodoriHealth(endpointUrl, {
      apiKey: this.options.getApiKey?.(),
      timeoutMs: 2000,
    });
    return res.ok;
  }

  private async refreshServedModelInfo(endpointUrl: string): Promise<void> {
    if (this.options.getConfig().backend !== 'speech_cpp') {
      this.servedModelId = null;
      this.servedModelDefaultSteps = null;
      this.servedModelFinetune = '';
      this.servedModelOptions = new Set();
      return;
    }
    try {
      const info = await fetchSpeechCppModelInfo(endpointUrl, {
        apiKey: this.options.getApiKey?.(),
        timeoutMs: 3000,
      });
      if (info) {
        this.servedModelId = info.id;
        this.servedModelDefaultSteps = info.defaultSteps;
        this.servedModelFinetune = info.finetune;
        this.servedModelOptions = new Set(info.supportedOptions);
      }
    } catch {
      // Ignore transient model metadata fetch failure.
    }
  }

  public start(): Promise<IrodoriProcessStatus> {
    if (this.startInFlight) return this.startInFlight;
    if (this.state === 'ready') return Promise.resolve(this.getStatus());
    const p = this.doStart().finally(() => {
      if (this.startInFlight === p) this.startInFlight = null;
    });
    this.startInFlight = p;
    return p;
  }

  private async doStart(): Promise<IrodoriProcessStatus> {
    this.stopping = false;
    this.lastError = null;
    const cfg = this.options.getConfig();

    let parsedUrl: URL;
    try {
      parsedUrl = assertLoopbackHttpUrl(cfg.endpointUrl);
    } catch (err) {
      this.state = 'error';
      this.lastError = err instanceof Error ? err.message : String(err);
      return this.getStatus();
    }

    // Never spawn a duplicate if an external server is already healthy.
    if (await this.isHealthy(parsedUrl.origin)) {
      this.state = 'ready';
      await this.refreshServedModelInfo(parsedUrl.origin);
      this.pushLog(`Connected to existing voice server at ${parsedUrl.origin}.`);
      return this.getStatus();
    }

    if (!this.checkInstalled(cfg.backend, cfg.serverDir)) {
      this.state = 'not_installed';
      this.lastError =
        cfg.backend === 'speech_cpp'
          ? 'speech.cpp binary or .gguf model was not found in the configured folder.'
          : 'Irodori-TTS-Server .venv Python executable was not found in the configured folder.';
      return this.getStatus();
    }

    const host = parsedUrl.hostname.replace(/^\[|\]$/g, '');
    const port = parsedUrl.port ? Number(parsedUrl.port) : 8088;
    const tmpDir = join(this.options.cacheDir, 'tmp');
    mkdirSync(this.options.cacheDir, { recursive: true });
    mkdirSync(tmpDir, { recursive: true });

    let command: string;
    let args: string[];
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      TMP: tmpDir,
      TEMP: tmpDir,
    };

    if (cfg.backend === 'speech_cpp') {
      const bin = process.platform === 'win32' ? 'speech.exe' : 'speech';
      command = join(cfg.serverDir, bin);
      const models = listGgufModels(cfg.serverDir);
      const chosen =
        models.find((m) => m === basename(cfg.modelFile)) ??
        models.find((m) => m === DEFAULT_SPEECH_CPP_MODEL_FILE) ??
        models[0];
      if (!chosen) {
        this.state = 'not_installed';
        this.lastError = 'No .gguf model found inside models/.';
        return this.getStatus();
      }
      const modelPath = join(cfg.serverDir, 'models', chosen);
      const voices = listSpeechCppVoices(cfg.serverDir);
      args = [
        'serve',
        modelPath,
        '--host',
        host,
        '--port',
        String(port),
        '--device',
        cfg.device || 'auto',
      ];
      for (const v of voices) {
        args.push('--add-voice', `${v.id}=voices/${v.id}.voice.gguf`);
      }
      env.SPEECH_CACHE_DIR = this.options.cacheDir;
      env.NO_COLOR = '1';
      this.pushLog(`Starting speech.cpp (${chosen}, device=${cfg.device || 'auto'}, ${voices.length} voices)...`);
    } else {
      command =
        process.platform === 'win32'
          ? join(cfg.serverDir, '.venv', 'Scripts', 'python.exe')
          : join(cfg.serverDir, '.venv', 'bin', 'python');
      args = ['-m', 'irodori_openai_tts', '--host', host, '--port', String(port)];
      const safeDotenv = readSafeDotenv(cfg.serverDir);
      Object.assign(env, safeDotenv);
      if (safeDotenv.HF_HOME && !env.HUGGINGFACE_HUB_CACHE) {
        env.HUGGINGFACE_HUB_CACHE = join(safeDotenv.HF_HOME, 'hub');
      }
      env.PYTHONUNBUFFERED = '1';
      env.HF_HUB_DISABLE_SYMLINKS_WARNING = '1';
      this.pushLog(`Starting Irodori-TTS-Server on ${host}:${port}...`);
    }

    const spawner = this.options.spawner ?? defaultSpawn;
    this.state = 'starting';
    this.childExited = false;
    this.servedModelId = null;

    let proc: LauncherProcessLike;
    try {
      proc = spawner(command, args, { cwd: cfg.serverDir, env });
    } catch (err) {
      this.state = 'error';
      this.lastError = err instanceof Error ? err.message : String(err);
      this.pushLog(`Failed to spawn voice server: ${this.lastError}`);
      return this.getStatus();
    }

    this.spawnedChild = proc;
    proc.stdout.on('data', (chunk: Buffer | string) => this.pushLog(chunk.toString()));
    proc.stderr.on('data', (chunk: Buffer | string) => this.pushLog(chunk.toString()));

    proc.on('error', (err) => {
      if (this.spawnedChild !== proc) return;
      this.childExited = true;
      this.spawnedChild = null;
      if (!this.stopping) {
        this.state = 'error';
        this.lastError = err.message;
        this.pushLog(`Voice server process error: ${err.message}`);
      }
    });

    proc.on('exit', (code) => {
      if (this.spawnedChild !== proc) return;
      this.childExited = true;
      this.spawnedChild = null;
      this.servedModelId = null;
      if (this.stopping) {
        this.state = 'stopped';
      } else {
        this.state = 'error';
        this.lastError = `Voice server exited unexpectedly (code ${String(code)}).`;
        this.pushLog(this.lastError);
      }
    });

    const timeoutMs = this.options.startupTimeoutMs ?? STARTUP_TIMEOUT_MS;
    const pollMs = this.options.pollIntervalMs ?? POLL_INTERVAL_MS;
    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
      if (this.stopping) {
        return this.getStatus();
      }
      if (this.spawnedChild !== proc || this.childExited) {
        return this.getStatus();
      }
      if (await this.isHealthy(parsedUrl.origin)) {
        if (this.stopping || this.spawnedChild !== proc) return this.getStatus();
        this.state = 'ready';
        await this.refreshServedModelInfo(parsedUrl.origin);
        this.pushLog(`Voice server ready at ${parsedUrl.origin}.`);
        return this.getStatus();
      }
      await new Promise((r) => setTimeout(r, pollMs));
    }

    this.lastError = `Voice server did not become ready within ${Math.round(timeoutMs / 1000)}s.`;
    this.pushLog(this.lastError);
    await this.stop();
    this.state = 'error';
    return this.getStatus();
  }

  public async stop(): Promise<IrodoriProcessStatus> {
    this.stopping = true;
    const proc = this.spawnedChild;
    if (!proc || this.childExited) {
      this.spawnedChild = null;
      this.servedModelId = null;
      const cfg = this.options.getConfig();
      this.state = this.checkInstalled(cfg.backend, cfg.serverDir) ? 'stopped' : 'not_installed';
      return this.getStatus();
    }

    this.state = 'stopping';
    this.pushLog('Stopping managed voice server...');
    try {
      proc.kill('SIGTERM');
    } catch {
      // Ignore already exited child.
    }

    await new Promise<void>((resolveWait) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        resolveWait();
      };
      const timer = setTimeout(() => {
        if (process.platform === 'win32' && typeof proc.pid === 'number') {
          execFile(
            'taskkill.exe',
            ['/PID', String(proc.pid), '/T', '/F'],
            { windowsHide: true },
            () => finish(),
          );
        } else {
          try {
            proc.kill('SIGKILL');
          } catch {
            // Ignore.
          }
          finish();
        }
      }, 1000);
      timer.unref();
      proc.on('exit', () => {
        clearTimeout(timer);
        finish();
      });
    });

    if (this.spawnedChild === proc) {
      this.spawnedChild = null;
      this.childExited = true;
    }
    this.servedModelId = null;
    const cfg = this.options.getConfig();
    this.state = this.checkInstalled(cfg.backend, cfg.serverDir) ? 'stopped' : 'not_installed';
    return this.getStatus();
  }

  public async restart(): Promise<IrodoriProcessStatus> {
    await this.stop();
    return this.start();
  }

  public forceStopSync(): void {
    this.stopping = true;
    const proc = this.spawnedChild;
    this.spawnedChild = null;
    this.servedModelId = null;
    if (!proc || this.childExited) return;
    this.childExited = true;
    try {
      proc.kill();
    } catch {
      // Ignore.
    }
    if (process.platform === 'win32' && typeof proc.pid === 'number') {
      try {
        execFileSync('taskkill.exe', ['/PID', String(proc.pid), '/T', '/F'], {
          windowsHide: true,
          stdio: 'ignore',
        });
      } catch {
        // Already exited.
      }
    }
  }
}
