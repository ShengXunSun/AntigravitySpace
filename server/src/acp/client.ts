import {
  execFile,
  execFileSync,
  spawn,
  type ChildProcessWithoutNullStreams,
} from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import readline from 'node:readline';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  CompanionReplyStreamParser,
  DEFAULT_AGENT_MODEL,
  DEFAULT_CONTEXT_WINDOW_TOKENS,
  DEFAULT_THOUGHT_LEVEL,
  diversifyCueChoice,
  getMoodCuesForIdol,
  normalizeContextWindowSize,
  pickVariedCueFromPool,
  resolveVoiceForEmotion,
  sanitizeCueForIdol,
  stripIrodoriTags,
  type AuthMethod,
  type AvatarMood,
  type ChatChannel,
  type CompanionCue,
  type CompanionServerEvent,
  type ContextUsage,
  type GeminiServerEvent,
  type HistoryMessage,
  type ModelOption,
  type PermissionOption,
  type PermissionRequest,
  type PlanQuota,
  type ServerEvent,
  type SessionSummary,
} from '@antigravity-space/shared';
import { logEvent } from '../logger.js';
import {
  SPACE_AUTOMATIONS_MCP_SERVER_NAME,
  SPACE_AUTOMATIONS_MCP_TOOLS,
} from '../mcp/loopsMcp.js';
import {
  SPACE_WORKSPACE_MCP_SERVER_NAME,
  SPACE_WORKSPACE_READONLY_TOOLS,
} from '../mcp/workspaceMcp.js';
import { GEMINI_SYSTEM_PROMPT, STYLE_CAPTION_BY_MOOD } from './prompts.js';

export interface AcpMcpServerConfig {
  readonly type: 'http';
  readonly name: string;
  readonly url: string;
  readonly headers: ReadonlyArray<{ readonly name: string; readonly value: string }>;
}

export interface DetectedScheduleCall {
  readonly toolCallId: string;
  readonly cron: string;
  readonly prompt: string;
  readonly userPromptContext: string;
}

export interface AcpProcessLike {
  readonly pid?: number;
  readonly stdin: NodeJS.WritableStream;
  readonly stdout: NodeJS.ReadableStream;
  readonly stderr: NodeJS.ReadableStream;
  kill(): boolean;
  on(event: 'exit', listener: (code: number | null) => void): unknown;
  on(event: 'error', listener: (err: NodeJS.ErrnoException) => void): unknown;
}

export type AcpSpawner = (binary: string, args: string[], cwd: string) => AcpProcessLike;

export interface AcpAutoApproveRule {
  readonly serverName: string;
  readonly tools: readonly string[];
}

export interface AcpAudioAttachment {
  readonly type: 'audio';
  readonly mimeType: string;
  readonly data: string;
}

export interface AcpImageAttachment {
  readonly type: 'image';
  readonly mimeType: string;
  readonly data: string;
}

export type AcpPromptAttachment = AcpAudioAttachment | AcpImageAttachment;

export interface AcpRawTurnResult {
  readonly turnId: string;
  readonly rawText: string;
  readonly stopReason: string;
  readonly mood: AvatarMood;
  readonly spokenText: string;
  readonly displayText: string;
  readonly memorySummary: string;
  readonly contextUsage: ContextUsage;
}

export interface AcpClientOptions {
  readonly cwd: string;
  readonly channel?: ChatChannel;
  readonly systemPromptAppend?: string;
  readonly enableSpeechParser?: boolean;
  readonly denyUnexpectedPermissions?: boolean;
  readonly autoApproveAll?: boolean;
  readonly suppressTurnCompleteEmit?: boolean;
  readonly autoApproveMcpServers?: readonly AcpAutoApproveRule[];
  readonly onSessionCreated?: (sessionId: string) => void;
  readonly binaryPath?: string;
  readonly spawner?: AcpSpawner;
  readonly defaultModel?: string;
  readonly defaultThoughtLevel?: string;
  readonly mcpServers?: readonly AcpMcpServerConfig[];
  readonly onScheduleToolDetected?: (call: DetectedScheduleCall) => void;
  readonly onEvent: (event: ServerEvent) => void;
}



const JsonRpcEnvelopeSchema = z.object({
  jsonrpc: z.string().optional(),
  id: z.union([z.number(), z.string()]).optional(),
  method: z.string().optional(),
  params: z.unknown().optional(),
  result: z.unknown().optional(),
  error: z.object({ code: z.number().optional(), message: z.string() }).optional(),
});

class RpcError extends Error {
  public readonly code: number | undefined;

  public constructor(message: string, code?: number) {
    super(message);
    this.name = 'RpcError';
    this.code = code;
  }
}

function isAuthRequiredError(err: unknown): boolean {
  if (err instanceof RpcError && err.code === -32000) return true;
  const msg = err instanceof Error ? err.message : String(err);
  return /auth(entication)?\s*required|not\s+authenticated|unauthenticated/i.test(msg);
}

interface PendingRpc {
  readonly resolve: (value: unknown) => void;
  readonly reject: (err: Error) => void;
  readonly timer: NodeJS.Timeout;
}

export function resolveAgyBinary(override?: string): string {
  if (override && override.trim().length > 0) return override;
  if (process.env.AGY_BIN && existsSync(process.env.AGY_BIN)) {
    return process.env.AGY_BIN;
  }
  const localAppData = process.env.LOCALAPPDATA;
  if (localAppData) {
    const candidate = join(localAppData, 'agy', 'bin', 'agy.exe');
    if (existsSync(candidate)) return candidate;
  }
  return process.platform === 'win32' ? 'agy.exe' : 'agy';
}

function defaultSpawn(binary: string, args: string[], cwd: string): ChildProcessWithoutNullStreams {
  return spawn(binary, args, {
    cwd,
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
}

function pickAllowOption(options: readonly PermissionOption[]): PermissionOption | undefined {
  return (
    options.find((o) => o.kind === 'allow_once') ??
    options.find((o) => o.kind === 'allow_always') ??
    options.find((o) => o.optionId.toLowerCase().includes('allow')) ??
    options[0]
  );
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function extractConfigOptions(
  raw: unknown,
): {
  models: ModelOption[];
  currentModel: string | null;
  thoughtLevels: ModelOption[];
  currentThoughtLevel: string | null;
} {
  let models: ModelOption[] = [];
  let currentModel: string | null = null;
  let thoughtLevels: ModelOption[] = [];
  let currentThoughtLevel: string | null = null;

  if (!Array.isArray(raw)) {
    return { models, currentModel, thoughtLevels, currentThoughtLevel };
  }

  for (const entry of raw) {
    const rec = asRecord(entry);
    if (!rec) continue;
    const id = typeof rec.id === 'string' ? rec.id : '';
    const optionsRaw = Array.isArray(rec.options) ? rec.options : [];
    const parsedOptions: ModelOption[] = [];
    for (const opt of optionsRaw) {
      const o = asRecord(opt);
      if (o && typeof o.value === 'string' && typeof o.name === 'string') {
        parsedOptions.push({ value: o.value, name: o.name });
      }
    }
    if (id === 'model') {
      models = parsedOptions;
      if (typeof rec.currentValue === 'string' && rec.currentValue.trim()) {
        currentModel = rec.currentValue.trim();
      }
    } else if (id === 'thought_level') {
      thoughtLevels = parsedOptions;
      if (typeof rec.currentValue === 'string' && rec.currentValue.trim()) {
        currentThoughtLevel = rec.currentValue.trim();
      }
    }
  }

  return { models, currentModel, thoughtLevels, currentThoughtLevel };
}

export class AcpClient {
  private readonly options: AcpClientOptions;
  private readonly channel: ChatChannel;
  private readonly speechEnabled: boolean;
  private systemPromptAppend: string;
  private activeIdolId: string | null = 'fktn';
  private activeVoiceBase: string | null = 'kotone';
  private autoApproveAll: boolean;
  private proc: AcpProcessLike | null = null;
  private nextId = 1;
  private readonly pending = new Map<number | string, PendingRpc>();
  private readonly pendingPermissions = new Map<
    string,
    { readonly rpcId: number | string; readonly options: readonly PermissionOption[]; readonly title: string }
  >();
  private readonly companionParser = new CompanionReplyStreamParser();
  private activeTurnRawChunks: string[] = [];
  private activeTurnMood: AvatarMood = 'neutral';
  private activeTurnCue: CompanionCue | null = null;
  private activeTurnStyleCaption: string | null = null;
  private recentCues: CompanionCue[] = [];

  private activeSessionId: string | null = null;
  private activeTurnId: string | null = null;
  private tierName = 'Antigravity';
  private models: ModelOption[] = [];
  private preferredModel: string;
  private currentModel: string;
  private thoughtLevels: ModelOption[] = [];
  private preferredThoughtLevel: string;
  private currentThoughtLevel: string;
  private capabilities = { gcalendar: false, gdrive: false, schedule: false };
  private authMethods: AuthMethod[] = [];
  private canLogout = false;
  private authRequired = false;
  private authenticating = false;
  private missingBinary = false;
  private usedTokens = 0;
  private contextSize = DEFAULT_CONTEXT_WINDOW_TOKENS;
  private contextUsage: ContextUsage = {
    used: 0,
    size: DEFAULT_CONTEXT_WINDOW_TOKENS,
    inputTokens: 0,
    outputTokens: 0,
    cachedReadTokens: 0,
    cachedWriteTokens: 0,
    thoughtTokens: 0,
    totalTokens: 0,
    cacheHitRate: 0,
    outputTokensPerSec: 0,
    turnCount: 0,
    sessionTotalTokens: 0,
  };
  private replayState: {
    readonly sessionId: string;
    title: string;
    messages: HistoryMessage[];
  } | null = null;
  private turnQueue: Promise<void> = Promise.resolve();
  private turnQueueDepth = 0;
  private capturingBuffer: string[] | null = null;
  private backgroundSessionId: string | null = null;
  private lastUserPrompt = '';
  private readonly mirroredScheduleCallIds = new Set<string>();
  private stopping = false;
  private procExited = false;

  public constructor(options: AcpClientOptions) {
    this.options = options;
    this.channel = options.channel ?? 'gemini';
    this.speechEnabled =
      this.channel === 'companion' && options.enableSpeechParser !== false;
    this.systemPromptAppend =
      options.systemPromptAppend ??
      (this.channel === 'gemini' ? GEMINI_SYSTEM_PROMPT : '');
    this.autoApproveAll = Boolean(options.autoApproveAll);
    this.preferredModel = options.defaultModel?.trim() || DEFAULT_AGENT_MODEL;
    this.currentModel = this.preferredModel;
    this.preferredThoughtLevel = options.defaultThoughtLevel?.trim() || DEFAULT_THOUGHT_LEVEL;
    this.currentThoughtLevel = this.preferredThoughtLevel;
  }

  public getChannel(): ChatChannel {
    return this.channel;
  }

  public isRunning(): boolean {
    return this.proc !== null && !this.procExited;
  }

  public isBusy(): boolean {
    return this.turnQueueDepth > 0 || this.activeTurnId !== null || this.backgroundSessionId !== null;
  }

  public setSystemPromptAppend(text: string): void {
    this.systemPromptAppend = text;
  }

  public setActiveVoiceBase(voiceBase: string | null): void {
    this.activeVoiceBase = voiceBase && voiceBase.trim() ? voiceBase.trim() : null;
  }

  public setActiveIdolId(idolId: string | null): void {
    const next = idolId && idolId.trim() ? idolId.trim() : null;
    if (next !== this.activeIdolId) {
      this.recentCues = [];
    }
    this.activeIdolId = next;
  }

  public getRecentCues(): readonly CompanionCue[] {
    return [...this.recentCues];
  }

  public recordExternalCue(cue: CompanionCue): void {
    if (!cue || cue === 'idle') return;
    this.recentCues.push(cue);
    if (this.recentCues.length > 4) {
      this.recentCues.splice(0, this.recentCues.length - 4);
    }
  }

  public setPreferredModel(model: string): void {
    const trimmed = model.trim();
    if (!trimmed) return;
    this.preferredModel = trimmed;
    if (!this.activeSessionId) {
      this.currentModel = trimmed;
    }
  }

  public setPreferredThoughtLevel(thoughtLevel: string): void {
    const trimmed = thoughtLevel.trim();
    if (!trimmed) return;
    this.preferredThoughtLevel = trimmed;
    if (!this.activeSessionId) {
      this.currentThoughtLevel = trimmed;
    }
  }

  public getModelConfig(): { readonly model: string; readonly thoughtLevel: string } {
    return {
      model: this.currentModel,
      thoughtLevel: this.currentThoughtLevel,
    };
  }

  public setAutoApproveAll(enabled: boolean): void {
    this.autoApproveAll = enabled;
    if (!enabled || this.pendingPermissions.size === 0) return;
    const queued = [...this.pendingPermissions.entries()];
    for (const [requestId, pending] of queued) {
      const allowOption = pickAllowOption(pending.options);
      if (!allowOption) continue;
      this.pendingPermissions.delete(requestId);
      logEvent('info', 'acp_auto_approved_turbo', {
        channel: this.channel,
        tool: pending.title,
      });
      this.writeRaw({
        jsonrpc: '2.0',
        id: pending.rpcId,
        result: {
          outcome: {
            outcome: 'selected',
            optionId: allowOption.optionId,
          },
        },
      });
    }
  }

  private emitGemini(event: GeminiServerEvent): void {
    this.options.onEvent(event);
  }

  private emitCompanion(event: CompanionServerEvent): void {
    this.options.onEvent(event);
  }

  public async start(): Promise<void> {
    if (this.proc || this.stopping) return;
    this.missingBinary = false;
    this.authRequired = false;
    const binary = resolveAgyBinary(this.options.binaryPath);
    const spawner = this.options.spawner ?? defaultSpawn;

    if (this.channel === 'gemini') {
      this.options.onEvent({
        kind: 'status',
        state: 'connecting',
        message: 'Starting agy acp runtime...',
      });
    }

    const proc = spawner(binary, ['acp'], this.options.cwd);
    this.proc = proc;
    this.procExited = false;

    const rl = readline.createInterface({ input: proc.stdout });
    rl.on('line', (line) => {
      this.handleLine(line);
    });

    proc.on('error', (err: Error) => {
      this.procExited = true;
      rl.close();
      this.rejectAllPending(err);
      if (this.proc === proc) {
        this.proc = null;
        this.activeSessionId = null;
      }
      const errCode = 'code' in err ? (err as NodeJS.ErrnoException).code : undefined;
      if (errCode === 'ENOENT') {
        this.missingBinary = true;
        if (this.channel === 'gemini') {
          this.options.onEvent({
            kind: 'setup_required',
            reason: 'agy_not_found',
            message:
              'Antigravity CLI (agy) is not installed on this computer. Install it once, then click Check Again.',
            downloadUrl: 'https://antigravity.google/download',
          });
        } else {
          this.emitCompanion({
            channel: 'companion',
            kind: 'companion_error',
            message: 'Antigravity CLI (agy) is not installed on this computer.',
          });
        }
      }
    });

    proc.stderr.on('data', (chunk: Buffer | string) => {
      const text = chunk.toString().trim();
      if (text.length > 0) {
        logEvent('warn', 'acp_stderr', { text: text.slice(0, 400) });
      }
    });

    proc.on('exit', (code) => {
      this.procExited = true;
      rl.close();
      logEvent('warn', 'acp_exit', { code });
      this.rejectAllPending(new Error(`agy acp exited with code ${String(code)}`));
      if (this.proc === proc) {
        this.proc = null;
        this.activeSessionId = null;
      }
      if (!this.stopping && !this.missingBinary) {
        if (this.channel === 'gemini') {
          this.options.onEvent({
            kind: 'status',
            state: 'error',
            message: `agy acp exited (${String(code)})`,
          });
        } else {
          this.emitCompanion({
            channel: 'companion',
            kind: 'companion_error',
            message: `Companion runtime exited (${String(code)})`,
          });
        }
      }
    });

    const initRaw = await this.rpc('initialize', {
      protocolVersion: 1,
      clientCapabilities: {
        fs: { readTextFile: false, writeTextFile: false },
        terminal: false,
      },
      clientInfo: { name: 'antigravity-space', version: '2.0.0' },
    });

    this.parseInitializeCapabilities(initRaw);

    if (this.stopping) return;
    try {
      await this.createNewSession();
    } catch (err) {
      if (isAuthRequiredError(err)) {
        this.authRequired = true;
        if (this.channel === 'gemini') {
          this.options.onEvent({
            kind: 'auth_required',
            authMethods: this.authMethods,
            message: 'Sign in with your own Google account or Gemini API key to start chatting.',
            authenticating: false,
          });
        } else {
          this.emitCompanion({
            channel: 'companion',
            kind: 'companion_error',
            message: 'Sign in through the Gemini assistant panel before chatting with your companion.',
          });
        }
        return;
      }
      throw err;
    }
  }

  public isAuthRequired(): boolean {
    return this.authRequired;
  }

  public isMissingBinary(): boolean {
    return this.missingBinary;
  }

  public getAuthMethods(): readonly AuthMethod[] {
    return this.authMethods;
  }

  public isAuthenticating(): boolean {
    return this.authenticating;
  }

  public async authenticate(methodId: string, apiKey?: string): Promise<void> {
    if (!this.proc) {
      await this.start();
      if (!this.proc) return;
    }
    this.authenticating = true;
    this.options.onEvent({
      kind: 'auth_required',
      authMethods: this.authMethods,
      message: 'Complete sign-in in the browser window that just opened...',
      authenticating: true,
    });

    try {
      const params: Record<string, unknown> = { methodId };
      if (apiKey && apiKey.trim().length > 0) {
        params._meta = { apiKey: apiKey.trim() };
      }
      await this.rpc('authenticate', params, 180_000);
      this.authRequired = false;
      this.authenticating = false;
      await this.createNewSession();
    } catch (err) {
      this.authenticating = false;
      this.authRequired = true;
      const message = err instanceof Error ? err.message : String(err);
      this.options.onEvent({
        kind: 'auth_required',
        authMethods: this.authMethods,
        message: `Sign-in failed: ${message}`,
        authenticating: false,
      });
      throw err;
    }
  }

  public async logout(): Promise<void> {
    if (!this.proc) return;
    if (this.canLogout) {
      await this.rpc('logout', {}, 15_000).catch((err: unknown) => {
        logEvent('warn', 'acp_logout_failed', { error: String(err) });
      });
    }
    this.activeSessionId = null;
    this.authRequired = true;
    this.authenticating = false;
    this.options.onEvent({
      kind: 'auth_required',
      authMethods: this.authMethods,
      message: 'Signed out. Sign in with a Google account or Gemini API key to continue.',
      authenticating: false,
    });
  }

  public async retryConnect(): Promise<void> {
    this.stopping = false;
    if (this.proc) {
      await this.stop();
      this.stopping = false;
    }
    await this.start();
  }

  public async createNewSession(): Promise<string> {
    if (!this.proc) {
      await this.start();
      if (this.activeSessionId) return this.activeSessionId;
    }
    const raw = await this.rpc('session/new', {
      cwd: this.options.cwd,
      mcpServers: this.getMcpServersPayload(),
      ...(this.systemPromptAppend.trim().length > 0
        ? {
            _meta: {
              antigravity: {
                systemPrompt: {
                  append: this.systemPromptAppend,
                },
              },
            },
          }
        : {}),
    });

    const rec = asRecord(raw);
    const sessionId = typeof rec?.sessionId === 'string' ? rec.sessionId : '';
    if (!sessionId) {
      throw new Error('ACP session/new returned no sessionId');
    }
    this.activeSessionId = sessionId;
    this.resetContextUsage();
    this.options.onSessionCreated?.(sessionId);

    const cfg = extractConfigOptions(rec?.configOptions);
    if (cfg.models.length > 0) this.models = cfg.models;
    if (cfg.currentModel !== null) this.currentModel = cfg.currentModel;
    if (cfg.thoughtLevels.length > 0) this.thoughtLevels = cfg.thoughtLevels;
    if (cfg.currentThoughtLevel !== null) this.currentThoughtLevel = cfg.currentThoughtLevel;

    const meta = asRecord(rec?._meta);
    const agyMeta = asRecord(meta?.antigravity);
    const tier = asRecord(agyMeta?.tier);
    if (tier && typeof tier.name === 'string' && tier.name.length > 0) {
      this.tierName = tier.name;
    }

    const desiredModel = this.preferredModel;
    if (
      desiredModel &&
      this.models.some((m) => m.value === desiredModel) &&
      this.currentModel !== desiredModel
    ) {
      await this.setModel(desiredModel);
    }

    const desiredThought = this.preferredThoughtLevel;
    if (
      desiredThought &&
      this.thoughtLevels.some((t) => t.value === desiredThought) &&
      this.currentThoughtLevel !== desiredThought
    ) {
      await this.setThoughtLevel(desiredThought);
    }

    return sessionId;
  }

  public async listSessions(): Promise<SessionSummary[]> {
    try {
      const raw = await this.rpc('session/list', { cwd: this.options.cwd });
      const rec = asRecord(raw);
      const list = Array.isArray(rec?.sessions) ? rec.sessions : [];
      const out: SessionSummary[] = [];
      for (const item of list) {
        const row = asRecord(item);
        const sid = typeof row?.sessionId === 'string' ? row.sessionId : '';
        if (!sid) continue;
        const title =
          typeof row?.title === 'string' && row.title.trim().length > 0
            ? row.title
            : sid.slice(0, 8);
        const updatedAt = typeof row?.updatedAt === 'string' ? row.updatedAt : undefined;
        const cwd = typeof row?.cwd === 'string' ? row.cwd : undefined;
        out.push({ sessionId: sid, title, updatedAt, cwd });
      }
      return out.slice(0, 50);
    } catch (err) {
      logEvent('warn', 'acp_list_sessions_failed', { error: String(err) });
      return [];
    }
  }

  public async loadSession(sessionId: string): Promise<{
    readonly title: string;
    readonly messages: readonly HistoryMessage[];
    readonly contextUsage: ContextUsage;
  }> {
    this.resetContextUsage();
    this.replayState = { sessionId, title: sessionId.slice(0, 8), messages: [] };
    try {
      const raw = await this.rpc('session/load', {
        sessionId,
        cwd: this.options.cwd,
        mcpServers: this.getMcpServersPayload(),
      });
      this.activeSessionId = sessionId;
      const rec = asRecord(raw);
      const cfg = extractConfigOptions(rec?.configOptions);
      if (cfg.models.length > 0) this.models = cfg.models;
      if (cfg.currentModel) this.currentModel = cfg.currentModel;
      if (cfg.thoughtLevels.length > 0) this.thoughtLevels = cfg.thoughtLevels;
      if (cfg.currentThoughtLevel) this.currentThoughtLevel = cfg.currentThoughtLevel;

      await new Promise((r) => setTimeout(r, 120));
      const captured = this.replayState;
      const messages = captured ? captured.messages : [];
      const title = captured ? captured.title : sessionId.slice(0, 8);
      return {
        title,
        messages,
        contextUsage: { ...this.contextUsage },
      };
    } finally {
      this.replayState = null;
    }
  }

  public getActiveSessionId(): string | null {
    return this.activeSessionId;
  }

  public getBinaryPath(): string {
    return resolveAgyBinary(this.options.binaryPath);
  }

  public getContextUsage(): ContextUsage {
    return { ...this.contextUsage };
  }

  public async setModel(model: string): Promise<void> {
    const trimmed = model.trim();
    if (!trimmed) return;
    this.preferredModel = trimmed;
    if (!this.activeSessionId || !this.proc || this.procExited) {
      this.currentModel = trimmed;
      return;
    }
    await this.rpc('session/set_config_option', {
      sessionId: this.activeSessionId,
      configId: 'model',
      value: trimmed,
    });
    this.currentModel = trimmed;
  }

  public async setThoughtLevel(thoughtLevel: string): Promise<void> {
    const trimmed = thoughtLevel.trim();
    if (!trimmed) return;
    this.preferredThoughtLevel = trimmed;
    if (!this.activeSessionId || !this.proc || this.procExited) {
      this.currentThoughtLevel = trimmed;
      return;
    }
    await this.rpc('session/set_config_option', {
      sessionId: this.activeSessionId,
      configId: 'thought_level',
      value: trimmed,
    });
    this.currentThoughtLevel = trimmed;
  }

  public getReadySnapshot(
    loops: Extract<ServerEvent, { kind: 'session_ready' }>['loops'],
    quota: PlanQuota | null = null,
  ): Extract<ServerEvent, { kind: 'session_ready' }> {
    return {
      kind: 'session_ready',
      sessionId: this.activeSessionId ?? '',
      tierName: this.tierName,
      currentModel: this.currentModel,
      models: this.models,
      currentThoughtLevel: this.currentThoughtLevel,
      thoughtLevels: this.thoughtLevels,
      sessions: [],
      loops,
      capabilities: { ...this.capabilities },
      canLogout: this.canLogout,
      contextUsage: { ...this.contextUsage },
      quota,
    };
  }

  public async closeActiveSession(): Promise<string | null> {
    const sid = this.activeSessionId;
    this.activeSessionId = null;
    if (sid && this.proc && !this.procExited) {
      await this.rpc('session/close', { sessionId: sid }, 2_000).catch(() => undefined);
    }
    return sid;
  }

  public prompt(text: string, attachments?: readonly AcpPromptAttachment[]): Promise<void> {
    return this.promptWithResult(text, attachments).then(() => undefined);
  }

  public promptWithResult(
    text: string,
    attachments?: readonly AcpPromptAttachment[],
  ): Promise<AcpRawTurnResult> {
    let outcome: AcpRawTurnResult = {
      turnId: '',
      rawText: '',
      stopReason: 'error',
      mood: 'neutral',
      spokenText: '',
      displayText: '',
      memorySummary: '',
      contextUsage: { ...this.contextUsage },
    };
    this.turnQueueDepth += 1;
    const task = this.turnQueue.then(async () => {
      try {
        outcome = await this.runInteractiveTurn(text, attachments);
      } finally {
        this.turnQueueDepth = Math.max(0, this.turnQueueDepth - 1);
      }
    });
    this.turnQueue = task.catch(() => undefined);
    return task.then(() => outcome);
  }

  public runSerializedBackgroundPrompt(
    promptText: string,
    opts?: {
      readonly sessionId?: string | null;
      readonly reuseSession?: boolean;
      readonly model?: string;
      readonly thoughtLevel?: string;
      readonly disableMcp?: boolean;
      readonly systemPromptAppend?: string;
      readonly preserveTags?: boolean;
      readonly attachments?: readonly AcpPromptAttachment[];
      readonly timeoutMs?: number;
      readonly maxQueueWaitMs?: number;
      readonly onSessionCreated?: (sessionId: string) => void;
      readonly onSessionClosed?: (sessionId: string) => void;
    },
  ): Promise<{ readonly output: string; readonly sessionId: string; readonly model: string }> {
    let outcome = { output: '', sessionId: opts?.sessionId ?? '', model: opts?.model || this.currentModel };
    const promptTimeoutMs = Math.max(1_000, Math.min(180_000, Math.trunc(opts?.timeoutMs ?? 180_000)));
    const enqueuedAt = Date.now();
    const systemAppend =
      opts?.systemPromptAppend ??
      'Use space-workspace MCP tools for Gmail, Google Calendar, Google Drive, Google Docs, or Google Sheets instead of shell commands. Keep summaries brief and clear.';
    this.turnQueueDepth += 1;
    const task = this.turnQueue.then(async () => {
      try {
        if (
          opts?.maxQueueWaitMs !== undefined &&
          Date.now() - enqueuedAt > Math.max(0, opts.maxQueueWaitMs)
        ) {
          throw new Error('Background ACP prompt queue wait exceeded');
        }
        // Start the execution deadline only after this task exits turnQueue.
        const deadline = Date.now() + promptTimeoutMs;
        const remainingMs = (cap: number): number => {
          const left = deadline - Date.now();
          if (left <= 0) {
            throw new Error(`Background ACP prompt timed out after ${promptTimeoutMs}ms`);
          }
          return Math.min(left, cap);
        };

        if (!this.proc) await this.start();
        let bgSessionId = opts?.reuseSession && opts.sessionId ? opts.sessionId : '';
        let createdNew = false;

        const openFresh = async (): Promise<string> => {
          const rawSession = await this.rpc(
            'session/new',
            {
              cwd: this.options.cwd,
              mcpServers: opts?.disableMcp ? [] : this.getMcpServersPayload(),
              ...(systemAppend.trim().length > 0
                ? {
                    _meta: {
                      antigravity: {
                        systemPrompt: {
                          append: systemAppend,
                        },
                      },
                    },
                  }
                : {}),
            },
            remainingMs(15_000),
          );
          const rec = asRecord(rawSession);
          const sid = typeof rec?.sessionId === 'string' ? rec.sessionId : '';
          if (!sid) {
            throw new Error('Failed to create background ACP session');
          }
          opts?.onSessionCreated?.(sid);
          return sid;
        };

        const applySessionConfig = async (sid: string): Promise<void> => {
          const desiredModel = opts?.model?.trim() || '';
          if (desiredModel) {
            await this.rpc(
              'session/set_config_option',
              {
                sessionId: sid,
                configId: 'model',
                value: desiredModel,
              },
              remainingMs(5_000),
            ).catch(() => undefined);
          }
          const desiredThought = opts?.thoughtLevel?.trim() || '';
          if (desiredThought) {
            await this.rpc(
              'session/set_config_option',
              {
                sessionId: sid,
                configId: 'thought_level',
                value: desiredThought,
              },
              remainingMs(5_000),
            ).catch(() => undefined);
          }
        };

        const prevCapture = this.capturingBuffer;
        const prevBgSession = this.backgroundSessionId;
        const chunks: string[] = [];
        try {
          if (!bgSessionId) {
            bgSessionId = await openFresh();
            createdNew = true;
          }
          this.backgroundSessionId = bgSessionId;
          await applySessionConfig(bgSessionId);
          this.capturingBuffer = chunks;

          const promptBlocks: Array<
            | { readonly type: 'text'; readonly text: string }
            | AcpPromptAttachment
          > = [
            { type: 'text', text: promptText },
            ...(opts?.attachments ?? []),
          ];

          const runPromptOnce = async (sid: string): Promise<void> => {
            try {
              await this.rpc(
                'session/prompt',
                {
                  sessionId: sid,
                  prompt: promptBlocks,
                },
                remainingMs(promptTimeoutMs),
              );
            } catch (err) {
              if (this.proc && !this.procExited) {
                try {
                  this.writeRaw({
                    jsonrpc: '2.0',
                    method: 'session/cancel',
                    params: { sessionId: sid },
                  });
                } catch {
                  // Ignore cancel failure on closing transport
                }
              }
              throw err;
            }
          };

          try {
            await runPromptOnce(bgSessionId);
          } catch (err) {
            if (!createdNew && opts?.reuseSession) {
              chunks.length = 0;
              bgSessionId = await openFresh();
              createdNew = true;
              this.backgroundSessionId = bgSessionId;
              await applySessionConfig(bgSessionId);
              await runPromptOnce(bgSessionId);
            } else {
              throw err;
            }
          }
          const joined = chunks.join('');
          const output = (opts?.preserveTags ? joined : joined.replace(/\[mood:[a-z]+\]\s*/gi, '')).trim();
          outcome = {
            output,
            sessionId: bgSessionId,
            model: opts?.model?.trim() || this.currentModel,
          };
        } finally {
          this.capturingBuffer = prevCapture;
          this.backgroundSessionId = prevBgSession;
          if (bgSessionId && !opts?.reuseSession) {
            await this.rpc('session/close', { sessionId: bgSessionId }, 2_000).catch(() => undefined);
            opts?.onSessionClosed?.(bgSessionId);
          }
        }
      } finally {
        this.turnQueueDepth = Math.max(0, this.turnQueueDepth - 1);
      }
    });
    this.turnQueue = task.catch(() => undefined);
    return task.then(() => outcome);
  }

  public async cancel(): Promise<void> {
    for (const [reqId, entry] of this.pendingPermissions.entries()) {
      this.writeRaw({
        jsonrpc: '2.0',
        id: entry.rpcId,
        result: { outcome: { outcome: 'cancelled' } },
      });
      this.pendingPermissions.delete(reqId);
    }

    if (!this.activeSessionId || !this.proc) return;
    try {
      this.writeRaw({
        jsonrpc: '2.0',
        method: 'session/cancel',
        params: { sessionId: this.activeSessionId },
      });
    } catch (err) {
      logEvent('warn', 'acp_cancel_failed', { error: String(err) });
    }
  }

  public respondToPermission(requestId: string, optionId: string): boolean {
    const pending = this.pendingPermissions.get(requestId);
    if (!pending) return false;
    this.pendingPermissions.delete(requestId);
    this.writeRaw({
      jsonrpc: '2.0',
      id: pending.rpcId,
      result: {
        outcome: {
          outcome: 'selected',
          optionId,
        },
      },
    });
    return true;
  }

  public async stop(): Promise<void> {
    this.stopping = true;
    const proc = this.proc;
    const sid = this.activeSessionId;
    this.activeSessionId = null;

    if (!proc) {
      this.rejectAllPending(new Error('ACP client stopped'));
      return;
    }

    if (sid && !this.procExited) {
      await this.rpc('session/close', { sessionId: sid }, 400).catch(() => undefined);
    }

    this.proc = null;
    this.rejectAllPending(new Error('ACP client stopped'));

    try {
      proc.stdin.end();
    } catch {
      // Ignore closed stdin
    }

    if (!this.procExited) {
      try {
        proc.kill();
      } catch {
        // Ignore kill error on already exited process
      }
    }

    if (process.platform === 'win32' && typeof proc.pid === 'number' && !this.procExited) {
      await new Promise<void>((resolveWait) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          resolveWait();
        };
        const timer = setTimeout(() => {
          execFile(
            'taskkill.exe',
            ['/PID', String(proc.pid), '/T', '/F'],
            { windowsHide: true },
            () => finish(),
          );
        }, 250);
        proc.on('exit', () => {
          clearTimeout(timer);
          finish();
        });
      });
    }
  }

  public forceKillSync(): void {
    this.stopping = true;
    const proc = this.proc;
    this.proc = null;
    this.activeSessionId = null;
    this.rejectAllPending(new Error('ACP client force stopped'));
    if (!proc || this.procExited) return;

    try {
      proc.kill();
    } catch {
      // Ignore
    }

    if (process.platform === 'win32' && typeof proc.pid === 'number') {
      try {
        execFileSync('taskkill.exe', ['/PID', String(proc.pid), '/T', '/F'], {
          windowsHide: true,
          stdio: 'ignore',
        });
      } catch {
        // Process already exited
      }
    }
  }

  private async runInteractiveTurn(
    text: string,
    attachments?: readonly AcpPromptAttachment[],
  ): Promise<AcpRawTurnResult> {
    if (!this.proc) {
      await this.start();
    }
    if (!this.activeSessionId && this.proc && !this.authRequired && !this.missingBinary) {
      await this.createNewSession();
    }
    const sid = this.activeSessionId;
    if (!sid) throw new Error('ACP session is not ready');

    const turnId = randomUUID();
    this.activeTurnId = turnId;
    this.lastUserPrompt = text;
    this.activeTurnRawChunks = [];
    this.activeTurnMood = 'neutral';
    this.activeTurnCue = null;
    this.activeTurnStyleCaption = null;
    this.companionParser.reset();
    const startedAtMs = performance.now();

    const promptBlocks: Array<
      | { readonly type: 'text'; readonly text: string }
      | AcpPromptAttachment
    > = [
      { type: 'text', text },
      ...(attachments ?? []),
    ];

    try {
      const rawResult = await this.rpc(
        'session/prompt',
        {
          sessionId: sid,
          prompt: promptBlocks,
        },
        180_000,
      );
      const durationSec = Math.max(0.05, (performance.now() - startedAtMs) / 1000);
      const rec = asRecord(rawResult);
      const stopReason = typeof rec?.stopReason === 'string' ? rec.stopReason : 'end_turn';
      this.applyTurnUsage(rec?.usage, durationSec);
      const rawText = this.activeTurnRawChunks.join('');

      if (this.channel === 'companion') {
        const finalized = this.companionParser.flush();
        this.activeTurnMood = finalized.mood;
        if (!this.activeTurnCue) {
          const moodPool = getMoodCuesForIdol(this.activeIdolId, finalized.mood);
          const fallbackCue = finalized.cue
            ? diversifyCueChoice(
                sanitizeCueForIdol(this.activeIdolId, finalized.cue, finalized.mood),
                moodPool,
                this.recentCues,
              )
            : pickVariedCueFromPool(moodPool, this.recentCues);
          this.activeTurnCue = fallbackCue;
          this.recordExternalCue(fallbackCue);
          this.emitCompanion({
            channel: 'companion',
            kind: 'companion_motion_cue',
            turnId,
            cue: fallbackCue,
            source: finalized.cue ? 'model' : 'mood_fallback',
          });
        }
        if (finalized.styleCaption) {
          this.activeTurnStyleCaption = finalized.styleCaption;
        }
        if (this.speechEnabled) {
          const styleCaption = (this.activeTurnStyleCaption ?? STYLE_CAPTION_BY_MOOD[finalized.mood]).slice(0, 180);
          const voice = resolveVoiceForEmotion(this.activeVoiceBase, finalized.mood, this.activeTurnCue);
          for (const utterance of finalized.speakableUtterances) {
            this.emitCompanion({
              channel: 'companion',
              kind: 'companion_speakable_utterance',
              turnId,
              text: utterance,
              styleCaption,
              voice,
              mood: finalized.mood,
            });
          }
        }
        if (!this.options.suppressTurnCompleteEmit) {
          this.emitCompanion({
            channel: 'companion',
            kind: 'companion_turn_complete',
            turnId,
            stopReason,
            spokenText: finalized.spokenText,
            displayText: finalized.displayText,
            summary: finalized.memorySummary || undefined,
            rotatedSession: false,
          });
        }
        return {
          turnId,
          rawText,
          stopReason,
          mood: finalized.mood,
          spokenText: finalized.spokenText,
          displayText: finalized.displayText,
          memorySummary: finalized.memorySummary,
          contextUsage: { ...this.contextUsage },
        };
      }

      this.options.onEvent({
        kind: 'usage_updated',
        contextUsage: { ...this.contextUsage },
      });
      this.emitGemini({
        channel: 'gemini',
        kind: 'turn_complete',
        turnId,
        stopReason,
        usedTokens: this.usedTokens,
        contextSize: this.contextSize,
      });
      return {
        turnId,
        rawText,
        stopReason,
        mood: 'neutral',
        spokenText: '',
        displayText: rawText,
        memorySummary: '',
        contextUsage: { ...this.contextUsage },
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (this.channel === 'companion') {
        this.emitCompanion({
          channel: 'companion',
          kind: 'companion_error',
          message,
        });
        if (!this.options.suppressTurnCompleteEmit) {
          this.emitCompanion({
            channel: 'companion',
            kind: 'companion_turn_complete',
            turnId,
            stopReason: 'error',
            rotatedSession: false,
          });
        }
      } else {
        this.options.onEvent({ kind: 'error', message });
        this.emitGemini({
          channel: 'gemini',
          kind: 'turn_complete',
          turnId,
          stopReason: 'error',
        });
      }
      return {
        turnId,
        rawText: this.activeTurnRawChunks.join(''),
        stopReason: 'error',
        mood: this.activeTurnMood,
        spokenText: '',
        displayText: '',
        memorySummary: '',
        contextUsage: { ...this.contextUsage },
      };
    } finally {
      this.activeTurnId = null;
    }
  }

  private handleLine(line: string): void {
    const trimmed = line.trim();
    if (trimmed.length === 0) return;

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(trimmed);
    } catch {
      logEvent('warn', 'acp_non_json_line', { sample: trimmed.slice(0, 120) });
      return;
    }

    const parsed = JsonRpcEnvelopeSchema.safeParse(parsedJson);
    if (!parsed.success) return;
    const msg = parsed.data;

    if (msg.id !== undefined && msg.method !== undefined) {
      this.handleIncomingRequest(msg.id, msg.method, msg.params);
      return;
    }

    if (msg.id !== undefined && this.pending.has(msg.id)) {
      const entry = this.pending.get(msg.id);
      if (!entry) return;
      this.pending.delete(msg.id);
      clearTimeout(entry.timer);
      if (msg.error) {
        entry.reject(new RpcError(msg.error.message, msg.error.code));
      } else {
        entry.resolve(msg.result);
      }
      return;
    }

    if (msg.method === 'session/update') {
      this.handleSessionUpdate(msg.params);
    }
  }

  private handleIncomingRequest(
    rpcId: number | string,
    method: string,
    params: unknown,
  ): void {
    if (method !== 'session/request_permission') {
      this.writeRaw({
        jsonrpc: '2.0',
        id: rpcId,
        error: { code: -32601, message: `Unsupported client RPC: ${method}` },
      });
      return;
    }

    const rec = asRecord(params);
    const toolCall = asRecord(rec?.toolCall);
    const rawOptions = Array.isArray(rec?.options) ? rec.options : [];
    const options: PermissionOption[] = [];
    for (const item of rawOptions) {
      const opt = asRecord(item);
      if (opt && typeof opt.optionId === 'string' && typeof opt.name === 'string') {
        options.push({
          optionId: opt.optionId,
          name: opt.name,
          kind: typeof opt.kind === 'string' ? opt.kind : undefined,
        });
      }
    }
    if (options.length === 0) {
      options.push(
        { optionId: 'allow_once', name: 'Allow once', kind: 'allow_once' },
        { optionId: 'reject_once', name: 'Deny', kind: 'reject_once' },
      );
    }

    if (this.options.denyUnexpectedPermissions) {
      const denyOption =
        options.find((o) => o.kind === 'reject_once' || o.kind === 'reject_always') ??
        options.find((o) => o.optionId.toLowerCase().includes('reject') || o.optionId.toLowerCase().includes('deny'));
      logEvent('warn', 'acp_denied_unexpected_permission', {
        channel: this.channel,
        tool: typeof toolCall?.title === 'string' ? toolCall.title : 'unknown',
      });
      this.writeRaw({
        jsonrpc: '2.0',
        id: rpcId,
        result: {
          outcome: denyOption
            ? { outcome: 'selected', optionId: denyOption.optionId }
            : { outcome: 'cancelled' },
        },
      });
      return;
    }

    const title =
      typeof toolCall?.title === 'string' && toolCall.title.length > 0
        ? toolCall.title
        : 'Permission requested';

    if (this.autoApproveAll || this.isAutoApprovedInternalMcpCall(toolCall)) {
      const allowOption = pickAllowOption(options);
      if (allowOption) {
        logEvent(
          'info',
          this.autoApproveAll ? 'acp_auto_approved_turbo' : 'acp_auto_approved_internal_mcp',
          {
            channel: this.channel,
            tool: typeof toolCall?.title === 'string' ? toolCall.title : 'internal-mcp',
          },
        );
        this.writeRaw({
          jsonrpc: '2.0',
          id: rpcId,
          result: {
            outcome: {
              outcome: 'selected',
              optionId: allowOption.optionId,
            },
          },
        });
        return;
      }
    }

    const rawKind = typeof toolCall?.kind === 'string' ? toolCall.kind : 'tool';
    const rawInput = toolCall?.rawInput ? JSON.stringify(toolCall.rawInput) : '';
    const description = rawInput.length > 0 ? `${rawKind}: ${rawInput.slice(0, 260)}` : rawKind;

    const requestId = randomUUID();
    this.pendingPermissions.set(requestId, { rpcId, options, title });

    const request: PermissionRequest = {
      requestId,
      channel: this.channel,
      title,
      description,
      options,
    };
    if (this.channel === 'companion') {
      this.emitCompanion({
        channel: 'companion',
        kind: 'companion_permission_request',
        request,
      });
    } else {
      this.emitGemini({
        channel: 'gemini',
        kind: 'permission_request',
        request,
      });
    }
  }

  private handleSessionUpdate(params: unknown): void {
    const rec = asRecord(params);
    const sessionId = typeof rec?.sessionId === 'string' ? rec.sessionId : '';
    const update = asRecord(rec?.update);
    if (!update) return;

    const kind = typeof update.sessionUpdate === 'string' ? update.sessionUpdate : '';

    if (kind === 'available_commands_update') {
      const cmds = Array.isArray(update.availableCommands) ? update.availableCommands : [];
      for (const item of cmds) {
        const c = asRecord(item);
        const name = typeof c?.name === 'string' ? c.name.toLowerCase() : '';
        if (name === 'gcalendar') this.capabilities.gcalendar = true;
        if (name === 'gdrive') this.capabilities.gdrive = true;
        if (name === 'schedule') this.capabilities.schedule = true;
      }
      return;
    }

    if (kind === 'config_option_update') {
      if (this.backgroundSessionId !== null && sessionId === this.backgroundSessionId) {
        return;
      }
      const cfg = extractConfigOptions(update.configOptions);
      if (cfg.models.length > 0) this.models = cfg.models;
      if (cfg.currentModel !== null) this.currentModel = cfg.currentModel;
      if (cfg.thoughtLevels.length > 0) this.thoughtLevels = cfg.thoughtLevels;
      if (cfg.currentThoughtLevel !== null) this.currentThoughtLevel = cfg.currentThoughtLevel;
      return;
    }

    if (kind === 'usage_update') {
      if (this.backgroundSessionId !== null && sessionId === this.backgroundSessionId) {
        return;
      }
      if (typeof update.used === 'number') {
        this.usedTokens = update.used;
        this.contextUsage = { ...this.contextUsage, used: update.used };
      }
      if (typeof update.size === 'number' && update.size > 0) {
        const effectiveSize = normalizeContextWindowSize(update.size);
        this.contextSize = effectiveSize;
        this.contextUsage = { ...this.contextUsage, size: effectiveSize };
      }
      if (this.channel === 'gemini') {
        this.options.onEvent({
          kind: 'usage_updated',
          contextUsage: { ...this.contextUsage },
        });
      }
      return;
    }

    if (this.replayState && sessionId === this.replayState.sessionId) {
      if (kind === 'session_info_update' && typeof update.title === 'string' && update.title.trim()) {
        this.replayState.title = update.title.trim();
        return;
      }
      if (kind === 'user_message_chunk' || kind === 'agent_message_chunk') {
        const content = asRecord(update.content);
        if (content?.type === 'text' && typeof content.text === 'string') {
          const role = kind === 'user_message_chunk' ? 'user' : 'assistant';
          const cleaned =
            role === 'assistant'
              ? content.text.replace(/\[mood:[a-z]+\]\s*/gi, '')
              : content.text;
          const prev = this.replayState.messages[this.replayState.messages.length - 1];
          if (prev && prev.role === role) {
            this.replayState.messages[this.replayState.messages.length - 1] = {
              ...prev,
              text: prev.text + cleaned,
            };
          } else if (cleaned.length > 0) {
            this.replayState.messages.push({
              id: `hist-${this.replayState.messages.length}-${role}`,
              role,
              text: cleaned,
            });
          }
        }
      }
      return;
    }

    if (this.capturingBuffer !== null && sessionId !== this.activeSessionId) {
      if (kind === 'agent_message_chunk') {
        const content = asRecord(update.content);
        if (content?.type === 'text' && typeof content.text === 'string') {
          this.capturingBuffer.push(content.text);
        }
      }
      return;
    }

    const turnId = this.activeTurnId;
    if (!turnId) return;

    if (kind === 'agent_message_chunk') {
      const content = asRecord(update.content);
      if (content?.type === 'text' && typeof content.text === 'string') {
        this.activeTurnRawChunks.push(content.text);
        if (this.channel === 'companion') {
          const split = this.companionParser.push(content.text);
          for (const mood of split.moods) {
            this.activeTurnMood = mood;
            this.emitCompanion({
              channel: 'companion',
              kind: 'companion_mood_change',
              mood,
            });
          }
          for (const rawCue of split.cues) {
            const sanitized = sanitizeCueForIdol(this.activeIdolId, rawCue, this.activeTurnMood);
            const moodPool = getMoodCuesForIdol(this.activeIdolId, this.activeTurnMood);
            const cue = diversifyCueChoice(sanitized, moodPool, this.recentCues);
            this.activeTurnCue = cue;
            this.recordExternalCue(cue);
            this.emitCompanion({
              channel: 'companion',
              kind: 'companion_motion_cue',
              turnId,
              cue,
              source: 'model',
            });
          }
          for (const styleCaption of split.styleCaptions) {
            this.activeTurnStyleCaption = styleCaption;
          }
          if (split.displayDelta.length > 0 || split.spokenPreviewDelta.length > 0) {
            this.emitCompanion({
              channel: 'companion',
              kind: 'companion_display_delta',
              turnId,
              text: split.displayDelta,
              ...(split.spokenPreviewDelta.length > 0
                ? { spokenPreview: stripIrodoriTags(split.spokenPreviewDelta) }
                : {}),
            });
          }
          if (this.speechEnabled) {
            const styleCaption = (
              this.activeTurnStyleCaption ?? STYLE_CAPTION_BY_MOOD[this.activeTurnMood]
            ).slice(0, 180);
            const voice = resolveVoiceForEmotion(this.activeVoiceBase, this.activeTurnMood, this.activeTurnCue);
            for (const utterance of split.speakableUtterances) {
              this.emitCompanion({
                channel: 'companion',
                kind: 'companion_speakable_utterance',
                turnId,
                text: utterance,
                styleCaption,
                voice,
                mood: this.activeTurnMood,
              });
            }
          }
        } else {
          this.emitGemini({
            channel: 'gemini',
            kind: 'text_delta',
            turnId,
            text: content.text,
          });
        }
      }
      return;
    }

    if (kind === 'agent_thought_chunk') {
      if (this.channel !== 'gemini') return;
      const content = asRecord(update.content);
      if (content?.type === 'text' && typeof content.text === 'string') {
        this.emitGemini({
          channel: 'gemini',
          kind: 'thought_delta',
          turnId,
          text: content.text,
        });
      }
      return;
    }

    if (kind === 'tool_call' || kind === 'tool_call_update') {
      this.detectFallbackScheduleCall(update);
      if (this.channel !== 'gemini') return;
      const title =
        typeof update.title === 'string' && update.title.length > 0
          ? update.title
          : typeof update.toolCallId === 'string'
            ? update.toolCallId
            : 'tool';
      const status = typeof update.status === 'string' ? update.status : 'running';
      this.emitGemini({
        channel: 'gemini',
        kind: 'tool_update',
        turnId,
        toolName: title,
        status,
      });
    }
  }

  private getMcpServersPayload(): AcpMcpServerConfig[] {
    return this.options.mcpServers ? [...this.options.mcpServers] : [];
  }

  private isAutoApprovedInternalMcpCall(toolCall: Record<string, unknown> | null): boolean {
    if (!toolCall) return false;
    const name = typeof toolCall.name === 'string' ? toolCall.name : '';
    if (name !== 'call_mcp_tool') return false;
    const input = asRecord(toolCall.rawInput) ?? asRecord(toolCall.args);
    if (!input) return false;
    const serverName = typeof input.ServerName === 'string' ? input.ServerName : '';
    const toolName = typeof input.ToolName === 'string' ? input.ToolName : '';
    if (
      serverName === SPACE_AUTOMATIONS_MCP_SERVER_NAME &&
      (SPACE_AUTOMATIONS_MCP_TOOLS as readonly string[]).includes(toolName)
    ) {
      return true;
    }
    if (
      serverName === SPACE_WORKSPACE_MCP_SERVER_NAME &&
      (SPACE_WORKSPACE_READONLY_TOOLS as readonly string[]).includes(toolName)
    ) {
      return true;
    }
    if (this.options.autoApproveMcpServers) {
      for (const rule of this.options.autoApproveMcpServers) {
        if (serverName === rule.serverName && rule.tools.includes(toolName)) {
          return true;
        }
      }
    }
    return false;
  }

  private detectFallbackScheduleCall(update: Record<string, unknown>): void {
    if (!this.options.onScheduleToolDetected) return;
    const name = typeof update.name === 'string' ? update.name.toLowerCase() : '';
    if (name !== 'schedule') return;

    const rawInput = asRecord(update.rawInput) ?? asRecord(update.args);
    if (!rawInput) return;

    const stripQuotes = (val: unknown): string => {
      if (typeof val !== 'string') return '';
      const trimmed = val.trim();
      if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
        try {
          const unquoted: unknown = JSON.parse(trimmed);
          if (typeof unquoted === 'string') return unquoted.trim();
        } catch {
          return trimmed.slice(1, -1).trim();
        }
      }
      return trimmed;
    };

    const cron = stripQuotes(rawInput.CronExpression ?? rawInput.cronExpression ?? rawInput.cron);
    const prompt = stripQuotes(rawInput.Prompt ?? rawInput.prompt);
    if (!cron || !prompt) return;

    const toolCallId =
      typeof update.toolCallId === 'string' && update.toolCallId.length > 0
        ? update.toolCallId
        : `${cron}::${prompt}`;
    if (this.mirroredScheduleCallIds.has(toolCallId)) return;
    this.mirroredScheduleCallIds.add(toolCallId);

    this.options.onScheduleToolDetected({
      toolCallId,
      cron,
      prompt,
      userPromptContext: this.lastUserPrompt,
    });
  }

  private rpc(method: string, params: unknown, timeoutMs = 20_000): Promise<unknown> {
    if (!this.proc) {
      return Promise.reject(new Error('agy acp process is not running'));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`ACP timeout on ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.writeRaw({ jsonrpc: '2.0', id, method, params });
    });
  }

  private writeRaw(payload: unknown): void {
    if (!this.proc) throw new Error('ACP process unavailable');
    this.proc.stdin.write(`${JSON.stringify(payload)}\n`);
  }

  private resetContextUsage(): void {
    this.usedTokens = 0;
    this.contextUsage = {
      used: 0,
      size: normalizeContextWindowSize(this.contextSize),
      inputTokens: 0,
      outputTokens: 0,
      cachedReadTokens: 0,
      cachedWriteTokens: 0,
      thoughtTokens: 0,
      totalTokens: 0,
      cacheHitRate: 0,
      outputTokensPerSec: 0,
      turnCount: 0,
      sessionTotalTokens: 0,
    };
  }

  private applyTurnUsage(rawUsage: unknown, durationSec: number): void {
    const u = asRecord(rawUsage);
    if (!u) return;
    const inputTokens = typeof u.inputTokens === 'number' ? u.inputTokens : 0;
    const outputTokens = typeof u.outputTokens === 'number' ? u.outputTokens : 0;
    const cachedReadTokens = typeof u.cachedReadTokens === 'number' ? u.cachedReadTokens : 0;
    const cachedWriteTokens = typeof u.cachedWriteTokens === 'number' ? u.cachedWriteTokens : 0;
    const thoughtTokens = typeof u.thoughtTokens === 'number' ? u.thoughtTokens : 0;
    const totalTokens =
      typeof u.totalTokens === 'number' ? u.totalTokens : inputTokens + outputTokens;

    const cacheDenominator = inputTokens + cachedReadTokens;
    const cacheHitRate =
      cachedReadTokens > 0 && inputTokens > 0
        ? Math.min(100, (cachedReadTokens / Math.max(inputTokens, cacheDenominator === 0 ? 1 : inputTokens)) * 100)
        : 0;
    const genTokens = outputTokens + thoughtTokens;
    const outputTokensPerSec = genTokens > 0 ? Number((genTokens / durationSec).toFixed(1)) : 0;

    this.contextUsage = {
      used: this.usedTokens > 0 ? this.usedTokens : totalTokens,
      size: normalizeContextWindowSize(this.contextSize),
      inputTokens,
      outputTokens,
      cachedReadTokens,
      cachedWriteTokens,
      thoughtTokens,
      totalTokens,
      cacheHitRate: Number(cacheHitRate.toFixed(1)),
      outputTokensPerSec,
      turnCount: this.contextUsage.turnCount + 1,
      sessionTotalTokens: this.contextUsage.sessionTotalTokens + totalTokens,
    };
  }

  private parseInitializeCapabilities(raw: unknown): void {
    const rec = asRecord(raw);
    const agentCaps = asRecord(rec?.agentCapabilities);
    const authCaps = asRecord(agentCaps?.auth);
    this.canLogout = authCaps !== null && authCaps.logout !== undefined && authCaps.logout !== null;

    const rawMethods = Array.isArray(rec?.authMethods) ? rec.authMethods : [];
    const methods: AuthMethod[] = [];
    for (const item of rawMethods) {
      const m = asRecord(item);
      if (m && typeof m.id === 'string' && typeof m.name === 'string') {
        if (m.type === 'terminal') continue;
        methods.push({
          id: m.id,
          name: m.name,
          description: typeof m.description === 'string' ? m.description : undefined,
        });
      }
    }
    this.authMethods =
      methods.length > 0
        ? methods
        : [
            {
              id: 'oauth-personal',
              name: 'Log in with Google',
              description: 'Sign in with your Google account in your browser',
            },
          ];
  }

  private rejectAllPending(err: Error): void {
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      entry.reject(err);
      this.pending.delete(id);
    }
  }
}
