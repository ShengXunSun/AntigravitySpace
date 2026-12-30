import { z } from 'zod';

export const DEFAULT_COUNTDOWN_DURATION_SEC = 1500;
export const MAX_CLOCK_SECONDS = 86_399; // 23h 59m 59s
export const TIME_UP_CHECKPOINT_ID = 'time-up';

export const ClockModeSchema = z.enum(['countdown', 'stopwatch']);
export type ClockMode = z.infer<typeof ClockModeSchema>;

export const ClockReminderCheckpointSchema = z.object({
  id: z.string().trim().min(1).max(120),
  atSec: z.number().int().min(0).max(MAX_CLOCK_SECONDS),
  enabled: z.boolean().default(true),
  fired: z.boolean().default(false),
  note: z.string().trim().max(120).optional(),
});
export type ClockReminderCheckpoint = z.infer<typeof ClockReminderCheckpointSchema>;

export const ClockReminderInputSchema = z.object({
  id: z.string().trim().min(1).max(120).optional(),
  atSec: z.number().int().min(0).max(MAX_CLOCK_SECONDS),
  enabled: z.boolean().optional(),
  note: z.string().trim().max(120).optional(),
});
export type ClockReminderInput = z.infer<typeof ClockReminderInputSchema>;

export const CountdownStatusSchema = z.enum(['idle', 'running', 'paused', 'finished']);
export type CountdownStatus = z.infer<typeof CountdownStatusSchema>;

export const CountdownStateSchema = z.object({
  label: z.string().max(80).default(''),
  durationSec: z.number().int().min(1).max(MAX_CLOCK_SECONDS).default(DEFAULT_COUNTDOWN_DURATION_SEC),
  status: CountdownStatusSchema.default('idle'),
  remainingMs: z.number().int().min(0).default(DEFAULT_COUNTDOWN_DURATION_SEC * 1000),
  endAtMs: z.number().int().nullable().default(null),
  reminders: z.array(ClockReminderCheckpointSchema).max(32),
  windowsPopup: z.boolean().optional(),
  speakInCharacter: z.boolean().optional(),
});
export type CountdownState = z.infer<typeof CountdownStateSchema>;

export const StopwatchStatusSchema = z.enum(['idle', 'running', 'paused']);
export type StopwatchStatus = z.infer<typeof StopwatchStatusSchema>;

export const StopwatchLapSchema = z.object({
  id: z.string().trim().min(1).max(120),
  index: z.number().int().min(1),
  elapsedMs: z.number().int().min(0),
  splitMs: z.number().int().min(0),
});
export type StopwatchLap = z.infer<typeof StopwatchLapSchema>;

export const StopwatchStateSchema = z.object({
  label: z.string().max(80).default(''),
  status: StopwatchStatusSchema.default('idle'),
  accumulatedMs: z.number().int().min(0).default(0),
  startedAtMs: z.number().int().nullable().default(null),
  laps: z.array(StopwatchLapSchema).max(200).default([]),
  reminders: z.array(ClockReminderCheckpointSchema).max(32).default([]),
  windowsPopup: z.boolean().optional(),
  speakInCharacter: z.boolean().optional(),
});
export type StopwatchState = z.infer<typeof StopwatchStateSchema>;

export const ClockSnapshotSchema = z.object({
  countdown: CountdownStateSchema,
  stopwatch: StopwatchStateSchema,
  serverNowMs: z.number().int(),
});
export type ClockSnapshot = z.infer<typeof ClockSnapshotSchema>;

export const CountdownControlActionSchema = z.enum([
  'start',
  'pause',
  'resume',
  'reset',
  'add_minute',
]);
export type CountdownControlAction = z.infer<typeof CountdownControlActionSchema>;

export const StopwatchControlActionSchema = z.enum([
  'start',
  'pause',
  'resume',
  'reset',
  'lap',
]);
export type StopwatchControlAction = z.infer<typeof StopwatchControlActionSchema>;

export function makeClockOccurrenceKey(mode: ClockMode): string {
  return `clock:${mode}`;
}

export function createDefaultCountdownReminders(): ClockReminderCheckpoint[] {
  return [
    {
      id: TIME_UP_CHECKPOINT_ID,
      atSec: 0,
      enabled: true,
      fired: false,
    },
  ];
}

export function createInitialClockSnapshot(nowMs: number = Date.now()): ClockSnapshot {
  return {
    countdown: {
      label: '',
      durationSec: DEFAULT_COUNTDOWN_DURATION_SEC,
      status: 'idle',
      remainingMs: DEFAULT_COUNTDOWN_DURATION_SEC * 1000,
      endAtMs: null,
      reminders: createDefaultCountdownReminders(),
    },
    stopwatch: {
      label: '',
      status: 'idle',
      accumulatedMs: 0,
      startedAtMs: null,
      laps: [],
      reminders: [],
    },
    serverNowMs: Math.trunc(nowMs),
  };
}

export function normalizeClockReminders(
  mode: ClockMode,
  raw: readonly ClockReminderCheckpoint[],
): ClockReminderCheckpoint[] {
  const bySec = new Map<number, ClockReminderCheckpoint>();
  for (const item of raw) {
    const sec = Math.max(mode === 'stopwatch' ? 1 : 0, Math.min(MAX_CLOCK_SECONDS, Math.trunc(item.atSec)));
    if (bySec.has(sec)) continue;
    const note = item.note?.trim();
    bySec.set(sec, {
      id: sec === 0 && mode === 'countdown' ? TIME_UP_CHECKPOINT_ID : item.id,
      atSec: sec,
      enabled: Boolean(item.enabled),
      fired: Boolean(item.fired),
      ...(note ? { note } : {}),
    });
  }
  const list = [...bySec.values()];
  if (mode === 'countdown') {
    list.sort((a, b) => b.atSec - a.atSec);
  } else {
    list.sort((a, b) => a.atSec - b.atSec);
  }
  return list.slice(0, 32);
}

export function splitClockSeconds(totalSec: number): {
  readonly hours: number;
  readonly minutes: number;
  readonly seconds: number;
} {
  const safe = Math.max(0, Math.min(MAX_CLOCK_SECONDS, Math.trunc(totalSec)));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  return { hours, minutes, seconds };
}

export function formatClockDurationShort(totalSec: number, lang: 'en' | 'zh' = 'en'): string {
  const safe = Math.max(0, Math.trunc(totalSec));
  if (safe === 0) {
    return lang === 'zh' ? '0秒' : '0s';
  }
  const { hours, minutes, seconds } = splitClockSeconds(safe);
  const parts: string[] = [];
  if (lang === 'zh') {
    if (hours > 0) parts.push(`${hours}小时`);
    if (minutes > 0) parts.push(`${minutes}分`);
    if (seconds > 0) parts.push(`${seconds}秒`);
    return parts.join('');
  }
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0) parts.push(`${minutes}m`);
  if (seconds > 0) parts.push(`${seconds}s`);
  return parts.join(' ');
}

export function formatClockCheckpointLabel(
  mode: ClockMode,
  atSec: number,
  lang: 'en' | 'zh' = 'en',
): string {
  if (mode === 'countdown' && atSec <= 0) {
    return lang === 'zh' ? '时间到' : 'Time up';
  }
  const dur = formatClockDurationShort(atSec, lang);
  if (mode === 'countdown') {
    return lang === 'zh' ? `剩余 ${dur}` : `${dur} left`;
  }
  return lang === 'zh' ? `达到 ${dur}` : `At ${dur}`;
}

export function formatJapaneseClockDuration(totalSec: number): string {
  const safe = Math.max(0, Math.trunc(totalSec));
  if (safe === 0) return '0秒';
  const { hours, minutes, seconds } = splitClockSeconds(safe);
  const parts: string[] = [];
  if (hours > 0) parts.push(`${hours}時間`);
  if (minutes > 0) parts.push(`${minutes}分`);
  if (seconds > 0) parts.push(`${seconds}秒`);
  return parts.join('');
}

export function formatClockDigits(
  totalMs: number,
  opts?: { readonly showHours?: boolean; readonly showTenths?: boolean; readonly ceilSeconds?: boolean },
): string {
  const clampedMs = Math.max(0, Math.floor(totalMs));
  const tenths = Math.floor((clampedMs % 1000) / 100);
  const totalSeconds = opts?.ceilSeconds
    ? Math.ceil(clampedMs / 1000)
    : Math.floor(clampedMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const hh = String(hours).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  const base = opts?.showHours || hours > 0 ? `${hh}:${mm}:${ss}` : `${mm}:${ss}`;
  return opts?.showTenths ? `${base}.${tenths}` : base;
}

export function computeCountdownRemainingMs(countdown: CountdownState, nowMs: number = Date.now()): number {
  if (countdown.status === 'running' && countdown.endAtMs !== null) {
    return Math.max(0, countdown.endAtMs - nowMs);
  }
  if (countdown.status === 'finished') return 0;
  return Math.max(0, countdown.remainingMs);
}

export function computeStopwatchElapsedMs(stopwatch: StopwatchState, nowMs: number = Date.now()): number {
  if (stopwatch.status === 'running' && stopwatch.startedAtMs !== null) {
    return Math.max(0, stopwatch.accumulatedMs + Math.max(0, nowMs - stopwatch.startedAtMs));
  }
  return Math.max(0, stopwatch.accumulatedMs);
}
