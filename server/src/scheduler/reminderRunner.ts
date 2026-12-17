import { Cron } from 'croner';
import {
  formatLocalDate,
  formatLocalHHmm,
  getOrCreateDayPlan,
  type SpaceStore,
} from '@daily-space/core';
import { evaluateDueReminders, formatReminderMessage, type DueReminder } from './evaluator.js';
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
  readonly now?: () => Date;
  readonly graceMinutes?: number;
}

export class ReminderRunner {
  private readonly store: SpaceStore;
  private readonly logStore: ReminderLogStore;
  private readonly onNotify: (notification: ReminderNotification) => void;
  private readonly now: () => Date;
  private readonly graceMinutes?: number;
  private timer: Cron | null = null;
  private ticking = false;

  public constructor(options: ReminderRunnerOptions) {
    this.store = options.store;
    this.logStore = new ReminderLogStore(options.logDir);
    this.onNotify = options.onNotify;
    this.now = options.now ?? (() => new Date());
    this.graceMinutes = options.graceMinutes;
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
      const state = await this.store.loadState();
      const tz = state.settings.timezone;
      const today = formatLocalDate(current, tz);
      const nowHHmm = formatLocalHHmm(current, tz);
      const plan = getOrCreateDayPlan(state, today);

      const due = evaluateDueReminders({
        plan,
        nowHHmm,
        sentKeys: this.logStore.getSentKeys(),
        graceMinutes: this.graceMinutes,
      });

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
      }
      return due;
    } finally {
      this.ticking = false;
    }
  }
}
