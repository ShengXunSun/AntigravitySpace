import { stat } from 'node:fs/promises';
import {
  formatLocalDate,
  formatLocalHHmm,
  getOrCreateDayPlan,
  parseTimeToMinutes,
  type SpaceStore,
  type SpaceStoreState,
} from '@daily-space/core';
import {
  DEFAULT_REMINDER_SETTINGS,
  type AutomationJob,
  type CalendarNotificationsMap,
  type ReminderSettings,
} from '@antigravity-space/shared';
import {
  DEFAULT_GRACE_MINUTES,
  evaluateDueAutomationPreReminders,
  evaluateDueCalendarReminders,
  evaluateDueReminders,
  findNextReminderWake,
  formatReminderMessage,
  type DueReminder,
} from './evaluator.js';
import { DEFAULT_RETENTION_DAYS, ReminderLogStore, shiftLocalDate } from './reminderLog.js';

export const DEFAULT_PREFETCH_LEAD_SECONDS = 90;
export const DEFAULT_RESUME_START_GRACE_MINUTES = 10;
const MAX_TIMER_DELAY_MS = 60 * 60 * 1000;
const RESUME_DRIFT_THRESHOLD_MS = 30_000;
const MAX_CUSTOM_LEAD_MINUTES = 120;

export interface ReminderNotification {
  readonly title: string;
  readonly body: string;
  readonly reminder: DueReminder;
}

export interface ReminderRunnerOptions {
  readonly store: SpaceStore;
  readonly logDir: string;
  readonly onNotify: (notification: ReminderNotification) => void;
  readonly onPrefetch?: (reminder: DueReminder) => void;
  readonly getSettings?: () => ReminderSettings;
  readonly getCalendarNotifications?: () => CalendarNotificationsMap;
  readonly getAutomations?: () => readonly AutomationJob[];
  readonly onPruneCalendarNotifications?: (cutoffMs: number) => void;
  readonly onMutedChange?: (mutedKeys: string[]) => void;
  readonly now?: () => Date;
  readonly graceMinutes?: number;
  readonly resumeStartGraceMinutes?: number;
  readonly prefetchLeadSeconds?: number;
}

export interface ReminderTickOptions {
  readonly isResume?: boolean;
  readonly forceReload?: boolean;
}

function getErrnoCode(err: unknown): string | undefined {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

export class ReminderRunner {
  private readonly store: SpaceStore;
  private readonly logStore: ReminderLogStore;
  private readonly onNotify: (notification: ReminderNotification) => void;
  private readonly onPrefetch?: (reminder: DueReminder) => void;
  private readonly getSettings: () => ReminderSettings;
  private readonly getCalendarNotifications: () => CalendarNotificationsMap;
  private readonly getAutomations: () => readonly AutomationJob[];
  private readonly onPruneCalendarNotifications?: (cutoffMs: number) => void;
  private readonly onMutedChange?: (mutedKeys: string[]) => void;
  private readonly now: () => Date;
  private readonly graceMinutes?: number;
  private readonly resumeStartGraceMinutes: number;
  private readonly prefetchLeadMs: number;
  private readonly prefetchedKeys = new Set<string>();
  private wakeTimer: NodeJS.Timeout | null = null;
  private scheduledWakeMs: number | null = null;
  private running = false;
  private ticking = false;
  private pendingReschedule = false;
  private pendingResume = false;
  private loaded = false;
  private cachedState: SpaceStoreState | null = null;
  private lastSpaceStamp: string | null = null;
  public spaceReloadCount = 0;

  public constructor(options: ReminderRunnerOptions) {
    this.store = options.store;
    this.logStore = new ReminderLogStore(options.logDir);
    this.onNotify = options.onNotify;
    this.onPrefetch = options.onPrefetch;
    this.getSettings = options.getSettings ?? (() => DEFAULT_REMINDER_SETTINGS);
    this.getCalendarNotifications = options.getCalendarNotifications ?? (() => ({}));
    this.getAutomations = options.getAutomations ?? (() => []);
    this.onPruneCalendarNotifications = options.onPruneCalendarNotifications;
    this.onMutedChange = options.onMutedChange;
    this.now = options.now ?? (() => new Date());
    this.graceMinutes = options.graceMinutes;
    this.resumeStartGraceMinutes = Math.max(
      this.graceMinutes ?? DEFAULT_GRACE_MINUTES,
      Math.trunc(options.resumeStartGraceMinutes ?? DEFAULT_RESUME_START_GRACE_MINUTES),
    );
    this.prefetchLeadMs = Math.max(
      0,
      Math.trunc((options.prefetchLeadSeconds ?? DEFAULT_PREFETCH_LEAD_SECONDS) * 1000),
    );
  }

  public async init(): Promise<void> {
    if (!this.loaded) {
      await this.logStore.loadIfChanged();
      this.loaded = true;
    }
  }

  public getMutedKeys(): string[] {
    return [...this.logStore.getMutedKeys()].sort();
  }

  public async setMuted(occurrenceKey: string, muted: boolean): Promise<string[]> {
    await this.init();
    const changed = this.logStore.setMuted(occurrenceKey, muted, this.now().toISOString());
    if (changed) {
      await this.logStore.save();
    }
    const keys = this.getMutedKeys();
    this.onMutedChange?.(keys);
    if (this.running) {
      void this.reschedule();
    }
    return keys;
  }

  public start(): void {
    if (this.running) return;
    this.running = true;
    void this.reschedule();
  }

  public stop(): void {
    this.running = false;
    this.pendingReschedule = false;
    this.pendingResume = false;
    this.clearWakeTimer();
  }

  public invalidateCache(): void {
    this.lastSpaceStamp = null;
  }

  public getNextScheduledWakeMs(): number | null {
    return this.scheduledWakeMs;
  }

  public async reschedule(opts?: { readonly forceReload?: boolean }): Promise<void> {
    if (opts?.forceReload) {
      this.invalidateCache();
    }
    if (!this.running) return;
    if (this.ticking) {
      this.pendingReschedule = true;
      return;
    }
    await this.runCycle(this.now(), { forceReload: opts?.forceReload });
  }

  public async onResume(overrideNow?: Date): Promise<void> {
    this.invalidateCache();
    const current = overrideNow ?? this.now();
    if (this.ticking) {
      this.pendingReschedule = true;
      this.pendingResume = true;
      return;
    }
    await this.runCycle(current, { isResume: true, forceReload: true });
  }

  public async tick(overrideNow?: Date, opts?: ReminderTickOptions): Promise<DueReminder[]> {
    const current = overrideNow ?? this.now();
    const due = await this.evaluateAndDispatch(current, opts);
    if (this.running) {
      await this.armNextTimer(current);
    }
    return due;
  }

  private clearWakeTimer(): void {
    if (this.wakeTimer) {
      clearTimeout(this.wakeTimer);
      this.wakeTimer = null;
    }
    this.scheduledWakeMs = null;
  }

  private async loadSpaceState(forceReload = false): Promise<SpaceStoreState> {
    let stamp: string | null = null;
    try {
      const st = await stat(this.store.statePath);
      stamp = `${st.ino}:${st.mtimeMs}:${st.size}`;
    } catch (err) {
      if (getErrnoCode(err) !== 'ENOENT') throw err;
    }
    if (!forceReload && this.cachedState && stamp !== null && stamp === this.lastSpaceStamp) {
      return this.cachedState;
    }
    const state = await this.store.loadState();
    this.cachedState = state;
    this.lastSpaceStamp = stamp;
    this.spaceReloadCount += 1;
    return state;
  }

  private async runCycle(current: Date, opts?: ReminderTickOptions): Promise<void> {
    this.clearWakeTimer();
    let isResume = Boolean(opts?.isResume);
    let forceReload = Boolean(opts?.forceReload);
    for (;;) {
      this.pendingReschedule = false;
      this.pendingResume = false;
      const now = current;
      await this.evaluateAndDispatch(now, { isResume, forceReload });
      if (!this.running) return;
      if (this.pendingReschedule) {
        isResume = this.pendingResume;
        forceReload = true;
        current = this.now();
        continue;
      }
      await this.armNextTimer(now);
      return;
    }
  }

  private async evaluateAndDispatch(
    current: Date,
    opts?: ReminderTickOptions,
  ): Promise<DueReminder[]> {
    if (this.ticking) return [];
    this.ticking = true;
    try {
      await this.logStore.loadIfChanged();
      this.loaded = true;
      const settings = this.getSettings();
      const calendarNotifications = this.getCalendarNotifications();
      const automations = this.getAutomations();
      const state = await this.loadSpaceState(Boolean(opts?.forceReload));
      const tz = state.settings.timezone;
      const today = formatLocalDate(current, tz);
      const nowHHmm = formatLocalHHmm(current, tz);
      const sentKeys = this.logStore.getSentKeys();
      const mutedKeys = this.logStore.getMutedKeys();
      const baseGrace = this.graceMinutes ?? DEFAULT_GRACE_MINUTES;
      const startGrace = opts?.isResume ? this.resumeStartGraceMinutes : baseGrace;

      const due: DueReminder[] = [];
      if (settings.enabled) {
        const plan = getOrCreateDayPlan(state, today);
        const nowMin = parseTimeToMinutes(nowHHmm);
        const needsTomorrowLookahead = nowMin + MAX_CUSTOM_LEAD_MINUTES >= 24 * 60;
        const tomorrow = needsTomorrowLookahead ? shiftLocalDate(today, 1) : '';
        const tomorrowPlan = needsTomorrowLookahead ? state.days[tomorrow] : undefined;

        if (settings.blocksEnabled) {
          due.push(
            ...evaluateDueReminders({
              plan,
              nowHHmm,
              settings,
              sentKeys,
              mutedKeys,
              graceMinutes: baseGrace,
              startGraceMinutes: startGrace,
            }),
          );
          if (tomorrowPlan && tomorrowPlan.blocks.length > 0) {
            due.push(
              ...evaluateDueReminders({
                plan: tomorrowPlan,
                nowHHmm,
                nowMinutesOverride: nowMin - 24 * 60,
                settings,
                sentKeys,
                mutedKeys,
                graceMinutes: baseGrace,
                startGraceMinutes: startGrace,
              }),
            );
          }
        }

        if (settings.calendarEnabled) {
          const nowMs = current.getTime();
          const seenOccurrences = new Set<string>();
          const pushCalendar = (date: string, events: typeof plan.calendarEvents) => {
            const items = evaluateDueCalendarReminders({
              date,
              events,
              nowMs,
              timezone: tz,
              settings,
              calendarNotifications,
              sentKeys,
              mutedKeys,
              graceMinutes: baseGrace,
              startGraceMinutes: startGrace,
            });
            for (const item of items) {
              const eventDedupe = `${item.event.id}:${item.event.startIso}`;
              if (seenOccurrences.has(eventDedupe)) continue;
              seenOccurrences.add(eventDedupe);
              due.push(item);
            }
          };

          pushCalendar(today, plan.calendarEvents);
          if (tomorrowPlan && tomorrowPlan.calendarEvents.length > 0) {
            pushCalendar(tomorrow, tomorrowPlan.calendarEvents);
          }
        }

        if (settings.automationsEnabled && automations.length > 0) {
          due.push(
            ...evaluateDueAutomationPreReminders({
              automations,
              nowMs: current.getTime(),
              timezone: tz,
              settings,
              sentKeys,
              mutedKeys,
              graceMinutes: baseGrace,
            }),
          );
        }
      }

      const nowIso = current.toISOString();
      for (const reminder of due) {
        const formatted = formatReminderMessage(reminder);
        this.logStore.markSent(reminder.key, nowIso);
        this.prefetchedKeys.delete(reminder.key);
        this.onNotify({
          title: formatted.title,
          body: formatted.body,
          reminder,
        });
      }

      const cutoff = shiftLocalDate(today, -DEFAULT_RETENTION_DAYS);
      for (const key of [...this.prefetchedKeys]) {
        const colon = key.indexOf(':');
        if (colon !== -1 && key.slice(0, colon) < cutoff) {
          this.prefetchedKeys.delete(key);
        }
      }
      const pruned = this.logStore.pruneOlderThan(cutoff);
      if (due.length > 0 || pruned > 0) {
        await this.logStore.save();
        if (pruned > 0) {
          this.onMutedChange?.(this.getMutedKeys());
        }
      }
      this.onPruneCalendarNotifications?.(current.getTime() - 14 * 24 * 60 * 60 * 1000);
      return due;
    } finally {
      this.ticking = false;
    }
  }

  private async armNextTimer(current: Date): Promise<void> {
    this.clearWakeTimer();
    if (!this.running) return;
    const settings = this.getSettings();
    if (!settings.enabled) {
      return;
    }

    const state = this.cachedState ?? (await this.loadSpaceState());
    const tz = state.settings.timezone;
    const nowMs = current.getTime();
    const today = formatLocalDate(current, tz);
    const nowHHmm = formatLocalHHmm(current, tz);
    const nowMin = parseTimeToMinutes(nowHHmm);
    const tomorrow = shiftLocalDate(today, 1);
    const todayPlan = getOrCreateDayPlan(state, today);
    const tomorrowPlan = state.days[tomorrow];

    const wake = findNextReminderWake({
      today,
      todayPlan,
      tomorrow,
      tomorrowPlan,
      nowMs,
      nowHHmm,
      timezone: tz,
      settings,
      calendarNotifications: this.getCalendarNotifications(),
      automations: this.getAutomations(),
      blocksEnabled: settings.blocksEnabled,
      calendarEnabled: settings.calendarEnabled,
      automationsEnabled: settings.automationsEnabled,
      sentKeys: this.logStore.getSentKeys(),
      mutedKeys: this.logStore.getMutedKeys(),
      prefetchedKeys: this.prefetchedKeys,
      prefetchLeadMs: this.onPrefetch ? this.prefetchLeadMs : 0,
    });

    for (const item of wake.duePrefetch) {
      if (this.prefetchedKeys.has(item.key)) continue;
      this.prefetchedKeys.add(item.key);
      this.onPrefetch?.(item);
    }

    const nowMinuteStartMs = nowMs - (nowMs % 60_000);
    const nextMidnightMs = nowMinuteStartMs + (1440 - nowMin) * 60_000 + 1_000;
    let targetMs = Math.min(nextMidnightMs, nowMs + MAX_TIMER_DELAY_MS);
    if (wake.nextDueMs !== null && wake.nextDueMs < targetMs) {
      targetMs = wake.nextDueMs;
    }
    if (wake.nextPrefetchAtMs !== null && wake.nextPrefetchAtMs < targetMs) {
      targetMs = wake.nextPrefetchAtMs;
    }

    const delayMs = Math.max(50, targetMs - nowMs);
    const expectedWakeMs = nowMs + delayMs;
    this.scheduledWakeMs = expectedWakeMs;
    this.wakeTimer = setTimeout(() => {
      const expected = this.scheduledWakeMs;
      this.wakeTimer = null;
      this.scheduledWakeMs = null;
      if (!this.running) return;
      const actualNow = this.now();
      const drifted = expected !== null && actualNow.getTime() - expected > RESUME_DRIFT_THRESHOLD_MS;
      void this.runCycle(actualNow, { isResume: drifted, forceReload: drifted });
    }, delayMs);
    this.wakeTimer.unref?.();
  }
}
