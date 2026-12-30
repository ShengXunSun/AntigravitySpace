import { z } from 'zod';
import {
  TimedItemNotificationSchema,
  TimedItemSpeechModeSchema,
  type TimedItemNotification,
  type TimedItemSpeechMode,
} from '@daily-space/core/schema';

export {
  TimedItemNotificationSchema,
  TimedItemSpeechModeSchema,
  type TimedItemNotification,
  type TimedItemSpeechMode,
};

export const REMINDER_LEAD_OPTIONS = [30, 15, 10, 5, 0] as const;
export const AUTOMATION_PRERUN_LEAD_OPTIONS = [30, 15, 10, 5] as const;
export const DEFAULT_ITEM_LEAD_MINUTES = [0] as const;
export const DEFAULT_REMINDER_LEAD_MINUTES = [0] as const;

export function normalizeReminderLeadMinutes(values: readonly number[]): number[] {
  const unique = new Set<number>();
  for (const v of values) {
    if (Number.isFinite(v)) {
      const n = Math.trunc(v);
      if (n >= 0 && n <= 120) unique.add(n);
    }
  }
  return [...unique].sort((a, b) => b - a);
}

export function normalizeTimedItemNotification(
  raw?: Partial<TimedItemNotification> | null,
): TimedItemNotification {
  const leadMinutes =
    raw?.leadMinutes !== undefined
      ? normalizeReminderLeadMinutes(raw.leadMinutes)
      : [...DEFAULT_ITEM_LEAD_MINUTES];
  return {
    leadMinutes,
    ...(raw?.windowsPopup !== undefined ? { windowsPopup: raw.windowsPopup } : {}),
    ...(raw?.speakInCharacter !== undefined ? { speakInCharacter: raw.speakInCharacter } : {}),
    ...(raw?.speechMode !== undefined ? { speechMode: raw.speechMode } : {}),
  };
}

export const CalendarNotificationEntrySchema = z.object({
  eventId: z.string().trim().min(1),
  startIso: z.string().trim().min(1),
  notification: TimedItemNotificationSchema,
  updatedAt: z.string(),
});
export type CalendarNotificationEntry = z.infer<typeof CalendarNotificationEntrySchema>;

export const CalendarNotificationsMapSchema = z.record(
  z.string(),
  CalendarNotificationEntrySchema,
);
export type CalendarNotificationsMap = z.infer<typeof CalendarNotificationsMapSchema>;

export function makeCalendarNotificationKey(eventId: string, startIso: string): string {
  return `${eventId.trim()}:${startIso.trim()}`;
}

export const AutomationNotificationSchema = z.object({
  notifyOnFinish: z.boolean().default(true),
  preRunLeadMinutes: z.array(z.number().int().min(0).max(120)).default([]),
  windowsPopup: z.boolean().optional(),
  speakInCharacter: z.boolean().optional(),
});
export type AutomationNotification = z.infer<typeof AutomationNotificationSchema>;

export function normalizeAutomationNotification(
  raw?: Partial<AutomationNotification> | null,
  legacyAnnounceAudio?: boolean,
): AutomationNotification {
  const preRunLeadMinutes = normalizeReminderLeadMinutes(raw?.preRunLeadMinutes ?? []).filter(
    (m) => m > 0,
  );
  const speakInCharacter =
    raw?.speakInCharacter !== undefined
      ? raw.speakInCharacter
      : raw === undefined && legacyAnnounceAudio === false
        ? false
        : undefined;
  return {
    notifyOnFinish: raw?.notifyOnFinish ?? true,
    preRunLeadMinutes,
    ...(raw?.windowsPopup !== undefined ? { windowsPopup: raw.windowsPopup } : {}),
    ...(speakInCharacter !== undefined ? { speakInCharacter } : {}),
  };
}

export interface GlobalNotificationDefaults {
  readonly enabled: boolean;
  readonly calendarEnabled: boolean;
  readonly blocksEnabled: boolean;
  readonly automationsEnabled: boolean;
  readonly windowsPopup: boolean;
  readonly speakInCharacter: boolean;
  readonly speechMode: TimedItemSpeechMode;
}

export interface EffectiveTimedNotification {
  readonly active: boolean;
  readonly sourceEnabled: boolean;
  readonly muted: boolean;
  readonly leadMinutes: readonly number[];
  readonly windowsPopup: boolean;
  readonly speakInCharacter: boolean;
  readonly speechMode: TimedItemSpeechMode;
  readonly hasCustomDelivery: boolean;
}

export function resolveTimedItemNotification(params: {
  readonly settings: GlobalNotificationDefaults;
  readonly source: 'block' | 'calendar';
  readonly itemNotification?: TimedItemNotification | null;
  readonly muted?: boolean;
}): EffectiveTimedNotification {
  const { settings, source, itemNotification } = params;
  const muted = Boolean(params.muted);
  const sourceEnabled = source === 'calendar' ? settings.calendarEnabled : settings.blocksEnabled;
  const leadMinutes =
    itemNotification !== undefined && itemNotification !== null
      ? normalizeReminderLeadMinutes(itemNotification.leadMinutes)
      : [...DEFAULT_ITEM_LEAD_MINUTES];
  const windowsPopup = itemNotification?.windowsPopup ?? settings.windowsPopup;
  const speakInCharacter = itemNotification?.speakInCharacter ?? settings.speakInCharacter;
  const speechMode = itemNotification?.speechMode ?? settings.speechMode;
  const hasCustomDelivery =
    itemNotification?.windowsPopup !== undefined ||
    itemNotification?.speakInCharacter !== undefined ||
    itemNotification?.speechMode !== undefined;
  const active = settings.enabled && sourceEnabled && !muted && leadMinutes.length > 0;
  return {
    active,
    sourceEnabled,
    muted,
    leadMinutes,
    windowsPopup,
    speakInCharacter,
    speechMode,
    hasCustomDelivery,
  };
}

export interface EffectiveAutomationNotification {
  readonly finishActive: boolean;
  readonly preRunActive: boolean;
  readonly sourceEnabled: boolean;
  readonly muted: boolean;
  readonly notifyOnFinish: boolean;
  readonly preRunLeadMinutes: readonly number[];
  readonly windowsPopup: boolean;
  readonly speakInCharacter: boolean;
  readonly hasCustomDelivery: boolean;
}

export function resolveAutomationNotification(params: {
  readonly settings: GlobalNotificationDefaults;
  readonly notification?: AutomationNotification | null;
  readonly legacyAnnounceAudio?: boolean;
  readonly muted?: boolean;
}): EffectiveAutomationNotification {
  const { settings, notification, legacyAnnounceAudio } = params;
  const muted = Boolean(params.muted);
  const sourceEnabled = settings.automationsEnabled;
  const normalized = normalizeAutomationNotification(notification, legacyAnnounceAudio);
  const windowsPopup = normalized.windowsPopup ?? settings.windowsPopup;
  const speakInCharacter =
    normalized.speakInCharacter ??
    (legacyAnnounceAudio === false ? false : settings.speakInCharacter);
  const hasCustomDelivery =
    normalized.windowsPopup !== undefined || normalized.speakInCharacter !== undefined;
  const gate = settings.enabled && sourceEnabled && !muted;
  return {
    finishActive: gate && normalized.notifyOnFinish,
    preRunActive: gate && normalized.preRunLeadMinutes.length > 0,
    sourceEnabled,
    muted,
    notifyOnFinish: normalized.notifyOnFinish,
    preRunLeadMinutes: normalized.preRunLeadMinutes,
    windowsPopup,
    speakInCharacter,
    hasCustomDelivery,
  };
}
