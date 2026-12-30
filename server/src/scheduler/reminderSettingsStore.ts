import { join } from 'node:path';
import {
  CalendarNotificationsMapSchema,
  DEFAULT_REMINDER_SETTINGS,
  ReminderSettingsSchema,
  makeCalendarNotificationKey,
  normalizeReminderLeadMinutes,
  normalizeTimedItemNotification,
  type CalendarNotificationEntry,
  type CalendarNotificationsMap,
  type ReminderSettings,
  type TimedItemNotification,
} from '@antigravity-space/shared';
import { ensureDirSync, readJsonSafeSync, writeJsonAtomicSync } from '../companion/atomicFs.js';

export const DEFAULT_CALENDAR_NOTIFICATION_RETENTION_DAYS = 14;

function cloneSettings(s: ReminderSettings): ReminderSettings {
  return {
    ...s,
    leadMinutes: [...s.leadMinutes],
  };
}

function cloneCalendarNotifications(map: CalendarNotificationsMap): CalendarNotificationsMap {
  const out: CalendarNotificationsMap = {};
  for (const [k, entry] of Object.entries(map)) {
    out[k] = {
      ...entry,
      notification: {
        ...entry.notification,
        leadMinutes: [...entry.notification.leadMinutes],
      },
    };
  }
  return out;
}

export class ReminderSettingsStore {
  private readonly filePath: string;
  private readonly calendarNotificationsPath: string;
  private data: ReminderSettings;
  private calendarNotifications: CalendarNotificationsMap;

  public constructor(dataDir: string) {
    ensureDirSync(dataDir);
    this.filePath = join(dataDir, 'reminder-settings.json');
    this.calendarNotificationsPath = join(dataDir, 'calendar-notifications.json');
    this.data = this.load();
    this.calendarNotifications = this.loadCalendarNotifications();
  }

  private load(): ReminderSettings {
    const raw = readJsonSafeSync<unknown>(this.filePath);
    const parsed = ReminderSettingsSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      return cloneSettings(DEFAULT_REMINDER_SETTINGS);
    }
    return {
      ...parsed.data,
      leadMinutes: normalizeReminderLeadMinutes(parsed.data.leadMinutes),
    };
  }

  private loadCalendarNotifications(): CalendarNotificationsMap {
    const raw = readJsonSafeSync<unknown>(this.calendarNotificationsPath);
    const parsed = CalendarNotificationsMapSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      return {};
    }
    const cleaned: CalendarNotificationsMap = {};
    for (const [key, entry] of Object.entries(parsed.data)) {
      const canonicalKey = makeCalendarNotificationKey(entry.eventId, entry.startIso);
      cleaned[canonicalKey || key] = {
        eventId: entry.eventId,
        startIso: entry.startIso,
        notification: normalizeTimedItemNotification(entry.notification),
        updatedAt: entry.updatedAt,
      };
    }
    return cleaned;
  }

  private saveCalendarNotifications(): void {
    writeJsonAtomicSync(this.calendarNotificationsPath, this.calendarNotifications);
  }

  public get(): ReminderSettings {
    return cloneSettings(this.data);
  }

  public update(patch: Partial<ReminderSettings>): ReminderSettings {
    const merged: ReminderSettings = {
      ...this.data,
      ...patch,
      leadMinutes:
        patch.leadMinutes !== undefined
          ? normalizeReminderLeadMinutes(patch.leadMinutes)
          : [...this.data.leadMinutes],
      syncIntervalMinutes:
        patch.syncIntervalMinutes !== undefined
          ? Math.max(1, Math.min(60, Math.trunc(patch.syncIntervalMinutes)))
          : this.data.syncIntervalMinutes,
    };
    this.data = merged;
    writeJsonAtomicSync(this.filePath, this.data);
    return this.get();
  }

  public getCalendarNotifications(): CalendarNotificationsMap {
    return cloneCalendarNotifications(this.calendarNotifications);
  }

  public getCalendarNotification(
    eventId: string,
    startIso: string,
  ): CalendarNotificationEntry | undefined {
    const key = makeCalendarNotificationKey(eventId, startIso);
    const entry = this.calendarNotifications[key];
    if (!entry) return undefined;
    return {
      ...entry,
      notification: {
        ...entry.notification,
        leadMinutes: [...entry.notification.leadMinutes],
      },
    };
  }

  public setCalendarNotification(
    eventId: string,
    startIso: string,
    notification: TimedItemNotification | null,
    nowIso: string = new Date().toISOString(),
  ): CalendarNotificationsMap {
    const key = makeCalendarNotificationKey(eventId, startIso);
    if (notification === null) {
      if (key in this.calendarNotifications) {
        delete this.calendarNotifications[key];
        this.saveCalendarNotifications();
      }
      return this.getCalendarNotifications();
    }
    this.calendarNotifications[key] = {
      eventId: eventId.trim(),
      startIso: startIso.trim(),
      notification: normalizeTimedItemNotification(notification),
      updatedAt: nowIso,
    };
    this.saveCalendarNotifications();
    return this.getCalendarNotifications();
  }

  public migrateCalendarNotification(
    eventId: string,
    oldStartIso: string,
    newStartIso: string,
    overrideNotification?: TimedItemNotification | null,
    nowIso: string = new Date().toISOString(),
  ): CalendarNotificationsMap {
    const oldKey = makeCalendarNotificationKey(eventId, oldStartIso);
    const newKey = makeCalendarNotificationKey(eventId, newStartIso);
    const previous = this.calendarNotifications[oldKey];
    let changed = false;

    if (oldKey !== newKey && oldKey in this.calendarNotifications) {
      delete this.calendarNotifications[oldKey];
      changed = true;
    }

    if (overrideNotification === null) {
      if (newKey in this.calendarNotifications) {
        delete this.calendarNotifications[newKey];
        changed = true;
      }
    } else if (overrideNotification !== undefined) {
      this.calendarNotifications[newKey] = {
        eventId: eventId.trim(),
        startIso: newStartIso.trim(),
        notification: normalizeTimedItemNotification(overrideNotification),
        updatedAt: nowIso,
      };
      changed = true;
    } else if (previous && oldKey !== newKey) {
      this.calendarNotifications[newKey] = {
        eventId: eventId.trim(),
        startIso: newStartIso.trim(),
        notification: normalizeTimedItemNotification(previous.notification),
        updatedAt: nowIso,
      };
      changed = true;
    }

    if (changed) {
      this.saveCalendarNotifications();
    }
    return this.getCalendarNotifications();
  }

  public deleteCalendarNotification(eventId: string, startIso: string): CalendarNotificationsMap {
    return this.setCalendarNotification(eventId, startIso, null);
  }

  public pruneCalendarNotificationsOlderThan(
    cutoffMs: number,
  ): number {
    let removed = 0;
    for (const [key, entry] of Object.entries(this.calendarNotifications)) {
      const ts = Date.parse(entry.startIso);
      if (Number.isFinite(ts) && ts < cutoffMs) {
        delete this.calendarNotifications[key];
        removed += 1;
      }
    }
    if (removed > 0) {
      this.saveCalendarNotifications();
    }
    return removed;
  }
}
