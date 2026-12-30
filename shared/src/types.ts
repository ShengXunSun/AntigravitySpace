import { z } from 'zod';
import {
  GeocodedCitySchema,
  LocalDateSchema,
  LocalTimeSchema,
  SpaceMutationSchema,
  SpaceRangeSnapshotSchema,
  SpaceSnapshotSchema,
} from '@daily-space/core/schema';
import {
  CalendarNotificationsMapSchema,
  DEFAULT_REMINDER_LEAD_MINUTES,
  TimedItemNotificationSchema,
  TimedItemSpeechModeSchema,
} from './notifications.js';
import {
  ClockReminderInputSchema,
  ClockSnapshotSchema,
  CountdownControlActionSchema,
  MAX_CLOCK_SECONDS,
  StopwatchControlActionSchema,
} from './clock.js';
import {
  AutomationCreateInputSchema,
  AutomationJobSchema,
  AutomationRunnerSchema,
  AutomationUpdateInputSchema,
} from './automations.js';
import { CompanionCueSchema, CompanionCueSourceSchema } from './cues.js';

export const ChatChannelSchema = z.enum(['gemini', 'companion']);
export type ChatChannel = z.infer<typeof ChatChannelSchema>;

export const AvatarMoodSchema = z.enum([
  'neutral',
  'happy',
  'thinking',
  'surprised',
  'apologetic',
]);
export type AvatarMood = z.infer<typeof AvatarMoodSchema>;

export const MouthVowelSchema = z.enum(['aa', 'ih', 'ou', 'ee', 'oh']);
export type MouthVowel = z.infer<typeof MouthVowelSchema>;

export const TurnPhaseSchema = z.enum([
  'idle',
  'thinking',
  'awaiting_permission',
  'speaking',
]);
export type TurnPhase = z.infer<typeof TurnPhaseSchema>;

export const LayoutPresetSchema = z.enum(['stage', 'split', 'compact']);
export type LayoutPreset = z.infer<typeof LayoutPresetSchema>;

export const TtsProviderSchema = z.enum(['irodori_http', 'off']);
export type TtsProvider = z.infer<typeof TtsProviderSchema>;

export const TtsBackendSchema = z.enum(['speech_cpp', 'irodori_server']);
export type TtsBackend = z.infer<typeof TtsBackendSchema>;

export const TtsCfgGuidanceModeSchema = z.enum(['independent', 'alternating']);
export type TtsCfgGuidanceMode = z.infer<typeof TtsCfgGuidanceModeSchema>;

export const DEFAULT_TTS_TUNING = {
  steps: 64,
  cfgGuidanceMode: 'alternating' as TtsCfgGuidanceMode,
  cfgScaleText: 2.4,
  cfgScaleSpeaker: 3.6,
  cfgScaleInstructions: 2.5,
  cfgScaleTag: 2.5,
  truncationFactor: 0.85,
  keepTail: true,
} as const;

export const IrodoriTtsConfigSchema = z.object({
  provider: TtsProviderSchema,
  backend: TtsBackendSchema.default('speech_cpp'),
  endpointUrl: z.string().trim().min(1).max(200),
  serverDir: z.string().max(400).default(''),
  modelFile: z.string().trim().max(200).default('Irodori-TTS-1.3B-v5-F16.gguf'),
  device: z.string().trim().min(1).max(60).default('auto'),
  steps: z.number().int().min(1).max(100).default(DEFAULT_TTS_TUNING.steps),
  cfgGuidanceMode: TtsCfgGuidanceModeSchema.default(DEFAULT_TTS_TUNING.cfgGuidanceMode),
  cfgScaleText: z.number().min(0).max(10).default(DEFAULT_TTS_TUNING.cfgScaleText),
  cfgScaleSpeaker: z.number().min(0).max(10).default(DEFAULT_TTS_TUNING.cfgScaleSpeaker),
  cfgScaleInstructions: z.number().min(0).max(10).default(DEFAULT_TTS_TUNING.cfgScaleInstructions),
  cfgScaleTag: z.number().min(0).max(10).default(DEFAULT_TTS_TUNING.cfgScaleTag),
  truncationFactor: z.number().min(0.1).max(2.0).default(DEFAULT_TTS_TUNING.truncationFactor),
  keepTail: z.boolean().default(DEFAULT_TTS_TUNING.keepTail),
  autoStart: z.boolean().default(true),
  model: z.string().trim().min(1).max(120),
  voice: z.string().trim().max(120),
  responseFormat: z.literal('wav'),
  streamSse: z.boolean(),
  speed: z.number().min(0.25).max(4.0),
  muted: z.boolean(),
  volume: z.number().min(0).max(1),
  hasApiKey: z.boolean(),
});
export type IrodoriTtsConfig = z.infer<typeof IrodoriTtsConfigSchema>;

export const IrodoriProcessStateSchema = z.enum([
  'not_installed',
  'stopped',
  'starting',
  'ready',
  'stopping',
  'error',
]);
export type IrodoriProcessState = z.infer<typeof IrodoriProcessStateSchema>;

export const IrodoriProcessStatusSchema = z.object({
  state: IrodoriProcessStateSchema,
  backend: TtsBackendSchema,
  pid: z.number().nullable(),
  serverDir: z.string(),
  installed: z.boolean(),
  hasKotoneVoice: z.boolean(),
  voiceCount: z.number().int().min(0).optional(),
  availableModels: z.array(z.string()),
  servedModelId: z.string().nullable(),
  autoStart: z.boolean(),
  lastError: z.string().nullable(),
  logs: z.array(z.string()),
});
export type IrodoriProcessStatus = z.infer<typeof IrodoriProcessStatusSchema>;

export const TtsHealthSchema = z.object({
  ok: z.boolean(),
  status: z.number().int(),
  endpointUrl: z.string(),
  detail: z.string(),
});
export type TtsHealth = z.infer<typeof TtsHealthSchema>;

export const DEFAULT_BUBBLE_AUTO_HIDE_MS = 5_000;
export const MIN_BUBBLE_AUTO_HIDE_MS = 0;
export const MAX_BUBBLE_AUTO_HIDE_MS = 600_000;

export function clampBubbleAutoHideMs(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_BUBBLE_AUTO_HIDE_MS;
  }
  return Math.max(MIN_BUBBLE_AUTO_HIDE_MS, Math.min(MAX_BUBBLE_AUTO_HIDE_MS, Math.round(value)));
}

export const UiLanguageSchema = z.enum(['en', 'zh']);
export type UiLanguage = z.infer<typeof UiLanguageSchema>;

export const StageConfigSchema = z.object({
  viewMode: z.enum(['stage', 'grid']),
  lighting: z.enum(['auto', 'day', 'night']),
  language: UiLanguageSchema.default('en'),
  showClockSeconds: z.boolean(),
  showSubtitles: z.boolean(),
  showPetHint: z.boolean(),
  bubbleAutoHideMs: z
    .number()
    .int()
    .min(MIN_BUBBLE_AUTO_HIDE_MS)
    .max(MAX_BUBBLE_AUTO_HIDE_MS)
    .default(DEFAULT_BUBBLE_AUTO_HIDE_MS),
});
export type StageConfig = z.infer<typeof StageConfigSchema>;

export const ModelOptionSchema = z.object({
  value: z.string(),
  name: z.string(),
});
export type ModelOption = z.infer<typeof ModelOptionSchema>;

export const AuthMethodSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional(),
});
export type AuthMethod = z.infer<typeof AuthMethodSchema>;

export const SessionSummarySchema = z.object({
  sessionId: z.string(),
  title: z.string(),
  updatedAt: z.string().optional(),
  cwd: z.string().optional(),
});
export type SessionSummary = z.infer<typeof SessionSummarySchema>;

export const HistoryMessageSchema = z.object({
  id: z.string(),
  role: z.enum(['user', 'assistant']),
  text: z.string(),
});
export type HistoryMessage = z.infer<typeof HistoryMessageSchema>;

export const DEFAULT_CONTEXT_WINDOW_TOKENS = 512_000;
export const MAX_ANTIGRAVITY_CONTEXT_WINDOW_TOKENS = 512_000;

export function normalizeContextWindowSize(reportedSize?: number | null): number {
  if (typeof reportedSize !== 'number' || !Number.isFinite(reportedSize) || reportedSize <= 0) {
    return DEFAULT_CONTEXT_WINDOW_TOKENS;
  }
  return Math.min(Math.trunc(reportedSize), MAX_ANTIGRAVITY_CONTEXT_WINDOW_TOKENS);
}

export const ContextUsageSchema = z.object({
  used: z.number(),
  size: z.number(),
  inputTokens: z.number(),
  outputTokens: z.number(),
  cachedReadTokens: z.number(),
  cachedWriteTokens: z.number(),
  thoughtTokens: z.number(),
  totalTokens: z.number(),
  cacheHitRate: z.number(),
  outputTokensPerSec: z.number(),
  turnCount: z.number(),
  sessionTotalTokens: z.number(),
});
export type ContextUsage = z.infer<typeof ContextUsageSchema>;

export const QuotaBucketSchema = z.object({
  id: z.string(),
  name: z.string(),
  window: z.string(),
  remainingFraction: z.number(),
  resetTime: z.string(),
  description: z.string().optional(),
});
export type QuotaBucket = z.infer<typeof QuotaBucketSchema>;

export const QuotaGroupSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
  buckets: z.array(QuotaBucketSchema),
});
export type QuotaGroup = z.infer<typeof QuotaGroupSchema>;

export const PlanQuotaSchema = z.object({
  available: z.boolean(),
  fetchedAt: z.string(),
  note: z.string().optional(),
  groups: z.array(QuotaGroupSchema),
});
export type PlanQuota = z.infer<typeof PlanQuotaSchema>;

export const PermissionOptionSchema = z.object({
  optionId: z.string(),
  name: z.string(),
  kind: z.string().optional(),
});
export type PermissionOption = z.infer<typeof PermissionOptionSchema>;

export const DEFAULT_AGENT_MODEL = 'gemini-4-hydrogen';
export const DEFAULT_THOUGHT_LEVEL = 'low';

export const AgentModelPrefsSchema = z.object({
  geminiModel: z.string().trim().min(1).max(160).default(DEFAULT_AGENT_MODEL),
  geminiThoughtLevel: z.string().trim().min(1).max(60).default(DEFAULT_THOUGHT_LEVEL),
});
export type AgentModelPrefs = z.infer<typeof AgentModelPrefsSchema>;

export const ReminderSourceSchema = z.enum(['calendar', 'block', 'automation', 'clock']);
export type ReminderSource = z.infer<typeof ReminderSourceSchema>;

export const ReminderSpeechModeSchema = TimedItemSpeechModeSchema;
export type ReminderSpeechMode = z.infer<typeof ReminderSpeechModeSchema>;

export const ReminderDismissReasonSchema = z.enum(['dismiss', 'mute', 'open']);
export type ReminderDismissReason = z.infer<typeof ReminderDismissReasonSchema>;

export const ScheduleReactionActionSchema = z.enum(['active', 'done', 'skipped']);
export type ScheduleReactionAction = z.infer<typeof ScheduleReactionActionSchema>;

export const GoalReactionActionSchema = z.enum(['goal_done', 'goal_future']);
export type GoalReactionAction = z.infer<typeof GoalReactionActionSchema>;

export const CompanionReactionSourceSchema = z.enum([
  'schedule_status',
  'goal_action',
  'clock_start',
]);
export type CompanionReactionSource = z.infer<typeof CompanionReactionSourceSchema>;

export const CompanionReactionActionSchema = z.enum([
  'active',
  'done',
  'skipped',
  'goal_done',
  'goal_future',
  'clock_countdown_start',
  'clock_stopwatch_start',
]);
export type CompanionReactionAction = z.infer<typeof CompanionReactionActionSchema>;

export const ReminderSettingsSchema = z.object({
  enabled: z.boolean().default(true),
  calendarEnabled: z.boolean().default(true),
  blocksEnabled: z.boolean().default(true),
  automationsEnabled: z.boolean().default(true),
  clockEnabled: z.boolean().default(true),
  scheduleReactionsEnabled: z.boolean().default(true),
  leadMinutes: z.array(z.number().int().min(0).max(120)).default([...DEFAULT_REMINDER_LEAD_MINUTES]),
  windowsPopup: z.boolean().default(true),
  speakInCharacter: z.boolean().default(true),
  speechMode: ReminderSpeechModeSchema.default('llm'),
  syncIntervalMinutes: z.number().int().min(1).max(60).default(5),
});
export type ReminderSettings = z.infer<typeof ReminderSettingsSchema>;

export const DEFAULT_REMINDER_SETTINGS: ReminderSettings = {
  enabled: true,
  calendarEnabled: true,
  blocksEnabled: true,
  automationsEnabled: true,
  clockEnabled: true,
  scheduleReactionsEnabled: true,
  leadMinutes: [...DEFAULT_REMINDER_LEAD_MINUTES],
  windowsPopup: true,
  speakInCharacter: true,
  speechMode: 'llm',
  syncIntervalMinutes: 5,
};

export function makeCalendarOccurrenceKey(date: string, eventId: string, startIso: string): string {
  return `${date}:gcal:${eventId}:${startIso}`;
}

export function makeBlockOccurrenceKey(date: string, blockId: string, startTime: string): string {
  return `${date}:block:${blockId}:${startTime}`;
}

export function makeAutomationOccurrenceKey(jobId: string): string {
  return `auto:${jobId}`;
}

export const ChannelPermissionsSchema = z.object({
  geminiTurbo: z.boolean().default(false),
  companionTurbo: z.boolean().default(false),
});
export type ChannelPermissions = z.infer<typeof ChannelPermissionsSchema>;

export const PermissionRequestSchema = z.object({
  requestId: z.string(),
  channel: ChatChannelSchema.optional(),
  title: z.string(),
  description: z.string(),
  options: z.array(PermissionOptionSchema).min(1),
});
export type PermissionRequest = z.infer<typeof PermissionRequestSchema>;

export const LoopJobSchema = AutomationJobSchema;
export type LoopJob = z.infer<typeof LoopJobSchema>;

export const LoopCreateInputSchema = AutomationCreateInputSchema;
export type LoopCreateInput = z.infer<typeof LoopCreateInputSchema>;

export const WorkspaceServiceIdSchema = z.enum([
  'gmail',
  'gcalendar',
  'gdrive',
  'gdocs',
  'gsheets',
]);
export type WorkspaceServiceId = z.infer<typeof WorkspaceServiceIdSchema>;

export const WorkspaceServiceStateSchema = z.object({
  id: WorkspaceServiceIdSchema,
  name: z.string(),
  description: z.string(),
  connected: z.boolean(),
  email: z.string().nullable(),
  lastTestOk: z.boolean().nullable().optional(),
  lastTestMessage: z.string().optional(),
});
export type WorkspaceServiceState = z.infer<typeof WorkspaceServiceStateSchema>;

export const WorkspaceStatusSchema = z.object({
  hasOAuthClient: z.boolean(),
  clientIdPreview: z.string(),
  accountEmail: z.string().nullable(),
  oauthInProgress: z.boolean(),
  authUrl: z.string().nullable(),
  lastError: z.string().nullable(),
  services: z.array(WorkspaceServiceStateSchema),
});
export type WorkspaceStatus = z.infer<typeof WorkspaceStatusSchema>;

export const CliPluginSummarySchema = z.object({
  name: z.string(),
  enabled: z.boolean(),
  version: z.string(),
  source: z.string().optional(),
  skillCount: z.number(),
  mcpCount: z.number(),
});
export type CliPluginSummary = z.infer<typeof CliPluginSummarySchema>;

export const CharacterProfileSchema = z.object({
  id: z.string().trim().min(1).max(100),
  name: z.string().trim().min(1).max(100),
  idolId: z.string().trim().max(32).optional(),
  voiceId: z.string().trim().max(120).nullable().optional(),
  description: z.string().max(24_000),
  personality: z.string().max(12_000),
  scenario: z.string().max(12_000),
  firstMessage: z.string().max(8000),
  messageExample: z.string().max(16_000),
  systemPrompt: z.string().max(12_000),
  postHistoryInstructions: z.string().max(8000),
  authorsNote: z.string().max(4000),
  authorsNoteEnabled: z.boolean(),
  updatedAt: z.string(),
});
export type CharacterProfile = z.infer<typeof CharacterProfileSchema>;

export const UserPersonaSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().max(4000),
  updatedAt: z.string(),
});
export type UserPersona = z.infer<typeof UserPersonaSchema>;

export const MemoryEntrySchema = z.object({
  id: z.string().trim().min(1).max(120),
  title: z.string().trim().min(1).max(120),
  content: z.string().max(8000),
  constant: z.boolean(),
  keys: z.array(z.string().max(120)).max(40),
  secondaryKeys: z.array(z.string().max(120)).max(40),
  enabled: z.boolean(),
  order: z.number(),
  scanDepth: z.number().int().min(1).max(20).optional(),
  updatedAt: z.string(),
});
export type MemoryEntry = z.infer<typeof MemoryEntrySchema>;

export const ALLOWED_CHAT_IMAGE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
] as const;

export const MAX_CHAT_IMAGES_PER_MESSAGE = 4;
export const MAX_CHAT_IMAGE_BASE64_LEN = 11_000_000;
export const MAX_CHAT_THUMBNAIL_DATA_URL_LEN = 120_000;

export const ChatImageMimeTypeSchema = z.enum(ALLOWED_CHAT_IMAGE_MIME_TYPES);
export type ChatImageMimeType = z.infer<typeof ChatImageMimeTypeSchema>;

const THUMBNAIL_DATA_URL_RE = /^data:image\/(webp|jpeg|png|gif);base64,[A-Za-z0-9+/=]+$/;

export const StoredImageThumbnailSchema = z.object({
  name: z.string().trim().max(160),
  mimeType: ChatImageMimeTypeSchema,
  thumbnailDataUrl: z
    .string()
    .max(MAX_CHAT_THUMBNAIL_DATA_URL_LEN)
    .regex(THUMBNAIL_DATA_URL_RE, 'Invalid image thumbnail data URL'),
  width: z.number().int().min(1).max(16_384).optional(),
  height: z.number().int().min(1).max(16_384).optional(),
});
export type StoredImageThumbnail = z.infer<typeof StoredImageThumbnailSchema>;

export const ChatImageAttachmentSchema = z.object({
  id: z.string().trim().min(1).max(120).optional(),
  name: z.string().trim().max(160).default('image.png'),
  mimeType: ChatImageMimeTypeSchema,
  data: z.string().min(4).max(MAX_CHAT_IMAGE_BASE64_LEN),
  thumbnailDataUrl: z
    .string()
    .max(MAX_CHAT_THUMBNAIL_DATA_URL_LEN)
    .regex(THUMBNAIL_DATA_URL_RE, 'Invalid image thumbnail data URL')
    .optional(),
  width: z.number().int().min(1).max(16_384).optional(),
  height: z.number().int().min(1).max(16_384).optional(),
});
export type ChatImageAttachment = z.infer<typeof ChatImageAttachmentSchema>;

export const CompanionTurnSchema = z.object({
  turnId: z.string(),
  index: z.number().int().min(1),
  createdAt: z.string(),
  userName: z.string(),
  userMessage: z.string(),
  images: z.array(StoredImageThumbnailSchema).max(MAX_CHAT_IMAGES_PER_MESSAGE).optional(),
  spokenText: z.string(),
  displayText: z.string(),
  mood: AvatarMoodSchema,
  memorySummary: z.string().optional(),
  model: z.string().max(160).optional(),
});
export type CompanionTurn = z.infer<typeof CompanionTurnSchema>;

export const CompanionSlotSummarySchema = z.object({
  slotId: z.string(),
  storyKey: z.string(),
  label: z.string(),
  turnCount: z.number().int().min(0),
  updatedAt: z.string(),
  preview: z.string().max(240).optional(),
});
export type CompanionSlotSummary = z.infer<typeof CompanionSlotSummarySchema>;

export const CompanionConversationSummarySchema = z.object({
  cardId: z.string(),
  cardName: z.string(),
  shortName: z.string(),
  idolId: z.string().nullable(),
  hasVoiceSample: z.boolean(),
  slots: z.array(CompanionSlotSummarySchema),
  totalTurns: z.number().int().min(0),
  updatedAt: z.string(),
});
export type CompanionConversationSummary = z.infer<typeof CompanionConversationSummarySchema>;

export const CompanionHistoryPageSchema = z.object({
  cardId: z.string(),
  slotId: z.string(),
  turns: z.array(CompanionTurnSchema),
  totalTurns: z.number().int().min(0),
  matchedTurns: z.number().int().min(0),
  hasMore: z.boolean(),
});
export type CompanionHistoryPage = z.infer<typeof CompanionHistoryPageSchema>;

export const CompanionMemoryConfigSchema = z.object({
  recentFullFloors: z.number().int().min(1).max(200),
  summaryLengthHint: z.number().int().min(50).max(800),
  maxResumeTokens: z.number().int().min(1000).max(200_000),
  cooldownTurns: z.number().int().min(0).max(200),
  anchorRefreshInterval: z.number().int().min(1).max(100),
  rotateAtContextRatio: z.number().min(0.1).max(0.95),
  rotateEveryTurns: z.number().int().min(2).max(500),
  lorebookTokenBudget: z.number().int().min(256).max(32_000),
  replyLanguage: z.enum(['ja_with_subtitle', 'ja_only']),
  subtitleLanguage: z.enum(['en', 'zh']),
  model: z.string().trim().min(1).max(160).optional(),
  thoughtLevel: z.string().trim().min(1).max(60).optional(),
});
export type CompanionMemoryConfig = z.infer<typeof CompanionMemoryConfigSchema>;

export const CompanionLiveStateSchema = z.object({
  location: z.string().max(120),
  mood: AvatarMoodSchema,
  outfit: z.string().max(200),
  summary: z.string().max(800),
});
export type CompanionLiveState = z.infer<typeof CompanionLiveStateSchema>;

export const CompanionStateSnapshotSchema = z.object({
  card: CharacterProfileSchema,
  cards: z.array(CharacterProfileSchema),
  persona: UserPersonaSchema,
  memories: z.array(MemoryEntrySchema),
  config: CompanionMemoryConfigSchema,
  liveState: CompanionLiveStateSchema,
  activeSlotId: z.string(),
  slots: z.array(CompanionSlotSummarySchema),
  turns: z.array(CompanionTurnSchema),
  totalTurns: z.number().int().min(0),
  turnsSinceRotation: z.number().int().min(0),
  contextUsed: z.number().min(0),
  contextSize: z.number().min(1),
  contextRatio: z.number().min(0).max(1),
});
export type CompanionStateSnapshot = z.infer<typeof CompanionStateSnapshotSchema>;

export const ClientCommandSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('prompt'),
    text: z.string().trim().max(200_000),
    images: z.array(ChatImageAttachmentSchema).max(MAX_CHAT_IMAGES_PER_MESSAGE).optional(),
  }),
  z.object({
    kind: z.literal('cancel'),
  }),
  z.object({
    kind: z.literal('companion_prompt'),
    text: z.string().trim().max(200_000),
    images: z.array(ChatImageAttachmentSchema).max(MAX_CHAT_IMAGES_PER_MESSAGE).optional(),
  }),
  z.object({
    kind: z.literal('companion_cancel'),
  }),
  z.object({
    kind: z.literal('companion_get_state'),
  }),
  z.object({
    kind: z.literal('companion_save_card'),
    card: CharacterProfileSchema,
  }),
  z.object({
    kind: z.literal('companion_select_card'),
    cardId: z.string().trim().min(1),
  }),
  z.object({
    kind: z.literal('companion_save_persona'),
    persona: UserPersonaSchema,
  }),
  z.object({
    kind: z.literal('companion_upsert_memory'),
    entry: MemoryEntrySchema,
  }),
  z.object({
    kind: z.literal('companion_delete_memory'),
    id: z.string().trim().min(1),
  }),
  z.object({
    kind: z.literal('companion_save_config'),
    patch: CompanionMemoryConfigSchema.partial(),
  }),
  z.object({
    kind: z.literal('companion_edit_summary'),
    turnId: z.string().trim().min(1),
    summary: z.string().max(1000),
    cardId: z.string().trim().min(1).max(120).optional(),
    slotId: z.string().trim().min(1).max(120).optional(),
  }),
  z.object({
    kind: z.literal('companion_rollback'),
    turnId: z.string().trim().min(1),
    inclusive: z.boolean(),
    cardId: z.string().trim().min(1).max(120).optional(),
    slotId: z.string().trim().min(1).max(120).optional(),
  }),
  z.object({
    kind: z.literal('companion_import_card'),
    format: z.enum(['json', 'png_base64']),
    payload: z.string().min(2).max(14_000_000),
    fallbackName: z.string().max(100).optional(),
  }),
  z.object({
    kind: z.literal('companion_create_slot'),
    cardId: z.string().trim().min(1).max(120).optional(),
    activate: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal('companion_switch_slot'),
    slotId: z.string().trim().min(1),
    cardId: z.string().trim().min(1).max(120).optional(),
  }),
  z.object({
    kind: z.literal('companion_delete_slot'),
    slotId: z.string().trim().min(1),
    cardId: z.string().trim().min(1).max(120).optional(),
  }),
  z.object({
    kind: z.literal('companion_rotate_session'),
  }),
  z.object({
    kind: z.literal('permission_response'),
    requestId: z.string().min(1),
    optionId: z.string().min(1),
  }),
  z.object({
    kind: z.literal('set_channel_permissions'),
    patch: z.object({
      geminiTurbo: z.boolean().optional(),
      companionTurbo: z.boolean().optional(),
    }),
  }),
  z.object({
    kind: z.literal('set_model'),
    model: z.string().min(1),
  }),
  z.object({
    kind: z.literal('set_thought_level'),
    thoughtLevel: z.string().min(1),
  }),
  z.object({
    kind: z.literal('session_new'),
  }),
  z.object({
    kind: z.literal('session_load'),
    sessionId: z.string().min(1),
  }),
  z.object({
    kind: z.literal('session_rename'),
    sessionId: z.string().min(1),
    title: z.string().trim().min(1).max(100),
  }),
  z.object({
    kind: z.literal('session_delete'),
    sessionId: z.string().min(1),
  }),
  z.object({
    kind: z.literal('refresh_quota'),
  }),
  z.object({
    kind: z.literal('loop_create'),
    job: LoopCreateInputSchema,
  }),
  z.object({
    kind: z.literal('loop_update'),
    id: z.string().min(1),
    patch: AutomationUpdateInputSchema,
  }),
  z.object({
    kind: z.literal('loop_toggle'),
    id: z.string().min(1),
    enabled: z.boolean(),
  }),
  z.object({
    kind: z.literal('loop_run_now'),
    id: z.string().min(1),
  }),
  z.object({
    kind: z.literal('loop_delete'),
    id: z.string().min(1),
  }),
  z.object({
    kind: z.literal('authenticate'),
    methodId: z.string().min(1),
    apiKey: z.string().optional(),
  }),
  z.object({
    kind: z.literal('logout'),
  }),
  z.object({
    kind: z.literal('retry_connect'),
  }),
  z.object({
    kind: z.literal('workspace_save_oauth_client'),
    clientId: z.string().trim().min(1),
    clientSecret: z.string().trim().min(1),
  }),
  z.object({
    kind: z.literal('workspace_import_oauth_json'),
    rawJson: z.string().min(2),
  }),
  z.object({
    kind: z.literal('workspace_clear_oauth_client'),
  }),
  z.object({
    kind: z.literal('workspace_connect'),
    services: z.array(WorkspaceServiceIdSchema).min(1),
  }),
  z.object({
    kind: z.literal('workspace_disconnect'),
    service: WorkspaceServiceIdSchema.optional(),
  }),
  z.object({
    kind: z.literal('workspace_test'),
    service: WorkspaceServiceIdSchema,
  }),
  z.object({
    kind: z.literal('plugins_refresh'),
  }),
  z.object({
    kind: z.literal('plugin_toggle'),
    name: z.string().trim().min(1),
    enabled: z.boolean(),
  }),
  z.object({
    kind: z.literal('plugin_install'),
    target: z.string().trim().min(1),
  }),
  z.object({
    kind: z.literal('space_get_snapshot'),
    date: LocalDateSchema.optional(),
  }),
  z.object({
    kind: z.literal('space_get_range'),
    startDate: LocalDateSchema,
    endDate: LocalDateSchema,
  }),
  z.object({
    kind: z.literal('space_mutate'),
    mutation: SpaceMutationSchema,
    snapshotDate: LocalDateSchema.optional(),
  }),
  z.object({
    kind: z.literal('space_refresh_weather'),
    force: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal('space_refresh_news'),
    force: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal('space_sync_calendar'),
    date: LocalDateSchema.optional(),
  }),
  z.object({
    kind: z.literal('space_sync_calendar_range'),
    startDate: LocalDateSchema,
    endDate: LocalDateSchema,
  }),
  z.object({
    kind: z.literal('space_geocode_city'),
    query: z.string().trim().min(1).max(120),
  }),
  z.object({
    kind: z.literal('space_import_legacy'),
  }),
  z.object({
    kind: z.literal('space_save_reminder_settings'),
    patch: ReminderSettingsSchema.partial(),
  }),
  z.object({
    kind: z.literal('space_set_calendar_notification'),
    eventId: z.string().trim().min(1).max(320),
    startIso: z.string().trim().min(1).max(80),
    notification: TimedItemNotificationSchema.nullable(),
  }),
  z.object({
    kind: z.literal('space_create_calendar_event'),
    date: LocalDateSchema,
    summary: z.string().trim().min(1).max(300),
    allDay: z.boolean().optional(),
    startTime: LocalTimeSchema.optional(),
    endTime: LocalTimeSchema.optional(),
    location: z.string().max(500).optional(),
    description: z.string().max(4000).optional(),
    notification: TimedItemNotificationSchema.optional(),
  }),
  z.object({
    kind: z.literal('space_update_calendar_event'),
    eventId: z.string().trim().min(1).max(320),
    originalDate: LocalDateSchema,
    originalStartIso: z.string().trim().min(1).max(80),
    date: LocalDateSchema,
    summary: z.string().trim().min(1).max(300),
    allDay: z.boolean().optional(),
    startTime: LocalTimeSchema.optional(),
    endTime: LocalTimeSchema.optional(),
    location: z.string().max(500).optional(),
    description: z.string().max(4000).optional(),
    notification: TimedItemNotificationSchema.nullable().optional(),
  }),
  z.object({
    kind: z.literal('space_delete_calendar_event'),
    eventId: z.string().trim().min(1).max(320),
    date: LocalDateSchema,
    startIso: z.string().trim().min(1).max(80),
  }),
  z.object({
    kind: z.literal('space_set_reminder_muted'),
    occurrenceKey: z.string().trim().min(1).max(320),
    muted: z.boolean(),
  }),
  z.object({
    kind: z.literal('space_dismiss_reminder'),
    key: z.string().trim().min(1).max(320).optional(),
    occurrenceKey: z.string().trim().min(1).max(320).optional(),
  }),
  z.object({
    kind: z.literal('space_test_reminder'),
  }),
  z.object({
    kind: z.literal('clock_get_state'),
  }),
  z.object({
    kind: z.literal('clock_countdown_configure'),
    label: z.string().max(80).optional(),
    durationSec: z.number().int().min(1).max(MAX_CLOCK_SECONDS).optional(),
    reminders: z.array(ClockReminderInputSchema).max(32).optional(),
    windowsPopup: z.boolean().nullable().optional(),
    speakInCharacter: z.boolean().nullable().optional(),
  }),
  z.object({
    kind: z.literal('clock_countdown_control'),
    action: CountdownControlActionSchema,
  }),
  z.object({
    kind: z.literal('clock_countdown_add_reminder'),
    atSec: z.number().int().min(0).max(MAX_CLOCK_SECONDS),
    note: z.string().trim().max(120).optional(),
  }),
  z.object({
    kind: z.literal('clock_countdown_toggle_reminder'),
    id: z.string().trim().min(1).max(120),
    enabled: z.boolean(),
  }),
  z.object({
    kind: z.literal('clock_countdown_remove_reminder'),
    id: z.string().trim().min(1).max(120),
  }),
  z.object({
    kind: z.literal('clock_stopwatch_configure'),
    label: z.string().max(80).optional(),
    reminders: z.array(ClockReminderInputSchema).max(32).optional(),
    windowsPopup: z.boolean().nullable().optional(),
    speakInCharacter: z.boolean().nullable().optional(),
  }),
  z.object({
    kind: z.literal('clock_stopwatch_control'),
    action: StopwatchControlActionSchema,
  }),
  z.object({
    kind: z.literal('clock_stopwatch_add_reminder'),
    atSec: z.number().int().min(1).max(MAX_CLOCK_SECONDS),
    note: z.string().trim().max(120).optional(),
  }),
  z.object({
    kind: z.literal('clock_stopwatch_toggle_reminder'),
    id: z.string().trim().min(1).max(120),
    enabled: z.boolean(),
  }),
  z.object({
    kind: z.literal('clock_stopwatch_remove_reminder'),
    id: z.string().trim().min(1).max(120),
  }),
]);
export type ClientCommand = z.infer<typeof ClientCommandSchema>;

export const GeminiTextDeltaEventSchema = z.object({
  channel: z.literal('gemini'),
  kind: z.literal('text_delta'),
  turnId: z.string(),
  text: z.string(),
});

export const GeminiThoughtDeltaEventSchema = z.object({
  channel: z.literal('gemini'),
  kind: z.literal('thought_delta'),
  turnId: z.string(),
  text: z.string(),
});

export const GeminiToolUpdateEventSchema = z.object({
  channel: z.literal('gemini'),
  kind: z.literal('tool_update'),
  turnId: z.string(),
  toolName: z.string(),
  status: z.string(),
});

export const GeminiPermissionRequestEventSchema = z.object({
  channel: z.literal('gemini'),
  kind: z.literal('permission_request'),
  request: PermissionRequestSchema,
});

export const GeminiTurnCompleteEventSchema = z.object({
  channel: z.literal('gemini'),
  kind: z.literal('turn_complete'),
  turnId: z.string(),
  stopReason: z.string(),
  usedTokens: z.number().optional(),
  contextSize: z.number().optional(),
});

export const GeminiServerEventSchema = z.discriminatedUnion('kind', [
  GeminiTextDeltaEventSchema,
  GeminiThoughtDeltaEventSchema,
  GeminiToolUpdateEventSchema,
  GeminiPermissionRequestEventSchema,
  GeminiTurnCompleteEventSchema,
]);
export type GeminiServerEvent = z.infer<typeof GeminiServerEventSchema>;

export const CompanionDisplayDeltaEventSchema = z.object({
  channel: z.literal('companion'),
  kind: z.literal('companion_display_delta'),
  turnId: z.string(),
  text: z.string(),
  spokenPreview: z.string().optional(),
});

export const CompanionMoodChangeEventSchema = z.object({
  channel: z.literal('companion'),
  kind: z.literal('companion_mood_change'),
  mood: AvatarMoodSchema,
});

export const CompanionMotionCueEventSchema = z.object({
  channel: z.literal('companion'),
  kind: z.literal('companion_motion_cue'),
  turnId: z.string(),
  cue: CompanionCueSchema,
  source: CompanionCueSourceSchema,
});

export const CompanionSpeakableUtteranceEventSchema = z.object({
  channel: z.literal('companion'),
  kind: z.literal('companion_speakable_utterance'),
  turnId: z.string(),
  text: z.string(),
  styleCaption: z.string().optional(),
  voice: z.string().optional(),
  mood: AvatarMoodSchema,
});

export const CompanionTurnCompleteEventSchema = z.object({
  channel: z.literal('companion'),
  kind: z.literal('companion_turn_complete'),
  turnId: z.string(),
  stopReason: z.string(),
  spokenText: z.string().optional(),
  displayText: z.string().optional(),
  summary: z.string().optional(),
  rotatedSession: z.boolean().default(false),
  totalTurns: z.number().optional(),
});

export const CompanionErrorEventSchema = z.object({
  channel: z.literal('companion'),
  kind: z.literal('companion_error'),
  message: z.string(),
});

export const CompanionStateEventSchema = z.object({
  channel: z.literal('companion'),
  kind: z.literal('companion_state'),
  state: CompanionStateSnapshotSchema,
});

export const CompanionPermissionRequestEventSchema = z.object({
  channel: z.literal('companion'),
  kind: z.literal('companion_permission_request'),
  request: PermissionRequestSchema,
});

export const CompanionServerEventSchema = z.discriminatedUnion('kind', [
  CompanionDisplayDeltaEventSchema,
  CompanionMoodChangeEventSchema,
  CompanionMotionCueEventSchema,
  CompanionSpeakableUtteranceEventSchema,
  CompanionTurnCompleteEventSchema,
  CompanionErrorEventSchema,
  CompanionStateEventSchema,
  CompanionPermissionRequestEventSchema,
]);
export type CompanionServerEvent = z.infer<typeof CompanionServerEventSchema>;

export const ServerEventSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('session_ready'),
    sessionId: z.string(),
    tierName: z.string(),
    currentModel: z.string(),
    models: z.array(ModelOptionSchema),
    currentThoughtLevel: z.string(),
    thoughtLevels: z.array(ModelOptionSchema),
    sessions: z.array(SessionSummarySchema),
    loops: z.array(LoopJobSchema),
    capabilities: z.object({
      gcalendar: z.boolean(),
      gdrive: z.boolean(),
      schedule: z.boolean(),
    }),
    canLogout: z.boolean(),
    contextUsage: ContextUsageSchema,
    quota: PlanQuotaSchema.nullable(),
    workspace: WorkspaceStatusSchema.optional(),
    cliPlugins: z.array(CliPluginSummarySchema).optional(),
  }),
  z.object({
    kind: z.literal('session_history'),
    sessionId: z.string(),
    title: z.string(),
    messages: z.array(HistoryMessageSchema),
    contextUsage: ContextUsageSchema,
  }),
  z.object({
    kind: z.literal('sessions_updated'),
    sessionId: z.string(),
    sessions: z.array(SessionSummarySchema),
  }),
  z.object({
    kind: z.literal('usage_updated'),
    contextUsage: ContextUsageSchema,
  }),
  z.object({
    kind: z.literal('quota_updated'),
    quota: PlanQuotaSchema,
  }),
  z.object({
    kind: z.literal('auth_required'),
    authMethods: z.array(AuthMethodSchema),
    message: z.string(),
    authenticating: z.boolean(),
  }),
  z.object({
    kind: z.literal('setup_required'),
    reason: z.literal('agy_not_found'),
    message: z.string(),
    downloadUrl: z.string(),
  }),
  GeminiTextDeltaEventSchema,
  GeminiThoughtDeltaEventSchema,
  GeminiToolUpdateEventSchema,
  GeminiPermissionRequestEventSchema,
  GeminiTurnCompleteEventSchema,
  CompanionDisplayDeltaEventSchema,
  CompanionMoodChangeEventSchema,
  CompanionMotionCueEventSchema,
  CompanionSpeakableUtteranceEventSchema,
  CompanionTurnCompleteEventSchema,
  CompanionErrorEventSchema,
  CompanionStateEventSchema,
  CompanionPermissionRequestEventSchema,
  z.object({
    kind: z.literal('permissions_updated'),
    permissions: ChannelPermissionsSchema,
  }),
  z.object({
    kind: z.literal('loops_updated'),
    loops: z.array(LoopJobSchema),
  }),
  z.object({
    kind: z.literal('workspace_updated'),
    workspace: WorkspaceStatusSchema,
  }),
  z.object({
    kind: z.literal('workspace_oauth_open'),
    url: z.string(),
  }),
  z.object({
    kind: z.literal('plugins_updated'),
    plugins: z.array(CliPluginSummarySchema),
    busyMessage: z.string().optional(),
  }),
  z.object({
    kind: z.literal('loop_fired'),
    jobId: z.string(),
    jobName: z.string(),
    runner: AutomationRunnerSchema.optional(),
    status: z.enum(['ok', 'error']).optional(),
    trigger: z.enum(['scheduled', 'manual']).optional(),
    summary: z.string(),
    announceAudio: z.boolean(),
    ranAt: z.string(),
  }),
  z.object({
    kind: z.literal('space_updated'),
    snapshot: SpaceSnapshotSchema,
    hasLegacyData: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal('space_range_updated'),
    range: SpaceRangeSnapshotSchema,
  }),
  z.object({
    kind: z.literal('space_geocode_result'),
    query: z.string(),
    results: z.array(GeocodedCitySchema),
  }),
  z.object({
    kind: z.literal('space_reminder_fired'),
    key: z.string(),
    title: z.string(),
    body: z.string(),
    firedAt: z.string(),
    occurrenceKey: z.string().optional(),
    source: ReminderSourceSchema.optional(),
    eventTitle: z.string().optional(),
    minutesUntilStart: z.number().int().min(0).optional(),
    remainingLeadMinutes: z.array(z.number().int().min(0)).optional(),
    spokenText: z.string().optional(),
    spokenChunks: z.array(z.string()).optional(),
    subtitle: z.string().optional(),
    styleCaption: z.string().optional(),
    mood: AvatarMoodSchema.optional(),
    cue: CompanionCueSchema.optional(),
    willSpeak: z.boolean().optional(),
    speechPending: z.boolean().optional(),
    isTest: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal('space_reminder_speech_ready'),
    key: z.string(),
    occurrenceKey: z.string(),
    spokenText: z.string(),
    subtitle: z.string(),
    styleCaption: z.string().optional(),
    mood: AvatarMoodSchema,
    cue: CompanionCueSchema,
    willSpeak: z.boolean(),
  }),
  z.object({
    kind: z.literal('space_reminder_state'),
    settings: ReminderSettingsSchema,
    mutedKeys: z.array(z.string()),
    calendarNotifications: CalendarNotificationsMapSchema.default({}),
  }),
  z.object({
    kind: z.literal('clock_state'),
    clock: ClockSnapshotSchema,
  }),
  z.object({
    kind: z.literal('space_reminder_dismissed'),
    key: z.string().optional(),
    occurrenceKey: z.string().optional(),
    reason: ReminderDismissReasonSchema,
  }),
  z.object({
    kind: z.literal('companion_reaction'),
    id: z.string(),
    source: CompanionReactionSourceSchema,
    action: CompanionReactionActionSchema,
    blockId: z.string().optional(),
    blockTitle: z.string().optional(),
    goalId: z.string().optional(),
    goalTitle: z.string().optional(),
    clockLabel: z.string().optional(),
    celebrate: z.boolean().optional(),
    spokenText: z.string(),
    spokenChunks: z.array(z.string()).optional(),
    subtitle: z.string(),
    styleCaption: z.string().optional(),
    mood: AvatarMoodSchema,
    cue: CompanionCueSchema,
    willSpeak: z.boolean(),
    createdAt: z.string(),
  }),
  z.object({
    kind: z.literal('space_import_result'),
    imported: z.boolean(),
    message: z.string(),
  }),
  z.object({
    kind: z.literal('status'),
    state: z.enum(['connecting', 'ready', 'reconnecting', 'error']),
    message: z.string(),
  }),
  z.object({
    kind: z.literal('error'),
    message: z.string(),
  }),
]);
export type ServerEvent = z.infer<typeof ServerEventSchema>;
