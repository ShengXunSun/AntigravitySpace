import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AutomationRunSchema,
  CUE_TO_MOUTH_HINT,
  CompanionConversationSummarySchema,
  CompanionHistoryPageSchema,
  DEFAULT_BUBBLE_AUTO_HIDE_MS,
  DEFAULT_CONTEXT_WINDOW_TOKENS,
  DEFAULT_REMINDER_SETTINGS,
  DEFAULT_TTS_TUNING,
  INITIAL_TURN_STATE,
  IrodoriProcessStatusSchema,
  IrodoriTtsConfigSchema,
  ServerEventSchema,
  TtsHealthSchema,
  clampBubbleAutoHideMs,
  createInitialClockSnapshot,
  getClickZoneCuesForIdol,
  getIdolByCardId,
  getIdolById,
  getIdolVoiceBase,
  hasJapaneseText,
  pickCueFromPool,
  reduceTurnState,
  resolveVoiceForEmotion,
  resolveVoiceVariant,
  sanitizeCueForIdol,
  stripIrodoriTags,
  type AutomationRun,
  type AutomationUpdateInput,
  type AvatarClickZone,
  type AvatarMood,
  type CalendarNotificationsMap,
  type ChannelPermissions,
  type CharacterProfile,
  type ChatImageAttachment,
  type CliPluginSummary,
  type ClientCommand,
  type ClockSnapshot,
  type CompanionConversationSummary,
  type CompanionCue,
  type CompanionHistoryPage,
  type CompanionMemoryConfig,
  type CompanionReactionAction,
  type CompanionReactionSource,
  type CompanionStateSnapshot,
  type ContextUsage,
  type CountdownControlAction,
  type IrodoriProcessStatus,
  type IrodoriTtsConfig,
  type LayoutPreset,
  type LoopCreateInput,
  type LoopJob,
  type MemoryEntry,
  type ModelOption,
  type MouthVowel,
  type PermissionRequest,
  type PlanQuota,
  type ReminderSettings,
  type ReminderSource,
  type SessionSummary,
  type StageConfig,
  type StopwatchControlAction,
  type StoredImageThumbnail,
  type TimedItemNotification,
  type TtsBackend,
  type TtsCfgGuidanceMode,
  type TtsHealth,
  type TtsProvider,
  type TurnState,
  type UserPersona,
  type WorkspaceServiceId,
  type WorkspaceStatus,
} from '@antigravity-space/shared';
import {
  DEFAULT_NEWS_TTL_MS,
  DEFAULT_WEATHER_TTL_MS,
  type GeocodedCity,
  type SpaceMutation,
  type SpaceRangeDay,
  type SpaceSnapshot,
} from '@daily-space/core/browser';
import { IrodoriVoiceOutput } from '../audio/IrodoriVoiceOutput.js';
import { SilentVoiceOutput } from '../audio/SilentVoiceOutput.js';
import type { VoiceOutput, VoiceSettings } from '../audio/VoiceOutput.js';
import type {
  AvatarRendererMode,
  AvatarRendererQuality,
  AvatarTransformConfig,
  GakumasIdolOption,
} from '../avatar/AvatarAdapter.js';
import { DEFAULT_KOTONE_AVATAR_URL } from '../avatar/SpriteAvatarAdapter.js';
import { pickNextZoneQuip } from '../avatar/petQuips.js';
import type { AuthPromptState, SetupPromptState } from '../components/AuthGate.js';

export interface ChatMessage {
  readonly id: string;
  readonly role: 'user' | 'assistant' | 'loop';
  readonly text: string;
  readonly timestamp: string;
  readonly label?: string;
  readonly images?: readonly StoredImageThumbnail[];
}

export interface WallpaperSettings {
  readonly imageUrl: string | null;
  readonly blurPx: number;
  readonly dimOpacity: number;
  readonly fit: 'cover' | 'contain';
}

export interface CompanionSettings {
  readonly layout: LayoutPreset;
  readonly showSubtitles: boolean;
  readonly glassOpacity: number;
  readonly wallpaper: WallpaperSettings;
  readonly avatarUrl: string;
  readonly avatarRenderer: AvatarRendererMode;
  readonly idolId: string;
  readonly costume: string;
  readonly rendererQuality: AvatarRendererQuality;
  readonly avatarTransform: AvatarTransformConfig;
  readonly voice: VoiceSettings;
  readonly stage: StageConfig;
}

export interface GakumasCacheStats {
  readonly cacheDir: string;
  readonly fileCount: number;
  readonly totalBytes: number;
  readonly starterIdol: string;
  readonly starterTotalFiles: number;
  readonly starterCachedFiles: number;
  readonly starterTotalBytes: number;
  readonly starterCachedBytes: number;
  readonly starterReady: boolean;
  readonly prefetching: boolean;
  readonly prefetchDone: number;
  readonly prefetchTotal: number;
  readonly prefetchError: string | null;
}

interface DeferredLoopMessage {
  readonly id: string;
  readonly jobName: string;
  readonly summary: string;
  readonly ranAt: string;
  readonly status: 'ok' | 'error';
}

export interface ReminderToast {
  readonly key: string;
  readonly occurrenceKey?: string;
  readonly source?: ReminderSource;
  readonly eventTitle?: string;
  readonly minutesUntilStart?: number;
  readonly remainingLeadMinutes?: readonly number[];
  readonly title: string;
  readonly body: string;
  readonly subtitle?: string;
  readonly firedAt: string;
  readonly speechPending?: boolean;
  readonly isTest?: boolean;
  readonly mutedConfirmed?: boolean;
}

export interface ActiveScheduleReaction {
  readonly id: string;
  readonly source: CompanionReactionSource;
  readonly action: CompanionReactionAction;
  readonly targetTitle: string;
  readonly celebrate: boolean;
  readonly spokenPreview: string;
  readonly subtitle: string;
}

interface PendingReminderSpeech {
  readonly key: string;
  readonly body: string;
  readonly spokenText: string;
  readonly spokenChunks?: readonly string[];
  readonly subtitle: string;
  readonly styleCaption?: string;
  readonly mood: AvatarMood;
  readonly cue?: CompanionCue;
  readonly willSpeak: boolean;
  readonly reaction?: ActiveScheduleReaction;
}

export type CompanionTurnPhase = 'idle' | 'thinking' | 'speaking';

export interface CompanionBubbleState {
  readonly turnId: string;
  readonly spokenPreview: string;
  readonly spokenRaw: string;
  readonly displayText: string;
  readonly styleCaption?: string;
  readonly voice?: string;
  readonly mood: AvatarMood;
}

export interface TtsConfigPatch {
  readonly provider?: TtsProvider;
  readonly backend?: TtsBackend;
  readonly endpointUrl?: string;
  readonly serverDir?: string;
  readonly modelFile?: string;
  readonly device?: string;
  readonly steps?: number;
  readonly cfgGuidanceMode?: TtsCfgGuidanceMode;
  readonly cfgScaleText?: number;
  readonly cfgScaleSpeaker?: number;
  readonly cfgScaleInstructions?: number;
  readonly cfgScaleTag?: number;
  readonly truncationFactor?: number;
  readonly keepTail?: boolean;
  readonly autoStart?: boolean;
  readonly model?: string;
  readonly voice?: string;
  readonly streamSse?: boolean;
  readonly speed?: number;
  readonly muted?: boolean;
  readonly volume?: number;
  readonly apiKey?: string;
  readonly clearApiKey?: boolean;
}

export interface UseCompanionOptions {
  readonly createVoiceOutput?: (
    provider: TtsProvider,
    settings: VoiceSettings,
    onError: (message: string) => void,
  ) => VoiceOutput;
}

const STORAGE_KEY = 'antigravity-space-settings-v2';

export const DEFAULT_TTS_CONFIG: IrodoriTtsConfig = {
  provider: 'irodori_http',
  backend: 'speech_cpp',
  endpointUrl: 'http://127.0.0.1:8088',
  serverDir: '',
  modelFile: 'Irodori-TTS-1.3B-v5-F16.gguf',
  device: 'auto',
  steps: DEFAULT_TTS_TUNING.steps,
  cfgGuidanceMode: DEFAULT_TTS_TUNING.cfgGuidanceMode,
  cfgScaleText: DEFAULT_TTS_TUNING.cfgScaleText,
  cfgScaleSpeaker: DEFAULT_TTS_TUNING.cfgScaleSpeaker,
  cfgScaleInstructions: DEFAULT_TTS_TUNING.cfgScaleInstructions,
  cfgScaleTag: DEFAULT_TTS_TUNING.cfgScaleTag,
  truncationFactor: DEFAULT_TTS_TUNING.truncationFactor,
  keepTail: DEFAULT_TTS_TUNING.keepTail,
  autoStart: true,
  model: 'Irodori-TTS-v5-Small',
  voice: 'kotone',
  responseFormat: 'wav',
  streamSse: false,
  speed: 1.0,
  muted: false,
  volume: 0.9,
  hasApiKey: false,
};

export const DEFAULT_SETTINGS: CompanionSettings = {
  layout: 'stage',
  showSubtitles: true,
  glassOpacity: 0.72,
  wallpaper: {
    imageUrl: null,
    blurPx: 0,
    dimOpacity: 0.16,
    fit: 'cover',
  },
  avatarUrl: DEFAULT_KOTONE_AVATAR_URL,
  avatarRenderer: '3d',
  idolId: 'fktn',
  costume: 'Default',
  rendererQuality: 'high',
  avatarTransform: {
    scale: 1,
    offsetX: 0,
    offsetY: 12,
    bounceIntensity: 1,
    auraIntensity: 0.65,
  },
  voice: {
    volume: 0.9,
    muted: false,
  },
  stage: {
    viewMode: 'stage',
    lighting: 'auto',
    language: 'en',
    showClockSeconds: true,
    showSubtitles: true,
    showPetHint: true,
    bubbleAutoHideMs: DEFAULT_BUBBLE_AUTO_HIDE_MS,
  },
};

export const COMPANION_BUBBLE_AUTO_HIDE_MS = DEFAULT_BUBBLE_AUTO_HIDE_MS;

export const EMPTY_BUBBLE: CompanionBubbleState = {
  turnId: '',
  spokenPreview: '',
  spokenRaw: '',
  displayText: '',
  mood: 'neutral',
};

const MEMORY_TAG_FULL = /<memory_summary\b[^>]*>[\s\S]*?<\/memory_summary>/gi;
const MEMORY_TAG_OPEN = /<memory_summary\b[^>]*>[\s\S]*$/i;

export function stripMemorySummaryForUi(text: string): string {
  return text.replace(MEMORY_TAG_FULL, '').replace(MEMORY_TAG_OPEN, '').trim();
}

export function formatGreeting(template: string, charName: string, userName: string): string {
  const safeChar = charName.trim() || 'Kotone';
  const safeUser = userName.trim() || 'プロデューサー';
  return template
    .replace(/\{\{\s*char\s*\}\}/gi, safeChar)
    .replace(/\{\{\s*user\s*\}\}/gi, safeUser)
    .trim();
}

function defaultCreateVoiceOutput(
  provider: TtsProvider,
  voiceSettings: VoiceSettings,
  onError: (message: string) => void,
): VoiceOutput {
  if (provider === 'off') {
    return new SilentVoiceOutput();
  }
  return new IrodoriVoiceOutput({
    initialSettings: voiceSettings,
    onError,
  });
}

function loadStoredSettings(): CompanionSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<CompanionSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      wallpaper: { ...DEFAULT_SETTINGS.wallpaper, ...(parsed.wallpaper ?? {}) },
      avatarTransform: {
        ...DEFAULT_SETTINGS.avatarTransform,
        ...(parsed.avatarTransform ?? {}),
      },
      voice: { ...DEFAULT_SETTINGS.voice, ...(parsed.voice ?? {}) },
      stage: {
        ...DEFAULT_SETTINGS.stage,
        ...(parsed.stage ?? {}),
        language: parsed.stage?.language === 'zh' ? 'zh' : 'en',
        bubbleAutoHideMs: clampBubbleAutoHideMs(parsed.stage?.bubbleAutoHideMs),
      },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

const EMPTY_CONTEXT_USAGE: ContextUsage = {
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

const EMPTY_WORKSPACE_STATUS: WorkspaceStatus = {
  hasOAuthClient: false,
  clientIdPreview: '',
  accountEmail: null,
  oauthInProgress: false,
  authUrl: null,
  lastError: null,
  services: [
    {
      id: 'gmail',
      name: 'Gmail',
      description: 'Search and read emails, manage labels and drafts, and send replies with approval.',
      connected: false,
      email: null,
    },
    {
      id: 'gcalendar',
      name: 'Google Calendar',
      description: 'View schedules, check availability, and create, edit, or delete calendar events.',
      connected: false,
      email: null,
    },
    {
      id: 'gdrive',
      name: 'Google Drive',
      description: 'Search folders, upload local files, update files in place, export, rename, and move.',
      connected: false,
      email: null,
    },
    {
      id: 'gdocs',
      name: 'Google Docs',
      description: 'Create native Google Docs, read text, append paragraphs, and find-and-replace.',
      connected: false,
      email: null,
    },
    {
      id: 'gsheets',
      name: 'Google Sheets',
      description: 'Create spreadsheets, read cell ranges, update values, and append rows.',
      connected: false,
      email: null,
    },
  ],
};

function isTimestampStale(iso: string | null | undefined, ttlMs: number): boolean {
  if (!iso) return true;
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return true;
  return Date.now() - ts >= ttlMs;
}

function buildBubbleFromState(state: CompanionStateSnapshot): CompanionBubbleState {
  const last = state.turns[state.turns.length - 1];
  if (last) {
    return {
      turnId: last.turnId,
      spokenPreview: stripIrodoriTags(stripMemorySummaryForUi(last.spokenText)),
      spokenRaw: last.spokenText,
      displayText: stripMemorySummaryForUi(last.displayText),
      mood: last.mood,
    };
  }
  const greeting = formatGreeting(state.card.firstMessage, state.card.name, state.persona.name);
  if (greeting) {
    const speakableGreeting = hasJapaneseText(greeting) ? greeting : '';
    return {
      turnId: 'greeting',
      spokenPreview: speakableGreeting,
      spokenRaw: speakableGreeting,
      displayText: greeting,
      mood: 'happy',
    };
  }
  return EMPTY_BUBBLE;
}

export interface CalendarEventCreatePayload {
  readonly date: string;
  readonly summary: string;
  readonly allDay?: boolean;
  readonly startTime?: string;
  readonly endTime?: string;
  readonly location?: string;
  readonly description?: string;
  readonly notification?: TimedItemNotification;
}

export interface CalendarEventUpdatePayload {
  readonly eventId: string;
  readonly originalDate: string;
  readonly originalStartIso: string;
  readonly date: string;
  readonly summary: string;
  readonly allDay?: boolean;
  readonly startTime?: string;
  readonly endTime?: string;
  readonly location?: string;
  readonly description?: string;
  readonly notification?: TimedItemNotification | null;
}

export interface CompanionController {
  readonly connected: boolean;
  readonly statusMessage: string;
  readonly tierName: string;
  readonly sessionId: string;
  readonly currentModel: string;
  readonly models: readonly ModelOption[];
  readonly currentThoughtLevel: string;
  readonly thoughtLevels: readonly ModelOption[];
  readonly sessions: readonly SessionSummary[];
  readonly capabilities: {
    readonly gcalendar: boolean;
    readonly gdrive: boolean;
    readonly schedule: boolean;
  };
  readonly canLogout: boolean;
  readonly contextUsage: ContextUsage;
  readonly quota: PlanQuota | null;
  readonly refreshingQuota: boolean;
  readonly authPrompt: AuthPromptState | null;
  readonly setupPrompt: SetupPromptState | null;
  readonly turnState: TurnState;
  readonly channelPermissions: ChannelPermissions;
  readonly companionPendingPermission: PermissionRequest | null;
  readonly messages: readonly ChatMessage[];
  readonly subtitle: string;
  readonly loops: readonly LoopJob[];
  readonly automationRunsById: Readonly<Record<string, readonly AutomationRun[]>>;
  readonly automationRunsLoading: boolean;
  readonly reminderToasts: readonly ReminderToast[];
  readonly reminderSettings: ReminderSettings;
  readonly mutedReminderKeys: readonly string[];
  readonly calendarNotifications: CalendarNotificationsMap;
  readonly clockState: ClockSnapshot;
  readonly clockOffsetMs: number;
  readonly workspace: WorkspaceStatus;
  readonly cliPlugins: readonly CliPluginSummary[];
  readonly pluginsBusy: string | null;
  readonly settings: CompanionSettings;
  readonly errorBanner: string | null;

  readonly companionTurnPhase: CompanionTurnPhase;
  readonly companionMood: AvatarMood;
  readonly companionCue: { readonly id: number; readonly cue: CompanionCue } | null;
  readonly mouthProfileHint: string;
  readonly companionState: CompanionStateSnapshot | null;
  readonly companionBubble: CompanionBubbleState;
  readonly companionBubbleVisible: boolean;
  readonly activeReaction: ActiveScheduleReaction | null;
  readonly celebrationPulse: number;
  readonly companionError: string | null;

  readonly gakumasCatalog: readonly GakumasIdolOption[];
  readonly rendererFallbackReason: string | null;
  readonly gakumasCache: GakumasCacheStats | null;
  readonly gakumasCacheBusy: boolean;

  readonly ttsConfig: IrodoriTtsConfig;
  readonly ttsHealth: TtsHealth | null;
  readonly ttsProcess: IrodoriProcessStatus | null;
  readonly ttsVoices: readonly string[];
  readonly ttsError: string | null;
  readonly ttsBusy: boolean;

  readonly spaceSnapshot: SpaceSnapshot | null;
  readonly todaySpaceDay: SpaceRangeDay | null;
  readonly spaceDaysByDate: Readonly<Record<string, SpaceRangeDay>>;
  readonly hasLegacySpaceData: boolean;
  readonly weatherLoading: boolean;
  readonly weatherError: string | null;
  readonly newsLoading: boolean;
  readonly newsNotice: string | null;
  readonly spaceImportMessage: string | null;

  updateSettings(patch: Partial<CompanionSettings>): void;
  updateStage(patch: Partial<StageConfig>): void;
  resetSettings(): void;
  toggleMute(): void;
  clearErrorBanner(): void;

  sendPrompt(text: string, images?: readonly ChatImageAttachment[]): void;
  bargeInStop(): void;
  answerPermission(requestId: string, optionId: string): void;
  updateChannelPermissions(patch: {
    readonly geminiTurbo?: boolean;
    readonly companionTurbo?: boolean;
  }): void;
  setModel(model: string): void;
  setThoughtLevel(level: string): void;
  startNewSession(): void;
  loadSession(sessionId: string): void;
  renameSession(sessionId: string, title: string): void;
  deleteSession(sessionId: string): void;
  refreshQuota(): void;

  sendCompanionPrompt(text: string, images?: readonly ChatImageAttachment[]): void;
  cancelCompanion(): void;
  replayCompanionBubble(): void;
  setCompanionBubblePaused(paused: boolean): void;
  dismissActiveReaction(): void;
  replayCompanionText(
    text: string,
    opts?: { readonly cardId?: string; readonly mood?: AvatarMood },
  ): void;
  saveCard(card: CharacterProfile): void;
  selectCard(cardId: string): void;
  selectIdol(idolId: string): void;
  savePersona(persona: UserPersona): void;
  upsertMemory(entry: MemoryEntry): void;
  deleteMemory(id: string): void;
  saveCompanionConfig(patch: Partial<CompanionMemoryConfig>): void;
  editSummary(
    turnId: string,
    summary: string,
    target?: { readonly cardId?: string; readonly slotId?: string },
  ): void;
  rollbackCompanion(
    turnId: string,
    inclusive: boolean,
    target?: { readonly cardId?: string; readonly slotId?: string },
  ): void;
  importCard(format: 'json' | 'png_base64', payload: string, fallbackName?: string): void;
  createSlot(target?: { readonly cardId?: string; readonly activate?: boolean }): void;
  switchSlot(slotId: string, cardId?: string): void;
  deleteSlot(slotId: string, cardId?: string): void;
  openCompanionConversation(cardId: string, slotId?: string): void;
  fetchCompanionConversations(): Promise<CompanionConversationSummary[]>;
  fetchCompanionHistory(params?: {
    readonly cardId?: string;
    readonly slotId?: string;
    readonly limit?: number;
    readonly beforeIndex?: number;
    readonly query?: string;
  }): Promise<CompanionHistoryPage | null>;
  rotateCompanionSession(): void;

  updateTtsConfig(patch: TtsConfigPatch): Promise<boolean>;
  refreshTtsHealth(): Promise<void>;
  refreshTtsVoices(): Promise<void>;
  refreshTtsProcess(): Promise<void>;
  startTtsServer(): Promise<void>;
  stopTtsServer(): Promise<void>;
  restartTtsServer(): Promise<void>;

  mutateSpace(mutation: SpaceMutation, snapshotDate?: string): Promise<boolean>;
  refreshWeather(force?: boolean): Promise<void>;
  refreshNews(force?: boolean): Promise<void>;
  syncCalendar(date?: string): void;
  syncCalendarRange(startDate: string, endDate: string): void;
  geocodeCity(query: string): Promise<readonly GeocodedCity[]>;
  loadSpaceDate(date?: string): void;
  loadSpaceRange(startDate: string, endDate: string): void;
  importLegacySpace(): void;
  dismissReminderToast(key: string): void;
  saveReminderSettings(patch: Partial<ReminderSettings>): void;
  setCalendarNotification(
    eventId: string,
    startIso: string,
    notification: TimedItemNotification | null,
  ): void;
  createCalendarEvent(input: CalendarEventCreatePayload): void;
  updateCalendarEvent(input: CalendarEventUpdatePayload): void;
  deleteCalendarEvent(eventId: string, date: string, startIso: string): void;
  setReminderMuted(occurrenceKey: string, muted: boolean): void;
  sendTestReminder(): void;
  configureCountdown(patch: {
    readonly label?: string;
    readonly durationSec?: number;
    readonly windowsPopup?: boolean | null;
    readonly speakInCharacter?: boolean | null;
  }): void;
  controlCountdown(action: CountdownControlAction): void;
  addCountdownReminder(atSec: number, note?: string): void;
  toggleCountdownReminder(id: string, enabled: boolean): void;
  removeCountdownReminder(id: string): void;
  configureStopwatch(patch: {
    readonly label?: string;
    readonly windowsPopup?: boolean | null;
    readonly speakInCharacter?: boolean | null;
  }): void;
  controlStopwatch(action: StopwatchControlAction): void;
  addStopwatchReminder(atSec: number, note?: string): void;
  toggleStopwatchReminder(id: string, enabled: boolean): void;
  removeStopwatchReminder(id: string): void;

  createLoop(input: LoopCreateInput): void;
  updateLoop(id: string, patch: AutomationUpdateInput): void;
  toggleLoop(id: string, enabled: boolean): void;
  runLoopNow(id: string): void;
  deleteLoop(id: string): void;
  fetchAutomationRuns(id: string): Promise<void>;
  previewMood(mood: AvatarMood): void;
  triggerCue(cue: CompanionCue): void;
  pokePet(): void;
  pokeZone(zone: AvatarClickZone): void;
  setGakumasCatalog(idols: readonly GakumasIdolOption[]): void;
  handleRendererFallback(reason: string): void;
  clearRendererFallback(): void;
  refreshGakumasCache(): Promise<void>;
  prefetchGakumasStarter(): Promise<void>;
  clearGakumasCache(): Promise<void>;
  testVoice(sampleText: string, subtitle?: string, opts?: { readonly styleCaption?: string; readonly voice?: string }): void;
  subscribeMouth(cb: (amount: number, vowel?: MouthVowel) => void): () => void;
  uploadWallpaper(file: File): Promise<void>;
  uploadAvatar(file: File): Promise<void>;
  authenticate(methodId: string, apiKey?: string): void;
  logout(): void;
  retryConnect(): void;
  saveWorkspaceOAuthClient(clientId: string, clientSecret: string): void;
  importWorkspaceOAuthJson(rawJson: string): void;
  clearWorkspaceOAuthClient(): void;
  connectWorkspaceServices(services: readonly WorkspaceServiceId[]): void;
  disconnectWorkspace(service?: WorkspaceServiceId): void;
  testWorkspaceService(service: WorkspaceServiceId): void;
  refreshCliPlugins(): void;
  toggleCliPlugin(name: string, enabled: boolean): void;
  installCliPlugin(target: string): void;
}

export function useCompanion(options: UseCompanionOptions = {}): CompanionController {
  const voiceFactoryRef = useRef(options.createVoiceOutput ?? defaultCreateVoiceOutput);
  voiceFactoryRef.current = options.createVoiceOutput ?? defaultCreateVoiceOutput;

  const [settings, setSettings] = useState<CompanionSettings>(() => loadStoredSettings());
  const [connected, setConnected] = useState(false);
  const [statusMessage, setStatusMessage] = useState('Connecting to agy acp...');
  const [tierName, setTierName] = useState('Antigravity');
  const [sessionId, setSessionId] = useState('');
  const [currentModel, setCurrentModel] = useState('gemini-4-hydrogen');
  const [models, setModels] = useState<ModelOption[]>([]);
  const [currentThoughtLevel, setCurrentThoughtLevel] = useState('low');
  const [thoughtLevels, setThoughtLevels] = useState<ModelOption[]>([]);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [capabilities, setCapabilities] = useState({
    gcalendar: false,
    gdrive: false,
    schedule: false,
  });
  const [canLogout, setCanLogout] = useState(false);
  const [contextUsage, setContextUsage] = useState<ContextUsage>(EMPTY_CONTEXT_USAGE);
  const [quota, setQuota] = useState<PlanQuota | null>(null);
  const [refreshingQuota, setRefreshingQuota] = useState(false);
  const [authPrompt, setAuthPrompt] = useState<AuthPromptState | null>(null);
  const [setupPrompt, setSetupPrompt] = useState<SetupPromptState | null>(null);
  const [turnState, setTurnState] = useState<TurnState>(INITIAL_TURN_STATE);
  const [channelPermissions, setChannelPermissions] = useState<ChannelPermissions>({
    geminiTurbo: false,
    companionTurbo: false,
  });
  const [companionPendingPermission, setCompanionPendingPermission] =
    useState<PermissionRequest | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loops, setLoops] = useState<LoopJob[]>([]);
  const [automationRunsById, setAutomationRunsById] = useState<Record<string, readonly AutomationRun[]>>({});
  const [automationRunsLoading, setAutomationRunsLoading] = useState(false);
  const [reminderToasts, setReminderToasts] = useState<ReminderToast[]>([]);
  const [reminderSettings, setReminderSettings] = useState<ReminderSettings>(DEFAULT_REMINDER_SETTINGS);
  const [mutedReminderKeys, setMutedReminderKeys] = useState<string[]>([]);
  const [calendarNotifications, setCalendarNotifications] = useState<CalendarNotificationsMap>({});
  const [clockState, setClockState] = useState<ClockSnapshot>(() => createInitialClockSnapshot());
  const [clockOffsetMs, setClockOffsetMs] = useState<number>(0);
  const [workspace, setWorkspace] = useState<WorkspaceStatus>(EMPTY_WORKSPACE_STATUS);
  const [cliPlugins, setCliPlugins] = useState<CliPluginSummary[]>([]);
  const [pluginsBusy, setPluginsBusy] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [companionTurnPhase, setCompanionTurnPhase] = useState<CompanionTurnPhase>('idle');
  const [companionMood, setCompanionMood] = useState<AvatarMood>('neutral');
  const [companionCue, setCompanionCue] = useState<{ readonly id: number; readonly cue: CompanionCue } | null>(null);
  const [mouthProfileHint, setMouthProfileHint] = useState<string>('');
  const [companionState, setCompanionState] = useState<CompanionStateSnapshot | null>(null);
  const [companionBubble, setCompanionBubble] = useState<CompanionBubbleState>(EMPTY_BUBBLE);
  const [hiddenBubble, setHiddenBubble] = useState<CompanionBubbleState | null>(null);
  const [companionBubblePaused, setCompanionBubblePaused] = useState(false);
  const [activeReaction, setActiveReaction] = useState<ActiveScheduleReaction | null>(null);
  const [celebrationPulse, setCelebrationPulse] = useState(0);
  const [companionError, setCompanionError] = useState<string | null>(null);

  const [gakumasCatalog, setGakumasCatalog] = useState<readonly GakumasIdolOption[]>([]);
  const [rendererFallbackReason, setRendererFallbackReason] = useState<string | null>(null);
  const [gakumasCache, setGakumasCache] = useState<GakumasCacheStats | null>(null);
  const [gakumasCacheBusy, setGakumasCacheBusy] = useState(false);

  const [ttsConfig, setTtsConfig] = useState<IrodoriTtsConfig>(() => ({
    ...DEFAULT_TTS_CONFIG,
    muted: settings.voice.muted,
    volume: settings.voice.volume,
  }));
  const [ttsHealth, setTtsHealth] = useState<TtsHealth | null>(null);
  const [ttsProcess, setTtsProcess] = useState<IrodoriProcessStatus | null>(null);
  const [ttsVoices, setTtsVoices] = useState<string[]>([]);
  const [ttsError, setTtsError] = useState<string | null>(null);
  const [ttsBusy, setTtsBusy] = useState(false);

  const [spaceSnapshot, setSpaceSnapshot] = useState<SpaceSnapshot | null>(null);
  const [todaySpaceDay, setTodaySpaceDay] = useState<SpaceRangeDay | null>(null);
  const [spaceDaysByDate, setSpaceDaysByDate] = useState<Record<string, SpaceRangeDay>>({});
  const [hasLegacySpaceData, setHasLegacySpaceData] = useState(false);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState<string | null>(null);
  const [newsLoading, setNewsLoading] = useState(false);
  const [newsNotice, setNewsNotice] = useState<string | null>(null);
  const [spaceImportMessage, setSpaceImportMessage] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const voiceRef = useRef<VoiceOutput | null>(null);
  const mouthListenersRef = useRef(new Set<(amount: number, vowel?: MouthVowel) => void>());
  const settingsRef = useRef(settings);
  const turnStateRef = useRef(turnState);
  const companionPendingPermissionRef = useRef<PermissionRequest | null>(null);
  const companionTurnPhaseRef = useRef(companionTurnPhase);
  const companionActiveTurnRef = useRef<string | null>(null);
  const companionBubbleRef = useRef(companionBubble);
  const companionStateRef = useRef<CompanionStateSnapshot | null>(null);
  const hasSyncedInitialCardRef = useRef(false);
  const lastBubbleScopeRef = useRef<string>('');
  const spaceSnapshotRef = useRef<SpaceSnapshot | null>(null);
  const ttsConfigRef = useRef<IrodoriTtsConfig>(ttsConfig);
  const ttsVoicesRef = useRef<readonly string[]>(ttsVoices);
  const voiceMutationSeqRef = useRef(0);
  const ttsProcessStateRef = useRef<IrodoriProcessStatus['state'] | null>(null);
  const prevTtsProcessStateRef = useRef<IrodoriProcessStatus['state'] | null>(null);
  const autoRefreshedSpaceRef = useRef(false);
  const deferredLoopMessagesRef = useRef<DeferredLoopMessage[]>([]);
  const pendingReminderSpeechRef = useRef<PendingReminderSpeech[]>([]);
  const reminderToastsRef = useRef<ReminderToast[]>(reminderToasts);
  const dismissedReminderIdsRef = useRef<Set<string>>(new Set());
  const loadedRunIdsRef = useRef(new Set<string>());
  const fetchAutomationRunsRef = useRef<(id: string) => Promise<void>>(async () => undefined);
  const lastQuipIdxRef = useRef<Record<AvatarClickZone, number>>({ head: -1, body: -1 });
  const cueSeqRef = useRef(0);
  const lastCueRef = useRef<CompanionCue | null>(null);

  const pendingMutationsRef = useRef<Array<(ok: boolean) => void>>([]);
  const pendingSpaceResolversRef = useRef<Array<() => void>>([]);
  const pendingGeocodeRef = useRef(
    new Map<string, Array<(results: readonly GeocodedCity[]) => void>>(),
  );

  settingsRef.current = settings;
  turnStateRef.current = turnState;
  companionPendingPermissionRef.current = companionPendingPermission;
  companionTurnPhaseRef.current = companionTurnPhase;
  companionBubbleRef.current = companionBubble;
  companionStateRef.current = companionState;
  spaceSnapshotRef.current = spaceSnapshot;
  reminderToastsRef.current = reminderToasts;
  ttsConfigRef.current = ttsConfig;
  ttsVoicesRef.current = ttsVoices;
  ttsProcessStateRef.current = ttsProcess?.state ?? null;

  const triggerCue = useCallback((cue: CompanionCue) => {
    cueSeqRef.current += 1;
    lastCueRef.current = cue;
    setCompanionCue({ id: cueSeqRef.current, cue });
    setMouthProfileHint(CUE_TO_MOUTH_HINT[cue] ?? '');
  }, []);

  const refreshGakumasCache = useCallback(async () => {
    if (typeof fetch !== 'function') return;
    try {
      const res = await fetch('/api/gakumas/cache');
      if (res.ok) {
        const data = (await res.json()) as GakumasCacheStats;
        setGakumasCache(data);
      }
    } catch {
      // Ignore offline probe.
    }
  }, []);

  const prefetchGakumasStarter = useCallback(async () => {
    if (typeof fetch !== 'function') return;
    setGakumasCacheBusy(true);
    try {
      const res = await fetch('/api/gakumas/cache/prefetch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idolId: settingsRef.current.idolId, includeMotions: true }),
      });
      if (res.ok) {
        const data = (await res.json()) as GakumasCacheStats;
        setGakumasCache(data);
      }
    } finally {
      setGakumasCacheBusy(false);
    }
  }, []);

  const clearGakumasCache = useCallback(async () => {
    if (typeof fetch !== 'function') return;
    setGakumasCacheBusy(true);
    try {
      const res = await fetch('/api/gakumas/cache', { method: 'DELETE' });
      if (res.ok) {
        const data = (await res.json()) as GakumasCacheStats;
        setGakumasCache(data);
      }
    } finally {
      setGakumasCacheBusy(false);
    }
  }, []);

  const handleRendererFallback = useCallback((reason: string) => {
    setRendererFallbackReason(reason);
    setSettings((prev) =>
      prev.avatarRenderer === '2d' ? prev : { ...prev, avatarRenderer: '2d' },
    );
  }, []);

  const clearRendererFallback = useCallback(() => {
    setRendererFallbackReason(null);
  }, []);

  useEffect(() => {
    if (!gakumasCache?.prefetching) return;
    const timer = window.setInterval(() => {
      void refreshGakumasCache();
    }, 1000);
    return () => window.clearInterval(timer);
  }, [gakumasCache?.prefetching, refreshGakumasCache]);

  const presentReminderSpeech = useCallback(
    (payload: PendingReminderSpeech) => {
      const activeCard = companionStateRef.current?.card;
      const activeIdolId = activeCard?.idolId ?? settingsRef.current.idolId;
      const cue = sanitizeCueForIdol(activeIdolId, payload.cue ?? 'henji', payload.mood);
      const voiceBase = getIdolVoiceBase(activeCard, activeIdolId);
      const cfgVoice = ttsConfigRef.current.voice.trim();
      const canSpeak = Boolean(
        payload.willSpeak &&
          payload.spokenText.trim().length > 0 &&
          !settingsRef.current.voice.muted &&
          ttsConfigRef.current.provider !== 'off' &&
          cfgVoice.length > 0 &&
          voiceBase !== null,
      );
      const resolvedVoice = canSpeak
        ? resolveVoiceForEmotion(cfgVoice, payload.mood, cue, ttsVoicesRef.current)
        : '';

      setCompanionMood(payload.mood);
      triggerCue(cue);
      setActiveReaction(payload.reaction ?? null);
      if (payload.reaction?.celebrate) {
        setCelebrationPulse((n) => n + 1);
      }
      setCompanionBubble({
        turnId: payload.key,
        spokenPreview: stripIrodoriTags(payload.spokenText),
        spokenRaw: payload.spokenText,
        displayText: payload.subtitle.trim() || payload.body,
        styleCaption: payload.styleCaption,
        voice: resolvedVoice || undefined,
        mood: payload.mood,
      });

      if (canSpeak && resolvedVoice) {
        const rawChunks =
          payload.spokenChunks && payload.spokenChunks.length > 0
            ? payload.spokenChunks
            : payload.spokenText.trim().length > 0
              ? [payload.spokenText]
              : [];
        for (const chunk of rawChunks) {
          if (!chunk.trim()) continue;
          voiceRef.current?.enqueue({
            text: chunk,
            styleCaption: payload.styleCaption,
            voice: resolvedVoice,
            mood: payload.mood,
          });
        }
      }
    },
    [triggerCue],
  );

  const flushDeferredToasts = useCallback(() => {
    const queued = deferredLoopMessagesRef.current;
    if (queued.length > 0) {
      deferredLoopMessagesRef.current = [];
      for (const item of queued) {
        setMessages((prev) => [
          ...prev,
          {
            id: item.id,
            role: 'loop',
            label: item.status === 'error' ? `${item.jobName} (failed)` : item.jobName,
            text: item.summary,
            timestamp: item.ranAt,
          },
        ]);
      }
    }

    if (
      pendingReminderSpeechRef.current.length > 0 &&
      companionActiveTurnRef.current === null &&
      !(voiceRef.current?.isBusy() ?? false)
    ) {
      const nextReminder = pendingReminderSpeechRef.current.shift();
      if (nextReminder) {
        presentReminderSpeech(nextReminder);
      }
    }
  }, [presentReminderSpeech]);

  useEffect(() => {
    const provider = ttsConfig.provider;
    const voice = voiceFactoryRef.current(provider, settingsRef.current.voice, (msg) => {
      const procState = ttsProcessStateRef.current;
      if (procState === 'starting' || procState === 'stopped' || procState === 'stopping' || procState === 'not_installed') {
        return;
      }
      setTtsError(msg);
    });
    voiceRef.current = voice;

    const unsubStart = voice.onStart(() => {
      setTtsError(null);
      setCompanionTurnPhase('speaking');
    });
    const unsubIdle = voice.onIdle(() => {
      setCompanionTurnPhase(companionActiveTurnRef.current !== null ? 'thinking' : 'idle');
      setTimeout(() => flushDeferredToasts(), 80);
    });
    const unsubMouth = voice.onMouthFrame((amount, vowel) => {
      for (const listener of mouthListenersRef.current) {
        listener(amount, vowel);
      }
    });

    return () => {
      unsubStart();
      unsubIdle();
      unsubMouth();
      voice.dispose();
      if (voiceRef.current === voice) {
        voiceRef.current = null;
      }
    };
  }, [ttsConfig.provider, flushDeferredToasts]);

  const bubbleAutoHideMs = clampBubbleAutoHideMs(settings.stage.bubbleAutoHideMs);
  const hasCompanionBubbleText = Boolean(
    stripIrodoriTags(stripMemorySummaryForUi(companionBubble.spokenPreview)) ||
      stripMemorySummaryForUi(companionBubble.displayText),
  );
  const companionBubbleVisible =
    companionTurnPhase === 'thinking' ||
    companionError !== null ||
    (hasCompanionBubbleText && companionBubble !== hiddenBubble);

  const visibleActiveReaction =
    activeReaction &&
    companionBubbleVisible &&
    companionBubble.turnId === activeReaction.id
      ? activeReaction
      : null;

  const dismissActiveReaction = useCallback(() => {
    setActiveReaction(null);
    setCompanionBubblePaused(false);
  }, []);

  useEffect(() => {
    if (
      companionTurnPhase !== 'idle' ||
      companionError !== null ||
      companionBubblePaused ||
      !hasCompanionBubbleText ||
      companionBubble === hiddenBubble ||
      companionActiveTurnRef.current !== null ||
      (voiceRef.current?.isBusy() ?? false)
    ) {
      return;
    }
    const targetBubble = companionBubble;
    const timer = window.setTimeout(() => {
      if (
        companionActiveTurnRef.current !== null ||
        (voiceRef.current?.isBusy() ?? false) ||
        companionBubbleRef.current !== targetBubble
      ) {
        return;
      }
      setHiddenBubble(targetBubble);
    }, bubbleAutoHideMs);
    return () => window.clearTimeout(timer);
  }, [
    bubbleAutoHideMs,
    companionBubble,
    companionBubblePaused,
    companionError,
    companionTurnPhase,
    hasCompanionBubbleText,
    hiddenBubble,
  ]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota errors
    }
    voiceRef.current?.updateSettings(settings.voice);
  }, [settings]);

  const sendCommand = useCallback((cmd: ClientCommand): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setErrorBanner('Not connected to local bridge.');
      return false;
    }
    ws.send(JSON.stringify(cmd));
    return true;
  }, []);

  const refreshTtsHealth = useCallback(async () => {
    setTtsBusy(true);
    try {
      const res = await fetch('/api/tts/health');
      const data: unknown = await res.json();
      const parsed = TtsHealthSchema.safeParse(data);
      if (parsed.success) {
        setTtsHealth(parsed.data);
        if (parsed.data.ok) setTtsError(null);
      }
    } catch (err) {
      setTtsHealth({
        ok: false,
        status: 0,
        endpointUrl: ttsConfig.endpointUrl,
        detail: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTtsBusy(false);
    }
  }, [ttsConfig.endpointUrl]);

  const refreshTtsVoices = useCallback(async () => {
    setTtsBusy(true);
    try {
      const res = await fetch('/api/tts/voices');
      const data = (await res.json().catch(() => ({}))) as { voices?: unknown; error?: string };
      if (!res.ok) {
        setTtsError(data.error ?? `Failed to load voices (HTTP ${res.status})`);
        return;
      }
      if (Array.isArray(data.voices)) {
        setTtsVoices(data.voices.filter((v): v is string => typeof v === 'string'));
        setTtsError(null);
      }
    } catch (err) {
      setTtsError(err instanceof Error ? err.message : String(err));
    } finally {
      setTtsBusy(false);
    }
  }, []);

  const refreshTtsProcess = useCallback(async () => {
    if (typeof fetch !== 'function') return;
    try {
      const res = await fetch('/api/tts/process');
      if (!res.ok) return;
      const parsed = IrodoriProcessStatusSchema.safeParse(await res.json());
      if (parsed.success) {
        setTtsProcess(parsed.data);
      }
    } catch {
      // Ignore offline probe.
    }
  }, []);

  const controlTtsProcess = useCallback(async (action: 'start' | 'stop' | 'restart') => {
    if (typeof fetch !== 'function') return;
    setTtsBusy(true);
    try {
      const res = await fetch(`/api/tts/process/${action}`, { method: 'POST' });
      const data: unknown = await res.json().catch(() => null);
      const parsed = IrodoriProcessStatusSchema.safeParse(data);
      if (parsed.success) {
        setTtsProcess(parsed.data);
        if (action === 'stop') {
          setTtsHealth(null);
        }
        setTtsError(null);
      } else if (!res.ok && data && typeof data === 'object' && 'error' in data) {
        setTtsError(String((data as { error?: unknown }).error));
      }
    } catch (err) {
      setTtsError(err instanceof Error ? err.message : String(err));
    } finally {
      setTtsBusy(false);
    }
  }, []);

  const startTtsServer = useCallback(() => controlTtsProcess('start'), [controlTtsProcess]);
  const stopTtsServer = useCallback(() => controlTtsProcess('stop'), [controlTtsProcess]);
  const restartTtsServer = useCallback(() => controlTtsProcess('restart'), [controlTtsProcess]);

  useEffect(() => {
    const state = ttsProcess?.state ?? null;
    const prev = prevTtsProcessStateRef.current;
    prevTtsProcessStateRef.current = state;
    if (state === 'ready' && prev !== 'ready') {
      void refreshTtsHealth();
      void refreshTtsVoices();
    }
    if (state !== 'starting' && state !== 'stopping') return;
    const timer = window.setInterval(() => {
      void refreshTtsProcess();
    }, 1000);
    return () => window.clearInterval(timer);
  }, [ttsProcess?.state, refreshTtsHealth, refreshTtsProcess, refreshTtsVoices]);

  useEffect(() => {
    let cancelled = false;
    const loadTts = async () => {
      if (typeof fetch !== 'function') return;
      try {
        const loadSeq = voiceMutationSeqRef.current;
        const cfgRes = await fetch('/api/tts/config');
        if (!cancelled && cfgRes.ok) {
          const parsed = IrodoriTtsConfigSchema.safeParse(await cfgRes.json());
          if (parsed.success) {
            setTtsConfig((prev) =>
              loadSeq === voiceMutationSeqRef.current
                ? parsed.data
                : { ...parsed.data, voice: prev.voice },
            );
            setSettings((prev) => ({
              ...prev,
              voice: {
                ...prev.voice,
                muted: parsed.data.muted,
                volume: parsed.data.volume,
              },
            }));
          }
        }
      } catch {
        // Bridge may not be reachable yet during startup or tests.
      }
      try {
        const procRes = await fetch('/api/tts/process');
        if (!cancelled && procRes.ok) {
          const parsed = IrodoriProcessStatusSchema.safeParse(await procRes.json());
          if (parsed.success) setTtsProcess(parsed.data);
        }
      } catch {
        // Ignore offline process probe.
      }
      try {
        const healthRes = await fetch('/api/tts/health');
        if (!cancelled && healthRes.ok) {
          const parsed = TtsHealthSchema.safeParse(await healthRes.json());
          if (parsed.success) setTtsHealth(parsed.data);
        }
      } catch {
        // Ignore offline health probe.
      }
    };
    void loadTts();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let closed = false;
    let reconnectTimer: number | null = null;

    const resolvePendingMutations = (ok: boolean) => {
      const list = pendingMutationsRef.current.splice(0);
      for (const resolve of list) resolve(ok);
    };
    const resolvePendingSpace = () => {
      const list = pendingSpaceResolversRef.current.splice(0);
      for (const resolve of list) resolve();
    };

    const connect = () => {
      if (closed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        setConnected(true);
        setErrorBanner(null);
      };

      ws.onclose = () => {
        setConnected(false);
        setStatusMessage('Reconnecting to local bridge...');
        resolvePendingMutations(false);
        resolvePendingSpace();
        if (!closed) {
          reconnectTimer = window.setTimeout(connect, 1800);
        }
      };

      ws.onmessage = (ev) => {
        let json: unknown;
        try {
          json = JSON.parse(String(ev.data));
        } catch {
          return;
        }
        const parsed = ServerEventSchema.safeParse(json);
        if (!parsed.success) return;
        const event = parsed.data;

        switch (event.kind) {
          case 'session_ready':
            setSessionId(event.sessionId);
            setTierName(event.tierName);
            setCurrentModel(event.currentModel);
            setModels(event.models);
            setCurrentThoughtLevel(event.currentThoughtLevel);
            setThoughtLevels(event.thoughtLevels);
            setSessions(event.sessions);
            setLoops(event.loops);
            setCapabilities(event.capabilities);
            setCanLogout(event.canLogout);
            setContextUsage(event.contextUsage);
            if (event.quota) setQuota(event.quota);
            if (event.workspace) setWorkspace(event.workspace);
            if (event.cliPlugins) setCliPlugins(event.cliPlugins);
            setAuthPrompt(null);
            setSetupPrompt(null);
            setStatusMessage('Ready');
            break;

          case 'session_history':
            setSessionId(event.sessionId);
            setMessages(
              event.messages.map((m) => ({
                id: m.id,
                role: m.role,
                text: m.text,
                timestamp: new Date().toISOString(),
              })),
            );
            setContextUsage(event.contextUsage);
            setTurnState(INITIAL_TURN_STATE);
            break;

          case 'sessions_updated':
            if (event.sessionId) setSessionId(event.sessionId);
            setSessions(event.sessions);
            break;

          case 'usage_updated':
            setContextUsage(event.contextUsage);
            break;

          case 'quota_updated':
            setQuota(event.quota);
            setRefreshingQuota(false);
            break;

          case 'auth_required':
            setAuthPrompt({
              authMethods: event.authMethods,
              message: event.message,
              authenticating: event.authenticating,
            });
            setSetupPrompt(null);
            setStatusMessage('Sign in required');
            break;

          case 'setup_required':
            setSetupPrompt({
              message: event.message,
              downloadUrl: event.downloadUrl,
            });
            setAuthPrompt(null);
            setStatusMessage('Antigravity CLI not found');
            break;

          case 'status':
            setStatusMessage(event.message);
            break;

          case 'text_delta':
            setMessages((prev) => {
              const idx = prev.findIndex((m) => m.id === event.turnId);
              if (idx === -1) {
                return [
                  ...prev,
                  {
                    id: event.turnId,
                    role: 'assistant',
                    text: event.text,
                    timestamp: new Date().toISOString(),
                  },
                ];
              }
              const next = [...prev];
              const existing = next[idx];
              if (existing) {
                next[idx] = { ...existing, text: existing.text + event.text };
              }
              return next;
            });
            break;

          case 'thought_delta':
            break;

          case 'tool_update':
            setTurnState((prev) =>
              reduceTurnState(prev, { kind: 'tool_started', toolName: event.toolName }),
            );
            break;

          case 'permission_request':
            setTurnState((prev) =>
              reduceTurnState(prev, { kind: 'permission_requested', request: event.request }),
            );
            break;

          case 'turn_complete':
            setTurnState((prev) =>
              reduceTurnState(prev, { kind: 'turn_finished', hasPendingAudio: false }),
            );
            setTimeout(() => flushDeferredToasts(), 80);
            break;

          case 'companion_mood_change':
            setCompanionMood(event.mood);
            break;

          case 'companion_motion_cue': {
            const activeIdolId =
              companionStateRef.current?.card.idolId ?? settingsRef.current.idolId;
            triggerCue(sanitizeCueForIdol(activeIdolId, event.cue));
            break;
          }

          case 'companion_permission_request':
            setCompanionPendingPermission(event.request);
            break;

          case 'companion_display_delta': {
            const cleanDisplay = stripMemorySummaryForUi(event.text);
            const cleanSpoken = event.spokenPreview
              ? stripIrodoriTags(stripMemorySummaryForUi(event.spokenPreview))
              : '';
            companionActiveTurnRef.current = event.turnId;
            setCompanionError(null);
            setCompanionBubble((prev) => {
              const sameTurn = prev.turnId === event.turnId;
              return {
                turnId: event.turnId,
                spokenPreview: sameTurn ? prev.spokenPreview + cleanSpoken : cleanSpoken,
                spokenRaw: sameTurn ? prev.spokenRaw : '',
                displayText: sameTurn ? prev.displayText + cleanDisplay : cleanDisplay,
                styleCaption: sameTurn ? prev.styleCaption : undefined,
                mood: prev.mood,
              };
            });
            break;
          }

          case 'companion_speakable_utterance': {
            const cleanPreview = stripIrodoriTags(stripMemorySummaryForUi(event.text));
            companionActiveTurnRef.current = event.turnId;
            setCompanionMood(event.mood);
            setCompanionError(null);
            setCompanionBubble((prev) => {
              const sameTurn = prev.turnId === event.turnId;
              const nextRaw = sameTurn && prev.spokenRaw ? `${prev.spokenRaw} ${event.text}` : event.text;
              const nextPreview =
                sameTurn && prev.spokenPreview
                  ? prev.spokenPreview.includes(cleanPreview)
                    ? prev.spokenPreview
                    : `${prev.spokenPreview} ${cleanPreview}`
                  : cleanPreview;
              return {
                turnId: event.turnId,
                spokenPreview: nextPreview,
                spokenRaw: nextRaw,
                displayText: sameTurn ? prev.displayText : '',
                styleCaption: event.styleCaption ?? (sameTurn ? prev.styleCaption : undefined),
                voice: event.voice ?? (sameTurn ? prev.voice : undefined),
                mood: event.mood,
              };
            });
            if (ttsConfigRef.current.voice.trim()) {
              voiceRef.current?.enqueue({
                text: event.text,
                styleCaption: event.styleCaption,
                voice: event.voice,
                mood: event.mood,
              });
            }
            break;
          }

          case 'companion_turn_complete': {
            companionActiveTurnRef.current = null;
            const finalSpoken = event.spokenText
              ? stripMemorySummaryForUi(event.spokenText)
              : undefined;
            const finalDisplay = event.displayText
              ? stripMemorySummaryForUi(event.displayText)
              : undefined;
            setCompanionBubble((prev) => ({
              ...prev,
              turnId: event.turnId || prev.turnId,
              spokenRaw: finalSpoken ?? prev.spokenRaw,
              spokenPreview:
                finalSpoken !== undefined ? stripIrodoriTags(finalSpoken) : prev.spokenPreview,
              displayText: finalDisplay ?? prev.displayText,
            }));
            const busy = voiceRef.current?.isBusy() ?? false;
            setCompanionPendingPermission(null);
            setCompanionTurnPhase(busy ? 'speaking' : 'idle');
            if (!busy) {
              setTimeout(() => flushDeferredToasts(), 80);
            }
            break;
          }

          case 'companion_error':
            companionActiveTurnRef.current = null;
            setCompanionPendingPermission(null);
            setCompanionTurnPhase(voiceRef.current?.isBusy() ? 'speaking' : 'idle');
            setCompanionError(event.message);
            break;

          case 'companion_state': {
            companionStateRef.current = event.state;
            setCompanionState(event.state);
            if (!hasSyncedInitialCardRef.current) {
              hasSyncedInitialCardRef.current = true;
              const linkedIdol =
                event.state.card.idolId || getIdolByCardId(event.state.card.id)?.idolId;
              if (linkedIdol && settingsRef.current.idolId !== linkedIdol) {
                setSettings((prev) =>
                  prev.idolId === linkedIdol
                    ? prev
                    : { ...prev, idolId: linkedIdol, costume: 'Default' },
                );
              }
            }
            const scope = `${event.state.card.id}:${event.state.activeSlotId}`;
            const turnCountChangedOnRollback =
              lastBubbleScopeRef.current === scope &&
              companionActiveTurnRef.current === null &&
              companionBubbleRef.current.turnId !== '' &&
              companionBubbleRef.current.turnId !== 'greeting' &&
              !event.state.turns.some((t) => t.turnId === companionBubbleRef.current.turnId) &&
              event.state.turns.length === 0;
            if (
              lastBubbleScopeRef.current !== scope ||
              turnCountChangedOnRollback ||
              (companionBubbleRef.current.turnId === '' && companionActiveTurnRef.current === null)
            ) {
              lastBubbleScopeRef.current = scope;
              if (companionActiveTurnRef.current === null) {
                const nextBubble = buildBubbleFromState(event.state);
                setCompanionBubble(nextBubble);
                setCompanionMood(nextBubble.mood);
              }
            }
            break;
          }

          case 'space_updated': {
            setSpaceSnapshot(event.snapshot);
            const updatedDay: SpaceRangeDay = {
              date: event.snapshot.date,
              plan: event.snapshot.plan,
              conflicts: event.snapshot.conflicts,
            };
            setSpaceDaysByDate((prev) => ({ ...prev, [updatedDay.date]: updatedDay }));
            if (event.snapshot.date === event.snapshot.todayDate) {
              setTodaySpaceDay(updatedDay);
            }
            if (typeof event.hasLegacyData === 'boolean') {
              setHasLegacySpaceData(event.hasLegacyData);
            }
            setWeatherLoading(false);
            setWeatherError(null);
            setNewsLoading(false);
            setNewsNotice(null);
            resolvePendingMutations(true);
            resolvePendingSpace();

            if (!autoRefreshedSpaceRef.current && ws.readyState === WebSocket.OPEN) {
              autoRefreshedSpaceRef.current = true;
              if (isTimestampStale(event.snapshot.weather?.fetchedAt, DEFAULT_WEATHER_TTL_MS)) {
                setWeatherLoading(true);
                ws.send(JSON.stringify({ kind: 'space_refresh_weather', force: false }));
              }
              if (
                event.snapshot.newsLinks.some((l) => l.rssUrl !== null) &&
                isTimestampStale(event.snapshot.newsFetchedAt, DEFAULT_NEWS_TTL_MS)
              ) {
                setNewsLoading(true);
                ws.send(JSON.stringify({ kind: 'space_refresh_news', force: false }));
              }
            }
            break;
          }

          case 'space_range_updated': {
            setSpaceDaysByDate((prev) => {
              const next = { ...prev };
              for (const day of event.range.days) {
                next[day.date] = day;
              }
              return next;
            });
            const todayEntry = event.range.days.find((d) => d.date === event.range.todayDate);
            if (todayEntry) {
              setTodaySpaceDay(todayEntry);
            }
            break;
          }

          case 'space_geocode_result': {
            const key = event.query.trim();
            const waiters = pendingGeocodeRef.current.get(key) ?? [];
            pendingGeocodeRef.current.delete(key);
            for (const resolve of waiters) resolve(event.results);
            break;
          }

          case 'space_reminder_dismissed': {
            if (!event.key && !event.occurrenceKey) break;
            if (event.key) dismissedReminderIdsRef.current.add(event.key);
            if (event.reason === 'mute' && event.occurrenceKey) {
              dismissedReminderIdsRef.current.add(event.occurrenceKey);
            }
            while (dismissedReminderIdsRef.current.size > 100) {
              const oldest = dismissedReminderIdsRef.current.values().next().value;
              if (oldest === undefined) break;
              dismissedReminderIdsRef.current.delete(oldest);
            }
            const matchesReminder = (r: ReminderToast): boolean =>
              Boolean(
                (event.key && r.key === event.key) ||
                  (event.occurrenceKey && r.occurrenceKey === event.occurrenceKey),
              );
            const reason = event.reason;
            switch (reason) {
              case 'mute':
                setReminderToasts((prev) =>
                  prev.map((r) =>
                    matchesReminder(r)
                      ? r.mutedConfirmed && !r.speechPending
                        ? r
                        : { ...r, mutedConfirmed: true, speechPending: false }
                      : r,
                  ),
                );
                break;
              case 'dismiss':
              case 'open':
                setReminderToasts((prev) => prev.filter((r) => !matchesReminder(r)));
                break;
              default: {
                const _exhaustive: never = reason;
                void _exhaustive;
                break;
              }
            }
            break;
          }

          case 'space_reminder_speech_ready': {
            if (
              dismissedReminderIdsRef.current.has(event.key) ||
              dismissedReminderIdsRef.current.has(event.occurrenceKey)
            ) {
              break;
            }
            const matchingToast = reminderToastsRef.current.find(
              (r) => r.key === event.key || r.occurrenceKey === event.occurrenceKey,
            );
            if (matchingToast?.mutedConfirmed) break;
            setReminderToasts((prev) =>
              prev.map((r) =>
                r.key === event.key || r.occurrenceKey === event.occurrenceKey
                  ? { ...r, subtitle: event.subtitle, speechPending: false }
                  : r,
              ),
            );
            const speechPayload: PendingReminderSpeech = {
              key: event.key,
              body: matchingToast?.body ?? event.subtitle,
              spokenText: event.spokenText,
              subtitle: event.subtitle,
              styleCaption: event.styleCaption,
              mood: event.mood,
              cue: event.cue,
              willSpeak: event.willSpeak,
            };
            const isBusyNow =
              companionActiveTurnRef.current !== null ||
              companionTurnPhaseRef.current !== 'idle' ||
              (voiceRef.current?.isBusy() ?? false);
            if (isBusyNow) {
              pendingReminderSpeechRef.current = [
                ...pendingReminderSpeechRef.current,
                speechPayload,
              ].slice(-4);
            } else {
              presentReminderSpeech(speechPayload);
            }
            break;
          }

          case 'space_reminder_state': {
            setReminderSettings(event.settings);
            setMutedReminderKeys(event.mutedKeys);
            setCalendarNotifications(event.calendarNotifications ?? {});
            const mutedSet = new Set(event.mutedKeys);
            setReminderToasts((prev) =>
              prev.map((r) => {
                if (!r.occurrenceKey) return r;
                const isMuted = mutedSet.has(r.occurrenceKey);
                if (Boolean(r.mutedConfirmed) === isMuted) return r;
                return { ...r, mutedConfirmed: isMuted };
              }),
            );
            break;
          }

          case 'clock_state': {
            setClockOffsetMs(event.clock.serverNowMs - Date.now());
            setClockState(event.clock);
            break;
          }

          case 'space_reminder_fired': {
            setReminderToasts((prev) => {
              if (prev.some((r) => r.key === event.key)) return prev;
              return [
                {
                  key: event.key,
                  occurrenceKey: event.occurrenceKey,
                  source: event.source,
                  eventTitle: event.eventTitle,
                  minutesUntilStart: event.minutesUntilStart,
                  remainingLeadMinutes: event.remainingLeadMinutes,
                  title: event.title,
                  body: event.body,
                  subtitle: event.subtitle,
                  firedAt: event.firedAt,
                  speechPending: event.speechPending,
                  isTest: event.isTest,
                },
                ...prev,
              ].slice(0, 4);
            });
            if (event.spokenText || event.subtitle) {
              const speechPayload: PendingReminderSpeech = {
                key: event.key,
                body: event.body,
                spokenText: event.spokenText ?? '',
                ...(event.spokenChunks ? { spokenChunks: event.spokenChunks } : {}),
                subtitle: event.subtitle ?? event.body,
                styleCaption: event.styleCaption,
                mood: event.mood ?? 'neutral',
                cue: event.cue,
                willSpeak: Boolean(event.willSpeak),
              };
              const isBusyNow =
                companionActiveTurnRef.current !== null ||
                companionTurnPhaseRef.current !== 'idle' ||
                (voiceRef.current?.isBusy() ?? false);
              if (isBusyNow) {
                pendingReminderSpeechRef.current = [
                  ...pendingReminderSpeechRef.current,
                  speechPayload,
                ].slice(-4);
              } else {
                presentReminderSpeech(speechPayload);
              }
            }
            break;
          }

          case 'companion_reaction': {
            const spokenPreview = stripIrodoriTags(event.spokenText);
            const targetTitle = event.goalTitle ?? event.blockTitle ?? event.clockLabel ?? '';
            const celebrate = Boolean(event.celebrate || event.action === 'goal_done');
            const speechPayload: PendingReminderSpeech = {
              key: event.id,
              body: event.subtitle || targetTitle,
              spokenText: event.spokenText,
              ...(event.spokenChunks ? { spokenChunks: event.spokenChunks } : {}),
              subtitle: event.subtitle,
              styleCaption: event.styleCaption,
              mood: event.mood,
              cue: event.cue,
              willSpeak: event.willSpeak,
              reaction: {
                id: event.id,
                source: event.source,
                action: event.action,
                targetTitle,
                celebrate,
                spokenPreview,
                subtitle: event.subtitle,
              },
            };
            const isBusyNow =
              companionActiveTurnRef.current !== null ||
              companionTurnPhaseRef.current !== 'idle' ||
              (voiceRef.current?.isBusy() ?? false);
            if (isBusyNow) {
              pendingReminderSpeechRef.current = [
                ...pendingReminderSpeechRef.current.filter((item) => !item.reaction),
                speechPayload,
              ].slice(-4);
            } else {
              presentReminderSpeech(speechPayload);
            }
            break;
          }

          case 'space_import_result': {
            setSpaceImportMessage(event.message);
            if (event.imported) {
              setHasLegacySpaceData(false);
            }
            break;
          }

          case 'permissions_updated':
            setChannelPermissions(event.permissions);
            if (event.permissions.geminiTurbo) {
              setTurnState((prev) => reduceTurnState(prev, { kind: 'permission_decided' }));
            }
            if (event.permissions.companionTurbo) {
              setCompanionPendingPermission(null);
            }
            break;

          case 'loops_updated':
            setLoops(event.loops);
            break;

          case 'workspace_updated':
            setWorkspace(event.workspace);
            break;

          case 'workspace_oauth_open':
            window.open(event.url, '_blank', 'noopener,noreferrer');
            break;

          case 'plugins_updated':
            setCliPlugins(event.plugins);
            setPluginsBusy(event.busyMessage ?? null);
            break;

          case 'loop_fired': {
            if (loadedRunIdsRef.current.has(event.jobId)) {
              void fetchAutomationRunsRef.current(event.jobId);
            }
            if (event.runner === 'character') {
              break;
            }
            const entry: DeferredLoopMessage = {
              id: `${event.jobId}-${event.ranAt}`,
              jobName: event.jobName,
              summary: event.summary,
              ranAt: event.ranAt,
              status: event.status ?? 'ok',
            };
            deferredLoopMessagesRef.current.push(entry);
            if (turnStateRef.current.phase === 'idle') {
              flushDeferredToasts();
            }
            break;
          }

          case 'error':
            setErrorBanner(event.message);
            setWeatherLoading(false);
            setNewsLoading(false);
            resolvePendingMutations(false);
            resolvePendingSpace();
            break;

          default: {
            const _exhaustive: never = event;
            return _exhaustive;
          }
        }
      };
    };

    connect();
    return () => {
      closed = true;
      if (reconnectTimer !== null) clearTimeout(reconnectTimer);
      resolvePendingMutations(false);
      resolvePendingSpace();
      wsRef.current?.close();
    };
  }, [flushDeferredToasts, presentReminderSpeech, triggerCue]);

  const updateSettings = useCallback((patch: Partial<CompanionSettings>) => {
    setSettings((prev) => ({
      ...prev,
      ...patch,
      wallpaper: patch.wallpaper ? { ...prev.wallpaper, ...patch.wallpaper } : prev.wallpaper,
      avatarTransform: patch.avatarTransform
        ? { ...prev.avatarTransform, ...patch.avatarTransform }
        : prev.avatarTransform,
      voice: patch.voice ? { ...prev.voice, ...patch.voice } : prev.voice,
      stage: patch.stage ? { ...prev.stage, ...patch.stage } : prev.stage,
    }));
  }, []);

  const updateStage = useCallback((patch: Partial<StageConfig>) => {
    const nextLanguage = patch.language;
    setSettings((prev) => ({
      ...prev,
      ...(patch.showSubtitles !== undefined ? { showSubtitles: patch.showSubtitles } : {}),
      stage: {
        ...prev.stage,
        ...patch,
        ...(patch.bubbleAutoHideMs !== undefined
          ? { bubbleAutoHideMs: clampBubbleAutoHideMs(patch.bubbleAutoHideMs) }
          : {}),
      },
    }));
    if (nextLanguage === 'en' || nextLanguage === 'zh') {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            kind: 'companion_save_config',
            patch: { subtitleLanguage: nextLanguage },
          }),
        );
      }
    }
  }, []);

  const resetSettings = useCallback(() => {
    setSettings(DEFAULT_SETTINGS);
  }, []);

  const clearErrorBanner = useCallback(() => setErrorBanner(null), []);

  const updateTtsConfig = useCallback(async (patch: TtsConfigPatch): Promise<boolean> => {
    const reqSeq =
      patch.voice !== undefined ? ++voiceMutationSeqRef.current : voiceMutationSeqRef.current;
    setTtsBusy(true);
    try {
      const res = await fetch('/api/tts/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setTtsError(data.error ?? `Failed to save TTS settings (HTTP ${res.status})`);
        return false;
      }
      const parsed = IrodoriTtsConfigSchema.safeParse(data);
      if (parsed.success) {
        setTtsConfig((prev) =>
          reqSeq === voiceMutationSeqRef.current
            ? parsed.data
            : { ...parsed.data, voice: prev.voice },
        );
        setSettings((prev) => ({
          ...prev,
          voice: {
            ...prev.voice,
            muted: parsed.data.muted,
            volume: parsed.data.volume,
          },
        }));
      }
      setTtsError(null);
      return true;
    } catch (err) {
      setTtsError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setTtsBusy(false);
    }
  }, []);

  const toggleMute = useCallback(() => {
    const nextMuted = !settingsRef.current.voice.muted;
    setSettings((prev) => ({
      ...prev,
      voice: { ...prev.voice, muted: nextMuted },
    }));
    setTtsConfig((prev) => ({ ...prev, muted: nextMuted }));
    void updateTtsConfig({ muted: nextMuted });
  }, [updateTtsConfig]);

  // Gemini channel actions are strictly silent and never touch voiceRef or companion state.
  const bargeInStop = useCallback(() => {
    setTurnState((prev) => reduceTurnState(prev, { kind: 'barge_in_stop' }));
    sendCommand({ kind: 'cancel' });
  }, [sendCommand]);

  const sendPrompt = useCallback(
    (rawText: string, rawImages?: readonly ChatImageAttachment[]) => {
      const text = rawText.trim();
      const images = rawImages && rawImages.length > 0 ? [...rawImages] : undefined;
      if (text.length === 0 && !images) return;

      if (turnStateRef.current.phase !== 'idle') {
        sendCommand({ kind: 'cancel' });
      }

      const thumbnails: StoredImageThumbnail[] | undefined = images?.map((img) => ({
        name: img.name,
        mimeType: img.mimeType,
        thumbnailDataUrl: img.thumbnailDataUrl || `data:${img.mimeType};base64,${img.data}`,
        ...(img.width ? { width: img.width } : {}),
        ...(img.height ? { height: img.height } : {}),
      }));

      const clientTurnId = `user-${Date.now()}`;
      setMessages((prev) => [
        ...prev,
        {
          id: clientTurnId,
          role: 'user',
          text,
          timestamp: new Date().toISOString(),
          ...(thumbnails && thumbnails.length > 0 ? { images: thumbnails } : {}),
        },
      ]);
      setErrorBanner(null);
      setTurnState((prev) => reduceTurnState(prev, { kind: 'prompt_sent', turnId: clientTurnId }));
      sendCommand(images ? { kind: 'prompt', text, images } : { kind: 'prompt', text });
    },
    [sendCommand],
  );

  const answerPermission = useCallback(
    (requestId: string, optionId: string) => {
      if (companionPendingPermissionRef.current?.requestId === requestId) {
        setCompanionPendingPermission(null);
      } else {
        setTurnState((prev) => reduceTurnState(prev, { kind: 'permission_decided' }));
      }
      sendCommand({ kind: 'permission_response', requestId, optionId });
    },
    [sendCommand],
  );

  const updateChannelPermissions = useCallback(
    (patch: { readonly geminiTurbo?: boolean; readonly companionTurbo?: boolean }) => {
      if (sendCommand({ kind: 'set_channel_permissions', patch })) {
        setChannelPermissions((prev) => ({
          geminiTurbo: patch.geminiTurbo ?? prev.geminiTurbo,
          companionTurbo: patch.companionTurbo ?? prev.companionTurbo,
        }));
      }
    },
    [sendCommand],
  );

  const setModel = useCallback(
    (model: string) => {
      setCurrentModel(model);
      sendCommand({ kind: 'set_model', model });
    },
    [sendCommand],
  );

  const setThoughtLevel = useCallback(
    (thoughtLevel: string) => {
      setCurrentThoughtLevel(thoughtLevel);
      sendCommand({ kind: 'set_thought_level', thoughtLevel });
    },
    [sendCommand],
  );

  const startNewSession = useCallback(() => {
    setMessages([]);
    setTurnState(INITIAL_TURN_STATE);
    sendCommand({ kind: 'session_new' });
  }, [sendCommand]);

  const loadSession = useCallback(
    (sid: string) => {
      setTurnState(INITIAL_TURN_STATE);
      sendCommand({ kind: 'session_load', sessionId: sid });
    },
    [sendCommand],
  );

  const renameSession = useCallback(
    (sid: string, title: string) => {
      sendCommand({ kind: 'session_rename', sessionId: sid, title });
    },
    [sendCommand],
  );

  const deleteSession = useCallback(
    (sid: string) => {
      sendCommand({ kind: 'session_delete', sessionId: sid });
    },
    [sendCommand],
  );

  const refreshQuota = useCallback(() => {
    setRefreshingQuota(true);
    sendCommand({ kind: 'refresh_quota' });
  }, [sendCommand]);

  // Companion channel actions (isolated from Gemini).
  const sendCompanionPrompt = useCallback(
    (rawText: string, rawImages?: readonly ChatImageAttachment[]) => {
      const text = rawText.trim();
      const images = rawImages && rawImages.length > 0 ? [...rawImages] : undefined;
      if (text.length === 0 && !images) return;
      voiceRef.current?.interrupt();
      if (companionTurnPhaseRef.current === 'thinking') {
        sendCommand({ kind: 'companion_cancel' });
      }
      const pendingId = `pending-${Date.now()}`;
      companionActiveTurnRef.current = pendingId;
      setCompanionError(null);
      setCompanionPendingPermission(null);
      setCompanionTurnPhase('thinking');
      setCompanionMood('thinking');
      triggerCue('think');
      setCompanionBubble({
        turnId: pendingId,
        spokenPreview: '',
        spokenRaw: '',
        displayText: '',
        mood: 'thinking',
      });
      sendCommand(
        images ? { kind: 'companion_prompt', text, images } : { kind: 'companion_prompt', text },
      );
    },
    [sendCommand, triggerCue],
  );

  const cancelCompanion = useCallback(() => {
    voiceRef.current?.interrupt();
    companionActiveTurnRef.current = null;
    setCompanionPendingPermission(null);
    setCompanionTurnPhase('idle');
    sendCommand({ kind: 'companion_cancel' });
  }, [sendCommand]);

  const replayCompanionBubble = useCallback(() => {
    const bubble = companionBubbleRef.current;
    const candidate = (bubble.spokenRaw || bubble.spokenPreview).trim();
    const text = hasJapaneseText(candidate)
      ? candidate
      : hasJapaneseText(bubble.displayText)
        ? bubble.displayText.trim()
        : '';
    if (!text) return;
    if (!ttsConfigRef.current.voice.trim()) return;
    setHiddenBubble(null);
    voiceRef.current?.interrupt();
    voiceRef.current?.enqueue({
      text,
      styleCaption: bubble.styleCaption,
      voice: bubble.voice,
      mood: bubble.mood,
    });
  }, []);

  const replayCompanionText = useCallback(
    (text: string, opts?: { readonly cardId?: string; readonly mood?: AvatarMood }) => {
      const cleaned = text.trim();
      if (!cleaned || !hasJapaneseText(cleaned)) return;
      let baseVoice = '';
      if (opts?.cardId) {
        const card = companionStateRef.current?.cards.find((c) => c.id === opts.cardId);
        const linked = getIdolVoiceBase(card);
        if (linked === null) return;
        baseVoice = linked ?? ttsConfigRef.current.voice.trim();
      } else {
        baseVoice = ttsConfigRef.current.voice.trim();
      }
      if (!baseVoice) return;
      const mood = opts?.mood ?? 'neutral';
      const resolvedVoice = resolveVoiceForEmotion(
        baseVoice,
        mood,
        null,
        ttsVoicesRef.current,
      );
      voiceRef.current?.interrupt();
      voiceRef.current?.enqueue({
        text: cleaned,
        voice: resolvedVoice,
        mood,
      });
    },
    [],
  );

  const saveCard = useCallback(
    (card: CharacterProfile) => {
      sendCommand({ kind: 'companion_save_card', card });
    },
    [sendCommand],
  );

  const syncVoiceForCard = useCallback(
    (card: CharacterProfile | undefined, fallbackIdolId?: string) => {
      const targetVoice = getIdolVoiceBase(card, fallbackIdolId);
      if (targetVoice === undefined) return;
      const next = targetVoice ?? '';
      if (ttsConfigRef.current.voice === next) return;
      voiceMutationSeqRef.current += 1;
      const optimistic = { ...ttsConfigRef.current, voice: next };
      ttsConfigRef.current = optimistic;
      setTtsConfig(optimistic);
      void updateTtsConfig({ voice: next });
    },
    [updateTtsConfig],
  );

  const selectCard = useCallback(
    (cardId: string) => {
      hasSyncedInitialCardRef.current = true;
      voiceRef.current?.interrupt();
      lastQuipIdxRef.current = { head: -1, body: -1 };
      lastCueRef.current = null;
      setTtsError(null);
      sendCommand({ kind: 'companion_select_card', cardId });
      const card = companionStateRef.current?.cards.find((c) => c.id === cardId);
      const linkedIdol = card?.idolId || getIdolByCardId(cardId)?.idolId;
      if (linkedIdol && settingsRef.current.idolId !== linkedIdol) {
        updateSettings({ idolId: linkedIdol, costume: 'Default' });
      }
      syncVoiceForCard(card, linkedIdol);
    },
    [sendCommand, syncVoiceForCard, updateSettings],
  );

  const selectIdol = useCallback(
    (idolId: string) => {
      const normalized = idolId.trim();
      if (!normalized) return;
      hasSyncedInitialCardRef.current = true;
      voiceRef.current?.interrupt();
      lastQuipIdxRef.current = { head: -1, body: -1 };
      lastCueRef.current = null;
      setTtsError(null);
      updateSettings({ idolId: normalized, costume: 'Default' });
      const roster = getIdolById(normalized);
      const card = companionStateRef.current?.cards.find(
        (c) => c.idolId === normalized || (roster && c.id === roster.cardId),
      );
      const targetCardId = card?.id ?? roster?.cardId;
      if (targetCardId && companionStateRef.current?.card.id !== targetCardId) {
        sendCommand({ kind: 'companion_select_card', cardId: targetCardId });
      }
      syncVoiceForCard(card, normalized);
    },
    [sendCommand, syncVoiceForCard, updateSettings],
  );

  const savePersona = useCallback(
    (persona: UserPersona) => {
      sendCommand({ kind: 'companion_save_persona', persona });
    },
    [sendCommand],
  );

  const upsertMemory = useCallback(
    (entry: MemoryEntry) => {
      sendCommand({ kind: 'companion_upsert_memory', entry });
    },
    [sendCommand],
  );

  const deleteMemory = useCallback(
    (id: string) => {
      sendCommand({ kind: 'companion_delete_memory', id });
    },
    [sendCommand],
  );

  const saveCompanionConfig = useCallback(
    (patch: Partial<CompanionMemoryConfig>) => {
      if (sendCommand({ kind: 'companion_save_config', patch })) {
        setCompanionState((prev) =>
          prev
            ? {
                ...prev,
                config: {
                  ...prev.config,
                  ...patch,
                },
              }
            : prev,
        );
      }
    },
    [sendCommand],
  );

  const editSummary = useCallback(
    (
      turnId: string,
      summary: string,
      target?: { readonly cardId?: string; readonly slotId?: string },
    ) => {
      sendCommand({
        kind: 'companion_edit_summary',
        turnId,
        summary,
        ...(target?.cardId ? { cardId: target.cardId } : {}),
        ...(target?.slotId ? { slotId: target.slotId } : {}),
      });
    },
    [sendCommand],
  );

  const rollbackCompanion = useCallback(
    (
      turnId: string,
      inclusive: boolean,
      target?: { readonly cardId?: string; readonly slotId?: string },
    ) => {
      sendCommand({
        kind: 'companion_rollback',
        turnId,
        inclusive,
        ...(target?.cardId ? { cardId: target.cardId } : {}),
        ...(target?.slotId ? { slotId: target.slotId } : {}),
      });
    },
    [sendCommand],
  );

  const importCard = useCallback(
    (format: 'json' | 'png_base64', payload: string, fallbackName?: string) => {
      sendCommand({ kind: 'companion_import_card', format, payload, fallbackName });
    },
    [sendCommand],
  );

  const createSlot = useCallback(
    (target?: { readonly cardId?: string; readonly activate?: boolean }) => {
      sendCommand({
        kind: 'companion_create_slot',
        ...(target?.cardId ? { cardId: target.cardId } : {}),
        ...(target?.activate !== undefined ? { activate: target.activate } : {}),
      });
    },
    [sendCommand],
  );

  const switchSlot = useCallback(
    (slotId: string, cardId?: string) => {
      sendCommand({
        kind: 'companion_switch_slot',
        slotId,
        ...(cardId ? { cardId } : {}),
      });
    },
    [sendCommand],
  );

  const deleteSlot = useCallback(
    (slotId: string, cardId?: string) => {
      sendCommand({
        kind: 'companion_delete_slot',
        slotId,
        ...(cardId ? { cardId } : {}),
      });
    },
    [sendCommand],
  );

  const openCompanionConversation = useCallback(
    (cardId: string, slotId = 'default') => {
      const targetSlot = slotId.trim() || 'default';
      hasSyncedInitialCardRef.current = true;
      voiceRef.current?.interrupt();
      lastQuipIdxRef.current = { head: -1, body: -1 };
      lastCueRef.current = null;
      setTtsError(null);
      const currentCardId = companionStateRef.current?.card.id;
      sendCommand({
        kind: 'companion_switch_slot',
        slotId: targetSlot,
        ...(cardId && cardId !== currentCardId ? { cardId } : {}),
      });
      if (cardId && cardId !== currentCardId) {
        const card = companionStateRef.current?.cards.find((c) => c.id === cardId);
        const linkedIdol = card?.idolId || getIdolByCardId(cardId)?.idolId;
        if (linkedIdol && settingsRef.current.idolId !== linkedIdol) {
          updateSettings({ idolId: linkedIdol, costume: 'Default' });
        }
        syncVoiceForCard(card, linkedIdol);
      }
    },
    [sendCommand, syncVoiceForCard, updateSettings],
  );

  const fetchCompanionConversations = useCallback(async (): Promise<
    CompanionConversationSummary[]
  > => {
    try {
      const res = await fetch('/api/companion/conversations');
      if (!res.ok) return [];
      const body = (await res.json()) as { conversations?: unknown };
      if (!Array.isArray(body.conversations)) return [];
      const out: CompanionConversationSummary[] = [];
      for (const item of body.conversations) {
        const parsed = CompanionConversationSummarySchema.safeParse(item);
        if (parsed.success) out.push(parsed.data);
      }
      return out;
    } catch {
      return [];
    }
  }, []);

  const fetchCompanionHistory = useCallback(
    async (params?: {
      readonly cardId?: string;
      readonly slotId?: string;
      readonly limit?: number;
      readonly beforeIndex?: number;
      readonly query?: string;
    }): Promise<CompanionHistoryPage | null> => {
      try {
        const qs = new URLSearchParams();
        if (params?.cardId) qs.set('cardId', params.cardId);
        if (params?.slotId) qs.set('slotId', params.slotId);
        if (params?.limit) qs.set('limit', String(params.limit));
        if (params?.beforeIndex) qs.set('before', String(params.beforeIndex));
        if (params?.query && params.query.trim()) qs.set('q', params.query.trim());
        const suffix = qs.toString();
        const res = await fetch(`/api/companion/history${suffix ? `?${suffix}` : ''}`);
        if (!res.ok) return null;
        const parsed = CompanionHistoryPageSchema.safeParse(await res.json());
        return parsed.success ? parsed.data : null;
      } catch {
        return null;
      }
    },
    [],
  );

  const rotateCompanionSession = useCallback(() => {
    sendCommand({ kind: 'companion_rotate_session' });
  }, [sendCommand]);

  // Daily Space actions.
  const mutateSpace = useCallback(
    (mutation: SpaceMutation, snapshotDate?: string): Promise<boolean> => {
      const inferredDate =
        snapshotDate ??
        (mutation.kind === 'upsert_block' && mutation.targetDate ? mutation.targetDate : undefined) ??
        ('date' in mutation ? mutation.date : undefined) ??
        spaceSnapshotRef.current?.date;
      if (
        !sendCommand({
          kind: 'space_mutate',
          mutation,
          snapshotDate: inferredDate,
        })
      ) {
        return Promise.resolve(false);
      }
      return new Promise<boolean>((resolve) => {
        const timer = window.setTimeout(() => {
          const idx = pendingMutationsRef.current.indexOf(wrapped);
          if (idx !== -1) pendingMutationsRef.current.splice(idx, 1);
          resolve(false);
        }, 8000);
        const wrapped = (ok: boolean) => {
          window.clearTimeout(timer);
          resolve(ok);
        };
        pendingMutationsRef.current.push(wrapped);
      });
    },
    [sendCommand],
  );

  const waitForNextSpaceUpdate = useCallback((): Promise<void> => {
    return new Promise<void>((resolve) => {
      const timer = window.setTimeout(() => {
        const idx = pendingSpaceResolversRef.current.indexOf(wrapped);
        if (idx !== -1) pendingSpaceResolversRef.current.splice(idx, 1);
        resolve();
      }, 10_000);
      const wrapped = () => {
        window.clearTimeout(timer);
        resolve();
      };
      pendingSpaceResolversRef.current.push(wrapped);
    });
  }, []);

  const refreshWeather = useCallback(
    async (force = false): Promise<void> => {
      setWeatherLoading(true);
      setWeatherError(null);
      if (!sendCommand({ kind: 'space_refresh_weather', force })) {
        setWeatherLoading(false);
        setWeatherError('Not connected to local bridge.');
        return;
      }
      await waitForNextSpaceUpdate();
      setWeatherLoading(false);
    },
    [sendCommand, waitForNextSpaceUpdate],
  );

  const refreshNews = useCallback(
    async (force = false): Promise<void> => {
      setNewsLoading(true);
      setNewsNotice(null);
      if (!sendCommand({ kind: 'space_refresh_news', force })) {
        setNewsLoading(false);
        setNewsNotice('Not connected to local bridge.');
        return;
      }
      await waitForNextSpaceUpdate();
      setNewsLoading(false);
    },
    [sendCommand, waitForNextSpaceUpdate],
  );

  const syncCalendar = useCallback(
    (date?: string) => {
      sendCommand({ kind: 'space_sync_calendar', date: date ?? spaceSnapshotRef.current?.date });
    },
    [sendCommand],
  );

  const syncCalendarRange = useCallback(
    (startDate: string, endDate: string) => {
      sendCommand({ kind: 'space_sync_calendar_range', startDate, endDate });
    },
    [sendCommand],
  );

  const geocodeCity = useCallback(
    (rawQuery: string): Promise<readonly GeocodedCity[]> => {
      const query = rawQuery.trim();
      if (!query) return Promise.resolve([]);
      if (!sendCommand({ kind: 'space_geocode_city', query })) {
        return Promise.resolve([]);
      }
      return new Promise<readonly GeocodedCity[]>((resolve) => {
        const timer = window.setTimeout(() => {
          const list = pendingGeocodeRef.current.get(query);
          if (list) {
            const next = list.filter((fn) => fn !== wrapped);
            if (next.length === 0) pendingGeocodeRef.current.delete(query);
            else pendingGeocodeRef.current.set(query, next);
          }
          resolve([]);
        }, 8000);
        const wrapped = (results: readonly GeocodedCity[]) => {
          window.clearTimeout(timer);
          resolve(results);
        };
        const existing = pendingGeocodeRef.current.get(query) ?? [];
        existing.push(wrapped);
        pendingGeocodeRef.current.set(query, existing);
      });
    },
    [sendCommand],
  );

  const loadSpaceDate = useCallback(
    (date?: string) => {
      sendCommand({ kind: 'space_get_snapshot', date });
    },
    [sendCommand],
  );

  const loadSpaceRange = useCallback(
    (startDate: string, endDate: string) => {
      sendCommand({ kind: 'space_get_range', startDate, endDate });
    },
    [sendCommand],
  );

  const importLegacySpace = useCallback(() => {
    setSpaceImportMessage(null);
    sendCommand({ kind: 'space_import_legacy' });
  }, [sendCommand]);

  const dismissReminderToast = useCallback(
    (key: string) => {
      const target = reminderToastsRef.current.find((r) => r.key === key);
      const occurrenceKey = target?.occurrenceKey;
      // Record only the checkpoint key so dismissing 30m does not suppress 15m/Now speech later.
      dismissedReminderIdsRef.current.add(key);
      while (dismissedReminderIdsRef.current.size > 100) {
        const oldest = dismissedReminderIdsRef.current.values().next().value;
        if (oldest === undefined) break;
        dismissedReminderIdsRef.current.delete(oldest);
      }
      setReminderToasts((prev) =>
        prev.filter((r) => r.key !== key && (!occurrenceKey || r.occurrenceKey !== occurrenceKey)),
      );
      sendCommand({
        kind: 'space_dismiss_reminder',
        key,
        ...(occurrenceKey ? { occurrenceKey } : {}),
      });
    },
    [sendCommand],
  );

  const saveReminderSettings = useCallback(
    (patch: Partial<ReminderSettings>) => {
      sendCommand({ kind: 'space_save_reminder_settings', patch });
    },
    [sendCommand],
  );

  const setCalendarNotification = useCallback(
    (eventId: string, startIso: string, notification: TimedItemNotification | null) => {
      const key = `${eventId.trim()}:${startIso.trim()}`;
      setCalendarNotifications((prev) => {
        const next = { ...prev };
        if (notification === null) {
          delete next[key];
        } else {
          next[key] = {
            eventId: eventId.trim(),
            startIso: startIso.trim(),
            notification,
            updatedAt: new Date().toISOString(),
          };
        }
        return next;
      });
      sendCommand({
        kind: 'space_set_calendar_notification',
        eventId,
        startIso,
        notification,
      });
    },
    [sendCommand],
  );

  const createCalendarEvent = useCallback(
    (input: CalendarEventCreatePayload) => {
      sendCommand({ kind: 'space_create_calendar_event', ...input });
    },
    [sendCommand],
  );

  const updateCalendarEvent = useCallback(
    (input: CalendarEventUpdatePayload) => {
      sendCommand({ kind: 'space_update_calendar_event', ...input });
    },
    [sendCommand],
  );

  const deleteCalendarEvent = useCallback(
    (eventId: string, date: string, startIso: string) => {
      sendCommand({ kind: 'space_delete_calendar_event', eventId, date, startIso });
    },
    [sendCommand],
  );

  const setReminderMuted = useCallback(
    (occurrenceKey: string, muted: boolean) => {
      if (muted) {
        dismissedReminderIdsRef.current.add(occurrenceKey);
      } else {
        dismissedReminderIdsRef.current.delete(occurrenceKey);
      }
      setReminderToasts((prev) =>
        prev.map((r) => (r.occurrenceKey === occurrenceKey ? { ...r, mutedConfirmed: muted } : r)),
      );
      sendCommand({ kind: 'space_set_reminder_muted', occurrenceKey, muted });
    },
    [sendCommand],
  );

  const sendTestReminder = useCallback(() => {
    sendCommand({ kind: 'space_test_reminder' });
  }, [sendCommand]);

  const configureCountdown = useCallback(
    (patch: {
      readonly label?: string;
      readonly durationSec?: number;
      readonly windowsPopup?: boolean | null;
      readonly speakInCharacter?: boolean | null;
    }) => {
      sendCommand({ kind: 'clock_countdown_configure', ...patch });
    },
    [sendCommand],
  );

  const controlCountdown = useCallback(
    (action: CountdownControlAction) => {
      sendCommand({ kind: 'clock_countdown_control', action });
    },
    [sendCommand],
  );

  const addCountdownReminder = useCallback(
    (atSec: number, note?: string) => {
      sendCommand({ kind: 'clock_countdown_add_reminder', atSec, ...(note ? { note } : {}) });
    },
    [sendCommand],
  );

  const toggleCountdownReminder = useCallback(
    (id: string, enabled: boolean) => {
      sendCommand({ kind: 'clock_countdown_toggle_reminder', id, enabled });
    },
    [sendCommand],
  );

  const removeCountdownReminder = useCallback(
    (id: string) => {
      sendCommand({ kind: 'clock_countdown_remove_reminder', id });
    },
    [sendCommand],
  );

  const configureStopwatch = useCallback(
    (patch: {
      readonly label?: string;
      readonly windowsPopup?: boolean | null;
      readonly speakInCharacter?: boolean | null;
    }) => {
      sendCommand({ kind: 'clock_stopwatch_configure', ...patch });
    },
    [sendCommand],
  );

  const controlStopwatch = useCallback(
    (action: StopwatchControlAction) => {
      sendCommand({ kind: 'clock_stopwatch_control', action });
    },
    [sendCommand],
  );

  const addStopwatchReminder = useCallback(
    (atSec: number, note?: string) => {
      sendCommand({ kind: 'clock_stopwatch_add_reminder', atSec, ...(note ? { note } : {}) });
    },
    [sendCommand],
  );

  const toggleStopwatchReminder = useCallback(
    (id: string, enabled: boolean) => {
      sendCommand({ kind: 'clock_stopwatch_toggle_reminder', id, enabled });
    },
    [sendCommand],
  );

  const removeStopwatchReminder = useCallback(
    (id: string) => {
      sendCommand({ kind: 'clock_stopwatch_remove_reminder', id });
    },
    [sendCommand],
  );

  const createLoop = useCallback(
    (job: LoopCreateInput) => {
      sendCommand({ kind: 'loop_create', job });
    },
    [sendCommand],
  );

  const updateLoop = useCallback(
    (id: string, patch: AutomationUpdateInput) => {
      sendCommand({ kind: 'loop_update', id, patch });
    },
    [sendCommand],
  );

  const toggleLoop = useCallback(
    (id: string, enabled: boolean) => {
      sendCommand({ kind: 'loop_toggle', id, enabled });
    },
    [sendCommand],
  );

  const runLoopNow = useCallback(
    (id: string) => {
      sendCommand({ kind: 'loop_run_now', id });
    },
    [sendCommand],
  );

  const deleteLoop = useCallback(
    (id: string) => {
      loadedRunIdsRef.current.delete(id);
      setAutomationRunsById((prev) => {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
      sendCommand({ kind: 'loop_delete', id });
    },
    [sendCommand],
  );

  const fetchAutomationRuns = useCallback(async (id: string) => {
    if (typeof fetch !== 'function' || !id) return;
    setAutomationRunsLoading(true);
    try {
      const res = await fetch(`/api/automations/${encodeURIComponent(id)}/runs`);
      if (!res.ok) return;
      const data = (await res.json().catch(() => null)) as { runs?: unknown } | null;
      if (!data || !Array.isArray(data.runs)) return;
      const parsed: AutomationRun[] = [];
      for (const item of data.runs) {
        const result = AutomationRunSchema.safeParse(item);
        if (result.success) parsed.push(result.data);
      }
      loadedRunIdsRef.current.add(id);
      setAutomationRunsById((prev) => ({ ...prev, [id]: parsed }));
    } catch {
      // Ignore offline fetch errors.
    } finally {
      setAutomationRunsLoading(false);
    }
  }, []);
  fetchAutomationRunsRef.current = fetchAutomationRuns;

  const previewMood = useCallback((mood: AvatarMood) => {
    setCompanionMood(mood);
  }, []);

  const pokeZone = useCallback(
    (zone: AvatarClickZone) => {
      if (companionTurnPhaseRef.current === 'thinking') {
        return;
      }
      const activeIdolId =
        companionStateRef.current?.card.idolId ?? settingsRef.current.idolId ?? 'fktn';
      const next = pickNextZoneQuip(
        zone,
        lastQuipIdxRef.current[zone],
        activeIdolId,
        Math.random,
        settingsRef.current.stage.language,
      );
      lastQuipIdxRef.current[zone] = next.index;
      const cue = pickCueFromPool(
        getClickZoneCuesForIdol(activeIdolId, zone),
        lastCueRef.current,
      );
      const mood: AvatarMood =
        zone === 'head' ? 'happy' : cue === 'odoroku' ? 'surprised' : 'happy';
      const baseVoice = ttsConfigRef.current.voice.trim();
      const quipVoice = baseVoice
        ? resolveVoiceVariant(baseVoice, next.emotion, ttsVoicesRef.current)
        : '';
      voiceRef.current?.interrupt();
      setCompanionMood(mood);
      triggerCue(cue);
      setCompanionBubble({
        turnId: `quip-${Date.now()}`,
        spokenPreview: stripIrodoriTags(next.spoken),
        spokenRaw: next.spoken,
        displayText: next.subtitle,
        styleCaption: next.styleCaption,
        voice: quipVoice,
        mood,
      });
      if (quipVoice) {
        voiceRef.current?.enqueue({
          text: next.spoken,
          styleCaption: next.styleCaption,
          voice: quipVoice,
          mood,
        });
      }
    },
    [triggerCue],
  );

  const pokePet = useCallback(() => {
    pokeZone('body');
  }, [pokeZone]);

  const testVoice = useCallback(
    (
      sampleText: string,
      subtitle?: string,
      opts?: { readonly styleCaption?: string; readonly voice?: string },
    ) => {
      const clean = stripIrodoriTags(sampleText);
      voiceRef.current?.interrupt();
      setCompanionMood('happy');
      setCompanionBubble({
        turnId: `test-${Date.now()}`,
        spokenPreview: clean,
        spokenRaw: sampleText,
        displayText: subtitle ?? clean,
        styleCaption: opts?.styleCaption,
        voice: opts?.voice,
        mood: 'happy',
      });
      voiceRef.current?.enqueue({
        text: sampleText,
        styleCaption: opts?.styleCaption,
        voice: opts?.voice,
        mood: 'happy',
      });
    },
    [],
  );

  const subscribeMouth = useCallback((cb: (amount: number, vowel?: MouthVowel) => void) => {
    mouthListenersRef.current.add(cb);
    return () => {
      mouthListenersRef.current.delete(cb);
    };
  }, []);

  const uploadWallpaper = useCallback(
    async (file: File) => {
      const res = await fetch('/api/upload/wallpaper', {
        method: 'POST',
        headers: { 'Content-Type': file.type || 'image/png' },
        body: file,
      });
      if (!res.ok) {
        setErrorBanner('Wallpaper upload failed.');
        return;
      }
      const data = (await res.json()) as { url: string };
      updateSettings({ wallpaper: { ...settingsRef.current.wallpaper, imageUrl: data.url } });
    },
    [updateSettings],
  );

  const uploadAvatar = useCallback(
    async (file: File) => {
      const res = await fetch('/api/upload/avatar', {
        method: 'POST',
        headers: { 'Content-Type': file.type || 'image/png' },
        body: file,
      });
      if (!res.ok) {
        setErrorBanner('Avatar upload failed.');
        return;
      }
      const data = (await res.json()) as { url: string };
      updateSettings({ avatarUrl: data.url });
    },
    [updateSettings],
  );

  const authenticate = useCallback(
    (methodId: string, apiKey?: string) => {
      sendCommand({ kind: 'authenticate', methodId, apiKey });
    },
    [sendCommand],
  );

  const logout = useCallback(() => {
    setMessages([]);
    setTurnState(INITIAL_TURN_STATE);
    sendCommand({ kind: 'logout' });
  }, [sendCommand]);

  const retryConnect = useCallback(() => {
    sendCommand({ kind: 'retry_connect' });
  }, [sendCommand]);

  const saveWorkspaceOAuthClient = useCallback(
    (clientId: string, clientSecret: string) => {
      sendCommand({ kind: 'workspace_save_oauth_client', clientId, clientSecret });
    },
    [sendCommand],
  );

  const importWorkspaceOAuthJson = useCallback(
    (rawJson: string) => {
      sendCommand({ kind: 'workspace_import_oauth_json', rawJson });
    },
    [sendCommand],
  );

  const clearWorkspaceOAuthClient = useCallback(() => {
    sendCommand({ kind: 'workspace_clear_oauth_client' });
  }, [sendCommand]);

  const connectWorkspaceServices = useCallback(
    (services: readonly WorkspaceServiceId[]) => {
      sendCommand({ kind: 'workspace_connect', services: [...services] });
    },
    [sendCommand],
  );

  const disconnectWorkspace = useCallback(
    (service?: WorkspaceServiceId) => {
      sendCommand({ kind: 'workspace_disconnect', service });
    },
    [sendCommand],
  );

  const testWorkspaceService = useCallback(
    (service: WorkspaceServiceId) => {
      sendCommand({ kind: 'workspace_test', service });
    },
    [sendCommand],
  );

  const refreshCliPlugins = useCallback(() => {
    sendCommand({ kind: 'plugins_refresh' });
  }, [sendCommand]);

  const toggleCliPlugin = useCallback(
    (name: string, enabled: boolean) => {
      sendCommand({ kind: 'plugin_toggle', name, enabled });
    },
    [sendCommand],
  );

  const installCliPlugin = useCallback(
    (target: string) => {
      sendCommand({ kind: 'plugin_install', target });
    },
    [sendCommand],
  );

  return {
    connected,
    statusMessage,
    tierName,
    sessionId,
    currentModel,
    models,
    currentThoughtLevel,
    thoughtLevels,
    sessions,
    capabilities,
    canLogout,
    contextUsage,
    quota,
    refreshingQuota,
    authPrompt,
    setupPrompt,
    turnState,
    channelPermissions,
    companionPendingPermission,
    messages,
    subtitle: companionBubble.displayText,
    loops,
    automationRunsById,
    automationRunsLoading,
    reminderToasts,
    reminderSettings,
    mutedReminderKeys,
    calendarNotifications,
    workspace,
    cliPlugins,
    pluginsBusy,
    settings,
    errorBanner,
    companionTurnPhase,
    companionMood,
    companionCue,
    mouthProfileHint,
    companionState,
    companionBubble,
    companionBubbleVisible,
    activeReaction: visibleActiveReaction,
    celebrationPulse,
    companionError,
    gakumasCatalog,
    rendererFallbackReason,
    gakumasCache,
    gakumasCacheBusy,
    ttsConfig,
    ttsHealth,
    ttsProcess,
    ttsVoices,
    ttsError,
    ttsBusy,
    spaceSnapshot,
    todaySpaceDay,
    spaceDaysByDate,
    hasLegacySpaceData,
    weatherLoading,
    weatherError,
    newsLoading,
    newsNotice,
    spaceImportMessage,
    updateSettings,
    updateStage,
    resetSettings,
    toggleMute,
    clearErrorBanner,
    sendPrompt,
    bargeInStop,
    answerPermission,
    updateChannelPermissions,
    setModel,
    setThoughtLevel,
    startNewSession,
    loadSession,
    renameSession,
    deleteSession,
    refreshQuota,
    sendCompanionPrompt,
    cancelCompanion,
    replayCompanionBubble,
    setCompanionBubblePaused,
    dismissActiveReaction,
    replayCompanionText,
    saveCard,
    selectCard,
    selectIdol,
    savePersona,
    upsertMemory,
    deleteMemory,
    saveCompanionConfig,
    editSummary,
    rollbackCompanion,
    importCard,
    createSlot,
    switchSlot,
    deleteSlot,
    openCompanionConversation,
    fetchCompanionConversations,
    fetchCompanionHistory,
    rotateCompanionSession,
    updateTtsConfig,
    refreshTtsHealth,
    refreshTtsVoices,
    refreshTtsProcess,
    startTtsServer,
    stopTtsServer,
    restartTtsServer,
    mutateSpace,
    refreshWeather,
    refreshNews,
    syncCalendar,
    syncCalendarRange,
    geocodeCity,
    loadSpaceDate,
    loadSpaceRange,
    importLegacySpace,
    dismissReminderToast,
    saveReminderSettings,
    setCalendarNotification,
    createCalendarEvent,
    updateCalendarEvent,
    deleteCalendarEvent,
    setReminderMuted,
    sendTestReminder,
    clockState,
    clockOffsetMs,
    configureCountdown,
    controlCountdown,
    addCountdownReminder,
    toggleCountdownReminder,
    removeCountdownReminder,
    configureStopwatch,
    controlStopwatch,
    addStopwatchReminder,
    toggleStopwatchReminder,
    removeStopwatchReminder,
    createLoop,
    updateLoop,
    toggleLoop,
    runLoopNow,
    deleteLoop,
    fetchAutomationRuns,
    previewMood,
    triggerCue,
    pokePet,
    pokeZone,
    setGakumasCatalog,
    handleRendererFallback,
    clearRendererFallback,
    refreshGakumasCache,
    prefetchGakumasStarter,
    clearGakumasCache,
    testVoice,
    subscribeMouth,
    uploadWallpaper,
    uploadAvatar,
    authenticate,
    logout,
    retryConnect,
    saveWorkspaceOAuthClient,
    importWorkspaceOAuthJson,
    clearWorkspaceOAuthClient,
    connectWorkspaceServices,
    disconnectWorkspace,
    testWorkspaceService,
    refreshCliPlugins,
    toggleCliPlugin,
    installCliPlugin,
  };
}
