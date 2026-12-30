import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import { Cron } from 'croner';
import {
  formatLocalDate,
  formatLocalHHmm,
  parseTimeToMinutes,
  type BlockStatus,
  type GoalStatus,
} from '@daily-space/core';
import {
  ClientCommandSchema,
  formatClockDurationShort,
  getIdolByCardId,
  getIdolById,
  getIdolVoiceBase,
  makeAutomationOccurrenceKey,
  makeCalendarOccurrenceKey,
  resolveAutomationNotification,
  splitSpokenChunks,
  type AutomationJob,
  type CliPluginSummary,
  type GoalReactionAction,
  type PlanQuota,
  type ReminderDismissReason,
  type ReminderSettings,
  type ScheduleReactionAction,
  type ServerEvent,
  type SessionSummary,
  type TimedItemNotification,
} from '@antigravity-space/shared';
import {
  AcpClient,
  type AcpImageAttachment,
  type AcpSpawner,
  type DetectedScheduleCall,
} from '../acp/client.js';
import { CompanionSessionStore } from '../acp/companionSessions.js';
import { ModelPrefsStore } from '../acp/modelPrefsStore.js';
import { PermissionsStore } from '../acp/permissionsStore.js';
import { DEFAULT_COMPANION_PROMPT, GEMINI_SYSTEM_PROMPT } from '../acp/prompts.js';
import { CompanionService } from '../companion/companionService.js';
import {
  buildAutomationNoticeSpeech,
  buildTemplateClockSpeech,
  buildTemplateReminderSpeech,
  generateClockSpeech,
  generateClockStartSpeech,
  generateReminderSpeech,
  getSpeechCacheKey,
  type ReminderSpeechResult,
} from '../companion/reminderSpeech.js';
import {
  buildGoalReactionContext,
  generateGoalReaction,
} from '../companion/goalReaction.js';
import {
  buildScheduleReactionContext,
  generateScheduleReaction,
} from '../companion/scheduleReaction.js';
import {
  MAX_DICTATION_REQUEST_BYTES,
  VoiceDictationRequestSchema,
  transcribeAndOrganizeAudio,
  type VoiceDictationRequest,
  type VoiceDictationResult,
} from '../companion/voiceDictation.js';
import {
  installAgyPlugin,
  listAgyPlugins,
  setAgyPluginEnabled,
} from '../acp/plugins.js';
import { deleteAgyConversation, fetchAgyPlanQuota } from '../acp/quota.js';
import { SessionTitleStore } from '../acp/sessionTitles.js';
import {
  GakumasAssetCache,
  createGakumasRoutesHandler,
  serveCachedKey,
} from '../gakumas/assetCache.js';
import { logEvent } from '../logger.js';
import {
  SPACE_AUTOMATIONS_MCP_SERVER_NAME,
  createLoopsMcpHandler,
  normalizeTimezone,
} from '../mcp/loopsMcp.js';
import {
  SPACE_DAILY_MCP_SERVER_NAME,
  SPACE_DAILY_MCP_TOOLS,
  createSpaceMcpHandler,
} from '../mcp/spaceMcp.js';
import {
  SPACE_WORKSPACE_MCP_SERVER_NAME,
  createWorkspaceMcpHandler,
} from '../mcp/workspaceMcp.js';
import {
  ClockTimerService,
  type DueClockReminder,
} from '../scheduler/clockTimerService.js';
import {
  LoopRunner,
  previewCronRuns,
  type AutomationRunFinishedEvent,
} from '../scheduler/loopRunner.js';
import {
  formatReminderMessage,
  type DueCalendarReminder,
  type DueReminder,
} from '../scheduler/evaluator.js';
import { shiftLocalDate } from '../scheduler/reminderLog.js';
import { ReminderRunner } from '../scheduler/reminderRunner.js';
import { ReminderSettingsStore } from '../scheduler/reminderSettingsStore.js';
import { SpaceService } from '../space/spaceService.js';
import { IrodoriLauncher } from '../tts/irodoriLauncher.js';
import { TtsConfigStore } from '../tts/ttsConfigStore.js';
import { createTtsRoutesHandler } from '../tts/ttsRoutes.js';
import { GoogleWorkspaceApis } from '../workspace/googleApis.js';
import { GoogleWorkspaceAuth } from '../workspace/googleAuth.js';
import type { SecretBox } from '../workspace/secretBox.js';
import { buildCorsHeaders, isAllowedOrigin } from './originGuard.js';

export function buildRfc3339InTimezone(dateStr: string, hhmm: string, timezone: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = hhmm.split(':').map(Number);
  const approxUtcMs = Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1, hh ?? 0, mm ?? 0, 0);
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const wallMsAt = (utcMs: number): number => {
    const parts = fmt.formatToParts(new Date(utcMs));
    const read = (type: Intl.DateTimeFormatPartTypes) =>
      Number(parts.find((p) => p.type === type)?.value ?? 0);
    const rawHour = read('hour');
    const hour = rawHour === 24 ? 0 : rawHour;
    return Date.UTC(read('year'), read('month') - 1, read('day'), hour, read('minute'), read('second'));
  };
  let offsetMin = Math.round((wallMsAt(approxUtcMs) - approxUtcMs) / 60_000);
  const refinedUtcMs = approxUtcMs - offsetMin * 60_000;
  offsetMin = Math.round((wallMsAt(refinedUtcMs) - refinedUtcMs) / 60_000);
  const sign = offsetMin >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMin);
  const offH = String(Math.floor(abs / 60)).padStart(2, '0');
  const offM = String(abs % 60).padStart(2, '0');
  return `${dateStr}T${hhmm}:00${sign}${offH}:${offM}`;
}

export interface ReminderNotifyPayload {
  readonly key: string;
  readonly occurrenceKey: string;
  readonly title: string;
  readonly body: string;
  readonly subtitle: string;
  readonly characterName: string;
  readonly remainingLeadMinutes: readonly number[];
  readonly willSpeak: boolean;
  readonly isTest: boolean;
}

export interface ReminderDismissTarget {
  readonly key?: string;
  readonly occurrenceKey?: string;
}

export interface BridgeServerOptions {
  readonly port: number;
  readonly cwd: string;
  readonly dataDir: string;
  readonly webDistDir?: string;
  readonly secretBox?: SecretBox;
  readonly allowDevOrigin?: boolean;
  readonly onReminderNotify?: (notification: ReminderNotifyPayload) => void;
  readonly onReminderDismiss?: (target: ReminderDismissTarget) => void;
  readonly acpSpawner?: AcpSpawner;
  readonly companionAcpSpawner?: AcpSpawner;
  readonly gakumasExtraReadRoots?: readonly string[];
  readonly defaultTtsServerDir?: string;
  readonly autoStartTts?: boolean;
  readonly scheduleReactionDebounceMs?: number;
}

export interface RunningBridge {
  readonly port: number;
  readonly url: string;
  setReminderMuted(occurrenceKey: string, muted: boolean): Promise<void>;
  dismissReminder(target: ReminderDismissTarget & { readonly reason: ReminderDismissReason }): void;
  handleSystemResume(): void;
  close(): Promise<void>;
  forceStopSync(): void;
}

const MIME_BY_EXT: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.vmd': 'application/octet-stream',
  '.wasm': 'application/wasm',
  '.obj': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
};

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

function readBody(req: IncomingMessage, maxBytes: number): Promise<Buffer> {
  return new Promise((resolveBody, rejectBody) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        rejectBody(new Error('Upload exceeds 15 MB limit'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolveBody(Buffer.concat(chunks)));
    req.on('error', rejectBody);
  });
}

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  corsHeaders: Record<string, string> = {},
): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    ...corsHeaders,
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(JSON.stringify(body));
}

export async function startBridgeServer(options: BridgeServerOptions): Promise<RunningBridge> {
  const uploadsDir = join(options.dataDir, 'uploads');
  await mkdir(uploadsDir, { recursive: true });

  const clients = new Set<WebSocket>();
  const broadcast = (event: ServerEvent): void => {
    const serialized = JSON.stringify(event);
    for (const ws of clients) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(serialized);
      }
    }
  };

  let acp: AcpClient | null = null;
  let companion: CompanionService | null = null;
  let dictateAudio:
    | ((request: VoiceDictationRequest) => Promise<VoiceDictationResult>)
    | null = null;
  let dispatchAutomationNotification: ((outcome: AutomationRunFinishedEvent) => void) | null = null;
  let onAutomationRemoved: ((job: AutomationJob) => void) | null = null;
  let onAutomationSessionCreated: ((sessionId: string) => void) | undefined;
  let onAutomationSessionClosed: ((sessionId: string) => void) | undefined;

  let scheduleReminderReschedule: () => void = () => undefined;

  const loops = new LoopRunner({
    dataDir: options.dataDir,
    executePrompt: (promptText, promptOpts) => {
      if (promptOpts?.runner === 'character') {
        if (!companion) return Promise.reject(new Error('Companion service not initialized'));
        return companion.runAutomationPrompt({
          jobId: promptOpts.jobId ?? 'automation',
          jobName: promptOpts.jobName ?? 'Automation',
          prompt: promptText,
          model: promptOpts.model,
          onSessionCreated: onAutomationSessionCreated,
          onSessionClosed: onAutomationSessionClosed,
        });
      }
      if (!acp) return Promise.reject(new Error('ACP client not initialized'));
      return acp.runSerializedBackgroundPrompt(promptText, promptOpts);
    },
    onEvent: broadcast,
    onRunFinished: (outcome) => {
      dispatchAutomationNotification?.(outcome);
    },
    onRemoved: (job) => {
      onAutomationRemoved?.(job);
    },
    onChanged: () => {
      scheduleReminderReschedule();
    },
  });

  const titleStore = new SessionTitleStore(options.dataDir);
  await titleStore.load();
  const companionSessions = new CompanionSessionStore(options.dataDir);
  await companionSessions.load();
  await loops.init();

  let wasCalendarConnected = false;
  let scheduleCalendarSync: (delayMs?: number) => void = () => undefined;

  const workspaceAuth = new GoogleWorkspaceAuth({
    dataDir: options.dataDir,
    secretBox: options.secretBox,
    onChange: (workspace) => {
      broadcast({ kind: 'workspace_updated', workspace });
      const nowConnected = workspace.services.some((s) => s.id === 'gcalendar' && s.connected);
      if (nowConnected && !wasCalendarConnected) {
        scheduleCalendarSync(500);
      }
      wasCalendarConnected = nowConnected;
    },
  });
  await workspaceAuth.init();
  wasCalendarConnected = workspaceAuth
    .getStatus()
    .services.some((s) => s.id === 'gcalendar' && s.connected);
  const workspaceApis = new GoogleWorkspaceApis(workspaceAuth);

  const reminderSettingsStore = new ReminderSettingsStore(options.dataDir);
  let broadcastReminderState: () => void = () => undefined;

  const applyCalendarNotification = (
    eventId: string,
    startIso: string,
    notification: TimedItemNotification | null,
  ): void => {
    reminderSettingsStore.setCalendarNotification(eventId, startIso, notification);
    scheduleReminderReschedule();
    broadcastReminderState();
  };

  const mcpToken = randomBytes(24).toString('hex');
  const handleLoopsMcp = createLoopsMcpHandler({
    loops,
    authToken: mcpToken,
    version: '0.2.0',
  });
  const handleWorkspaceMcp = createWorkspaceMcpHandler({
    auth: workspaceAuth,
    apis: workspaceApis,
    authToken: mcpToken,
    version: '2.0.0',
    onCalendarMutated: () => {
      scheduleCalendarSync(1_500);
    },
    onSetCalendarNotification: (eventId, startIso, notification) => {
      applyCalendarNotification(eventId, startIso, notification);
    },
  });

  const spaceService = new SpaceService({
    dataDir: options.dataDir,
    calendarApis: workspaceApis,
    isCalendarConnected: () =>
      workspaceAuth.getStatus().services.some((s) => s.id === 'gcalendar' && s.connected),
    onDataChanged: () => {
      scheduleReminderReschedule();
    },
    onSnapshotChange: (snapshot) => {
      broadcast({
        kind: 'space_updated',
        snapshot,
        hasLegacyData: spaceService.hasLegacyPluginData(),
      });
    },
    onRangeChange: (range) => {
      broadcast({
        kind: 'space_range_updated',
        range,
      });
    },
  });
  await spaceService.init();

  let dispatchClockReminder: (due: DueClockReminder) => Promise<void> = async () => undefined;
  const clockService = new ClockTimerService({
    onChange: (clock) => {
      broadcast({ kind: 'clock_state', clock });
    },
    onCheckpointFired: (due) => {
      void dispatchClockReminder(due).catch((err: unknown) => {
        logEvent('warn', 'clock_reminder_dispatch_failed', { error: String(err) });
      });
    },
  });

  const handleSpaceMcp = createSpaceMcpHandler({
    space: spaceService,
    clock: clockService,
    authToken: mcpToken,
    version: '2.0.0',
    onSetCalendarNotification: (eventId, startIso, notification) => {
      applyCalendarNotification(eventId, startIso, notification);
    },
  });

  const ttsStore = new TtsConfigStore(options.dataDir, options.secretBox, {
    defaultServerDir: options.defaultTtsServerDir,
    skipAutoDetect: Boolean(options.acpSpawner) && !options.defaultTtsServerDir,
  });
  const ttsLauncher = new IrodoriLauncher({
    getConfig: () => ttsStore.getPublicConfig(),
    getApiKey: () => ttsStore.getApiKey(),
    cacheDir: join(options.dataDir, 'tts-cache'),
  });
  const handleTtsRoute = createTtsRoutesHandler({ store: ttsStore, launcher: ttsLauncher });

  const shouldAutoStartTts =
    options.autoStartTts ?? (options.acpSpawner === undefined);
  const initialTts = ttsStore.getPublicConfig();
  if (
    shouldAutoStartTts &&
    initialTts.provider === 'irodori_http' &&
    initialTts.autoStart &&
    ttsLauncher.getStatus().installed
  ) {
    void ttsLauncher.start();
  }

  const envGakumasRoots = (process.env.GAKUMAS_LOCAL_LIBRARY ?? '')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
  const gakumasStageDir = options.webDistDir
    ? join(options.webDistDir, 'gakumas-stage')
    : join(options.cwd, 'third_party', 'gakumas-stage');
  const gakumasCache = new GakumasAssetCache({
    stageDir: gakumasStageDir,
    cacheDir: join(options.dataDir, 'gakumas-cache'),
    extraReadRoots: [...(options.gakumasExtraReadRoots ?? []), ...envGakumasRoots],
  });
  const handleGakumasRoute = createGakumasRoutesHandler(gakumasCache);

  let closed = false;
  let dispatchReminder: (params: {
    readonly title: string;
    readonly body: string;
    readonly reminder: DueReminder;
    readonly isTest?: boolean;
  }) => Promise<void> = async () => undefined;
  let prefetchReminderSpeech: (reminder: DueReminder) => void = () => undefined;

  const reminderRunner = new ReminderRunner({
    store: spaceService.store,
    logDir: join(options.dataDir, 'reminders'),
    getSettings: () => reminderSettingsStore.get(),
    getCalendarNotifications: () => reminderSettingsStore.getCalendarNotifications(),
    getAutomations: () => loops.getAll(),
    onPruneCalendarNotifications: (cutoffMs) => {
      if (reminderSettingsStore.pruneCalendarNotificationsOlderThan(cutoffMs) > 0) {
        broadcastReminderState();
      }
    },
    onMutedChange: (mutedKeys) => {
      broadcast({
        kind: 'space_reminder_state',
        settings: reminderSettingsStore.get(),
        mutedKeys,
        calendarNotifications: reminderSettingsStore.getCalendarNotifications(),
      });
    },
    onPrefetch: (reminder) => {
      prefetchReminderSpeech(reminder);
    },
    onNotify: ({ title, body, reminder }) => {
      void dispatchReminder({ title, body, reminder, isTest: false }).catch((err: unknown) => {
        logEvent('warn', 'reminder_dispatch_failed', { error: String(err), key: reminder.key });
      });
    },
  });
  await reminderRunner.init();
  broadcastReminderState = () => {
    broadcast({
      kind: 'space_reminder_state',
      settings: reminderSettingsStore.get(),
      mutedKeys: reminderRunner.getMutedKeys(),
      calendarNotifications: reminderSettingsStore.getCalendarNotifications(),
    });
  };
  scheduleReminderReschedule = () => {
    if (!closed && !options.acpSpawner) {
      void reminderRunner.reschedule({ forceReload: true }).catch((err: unknown) => {
        logEvent('warn', 'reminder_reschedule_failed', { error: String(err) });
      });
    }
  };

  let calendarSyncCron: Cron | null = null;
  let calendarSyncIntervalActive = 0;
  let calendarSyncDebounce: NodeJS.Timeout | null = null;
  let calendarSyncInFlight = false;
  let calendarSyncFailStreak = 0;

  const stopCalendarSync = (): void => {
    if (calendarSyncDebounce) {
      clearTimeout(calendarSyncDebounce);
      calendarSyncDebounce = null;
    }
    if (calendarSyncCron) {
      calendarSyncCron.stop();
      calendarSyncCron = null;
      calendarSyncIntervalActive = 0;
    }
  };

  const runCalendarSync = async (tickAfter: boolean): Promise<void> => {
    if (closed || options.acpSpawner || calendarSyncInFlight) return;
    const settings = reminderSettingsStore.get();
    if (!settings.enabled || !settings.calendarEnabled) return;
    const connected = workspaceAuth
      .getStatus()
      .services.some((s) => s.id === 'gcalendar' && s.connected);
    if (!connected) return;

    calendarSyncInFlight = true;
    try {
      await spaceService.syncCalendarFromGoogle();
      const state = await spaceService.store.loadState();
      const tz = state.settings.timezone;
      const now = new Date();
      const today = formatLocalDate(now, tz);
      const nowMin = parseTimeToMinutes(formatLocalHHmm(now, tz));
      if (nowMin + 120 >= 24 * 60) {
        const tomorrow = shiftLocalDate(today, 1);
        await spaceService.syncCalendarFromGoogle(tomorrow, { emit: false }).catch(() => undefined);
      }
      calendarSyncFailStreak = 0;
      if (tickAfter && !closed) {
        await reminderRunner.reschedule({ forceReload: true }).catch(() => undefined);
      }
    } catch (err) {
      calendarSyncFailStreak += 1;
      if (calendarSyncFailStreak === 1) {
        logEvent('warn', 'calendar_reminder_sync_failed', { error: String(err) });
      }
    } finally {
      calendarSyncInFlight = false;
    }
  };

  const ensureCalendarSyncSchedule = (settings: ReminderSettings): void => {
    if (closed || options.acpSpawner) return;
    const shouldRun = settings.enabled && settings.calendarEnabled;
    if (!shouldRun) {
      if (calendarSyncCron) {
        calendarSyncCron.stop();
        calendarSyncCron = null;
        calendarSyncIntervalActive = 0;
      }
      return;
    }
    const interval = Math.max(1, Math.min(60, Math.trunc(settings.syncIntervalMinutes)));
    if (calendarSyncCron && calendarSyncIntervalActive === interval) return;
    if (calendarSyncCron) {
      calendarSyncCron.stop();
      calendarSyncCron = null;
    }
    const expr = interval >= 60 ? '0 * * * *' : `*/${interval} * * * *`;
    calendarSyncIntervalActive = interval;
    calendarSyncCron = new Cron(expr, () => {
      void runCalendarSync(false);
    });
  };

  scheduleCalendarSync = (delayMs = 1_500): void => {
    if (closed || options.acpSpawner) return;
    if (calendarSyncDebounce) clearTimeout(calendarSyncDebounce);
    calendarSyncDebounce = setTimeout(() => {
      calendarSyncDebounce = null;
      void runCalendarSync(true);
    }, Math.max(100, delayMs));
    calendarSyncDebounce.unref?.();
  };

  const mirrorFallbackSchedule = async (call: DetectedScheduleCall): Promise<void> => {
    const existing = loops.findMatching(call.cron, call.prompt);
    if (existing) return;
    const timezone = normalizeTimezone(undefined, `${call.userPromptContext} ${call.prompt}`);
    const compactName = call.prompt.replace(/\s+/g, ' ').trim().slice(0, 48) || 'Scheduled Automation';
    try {
      await loops.create({
        name: compactName,
        cron: call.cron,
        timezone,
        prompt: call.prompt,
        enabled: true,
        announceAudio: false,
      });
      logEvent('info', 'loop_mirrored_from_schedule_tool', {
        cron: call.cron,
        timezone,
        name: compactName,
      });
    } catch (err) {
      logEvent('warn', 'loop_mirror_failed', { cron: call.cron, error: String(err) });
    }
  };

  let cachedQuota: PlanQuota | null = null;
  let quotaFetchInFlight: Promise<PlanQuota> | null = null;
  let cachedPlugins: CliPluginSummary[] = [];
  let activePort = options.port;
  const originOptions = { allowDevOrigin: options.allowDevOrigin };

  const server = createServer(async (req, res) => {
    const rawUrl = req.url ?? '/';
    const urlPath = rawUrl.split('?')[0] ?? '/';
    const reqOrigin = req.headers.origin;
    const cors = buildCorsHeaders(reqOrigin, activePort, originOptions);

    if (urlPath === '/mcp') {
      await handleLoopsMcp(req, res);
      return;
    }

    if (urlPath === '/mcp/workspace') {
      await handleWorkspaceMcp(req, res);
      return;
    }

    if (urlPath === '/mcp/space') {
      await handleSpaceMcp(req, res);
      return;
    }

    if (urlPath === '/api/oauth/google/callback' && req.method === 'GET') {
      const parsedUrl = new URL(rawUrl, 'http://127.0.0.1');
      const result = await workspaceAuth.handleOAuthCallback(parsedUrl.searchParams);
      res.writeHead(result.ok ? 200 : 400, { 'Content-Type': 'text/html; charset=utf-8' });
      const safeTitle = result.ok ? 'Connected to AntigravitySpace' : 'Google Sign-In Issue';
      const safeMsg = result.message
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      res.end(
        `<!doctype html><html><head><meta charset="utf-8"><title>${safeTitle}</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#090c1b;color:#eef2ff;font-family:system-ui,-apple-system,sans-serif}.card{max-width:440px;padding:28px;border-radius:16px;background:#141a35;border:1px solid rgba(167,139,250,.35);text-align:center}h1{font-size:20px;margin:0 0 10px}p{font-size:14px;color:#c7d2fe;line-height:1.5;margin:0}</style></head><body><div class="card"><h1>${safeTitle}</h1><p>${safeMsg}</p><p style="margin-top:12px;opacity:.75">You can close this browser tab and return to AntigravitySpace.</p></div></body></html>`,
      );
      return;
    }

    if (reqOrigin && !isAllowedOrigin(reqOrigin, activePort, originOptions)) {
      sendJson(res, 403, { error: 'Forbidden origin' });
      return;
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        ...cors,
        'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      });
      res.end();
      return;
    }

    if (urlPath === '/api/health') {
      sendJson(res, 200, { ok: true }, cors);
      return;
    }

    if (await handleTtsRoute(req, res, urlPath, cors)) {
      return;
    }

    if (await handleGakumasRoute(req, res, urlPath, cors)) {
      return;
    }

    const autoRunsMatch = /^\/api\/automations\/([^/]+)\/runs$/.exec(urlPath);
    if (autoRunsMatch && req.method === 'GET') {
      const jobId = decodeURIComponent(autoRunsMatch[1] ?? '');
      const runs = await loops.getRuns(jobId, 100);
      sendJson(res, 200, { runs }, cors);
      return;
    }

    if (urlPath === '/api/companion/conversations' && req.method === 'GET') {
      const conversations = companion ? companion.listAllConversations() : [];
      sendJson(res, 200, { conversations }, cors);
      return;
    }

    if (urlPath === '/api/companion/history' && req.method === 'GET') {
      const parsedUrl = new URL(rawUrl, 'http://127.0.0.1');
      const rawCardId = parsedUrl.searchParams.get('cardId')?.trim() || undefined;
      const rawSlotId = parsedUrl.searchParams.get('slotId')?.trim() || undefined;
      const rawQuery = parsedUrl.searchParams.get('q') ?? undefined;
      const rawLimit = parsedUrl.searchParams.get('limit');
      const rawBefore = parsedUrl.searchParams.get('before');
      const isSafeKey = (v: string) =>
        v.length > 0 && v.length <= 120 && !/[\\/\0]/.test(v) && !v.includes('..');
      if ((rawCardId && !isSafeKey(rawCardId)) || (rawSlotId && !isSafeKey(rawSlotId))) {
        sendJson(res, 400, { error: 'Invalid cardId or slotId' }, cors);
        return;
      }
      const limit = rawLimit !== null && rawLimit.trim() !== '' ? Number(rawLimit) : undefined;
      const beforeIndex =
        rawBefore !== null && rawBefore.trim() !== '' ? Number(rawBefore) : undefined;
      if (
        (limit !== undefined && (!Number.isFinite(limit) || limit < 1)) ||
        (beforeIndex !== undefined && (!Number.isFinite(beforeIndex) || beforeIndex < 1))
      ) {
        sendJson(res, 400, { error: 'Invalid pagination parameter' }, cors);
        return;
      }
      if (!companion) {
        sendJson(res, 503, { error: 'Companion service unavailable' }, cors);
        return;
      }
      const page = companion.queryHistory({
        cardId: rawCardId,
        slotId: rawSlotId,
        limit,
        beforeIndex,
        query: rawQuery,
      });
      sendJson(res, 200, page, cors);
      return;
    }

    if (urlPath === '/api/automations/preview-cron' && req.method === 'POST') {
      try {
        const body = JSON.parse((await readBody(req, 16_384)).toString('utf8')) as {
          cron?: unknown;
          timezone?: unknown;
        };
        const cron = typeof body.cron === 'string' ? body.cron.trim() : '';
        const timezone = normalizeTimezone(typeof body.timezone === 'string' ? body.timezone : undefined);
        const preview = previewCronRuns(cron, timezone, 3);
        sendJson(res, preview.ok ? 200 : 400, preview, cors);
      } catch (err) {
        sendJson(res, 400, { ok: false, runs: [], error: err instanceof Error ? err.message : 'Invalid JSON' }, cors);
      }
      return;
    }

    if (urlPath === '/api/voice/dictate' && req.method === 'POST') {
      if (!dictateAudio) {
        sendJson(res, 503, { ok: false, error: 'Voice dictation service is starting up.' }, cors);
        return;
      }
      try {
        const rawBody = (await readBody(req, MAX_DICTATION_REQUEST_BYTES)).toString('utf8');
        const parsed = VoiceDictationRequestSchema.safeParse(JSON.parse(rawBody));
        if (!parsed.success) {
          sendJson(res, 400, { ok: false, error: 'Invalid voice dictation payload.' }, cors);
          return;
        }
        const outcome = await dictateAudio(parsed.data);
        sendJson(res, 200, outcome, cors);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const status = /too short|exceeds|unsupported|invalid/i.test(message) ? 400 : 500;
        logEvent('warn', 'voice_dictation_failed', { error: message });
        sendJson(res, status, { ok: false, error: message }, cors);
      }
      return;
    }

    if (urlPath === '/api/upload/wallpaper' && req.method === 'POST') {
      try {
        const body = await readBody(req, MAX_UPLOAD_BYTES);
        const contentType = req.headers['content-type'] ?? 'image/png';
        const ext = contentType.includes('jpeg')
          ? '.jpg'
          : contentType.includes('webp')
            ? '.webp'
            : '.png';
        const fileName = `wallpaper${ext}`;
        await writeFile(join(uploadsDir, fileName), body);
        sendJson(res, 200, { url: `/uploads/${fileName}?v=${Date.now()}` }, cors);
      } catch (err) {
        sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) }, cors);
      }
      return;
    }

    if (urlPath === '/api/upload/avatar' && req.method === 'POST') {
      try {
        const body = await readBody(req, MAX_UPLOAD_BYTES);
        const fileName = 'avatar-custom.png';
        await writeFile(join(uploadsDir, fileName), body);
        sendJson(res, 200, { url: `/uploads/${fileName}?v=${Date.now()}` }, cors);
      } catch (err) {
        sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) }, cors);
      }
      return;
    }

    if (urlPath.startsWith('/uploads/') && req.method === 'GET') {
      const cleanName = urlPath.slice('/uploads/'.length).replace(/[^a-zA-Z0-9._-]/g, '');
      const fullPath = join(uploadsDir, cleanName);
      if (!existsSync(fullPath)) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const data = await readFile(fullPath);
      const mime = MIME_BY_EXT[extname(fullPath).toLowerCase()] ?? 'application/octet-stream';
      res.writeHead(200, {
        'Content-Type': mime,
        'Cache-Control': 'no-cache',
        ...cors,
      });
      res.end(data);
      return;
    }

    if (options.webDistDir && (req.method === 'GET' || req.method === 'HEAD')) {
      const rootDir = resolve(options.webDistDir);
      let decodedPath = urlPath;
      try {
        decodedPath = decodeURIComponent(urlPath);
      } catch {
        res.writeHead(400);
        res.end('Bad request');
        return;
      }
      const targetRel = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '');
      let candidate = resolve(rootDir, targetRel);
      const insideRoot = candidate === rootDir || candidate.startsWith(rootDir + sep);
      const isGakumasPath = decodedPath.startsWith('/gakumas-stage/');
      if (!insideRoot) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      if (!existsSync(candidate)) {
        if (isGakumasPath) {
          const manifestKey = decodedPath.slice('/gakumas-stage/'.length);
          if (gakumasCache.getManifestEntry(manifestKey)) {
            await serveCachedKey(gakumasCache, req, res, manifestKey, cors);
            return;
          }
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Not found');
          return;
        }
        candidate = join(rootDir, 'index.html');
      }
      if (existsSync(candidate)) {
        const content = await readFile(candidate);
        const mime = MIME_BY_EXT[extname(candidate).toLowerCase()] ?? 'application/octet-stream';
        res.writeHead(200, {
          'Content-Type': mime,
          'Content-Length': String(content.byteLength),
        });
        if (req.method === 'HEAD') res.end();
        else res.end(content);
        return;
      }
    }

    res.writeHead(404);
    res.end('Not found');
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(options.port, '127.0.0.1', () => resolveListen());
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr !== null ? addr.port : options.port;
  activePort = actualPort;
  const url = `http://127.0.0.1:${actualPort}`;
  logEvent('info', 'bridge_listening', { url });

  const permissionsStore = new PermissionsStore(options.dataDir);
  const initialPermissions = permissionsStore.get();
  const modelPrefsStore = new ModelPrefsStore(options.dataDir);
  const initialModelPrefs = modelPrefsStore.get();
  const sharedAutoApproveMcpServers = [
    {
      serverName: SPACE_DAILY_MCP_SERVER_NAME,
      tools: SPACE_DAILY_MCP_TOOLS,
    },
  ];
  const sharedMcpServers = options.acpSpawner
    ? []
    : [
        {
          type: 'http' as const,
          name: SPACE_AUTOMATIONS_MCP_SERVER_NAME,
          url: `${url}/mcp`,
          headers: [{ name: 'Authorization', value: `Bearer ${mcpToken}` }],
        },
        {
          type: 'http' as const,
          name: SPACE_WORKSPACE_MCP_SERVER_NAME,
          url: `${url}/mcp/workspace`,
          headers: [{ name: 'Authorization', value: `Bearer ${mcpToken}` }],
        },
        {
          type: 'http' as const,
          name: SPACE_DAILY_MCP_SERVER_NAME,
          url: `${url}/mcp/space`,
          headers: [{ name: 'Authorization', value: `Bearer ${mcpToken}` }],
        },
      ];

  const acpClient = new AcpClient({
    cwd: options.cwd,
    channel: 'gemini',
    systemPromptAppend: GEMINI_SYSTEM_PROMPT,
    enableSpeechParser: false,
    autoApproveAll: initialPermissions.geminiTurbo,
    defaultModel: initialModelPrefs.geminiModel,
    defaultThoughtLevel: initialModelPrefs.geminiThoughtLevel,
    spawner: options.acpSpawner,
    autoApproveMcpServers: sharedAutoApproveMcpServers,
    mcpServers: sharedMcpServers,
    onScheduleToolDetected: (call) => {
      void mirrorFallbackSchedule(call);
    },
    onEvent: broadcast,
  });
  acp = acpClient;

  const companionClient = new AcpClient({
    cwd: options.cwd,
    channel: 'companion',
    systemPromptAppend: DEFAULT_COMPANION_PROMPT,
    enableSpeechParser: true,
    autoApproveAll: initialPermissions.companionTurbo,
    suppressTurnCompleteEmit: true,
    spawner: options.companionAcpSpawner ?? options.acpSpawner,
    autoApproveMcpServers: sharedAutoApproveMcpServers,
    mcpServers: options.companionAcpSpawner ? [] : sharedMcpServers,
    onScheduleToolDetected: (call) => {
      void mirrorFallbackSchedule(call);
    },
    onSessionCreated: (sessionId) => {
      void companionSessions.add(sessionId).catch((err: unknown) => {
        logEvent('warn', 'companion_session_save_failed', { error: String(err) });
      });
    },
    onEvent: broadcast,
  });

  const companionService = new CompanionService({
    dataDir: options.dataDir,
    client: companionClient,
    onEvent: broadcast,
    getDailySummary: () => spaceService.getCachedTodaySummary(),
  });
  companion = companionService;

  const SPEECH_CACHE_TTL_MS = 5 * 60_000;
  const SPEECH_CACHE_MAX = 32;
  const DISMISSED_IDS_MAX = 100;
  const speechCache = new Map<string, { readonly result: ReminderSpeechResult; readonly expiresAt: number }>();
  const speechInFlight = new Map<string, Promise<ReminderSpeechResult>>();
  const dismissedReminderIds = new Set<string>();

  const markReminderDismissed = (
    target: ReminderDismissTarget,
    includeOccurrence = false,
  ): void => {
    if (target.key) dismissedReminderIds.add(target.key);
    if (includeOccurrence && target.occurrenceKey) {
      dismissedReminderIds.add(target.occurrenceKey);
    }
    while (dismissedReminderIds.size > DISMISSED_IDS_MAX) {
      const oldest = dismissedReminderIds.values().next().value;
      if (oldest === undefined) break;
      dismissedReminderIds.delete(oldest);
    }
  };

  const isReminderDismissedOrMuted = (key: string, occurrenceKey: string): boolean => {
    if (dismissedReminderIds.has(key) || dismissedReminderIds.has(occurrenceKey)) return true;
    return reminderRunner.getMutedKeys().includes(occurrenceKey);
  };

  const getCachedSpeech = (cacheKey: string): ReminderSpeechResult | null => {
    const entry = speechCache.get(cacheKey);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      speechCache.delete(cacheKey);
      return null;
    }
    return entry.result;
  };

  const putCachedSpeech = (cacheKey: string, result: ReminderSpeechResult): void => {
    speechCache.set(cacheKey, { result, expiresAt: Date.now() + SPEECH_CACHE_TTL_MS });
    while (speechCache.size > SPEECH_CACHE_MAX) {
      const oldest = speechCache.keys().next().value;
      if (oldest === undefined) break;
      speechCache.delete(oldest);
    }
  };

  const trackBackgroundSession = (sessionId: string): void => {
    void companionSessions.add(sessionId).catch((err: unknown) => {
      logEvent('warn', 'companion_session_save_failed', { error: String(err) });
    });
  };

  const cleanupReminderSession = (sessionId: string): void => {
    if (!sessionId || options.acpSpawner || options.companionAcpSpawner || closed) return;
    // Only drop from companion-sessions.json if agy successfully deletes the stored conversation.
    void deleteAgyConversation(acpClient.getBinaryPath(), sessionId, options.cwd)
      .then((deleted) => (deleted ? companionSessions.remove(sessionId) : undefined))
      .catch(() => undefined);
  };

  onAutomationSessionCreated = trackBackgroundSession;
  onAutomationSessionClosed = cleanupReminderSession;

  const pickSpeechClient = (mode: 'prefetch' | 'live'): AcpClient | null => {
    if (options.acpSpawner) return null;
    if (companionClient.isRunning() && !companionClient.isBusy()) return companionClient;
    if (acpClient.isRunning() && !acpClient.isBusy()) return acpClient;
    if (mode === 'prefetch') {
      if (acpClient.isRunning()) return acpClient;
      if (companionClient.isRunning()) return companionClient;
    }
    return null;
  };

  const pickReactionClient = (): AcpClient | null => {
    if (options.companionAcpSpawner) {
      return companionClient.isBusy() ? null : companionClient;
    }
    if (options.acpSpawner) return null;
    if (companionClient.isRunning() && !companionClient.isBusy()) return companionClient;
    if (acpClient.isRunning() && !acpClient.isBusy()) return acpClient;
    if (!companionClient.isRunning() && !acpClient.isRunning()) return companionClient;
    return null;
  };

  const pickDictationClient = (channel: 'gemini' | 'companion'): AcpClient => {
    const primary = channel === 'companion' ? companionClient : acpClient;
    const secondary = channel === 'companion' ? acpClient : companionClient;
    if (primary.isRunning() && !primary.isBusy()) return primary;
    if (secondary.isRunning() && !secondary.isBusy()) return secondary;
    if (primary.isRunning()) return primary;
    if (secondary.isRunning()) return secondary;
    return primary;
  };

  dictateAudio = async (request: VoiceDictationRequest): Promise<VoiceDictationResult> => {
    const compSnap = companionService.getSnapshot();
    const card = compSnap.card;
    const idol = getIdolById(card.idolId) ?? getIdolByCardId(card.id);
    let recentContext = request.recentContext?.trim() ?? '';
    if (!recentContext && request.channel === 'companion' && compSnap.turns.length > 0) {
      recentContext = compSnap.turns
        .slice(-3)
        .map(
          (turn) =>
            `${turn.userName || 'User'}: ${turn.userMessage.slice(0, 140)}\n${card.name}: ${(turn.displayText || turn.spokenText).slice(0, 140)}`,
        )
        .join('\n');
    }
    const client = pickDictationClient(request.channel);
    return transcribeAndOrganizeAudio({
      request: { ...request, recentContext },
      client,
      characterName: card.name,
      userAddress: idol?.userAddress,
      dailySummary: spaceService.getCachedTodaySummary(),
      onSessionCreated: trackBackgroundSession,
      onSessionClosed: cleanupReminderSession,
    });
  };

  const SCHEDULE_REACTION_DEBOUNCE_MS = options.scheduleReactionDebounceMs ?? 300;
  let scheduleReactionTimer: ReturnType<typeof setTimeout> | null = null;
  let scheduleReactionSeq = 0;

  const clearScheduleReactionTimer = (): void => {
    if (scheduleReactionTimer) {
      clearTimeout(scheduleReactionTimer);
      scheduleReactionTimer = null;
    }
  };

  const scheduleBlockStatusReaction = (params: {
    readonly date: string;
    readonly blockId: string;
    readonly previousStatus: BlockStatus;
    readonly action: ScheduleReactionAction;
  }): void => {
    if (closed || !reminderSettingsStore.get().scheduleReactionsEnabled) return;
    const seq = ++scheduleReactionSeq;
    clearScheduleReactionTimer();

    const runReaction = async (): Promise<void> => {
      scheduleReactionTimer = null;
      if (closed || seq !== scheduleReactionSeq) return;
      if (!reminderSettingsStore.get().scheduleReactionsEnabled) return;

      const snapshot = await spaceService.getSnapshot(params.date);
      if (closed || seq !== scheduleReactionSeq) return;

      const context = buildScheduleReactionContext({
        snapshot,
        blockId: params.blockId,
        previousStatus: params.previousStatus,
        action: params.action,
      });
      if (!context) return;

      const compSnap = companionService.getSnapshot();
      const card = compSnap.card;
      const ttsCfg = ttsStore.getPublicConfig();
      const voiceBase = getIdolVoiceBase(card);
      const pinnedMemories = compSnap.memories.filter((m) => m.enabled && m.constant);
      const model = companionClient.getModelConfig().model || compSnap.config.model || undefined;

      const result = await generateScheduleReaction({
        context,
        card,
        persona: compSnap.persona,
        pinnedMemories,
        subtitleLanguage: compSnap.config.subtitleLanguage === 'zh' ? 'zh' : 'en',
        recentCues: companionClient.getRecentCues(),
        model,
        client: pickReactionClient(),
        onSessionCreated: trackBackgroundSession,
        onSessionClosed: cleanupReminderSession,
        maxQueueWaitMs: 1_500,
      });

      if (closed || seq !== scheduleReactionSeq) return;
      if (!reminderSettingsStore.get().scheduleReactionsEnabled) return;
      companionClient.recordExternalCue(result.cue);

      const willSpeak = Boolean(
        result.spokenText.trim().length > 0 &&
          ttsCfg.provider !== 'off' &&
          ttsCfg.voice.trim().length > 0 &&
          voiceBase !== null,
      );

      broadcast({
        kind: 'companion_reaction',
        id: `sched-react:${params.blockId}:${Date.now()}:${seq}`,
        source: 'schedule_status',
        action: params.action,
        blockId: params.blockId,
        blockTitle: context.block.title,
        spokenText: result.spokenText,
        ...(result.spokenChunks.length > 0 ? { spokenChunks: [...result.spokenChunks] } : {}),
        subtitle: result.subtitle,
        ...(result.styleCaption ? { styleCaption: result.styleCaption } : {}),
        mood: result.mood,
        cue: result.cue,
        willSpeak,
        createdAt: new Date().toISOString(),
      });
    };

    const delayMs = Math.max(0, SCHEDULE_REACTION_DEBOUNCE_MS);
    scheduleReactionTimer = setTimeout(() => {
      void runReaction().catch((err: unknown) => {
        logEvent('warn', 'schedule_reaction_failed', { error: String(err) });
      });
    }, delayMs);
    scheduleReactionTimer.unref?.();
  };

  const scheduleGoalActionReaction = (params: {
    readonly date?: string;
    readonly goalId: string;
    readonly previousStatus: GoalStatus;
    readonly action: GoalReactionAction;
  }): void => {
    if (closed || !reminderSettingsStore.get().scheduleReactionsEnabled) return;
    const seq = ++scheduleReactionSeq;
    clearScheduleReactionTimer();

    const runReaction = async (): Promise<void> => {
      scheduleReactionTimer = null;
      if (closed || seq !== scheduleReactionSeq) return;
      if (!reminderSettingsStore.get().scheduleReactionsEnabled) return;

      const snapshot = await spaceService.getSnapshot(params.date);
      if (closed || seq !== scheduleReactionSeq) return;

      const context = buildGoalReactionContext({
        snapshot,
        goalId: params.goalId,
        previousStatus: params.previousStatus,
        action: params.action,
      });
      if (!context) return;

      const compSnap = companionService.getSnapshot();
      const card = compSnap.card;
      const ttsCfg = ttsStore.getPublicConfig();
      const voiceBase = getIdolVoiceBase(card);
      const pinnedMemories = compSnap.memories.filter((m) => m.enabled && m.constant);
      const model = companionClient.getModelConfig().model || compSnap.config.model || undefined;

      const result = await generateGoalReaction({
        context,
        card,
        persona: compSnap.persona,
        pinnedMemories,
        subtitleLanguage: compSnap.config.subtitleLanguage === 'zh' ? 'zh' : 'en',
        recentCues: companionClient.getRecentCues(),
        model,
        client: pickReactionClient(),
        onSessionCreated: trackBackgroundSession,
        onSessionClosed: cleanupReminderSession,
        maxQueueWaitMs: 1_500,
      });

      if (closed || seq !== scheduleReactionSeq) return;
      if (!reminderSettingsStore.get().scheduleReactionsEnabled) return;
      companionClient.recordExternalCue(result.cue);

      const willSpeak = Boolean(
        result.spokenText.trim().length > 0 &&
          ttsCfg.provider !== 'off' &&
          ttsCfg.voice.trim().length > 0 &&
          voiceBase !== null,
      );

      broadcast({
        kind: 'companion_reaction',
        id: `goal-react:${params.goalId}:${Date.now()}:${seq}`,
        source: 'goal_action',
        action: params.action,
        goalId: params.goalId,
        goalTitle: context.goal.title,
        celebrate: params.action === 'goal_done',
        spokenText: result.spokenText,
        ...(result.spokenChunks.length > 0 ? { spokenChunks: [...result.spokenChunks] } : {}),
        subtitle: result.subtitle,
        ...(result.styleCaption ? { styleCaption: result.styleCaption } : {}),
        mood: result.mood,
        cue: result.cue,
        willSpeak,
        createdAt: new Date().toISOString(),
      });
    };

    const delayMs = Math.max(0, SCHEDULE_REACTION_DEBOUNCE_MS);
    scheduleReactionTimer = setTimeout(() => {
      void runReaction().catch((err: unknown) => {
        logEvent('warn', 'goal_reaction_failed', { error: String(err) });
      });
    }, delayMs);
    scheduleReactionTimer.unref?.();
  };

  const scheduleClockStartReaction = (mode: 'countdown' | 'stopwatch'): void => {
    if (closed) return;
    const settings = reminderSettingsStore.get();
    if (!settings.enabled || !settings.clockEnabled) return;

    const seq = ++scheduleReactionSeq;
    clearScheduleReactionTimer();

    const runReaction = async (): Promise<void> => {
      scheduleReactionTimer = null;
      if (closed || seq !== scheduleReactionSeq) return;
      const latestSettings = reminderSettingsStore.get();
      if (!latestSettings.enabled || !latestSettings.clockEnabled) return;

      const snap = clockService.getSnapshot();
      const target = mode === 'countdown' ? snap.countdown : snap.stopwatch;
      if (target.status !== 'running') return;

      const compSnap = companionService.getSnapshot();
      const card = compSnap.card;
      const ttsCfg = ttsStore.getPublicConfig();
      const voiceBase = getIdolVoiceBase(card);
      const effectiveSpeak = target.speakInCharacter ?? latestSettings.speakInCharacter;
      const subtitleLanguage = compSnap.config.subtitleLanguage === 'zh' ? 'zh' : 'en';
      const model = companionClient.getModelConfig().model || compSnap.config.model || undefined;
      const reminderSecs = target.reminders.filter((r) => r.enabled).map((r) => r.atSec);

      const liveClient =
        latestSettings.speechMode === 'llm'
          ? options.companionAcpSpawner
            ? companionClient
            : pickReactionClient()
          : null;

      const result = await generateClockStartSpeech({
        mode,
        ...(mode === 'countdown' ? { durationSec: snap.countdown.durationSec } : {}),
        label: target.label,
        reminderSecs,
        card,
        speechMode: latestSettings.speechMode,
        subtitleLanguage,
        model,
        client: liveClient,
        onSessionCreated: trackBackgroundSession,
        onSessionClosed: cleanupReminderSession,
        maxQueueWaitMs: 2_000,
      });

      if (closed || seq !== scheduleReactionSeq) return;
      companionClient.recordExternalCue(result.cue);

      const willSpeak = Boolean(
        effectiveSpeak &&
          result.spokenText.trim().length > 0 &&
          ttsCfg.provider !== 'off' &&
          ttsCfg.voice.trim().length > 0 &&
          voiceBase !== null,
      );

      const spokenChunks = splitSpokenChunks(result.spokenText);
      broadcast({
        kind: 'companion_reaction',
        id: `clock-start:${mode}:${Date.now()}:${seq}`,
        source: 'clock_start',
        action: mode === 'countdown' ? 'clock_countdown_start' : 'clock_stopwatch_start',
        ...(target.label.trim() ? { clockLabel: target.label.trim() } : {}),
        spokenText: result.spokenText,
        ...(spokenChunks.length > 0 ? { spokenChunks: [...spokenChunks] } : {}),
        subtitle: result.subtitle,
        ...(result.styleCaption ? { styleCaption: result.styleCaption } : {}),
        mood: result.mood,
        cue: result.cue,
        willSpeak,
        createdAt: new Date().toISOString(),
      });
    };

    const delayMs = Math.max(0, SCHEDULE_REACTION_DEBOUNCE_MS);
    scheduleReactionTimer = setTimeout(() => {
      void runReaction().catch((err: unknown) => {
        logEvent('warn', 'clock_start_reaction_failed', { error: String(err) });
      });
    }, delayMs);
    scheduleReactionTimer.unref?.();
  };

  const resolveOrStartSpeech = (
    reminder: DueReminder,
    settings: ReminderSettings,
    compSnap: ReturnType<CompanionService['getSnapshot']>,
    mode: 'prefetch' | 'live',
  ): {
    readonly immediate: ReminderSpeechResult | null;
    readonly promise: Promise<ReminderSpeechResult> | null;
  } => {
    const card = compSnap.card;
    const subtitleLanguage = compSnap.config.subtitleLanguage === 'zh' ? 'zh' : 'en';
    const model = compSnap.config.model;
    const speechMode = reminder.speechMode ?? settings.speechMode;
    const cacheKey = getSpeechCacheKey({
      reminderKey: reminder.key,
      cardId: card.id,
      speechMode,
      subtitleLanguage,
      model,
    });
    const cached = getCachedSpeech(cacheKey);
    if (cached) {
      return { immediate: cached, promise: null };
    }
    if (speechMode !== 'llm') {
      return {
        immediate: buildTemplateReminderSpeech(reminder, card, subtitleLanguage),
        promise: null,
      };
    }
    const existing = speechInFlight.get(cacheKey);
    if (existing) {
      return { immediate: null, promise: existing };
    }
    const client = pickSpeechClient(mode);
    if (!client) {
      return mode === 'live'
        ? { immediate: buildTemplateReminderSpeech(reminder, card, subtitleLanguage), promise: null }
        : { immediate: null, promise: null };
    }
    const promise = generateReminderSpeech({
      reminder,
      card,
      speechMode: 'llm',
      subtitleLanguage,
      model,
      client,
      maxQueueWaitMs: mode === 'prefetch' ? 30_000 : 2_000,
      onSessionCreated: trackBackgroundSession,
      onSessionClosed: cleanupReminderSession,
    })
      .then((result) => {
        if (result.via === 'llm') {
          putCachedSpeech(cacheKey, result);
        }
        return result;
      })
      .finally(() => {
        if (speechInFlight.get(cacheKey) === promise) {
          speechInFlight.delete(cacheKey);
        }
      });
    speechInFlight.set(cacheKey, promise);
    return { immediate: null, promise };
  };

  prefetchReminderSpeech = (reminder: DueReminder): void => {
    if (closed || isReminderDismissedOrMuted(reminder.key, reminder.occurrenceKey)) return;
    const settings = reminderSettingsStore.get();
    if (!settings.enabled || (reminder.speechMode ?? settings.speechMode) !== 'llm') return;
    const compSnap = companionService.getSnapshot();
    const { promise } = resolveOrStartSpeech(reminder, settings, compSnap, 'prefetch');
    if (promise) {
      void promise.catch(() => undefined);
    }
  };

  dispatchAutomationNotification = (outcome) => {
    if (closed) return;
    const settings = reminderSettingsStore.get();
    const occurrenceKey = makeAutomationOccurrenceKey(outcome.jobId);
    const isMuted = reminderRunner.getMutedKeys().includes(occurrenceKey);
    const eff = resolveAutomationNotification({
      settings,
      notification: outcome.notification,
      legacyAnnounceAudio: outcome.announceAudio,
      muted: isMuted,
    });
    if (!eff.finishActive) return;

    const key = `${occurrenceKey}:${outcome.ranAt}`;
    const isErr = outcome.status === 'error';
    const title = isErr
      ? `Automation failed: ${outcome.jobName}`
      : `Automation: ${outcome.jobName}`;
    const compact = outcome.summary.replace(/\s+/g, ' ').trim();
    const body =
      compact.length > 220
        ? `${compact.slice(0, 219).trimEnd()}…`
        : compact || (isErr ? 'Automation failed.' : 'Completed with no output.');

    const compSnap = companionService.getSnapshot();
    const card = compSnap.card;
    const roster = getIdolById(card.idolId) ?? getIdolByCardId(card.id);
    const characterName = roster?.shortName ?? card.name;
    const ttsCfg = ttsStore.getPublicConfig();
    const voiceBase = getIdolVoiceBase(card);
    const wantsVoice = eff.speakInCharacter;

    let speech: {
      readonly spokenText: string;
      readonly spokenChunks: readonly string[];
      readonly subtitle: string;
      readonly styleCaption?: string;
      readonly mood: ReminderSpeechResult['mood'];
      readonly cue: ReminderSpeechResult['cue'];
    } | null = null;

    if (wantsVoice) {
      if (outcome.runner === 'character' && outcome.status === 'ok') {
        const spokenText = outcome.spokenText?.trim() ?? '';
        const subtitle = outcome.subtitle?.trim() || body;
        speech = {
          spokenText,
          spokenChunks: spokenText ? splitSpokenChunks(spokenText) : [],
          subtitle,
          styleCaption: outcome.styleCaption,
          mood: outcome.mood ?? 'happy',
          cue: outcome.cue ?? 'henji',
        };
      } else {
        const notice = buildAutomationNoticeSpeech({
          jobName: outcome.jobName,
          status: outcome.status,
          card,
          subtitleLanguage: compSnap.config.subtitleLanguage === 'zh' ? 'zh' : 'en',
        });
        speech = {
          spokenText: notice.spokenText,
          spokenChunks: splitSpokenChunks(notice.spokenText),
          subtitle: notice.subtitle,
          styleCaption: notice.styleCaption,
          mood: notice.mood,
          cue: notice.cue,
        };
      }
    }

    const willSpeak = Boolean(
      wantsVoice &&
        speech &&
        speech.spokenText.length > 0 &&
        ttsCfg.provider !== 'off' &&
        ttsCfg.voice.trim().length > 0 &&
        voiceBase !== null,
    );

    broadcast({
      kind: 'space_reminder_fired',
      key,
      occurrenceKey,
      source: 'automation',
      eventTitle: outcome.jobName,
      remainingLeadMinutes: [],
      title,
      body,
      firedAt: new Date().toISOString(),
      ...(speech
        ? {
            spokenText: speech.spokenText,
            ...(speech.spokenChunks.length > 0 ? { spokenChunks: [...speech.spokenChunks] } : {}),
            subtitle: speech.subtitle,
            ...(speech.styleCaption ? { styleCaption: speech.styleCaption } : {}),
            mood: speech.mood,
            cue: speech.cue,
          }
        : {}),
      willSpeak,
      speechPending: false,
    });

    if (eff.windowsPopup) {
      options.onReminderNotify?.({
        key,
        occurrenceKey,
        title,
        body,
        subtitle: speech?.subtitle ?? '',
        characterName,
        remainingLeadMinutes: [],
        willSpeak,
        isTest: false,
      });
    }
  };

  onAutomationRemoved = (job) => {
    companionService.deleteAutomationSlot(job.id);
    const occurrenceKey = makeAutomationOccurrenceKey(job.id);
    if (reminderRunner.getMutedKeys().includes(occurrenceKey)) {
      void reminderRunner.setMuted(occurrenceKey, false).catch(() => undefined);
    }
  };

  dispatchReminder = async ({ title, body, reminder, isTest = false }) => {
    if (closed) return;
    const settings = reminderSettingsStore.get();
    const compSnap = companionService.getSnapshot();
    const card = compSnap.card;
    const roster = getIdolById(card.idolId) ?? getIdolByCardId(card.id);
    const characterName = roster?.shortName ?? card.name;
    const ttsCfg = ttsStore.getPublicConfig();
    const voiceBase = getIdolVoiceBase(card);
    const effectiveSpeak = reminder.speakInCharacter ?? settings.speakInCharacter;
    const effectivePopup = reminder.windowsPopup ?? settings.windowsPopup;
    const willSpeak = Boolean(
      effectiveSpeak &&
        ttsCfg.provider !== 'off' &&
        ttsCfg.voice.trim().length > 0 &&
        voiceBase !== null,
    );

    const { immediate, promise } = resolveOrStartSpeech(reminder, settings, compSnap, 'live');
    if (closed) return;

    if (immediate) {
      broadcast({
        kind: 'space_reminder_fired',
        key: reminder.key,
        occurrenceKey: reminder.occurrenceKey,
        source: reminder.source,
        eventTitle: reminder.eventTitle,
        minutesUntilStart: reminder.minutesUntilStart,
        remainingLeadMinutes: [...reminder.remainingLeadMinutes],
        title,
        body,
        firedAt: new Date().toISOString(),
        spokenText: immediate.spokenText,
        subtitle: immediate.subtitle,
        styleCaption: immediate.styleCaption,
        mood: immediate.mood,
        cue: immediate.cue,
        willSpeak,
        speechPending: false,
        isTest,
      });

      if (effectivePopup) {
        options.onReminderNotify?.({
          key: reminder.key,
          occurrenceKey: reminder.occurrenceKey,
          title,
          body,
          subtitle: immediate.subtitle,
          characterName,
          remainingLeadMinutes: [...reminder.remainingLeadMinutes],
          willSpeak,
          isTest,
        });
      }
      return;
    }

    // Cache miss in LLM mode: show the pop-up immediately, then push the AI line once ready.
    broadcast({
      kind: 'space_reminder_fired',
      key: reminder.key,
      occurrenceKey: reminder.occurrenceKey,
      source: reminder.source,
      eventTitle: reminder.eventTitle,
      minutesUntilStart: reminder.minutesUntilStart,
      remainingLeadMinutes: [...reminder.remainingLeadMinutes],
      title,
      body,
      firedAt: new Date().toISOString(),
      willSpeak,
      speechPending: true,
      isTest,
    });

    if (effectivePopup) {
      options.onReminderNotify?.({
        key: reminder.key,
        occurrenceKey: reminder.occurrenceKey,
        title,
        body,
        subtitle: '',
        characterName,
        remainingLeadMinutes: [...reminder.remainingLeadMinutes],
        willSpeak,
        isTest,
      });
    }

    if (promise) {
      void promise
        .then((result) => {
          if (closed || isReminderDismissedOrMuted(reminder.key, reminder.occurrenceKey)) return;
          broadcast({
            kind: 'space_reminder_speech_ready',
            key: reminder.key,
            occurrenceKey: reminder.occurrenceKey,
            spokenText: result.spokenText,
            subtitle: result.subtitle,
            styleCaption: result.styleCaption,
            mood: result.mood,
            cue: result.cue,
            willSpeak,
          });
        })
        .catch(() => undefined);
    }
  };

  dispatchClockReminder = async (due) => {
    if (closed) return;
    const settings = reminderSettingsStore.get();
    if (!settings.enabled || !settings.clockEnabled) return;

    const compSnap = companionService.getSnapshot();
    const card = compSnap.card;
    const roster = getIdolById(card.idolId) ?? getIdolByCardId(card.id);
    const characterName = roster?.shortName ?? card.name;
    const subtitleLanguage = compSnap.config.subtitleLanguage === 'zh' ? 'zh' : 'en';
    const model = companionClient.getModelConfig().model || compSnap.config.model || undefined;
    const ttsCfg = ttsStore.getPublicConfig();
    const voiceBase = getIdolVoiceBase(card);
    const effectiveSpeak = due.speakInCharacter ?? settings.speakInCharacter;
    const effectivePopup = due.windowsPopup ?? settings.windowsPopup;
    const willSpeak = Boolean(
      effectiveSpeak &&
        ttsCfg.provider !== 'off' &&
        ttsCfg.voice.trim().length > 0 &&
        voiceBase !== null,
    );

    const durText = formatClockDurationShort(due.atSec, subtitleLanguage);
    const labelText = due.label.trim();
    let title: string;
    let body: string;
    if (due.mode === 'countdown' && due.atSec <= 0) {
      title =
        subtitleLanguage === 'zh'
          ? labelText
            ? `时间到：${labelText}`
            : '倒计时：时间到'
          : labelText
            ? `Time up: ${labelText}`
            : 'Timer: Time up';
      body =
        due.note?.trim() ||
        (due.durationSec
          ? subtitleLanguage === 'zh'
            ? `${formatClockDurationShort(due.durationSec, 'zh')} 倒计时已结束`
            : `${formatClockDurationShort(due.durationSec, 'en')} countdown finished`
          : subtitleLanguage === 'zh'
            ? '倒计时已结束'
            : 'Countdown finished');
    } else if (due.mode === 'countdown') {
      title =
        subtitleLanguage === 'zh'
          ? labelText
            ? `剩余 ${durText}：${labelText}`
            : `倒计时：剩余 ${durText}`
          : labelText
            ? `${durText} left: ${labelText}`
            : `Timer: ${durText} left`;
      body =
        due.note?.trim() ||
        (subtitleLanguage === 'zh' ? '倒计时提醒' : 'Countdown reminder');
    } else {
      title =
        subtitleLanguage === 'zh'
          ? labelText
            ? `已达 ${durText}：${labelText}`
            : `正计时：已达 ${durText}`
          : labelText
            ? `${durText} reached: ${labelText}`
            : `Stopwatch: ${durText} reached`;
      body =
        due.note?.trim() ||
        (subtitleLanguage === 'zh' ? '正计时阶段提醒' : 'Stopwatch milestone reminder');
    }

    const eventTitle =
      labelText ||
      (due.mode === 'countdown'
        ? subtitleLanguage === 'zh'
          ? '倒计时'
          : 'Timer'
        : subtitleLanguage === 'zh'
          ? '正计时'
          : 'Stopwatch');

    const liveClient =
      settings.speechMode === 'llm'
        ? options.companionAcpSpawner
          ? companionClient
          : pickSpeechClient('live')
        : null;

    if (!liveClient) {
      const immediate = buildTemplateClockSpeech({
        mode: due.mode,
        atSec: due.atSec,
        durationSec: due.durationSec,
        label: due.label,
        note: due.note,
        card,
        subtitleLanguage,
      });
      companionClient.recordExternalCue(immediate.cue);
      broadcast({
        kind: 'space_reminder_fired',
        key: due.key,
        occurrenceKey: due.occurrenceKey,
        source: 'clock',
        eventTitle,
        remainingLeadMinutes: [],
        title,
        body,
        firedAt: due.firedAt,
        spokenText: immediate.spokenText,
        subtitle: immediate.subtitle,
        styleCaption: immediate.styleCaption,
        mood: immediate.mood,
        cue: immediate.cue,
        willSpeak,
        speechPending: false,
      });
      if (effectivePopup) {
        options.onReminderNotify?.({
          key: due.key,
          occurrenceKey: due.occurrenceKey,
          title,
          body,
          subtitle: immediate.subtitle,
          characterName,
          remainingLeadMinutes: [],
          willSpeak,
          isTest: false,
        });
      }
      return;
    }

    // Real-time AI generation: show toast immediately, then stream generated line + voice as soon as ready.
    broadcast({
      kind: 'space_reminder_fired',
      key: due.key,
      occurrenceKey: due.occurrenceKey,
      source: 'clock',
      eventTitle,
      remainingLeadMinutes: [],
      title,
      body,
      firedAt: due.firedAt,
      willSpeak,
      speechPending: true,
    });
    if (effectivePopup) {
      options.onReminderNotify?.({
        key: due.key,
        occurrenceKey: due.occurrenceKey,
        title,
        body,
        subtitle: '',
        characterName,
        remainingLeadMinutes: [],
        willSpeak,
        isTest: false,
      });
    }

    const result = await generateClockSpeech({
      mode: due.mode,
      atSec: due.atSec,
      durationSec: due.durationSec,
      label: due.label,
      note: due.note,
      card,
      speechMode: 'llm',
      subtitleLanguage,
      model,
      client: liveClient,
      timeoutMs: 12_000,
      maxQueueWaitMs: 4_000,
      onSessionCreated: trackBackgroundSession,
      onSessionClosed: cleanupReminderSession,
    });
    if (closed || dismissedReminderIds.has(due.key)) return;
    companionClient.recordExternalCue(result.cue);
    broadcast({
      kind: 'space_reminder_speech_ready',
      key: due.key,
      occurrenceKey: due.occurrenceKey,
      spokenText: result.spokenText,
      subtitle: result.subtitle,
      styleCaption: result.styleCaption,
      mood: result.mood,
      cue: result.cue,
      willSpeak,
    });
  };

  if (!options.acpSpawner) {
    reminderRunner.start();
    ensureCalendarSyncSchedule(reminderSettingsStore.get());
    scheduleCalendarSync(2_000);
  }

  const refreshPlugins = async (): Promise<CliPluginSummary[]> => {
    if (options.acpSpawner) return cachedPlugins;
    const list = await listAgyPlugins(acpClient.getBinaryPath(), options.cwd);
    cachedPlugins = list;
    broadcast({ kind: 'plugins_updated', plugins: list });
    return list;
  };

  const refreshQuota = async (): Promise<PlanQuota> => {
    if (quotaFetchInFlight) return quotaFetchInFlight;
    quotaFetchInFlight = fetchAgyPlanQuota(acpClient.getBinaryPath(), options.cwd)
      .then((q) => {
        cachedQuota = q;
        broadcast({ kind: 'quota_updated', quota: q });
        return q;
      })
      .finally(() => {
        quotaFetchInFlight = null;
      });
    return quotaFetchInFlight;
  };

  const listTitledSessions = async (): Promise<SessionSummary[]> => {
    const list = await acpClient.listSessions();
    return list
      .filter((s) => !companionSessions.has(s.sessionId))
      .map((s) => ({
        ...s,
        title: titleStore.get(s.sessionId) ?? s.title,
      }));
  };

  const emitReadyOrAuth = async (target?: WebSocket): Promise<void> => {
    const send = (ev: ServerEvent) => {
      if (target) {
        if (target.readyState === WebSocket.OPEN) target.send(JSON.stringify(ev));
      } else {
        broadcast(ev);
      }
    };

    if (acpClient.isMissingBinary()) {
      send({
        kind: 'setup_required',
        reason: 'agy_not_found',
        message:
          'Antigravity CLI (agy) is not installed on this computer. Install it once, then click Check Again.',
        downloadUrl: 'https://antigravity.google/download',
      });
      return;
    }

    if (acpClient.isAuthRequired()) {
      send({
        kind: 'auth_required',
        authMethods: [...acpClient.getAuthMethods()],
        message: acpClient.isAuthenticating()
          ? 'Complete sign-in in the browser window that just opened...'
          : 'Sign in with your own Google account or Gemini API key to start chatting.',
        authenticating: acpClient.isAuthenticating(),
      });
      return;
    }

    const sessions = await listTitledSessions();
    const snapshot = acpClient.getReadySnapshot([...loops.getAll()], cachedQuota);
    send({
      ...snapshot,
      sessions,
      workspace: workspaceAuth.getStatus(),
      cliPlugins: cachedPlugins,
    });
    send({ kind: 'status', state: 'ready', message: 'Connected to agy acp' });
    send({
      channel: 'companion',
      kind: 'companion_state',
      state: companionService.getSnapshot(),
    });
    const spaceSnap = await spaceService.getSnapshot();
    send({
      kind: 'space_updated',
      snapshot: spaceSnap,
      hasLegacyData: spaceService.hasLegacyPluginData(),
    });
    send({
      kind: 'permissions_updated',
      permissions: permissionsStore.get(),
    });
    send({
      kind: 'space_reminder_state',
      settings: reminderSettingsStore.get(),
      mutedKeys: reminderRunner.getMutedKeys(),
      calendarNotifications: reminderSettingsStore.getCalendarNotifications(),
    });
    send({
      kind: 'clock_state',
      clock: clockService.getSnapshot(),
    });
    if (!cachedQuota && !options.acpSpawner) {
      void refreshQuota();
    }
    if (cachedPlugins.length === 0 && !options.acpSpawner) {
      void refreshPlugins();
    }
  };

  const acpStartPromise = acpClient
    .start()
    .catch((err: unknown) => {
      if (acpClient.isMissingBinary() || acpClient.isAuthRequired()) return;
      const message = err instanceof Error ? err.message : String(err);
      logEvent('error', 'acp_boot_failed', { message });
      broadcast({ kind: 'status', state: 'error', message });
    });

  const wss = new WebSocketServer({
    server,
    path: '/ws',
    verifyClient: (info, done) => {
      if (isAllowedOrigin(info.origin, actualPort, originOptions)) {
        done(true);
      } else {
        done(false, 403, 'Forbidden origin');
      }
    },
  });
  wss.on('connection', (ws) => {
    clients.add(ws);
    ws.on('close', () => {
      clients.delete(ws);
    });

    ws.on('message', async (raw) => {
      let json: unknown;
      try {
        json = JSON.parse(raw.toString());
      } catch {
        ws.send(JSON.stringify({ kind: 'error', message: 'Invalid JSON payload' }));
        return;
      }

      const parsed = ClientCommandSchema.safeParse(json);
      if (!parsed.success) {
        ws.send(
          JSON.stringify({
            kind: 'error',
            message: `Invalid command: ${parsed.error.issues[0]?.message ?? 'unknown'}`,
          }),
        );
        return;
      }

      const cmd = parsed.data;
      try {
        switch (cmd.kind) {
          case 'prompt': {
            const images: AcpImageAttachment[] = (cmd.images ?? []).map((img) => ({
              type: 'image',
              mimeType: img.mimeType,
              data: img.data,
            }));
            const cleanText = cmd.text.trim();
            if (!cleanText && images.length === 0) {
              ws.send(JSON.stringify({ kind: 'error', message: 'Message text or image is required' }));
              break;
            }
            const promptText =
              cleanText ||
              (images.length === 1
                ? 'Please inspect and interpret the attached image.'
                : `Please inspect and interpret these ${images.length} attached images.`);
            await acpClient.prompt(promptText, images.length > 0 ? images : undefined);
            broadcast({
              kind: 'sessions_updated',
              sessionId: acpClient.getActiveSessionId() ?? '',
              sessions: await listTitledSessions(),
            });
            if (!options.acpSpawner) {
              void refreshQuota();
            }
            break;
          }
          case 'cancel':
            await acpClient.cancel();
            break;
          case 'companion_prompt': {
            if (!cmd.text.trim() && (!cmd.images || cmd.images.length === 0)) {
              ws.send(JSON.stringify({ kind: 'error', message: 'Message text or image is required' }));
              break;
            }
            await companionService.sendMessage(cmd.text, cmd.images);
            break;
          }
          case 'companion_cancel':
            await companionClient.cancel();
            break;
          case 'companion_get_state':
            ws.send(
              JSON.stringify({
                channel: 'companion',
                kind: 'companion_state',
                state: companionService.getSnapshot(),
              }),
            );
            break;
          case 'companion_save_card':
            companionService.saveCard(cmd.card);
            break;
          case 'companion_select_card':
            companionService.selectCard(cmd.cardId);
            break;
          case 'companion_save_persona':
            companionService.savePersona(cmd.persona);
            break;
          case 'companion_upsert_memory':
            companionService.upsertMemory(cmd.entry);
            break;
          case 'companion_delete_memory':
            companionService.deleteMemory(cmd.id);
            break;
          case 'companion_save_config':
            await companionService.saveConfig(cmd.patch);
            break;
          case 'companion_edit_summary':
            companionService.editSummary(cmd.turnId, cmd.summary, {
              cardId: cmd.cardId,
              slotId: cmd.slotId,
            });
            break;
          case 'companion_rollback':
            companionService.rollback(cmd.turnId, cmd.inclusive, {
              cardId: cmd.cardId,
              slotId: cmd.slotId,
            });
            break;
          case 'companion_import_card':
            companionService.importCard({
              format: cmd.format,
              payload: cmd.payload,
              fallbackName: cmd.fallbackName,
            });
            break;
          case 'companion_create_slot':
            companionService.createSlot({ cardId: cmd.cardId, activate: cmd.activate });
            break;
          case 'companion_switch_slot':
            companionService.switchSlot(cmd.slotId, cmd.cardId);
            break;
          case 'companion_delete_slot':
            companionService.deleteSlot(cmd.slotId, cmd.cardId);
            break;
          case 'companion_rotate_session':
            await companionService.rotateNow();
            break;
          case 'permission_response':
            if (!acpClient.respondToPermission(cmd.requestId, cmd.optionId)) {
              companionClient.respondToPermission(cmd.requestId, cmd.optionId);
            }
            break;
          case 'set_channel_permissions': {
            const next = permissionsStore.update(cmd.patch);
            acpClient.setAutoApproveAll(next.geminiTurbo);
            companionClient.setAutoApproveAll(next.companionTurbo);
            broadcast({ kind: 'permissions_updated', permissions: next });
            break;
          }
          case 'set_model': {
            modelPrefsStore.update({ geminiModel: cmd.model });
            await acpClient.setModel(cmd.model);
            const sList = await listTitledSessions();
            broadcast({ ...acpClient.getReadySnapshot([...loops.getAll()], cachedQuota), sessions: sList });
            break;
          }
          case 'set_thought_level': {
            modelPrefsStore.update({ geminiThoughtLevel: cmd.thoughtLevel });
            await acpClient.setThoughtLevel(cmd.thoughtLevel);
            const sList = await listTitledSessions();
            broadcast({ ...acpClient.getReadySnapshot([...loops.getAll()], cachedQuota), sessions: sList });
            break;
          }
          case 'session_new': {
            await acpClient.createNewSession();
            const sList = await listTitledSessions();
            broadcast({ ...acpClient.getReadySnapshot([...loops.getAll()], cachedQuota), sessions: sList });
            break;
          }
          case 'session_load': {
            const loaded = await acpClient.loadSession(cmd.sessionId);
            const sList = await listTitledSessions();
            const displayTitle = titleStore.get(cmd.sessionId) ?? loaded.title;
            broadcast({ ...acpClient.getReadySnapshot([...loops.getAll()], cachedQuota), sessions: sList });
            broadcast({
              kind: 'session_history',
              sessionId: cmd.sessionId,
              title: displayTitle,
              messages: [...loaded.messages],
              contextUsage: loaded.contextUsage,
            });
            break;
          }
          case 'session_rename': {
            await titleStore.set(cmd.sessionId, cmd.title);
            const sList = await listTitledSessions();
            broadcast({
              kind: 'sessions_updated',
              sessionId: acpClient.getActiveSessionId() ?? '',
              sessions: sList,
            });
            break;
          }
          case 'session_delete': {
            const isDeletingActive = acpClient.getActiveSessionId() === cmd.sessionId;
            if (isDeletingActive) {
              await acpClient.createNewSession();
            }
            await deleteAgyConversation(acpClient.getBinaryPath(), cmd.sessionId, options.cwd);
            await titleStore.remove(cmd.sessionId);
            const sList = await listTitledSessions();
            if (isDeletingActive) {
              broadcast({ ...acpClient.getReadySnapshot([...loops.getAll()], cachedQuota), sessions: sList });
              broadcast({
                kind: 'session_history',
                sessionId: acpClient.getActiveSessionId() ?? '',
                title: 'New conversation',
                messages: [],
                contextUsage: acpClient.getContextUsage(),
              });
            } else {
              broadcast({
                kind: 'sessions_updated',
                sessionId: acpClient.getActiveSessionId() ?? '',
                sessions: sList,
              });
            }
            break;
          }
          case 'refresh_quota':
            await refreshQuota();
            break;
          case 'loop_create':
            await loops.create(cmd.job);
            break;
          case 'loop_update':
            await loops.update(cmd.id, cmd.patch);
            break;
          case 'loop_toggle':
            await loops.toggle(cmd.id, cmd.enabled);
            break;
          case 'loop_run_now':
            await loops.runNow(cmd.id);
            break;
          case 'loop_delete':
            await loops.remove(cmd.id);
            break;
          case 'authenticate':
            await acpClient.authenticate(cmd.methodId, cmd.apiKey);
            await emitReadyOrAuth();
            break;
          case 'logout':
            await acpClient.logout();
            break;
          case 'retry_connect':
            await acpClient.retryConnect();
            await emitReadyOrAuth();
            break;
          case 'workspace_save_oauth_client':
            await workspaceAuth.saveOAuthClient(cmd.clientId, cmd.clientSecret);
            break;
          case 'workspace_import_oauth_json':
            await workspaceAuth.importOAuthClientJson(cmd.rawJson);
            break;
          case 'workspace_clear_oauth_client':
            await workspaceAuth.clearOAuthClient();
            break;
          case 'workspace_connect': {
            const { authUrl } = workspaceAuth.startAuthorization(cmd.services, url);
            ws.send(JSON.stringify({ kind: 'workspace_oauth_open', url: authUrl }));
            break;
          }
          case 'workspace_disconnect':
            await workspaceAuth.disconnect(cmd.service);
            break;
          case 'workspace_test':
            await workspaceApis.testService(cmd.service);
            break;
          case 'plugins_refresh':
            await refreshPlugins();
            break;
          case 'plugin_toggle':
            broadcast({
              kind: 'plugins_updated',
              plugins: cachedPlugins,
              busyMessage: `${cmd.enabled ? 'Enabling' : 'Disabling'} ${cmd.name}...`,
            });
            await setAgyPluginEnabled(acpClient.getBinaryPath(), cmd.name, cmd.enabled, options.cwd);
            await refreshPlugins();
            break;
          case 'plugin_install':
            broadcast({
              kind: 'plugins_updated',
              plugins: cachedPlugins,
              busyMessage: `Installing ${cmd.target}...`,
            });
            await installAgyPlugin(acpClient.getBinaryPath(), cmd.target, options.cwd);
            await refreshPlugins();
            break;
          case 'space_get_snapshot': {
            const snapshot = await spaceService.getSnapshot(cmd.date);
            ws.send(
              JSON.stringify({
                kind: 'space_updated',
                snapshot,
                hasLegacyData: spaceService.hasLegacyPluginData(),
              }),
            );
            break;
          }
          case 'space_get_range': {
            const range = await spaceService.getRangeSnapshot(cmd.startDate, cmd.endDate);
            ws.send(
              JSON.stringify({
                kind: 'space_range_updated',
                range,
              }),
            );
            break;
          }
          case 'space_mutate': {
            const mutation = cmd.mutation;
            let previousBlockStatus: BlockStatus | undefined;
            let previousGoalStatus: GoalStatus | undefined;
            let goalReactionTarget: {
              readonly goalId: string;
              readonly action: GoalReactionAction;
            } | null = null;

            if (mutation.kind === 'set_block_status' && mutation.status !== 'planned') {
              const prevState = await spaceService.store.loadState();
              previousBlockStatus = prevState.days[mutation.date]?.blocks.find(
                (b) => b.id === mutation.blockId,
              )?.status;
            } else if (
              mutation.kind === 'set_goal_status' &&
              (mutation.status === 'done' || mutation.status === 'future')
            ) {
              const prevState = await spaceService.store.loadState();
              const prevGoal = prevState.goals.find((g) => g.id === mutation.goalId);
              previousGoalStatus = prevGoal?.status;
              if (
                prevGoal &&
                ((mutation.status === 'done' && prevGoal.status !== 'done') ||
                  (mutation.status === 'future' && prevGoal.status === 'active'))
              ) {
                goalReactionTarget = {
                  goalId: mutation.goalId,
                  action: mutation.status === 'done' ? 'goal_done' : 'goal_future',
                };
              }
            } else if (mutation.kind === 'toggle_goal') {
              const prevState = await spaceService.store.loadState();
              const prevGoal = prevState.goals.find((g) => g.id === mutation.goalId);
              previousGoalStatus = prevGoal?.status;
              const nextDone = prevGoal ? (mutation.done ?? !prevGoal.done) : false;
              if (prevGoal && prevGoal.status !== 'done' && nextDone) {
                goalReactionTarget = {
                  goalId: mutation.goalId,
                  action: 'goal_done',
                };
              }
            }

            await spaceService.mutate(mutation, cmd.snapshotDate);

            if (
              mutation.kind === 'set_block_status' &&
              mutation.status !== 'planned' &&
              previousBlockStatus !== undefined &&
              previousBlockStatus !== mutation.status
            ) {
              scheduleBlockStatusReaction({
                date: mutation.date,
                blockId: mutation.blockId,
                previousStatus: previousBlockStatus,
                action: mutation.status,
              });
            } else if (goalReactionTarget && previousGoalStatus !== undefined) {
              scheduleGoalActionReaction({
                date: cmd.snapshotDate,
                goalId: goalReactionTarget.goalId,
                previousStatus: previousGoalStatus,
                action: goalReactionTarget.action,
              });
            }
            break;
          }
          case 'space_refresh_weather':
            await spaceService.refreshWeather(Boolean(cmd.force));
            break;
          case 'space_refresh_news':
            await spaceService.refreshNews(Boolean(cmd.force));
            break;
          case 'space_sync_calendar':
            await spaceService.syncCalendarFromGoogle(cmd.date);
            break;
          case 'space_sync_calendar_range':
            await spaceService.syncCalendarRangeFromGoogle(cmd.startDate, cmd.endDate);
            break;
          case 'space_geocode_city': {
            const results = await spaceService.searchCity(cmd.query);
            ws.send(
              JSON.stringify({
                kind: 'space_geocode_result',
                query: cmd.query,
                results,
              }),
            );
            break;
          }
          case 'space_import_legacy': {
            const outcome = await spaceService.importLegacyPluginData();
            ws.send(
              JSON.stringify({
                kind: 'space_import_result',
                imported: outcome.imported,
                message: outcome.message,
              }),
            );
            break;
          }
          case 'space_save_reminder_settings': {
            const next = reminderSettingsStore.update(cmd.patch);
            if (!next.scheduleReactionsEnabled) {
              scheduleReactionSeq += 1;
              clearScheduleReactionTimer();
            }
            ensureCalendarSyncSchedule(next);
            scheduleReminderReschedule();
            broadcastReminderState();
            break;
          }
          case 'space_set_calendar_notification': {
            applyCalendarNotification(cmd.eventId, cmd.startIso, cmd.notification);
            break;
          }
          case 'space_create_calendar_event': {
            const connected = workspaceAuth
              .getStatus()
              .services.some((s) => s.id === 'gcalendar' && s.connected);
            if (!connected) {
              throw new Error(
                'Google Calendar is not connected. Open Plugins and connect Google Calendar first.',
              );
            }
            const state = await spaceService.store.loadState();
            const tz = state.settings.timezone;
            const isAllDay = Boolean(cmd.allDay);
            let startStr: string;
            let endStr: string;
            if (isAllDay) {
              startStr = cmd.date;
              endStr = shiftLocalDate(cmd.date, 1);
            } else {
              const startTime = cmd.startTime ?? '09:00';
              const endTime = cmd.endTime ?? '10:00';
              if (startTime >= endTime) {
                throw new Error('End time must be after start time.');
              }
              startStr = buildRfc3339InTimezone(cmd.date, startTime, tz);
              endStr = buildRfc3339InTimezone(cmd.date, endTime, tz);
            }
            const created = await workspaceApis.gcalCreateEvent({
              summary: cmd.summary,
              start: startStr,
              end: endStr,
              timeZone: tz,
              allDay: isAllDay,
              ...(cmd.location !== undefined ? { location: cmd.location.trim() } : {}),
              ...(cmd.description !== undefined ? { description: cmd.description.trim() } : {}),
            });
            if (!isAllDay && created.id && created.start) {
              reminderSettingsStore.setCalendarNotification(
                created.id,
                created.start,
                cmd.notification ?? { leadMinutes: [0] },
              );
            }
            await spaceService.syncCalendarFromGoogle(cmd.date);
            scheduleReminderReschedule();
            broadcastReminderState();
            break;
          }
          case 'space_update_calendar_event': {
            const connected = workspaceAuth
              .getStatus()
              .services.some((s) => s.id === 'gcalendar' && s.connected);
            if (!connected) {
              throw new Error(
                'Google Calendar is not connected. Open Plugins and connect Google Calendar first.',
              );
            }
            const state = await spaceService.store.loadState();
            const tz = state.settings.timezone;
            const isAllDay = Boolean(cmd.allDay);
            let startStr: string;
            let endStr: string;
            if (isAllDay) {
              startStr = cmd.date;
              endStr = shiftLocalDate(cmd.date, 1);
            } else {
              const startTime = cmd.startTime ?? '09:00';
              const endTime = cmd.endTime ?? '10:00';
              if (startTime >= endTime) {
                throw new Error('End time must be after start time.');
              }
              startStr = buildRfc3339InTimezone(cmd.date, startTime, tz);
              endStr = buildRfc3339InTimezone(cmd.date, endTime, tz);
            }
            const updated = await workspaceApis.gcalUpdateEvent({
              eventId: cmd.eventId,
              summary: cmd.summary,
              start: startStr,
              end: endStr,
              timeZone: tz,
              ...(cmd.location !== undefined ? { location: cmd.location.trim() } : {}),
              ...(cmd.description !== undefined ? { description: cmd.description.trim() } : {}),
            });
            const nextStartIso = updated.start || startStr;
            if (isAllDay) {
              reminderSettingsStore.deleteCalendarNotification(cmd.eventId, cmd.originalStartIso);
            } else {
              reminderSettingsStore.migrateCalendarNotification(
                cmd.eventId,
                cmd.originalStartIso,
                nextStartIso,
                cmd.notification,
              );
            }
            if (cmd.originalDate !== cmd.date) {
              await spaceService.syncCalendarFromGoogle(cmd.originalDate);
            }
            await spaceService.syncCalendarFromGoogle(cmd.date);
            scheduleReminderReschedule();
            broadcastReminderState();
            break;
          }
          case 'space_delete_calendar_event': {
            const connected = workspaceAuth
              .getStatus()
              .services.some((s) => s.id === 'gcalendar' && s.connected);
            if (!connected) {
              throw new Error(
                'Google Calendar is not connected. Open Plugins and connect Google Calendar first.',
              );
            }
            await workspaceApis.gcalDeleteEvent({ eventId: cmd.eventId });
            reminderSettingsStore.deleteCalendarNotification(cmd.eventId, cmd.startIso);
            await spaceService.syncCalendarFromGoogle(cmd.date);
            scheduleReminderReschedule();
            broadcastReminderState();
            break;
          }
          case 'space_set_reminder_muted':
            await reminderRunner.setMuted(cmd.occurrenceKey, cmd.muted);
            if (cmd.muted) {
              markReminderDismissed({ occurrenceKey: cmd.occurrenceKey }, true);
              options.onReminderDismiss?.({ occurrenceKey: cmd.occurrenceKey });
            } else {
              dismissedReminderIds.delete(cmd.occurrenceKey);
            }
            break;
          case 'space_dismiss_reminder':
            if (cmd.key || cmd.occurrenceKey) {
              markReminderDismissed({ key: cmd.key, occurrenceKey: cmd.occurrenceKey });
              options.onReminderDismiss?.({
                key: cmd.key,
                occurrenceKey: cmd.occurrenceKey,
              });
              broadcast({
                kind: 'space_reminder_dismissed',
                ...(cmd.key ? { key: cmd.key } : {}),
                ...(cmd.occurrenceKey ? { occurrenceKey: cmd.occurrenceKey } : {}),
                reason: 'dismiss',
              });
            }
            break;
          case 'space_test_reminder': {
            const settings = reminderSettingsStore.get();
            const state = await spaceService.store.loadState();
            const tz = state.settings.timezone;
            const now = new Date();
            const lead = 15;
            const remainingLeadMinutes = [0];
            const startDate = new Date(now.getTime() + lead * 60_000);
            const endDate = new Date(startDate.getTime() + 30 * 60_000);
            const today = formatLocalDate(startDate, tz);
            const startHHmm = formatLocalHHmm(startDate, tz);
            const endHHmm = formatLocalHHmm(endDate, tz);
            const triggerHHmm = formatLocalHHmm(now, tz);
            const startIso = startDate.toISOString();
            const occurrenceKey = makeCalendarOccurrenceKey(today, 'test-sample', startIso);
            const sampleReminder: DueCalendarReminder = {
              source: 'calendar',
              key: `test:${Date.now()}`,
              occurrenceKey,
              date: today,
              phase: 'lead',
              leadMinutes: lead,
              remainingLeadMinutes,
              triggerHHmm,
              startHHmm,
              endHHmm,
              minutesUntilStart: lead,
              eventTitle: 'Sample team sync',
              detail: 'AntigravitySpace reminder preview',
              windowsPopup: settings.windowsPopup,
              speakInCharacter: settings.speakInCharacter,
              speechMode: settings.speechMode,
              event: {
                id: 'test-sample',
                summary: 'Sample team sync',
                startIso,
                endIso: endDate.toISOString(),
                allDay: false,
                location: 'AntigravitySpace reminder preview',
                htmlLink: '',
              },
            };
            const formatted = formatReminderMessage(sampleReminder);
            await dispatchReminder({
              title: formatted.title,
              body: formatted.body,
              reminder: sampleReminder,
              isTest: true,
            });
            break;
          }
          case 'clock_get_state':
            ws.send(JSON.stringify({ kind: 'clock_state', clock: clockService.getSnapshot() }));
            break;
          case 'clock_countdown_configure':
            clockService.configureCountdown({
              ...(cmd.label !== undefined ? { label: cmd.label } : {}),
              ...(cmd.durationSec !== undefined ? { durationSec: cmd.durationSec } : {}),
              ...(cmd.reminders !== undefined ? { reminders: cmd.reminders } : {}),
              ...(cmd.windowsPopup !== undefined ? { windowsPopup: cmd.windowsPopup } : {}),
              ...(cmd.speakInCharacter !== undefined
                ? { speakInCharacter: cmd.speakInCharacter }
                : {}),
            });
            break;
          case 'clock_countdown_control': {
            const prevStatus = clockService.getSnapshot().countdown.status;
            const nextSnap = clockService.controlCountdown(cmd.action);
            if (
              cmd.action === 'start' &&
              (prevStatus === 'idle' || prevStatus === 'finished') &&
              nextSnap.countdown.status === 'running'
            ) {
              scheduleClockStartReaction('countdown');
            }
            break;
          }
          case 'clock_countdown_add_reminder':
            clockService.addCountdownReminder(cmd.atSec, cmd.note);
            break;
          case 'clock_countdown_toggle_reminder':
            clockService.toggleCountdownReminder(cmd.id, cmd.enabled);
            break;
          case 'clock_countdown_remove_reminder':
            clockService.removeCountdownReminder(cmd.id);
            break;
          case 'clock_stopwatch_configure':
            clockService.configureStopwatch({
              ...(cmd.label !== undefined ? { label: cmd.label } : {}),
              ...(cmd.reminders !== undefined ? { reminders: cmd.reminders } : {}),
              ...(cmd.windowsPopup !== undefined ? { windowsPopup: cmd.windowsPopup } : {}),
              ...(cmd.speakInCharacter !== undefined
                ? { speakInCharacter: cmd.speakInCharacter }
                : {}),
            });
            break;
          case 'clock_stopwatch_control': {
            const prevStatus = clockService.getSnapshot().stopwatch.status;
            const nextSnap = clockService.controlStopwatch(cmd.action);
            if (
              cmd.action === 'start' &&
              prevStatus === 'idle' &&
              nextSnap.stopwatch.status === 'running'
            ) {
              scheduleClockStartReaction('stopwatch');
            }
            break;
          }
          case 'clock_stopwatch_add_reminder':
            clockService.addStopwatchReminder(cmd.atSec, cmd.note);
            break;
          case 'clock_stopwatch_toggle_reminder':
            clockService.toggleStopwatchReminder(cmd.id, cmd.enabled);
            break;
          case 'clock_stopwatch_remove_reminder':
            clockService.removeStopwatchReminder(cmd.id);
            break;
          default: {
            const _exhaustive: never = cmd;
            return _exhaustive;
          }
        }
      } catch (err) {
        ws.send(
          JSON.stringify({
            kind: 'error',
            message: err instanceof Error ? err.message : String(err),
          }),
        );
      }
    });

    void acpStartPromise
      .then(() => (clients.has(ws) ? emitReadyOrAuth(ws) : undefined))
      .catch((err: unknown) => {
        logEvent('warn', 'ws_ready_emit_failed', { error: String(err) });
      });
  });

  return {
    port: actualPort,
    url,
    async setReminderMuted(occurrenceKey: string, muted: boolean): Promise<void> {
      await reminderRunner.setMuted(occurrenceKey, muted);
    },
    dismissReminder(target): void {
      if (!target.key && !target.occurrenceKey) return;
      markReminderDismissed(target, target.reason === 'mute');
      broadcast({
        kind: 'space_reminder_dismissed',
        ...(target.key ? { key: target.key } : {}),
        ...(target.occurrenceKey ? { occurrenceKey: target.occurrenceKey } : {}),
        reason: target.reason,
      });
    },
    handleSystemResume(): void {
      if (closed || options.acpSpawner) return;
      scheduleCalendarSync(500);
      clockService.handleSystemResume();
      void reminderRunner.onResume().catch((err: unknown) => {
        logEvent('warn', 'reminder_resume_failed', { error: String(err) });
      });
    },
    async close(): Promise<void> {
      if (closed) return;
      closed = true;
      scheduleReactionSeq += 1;
      clearScheduleReactionTimer();
      clockService.stop();
      loops.stopAll();
      reminderRunner.stop();
      stopCalendarSync();
      for (const ws of clients) {
        try {
          ws.terminate();
        } catch {
          // Ignore already closed socket
        }
      }
      clients.clear();
      wss.close();
      server.closeAllConnections();

      await Promise.race([
        Promise.allSettled([
          acpClient.stop(),
          companionClient.stop(),
          ttsLauncher.stop(),
          companionSessions.flush(),
          new Promise<void>((resolveClose) => server.close(() => resolveClose())),
        ]),
        new Promise<void>((resolveTimeout) => {
          const t = setTimeout(resolveTimeout, 1800);
          t.unref();
        }),
      ]);
      acpClient.forceKillSync();
      companionClient.forceKillSync();
      ttsLauncher.forceStopSync();
    },
    forceStopSync(): void {
      closed = true;
      scheduleReactionSeq += 1;
      clearScheduleReactionTimer();
      clockService.stop();
      loops.stopAll();
      reminderRunner.stop();
      stopCalendarSync();
      for (const ws of clients) {
        try {
          ws.terminate();
        } catch {
          // Ignore
        }
      }
      clients.clear();
      server.closeAllConnections();
      acpClient.forceKillSync();
      companionClient.forceKillSync();
      ttsLauncher.forceStopSync();
    },
  };
}
