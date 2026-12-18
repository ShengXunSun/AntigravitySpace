import { Cron } from 'croner';
import {
  formatLocalDate,
  formatLocalHHmm,
  getOrCreateDayPlan,
  parseTimeToMinutes,
  type SpaceStore,
} from '@daily-space/core';
import {
  DEFAULT_REMINDER_SETTINGS,
  type ReminderSettings,
} from '@antigravity-space/shared';
import {
  evaluateDueCalendarReminders,
  evaluateDueReminders,
  formatReminderMessage,
  type DueReminder,
} from './evaluator.js';
import { DEFAULT_RETENTION_DAYS, ReminderLogStore, shiftLocalDate } from './reminderLog.js';

export interface ReminderNotification {
  readonly title: string;
  readonly body: string;
  readonly reminder: DueReminder;
}

export interface ReminderRunnerOptions {
  readonly store: SpaceStore;
  readonly logDir: string;
  readonly onNotify: (notification: ReminderNotification) => void;
  readonly getSettings?: () => ReminderSettings;
  readonly onMutedChange?: (mutedKeys: string[]) => void;
  readonly now?: () => Date;
  readonly graceMinutes?: number;
}

export class ReminderRunner {
  private readonly store: SpaceStore;
  private readonly logStore: ReminderLogStore;
  private readonly onNotify: (notification: ReminderNotification) => void;
  private readonly getSettings: () => ReminderSettings;
  private readonly onMutedChange?: (mutedKeys: string[]) => void;
  private readonly now: () => Date;
  private readonly graceMinutes?: number;
  private timer: Cron | null = null;
  private ticking = false;
  private loaded = false;

  public constructor(options: ReminderRunnerOptions) {
    this.store = options.store;
    this.logStore = new ReminderLogStore(options.logDir);
    this.onNotify = options.onNotify;
    this.getSettings = options.getSettings ?? (() => DEFAULT_REMINDER_SETTINGS);
    this.onMutedChange = options.onMutedChange;
    this.now = options.now ?? (() => new Date());
    this.graceMinutes = options.graceMinutes;
  }

  public async init(): Promise<void> {
    if (!this.loaded) {
      await this.logStore.load();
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
    return keys;
  }

  public start(): void {
    if (this.timer) return;
    this.timer = new Cron('* * * * *', () => {
      void this.tick();
    });
  }

  public stop(): void {
    if (!this.timer) return;
    this.timer.stop();
    this.timer = null;
  }

  public async tick(overrideNow?: Date): Promise<DueReminder[]> {
    if (this.ticking) return [];
    this.ticking = true;
    try {
      const current = overrideNow ?? this.now();
      await this.logStore.load();
      this.loaded = true;
      const settings = this.getSettings();
      const state = await this.store.loadState();
      const tz = state.settings.timezone;
      const today = formatLocalDate(current, tz);
      const nowHHmm = formatLocalHHmm(current, tz);
      const sentKeys = this.logStore.getSentKeys();
      const mutedKeys = this.logStore.getMutedKeys();

      const due: DueReminder[] = [];
      if (settings.enabled) {
        const plan = getOrCreateDayPlan(state, today);
        const maxLead = settings.leadMinutes.length > 0 ? Math.max(...settings.leadMinutes) : 0;
        const nowMin = parseTimeToMinutes(nowHHmm);
        const needsTomorrowLookahead = maxLead > 0 && nowMin + maxLead >= 24 * 60;
        const tomorrow = needsTomorrowLookahead ? shiftLocalDate(today, 1) : '';
        const tomorrowPlan = needsTomorrowLookahead ? state.days[tomorrow] : undefined;

        if (settings.blocksEnabled && settings.leadMinutes.length > 0) {
          due.push(
            ...evaluateDueReminders({
              plan,
              nowHHmm,
              leadMinutesList: settings.leadMinutes,
              sentKeys,
              mutedKeys,
              graceMinutes: this.graceMinutes,
            }),
          );
          if (tomorrowPlan && tomorrowPlan.blocks.length > 0) {
            due.push(
              ...evaluateDueReminders({
                plan: tomorrowPlan,
                nowHHmm,
                nowMinutesOverride: nowMin - 24 * 60,
                leadMinutesList: settings.leadMinutes,
                sentKeys,
                mutedKeys,
                graceMinutes: this.graceMinutes,
              }),
            );
          }
        }

        if (settings.calendarEnabled && settings.leadMinutes.length > 0) {
          const nowMs = current.getTime();
          const seenOccurrences = new Set<string>();
          const pushCalendar = (date: string, events: typeof plan.calendarEvents) => {
            const items = evaluateDueCalendarReminders({
              date,
              events,
              nowMs,
              timezone: tz,
              leadMinutesList: settings.leadMinutes,
              sentKeys,
              mutedKeys,
              graceMinutes: this.graceMinutes,
            });
            for (const item of items) {
              // Avoid double-firing if the same event spans midnight and sits in both day plans.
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
      }

      const nowIso = current.toISOString();
      for (const reminder of due) {
        const formatted = formatReminderMessage(reminder);
        this.logStore.markSent(reminder.key, nowIso);
        this.onNotify({
          title: formatted.title,
          body: formatted.body,
          reminder,
        });
      }

      const cutoff = shiftLocalDate(today, -DEFAULT_RETENTION_DAYS);
      const pruned = this.logStore.pruneOlderThan(cutoff);
      if (due.length > 0 || pruned > 0) {
        await this.logStore.save();
        if (pruned > 0) {
          this.onMutedChange?.(this.getMutedKeys());
        }
      }
      return due;
    } finally {
      this.ticking = false;
    }
  }
}
