import {
  formatLocalDate,
  formatLocalHHmm,
  formatMinutesToHHmm,
  parseTimeToMinutes,
  sortBlocks,
  type CalendarEventItem,
  type DailyPlan,
  type TimeBlock,
} from '@daily-space/core';
import {
  DEFAULT_ITEM_LEAD_MINUTES,
  DEFAULT_REMINDER_SETTINGS,
  makeAutomationOccurrenceKey,
  makeBlockOccurrenceKey,
  makeCalendarNotificationKey,
  makeCalendarOccurrenceKey,
  normalizeReminderLeadMinutes,
  resolveAutomationNotification,
  resolveTimedItemNotification,
  type AutomationJob,
  type CalendarNotificationsMap,
  type ReminderSettings,
  type ReminderSpeechMode,
} from '@antigravity-space/shared';

export type ReminderPhase = 'lead' | 'start';

export type ReminderKey = string;

interface DueReminderBase {
  readonly key: ReminderKey;
  readonly occurrenceKey: string;
  readonly date: string;
  readonly phase: ReminderPhase;
  readonly leadMinutes: number;
  readonly remainingLeadMinutes: readonly number[];
  readonly triggerHHmm: string;
  readonly startHHmm: string;
  readonly endHHmm: string;
  readonly minutesUntilStart: number;
  readonly minutesLate?: number;
  readonly eventTitle: string;
  readonly detail: string;
  readonly windowsPopup: boolean;
  readonly speakInCharacter: boolean;
  readonly speechMode: ReminderSpeechMode;
}

export interface DueBlockReminder extends DueReminderBase {
  readonly source: 'block';
  readonly block: TimeBlock;
}

export interface DueCalendarReminder extends DueReminderBase {
  readonly source: 'calendar';
  readonly event: CalendarEventItem;
}

export interface DueAutomationPreReminder extends DueReminderBase {
  readonly source: 'automation';
  readonly job: AutomationJob;
  readonly runIso: string;
}

export type DueReminder = DueBlockReminder | DueCalendarReminder | DueAutomationPreReminder;

export interface EvaluateDueRemindersParams {
  readonly plan: DailyPlan;
  readonly nowHHmm: string;
  readonly nowMinutesOverride?: number;
  readonly leadMinutesList?: readonly number[];
  readonly settings?: ReminderSettings;
  readonly sentKeys: ReadonlySet<string>;
  readonly mutedKeys?: ReadonlySet<string>;
  readonly graceMinutes?: number;
  readonly startGraceMinutes?: number;
}

export interface EvaluateDueCalendarRemindersParams {
  readonly date: string;
  readonly events: readonly CalendarEventItem[];
  readonly nowMs: number;
  readonly timezone: string;
  readonly leadMinutesList?: readonly number[];
  readonly settings?: ReminderSettings;
  readonly calendarNotifications?: Readonly<CalendarNotificationsMap>;
  readonly sentKeys: ReadonlySet<string>;
  readonly mutedKeys?: ReadonlySet<string>;
  readonly graceMinutes?: number;
  readonly startGraceMinutes?: number;
}

export interface EvaluateDueAutomationPreRemindersParams {
  readonly automations: readonly AutomationJob[];
  readonly nowMs: number;
  readonly timezone: string;
  readonly settings?: ReminderSettings;
  readonly sentKeys: ReadonlySet<string>;
  readonly mutedKeys?: ReadonlySet<string>;
  readonly graceMinutes?: number;
}

export interface FormattedReminderMessage {
  readonly title: string;
  readonly body: string;
}

export const DEFAULT_GRACE_MINUTES = 2;

export function makeReminderKey(date: string, blockId: string, phase: ReminderPhase): ReminderKey {
  return `${date}:${blockId}:${phase}`;
}

export function makeBlockCheckpointKey(
  date: string,
  blockId: string,
  leadMinutes: number,
): ReminderKey {
  const safe = Math.max(0, Math.trunc(leadMinutes));
  return safe === 0 ? makeReminderKey(date, blockId, 'start') : `${date}:${blockId}:m${safe}`;
}

export function makeCalendarReminderKey(
  date: string,
  eventId: string,
  leadMinutes: number,
  startIso: string,
): ReminderKey {
  return `${date}:gcal:${eventId}:m${Math.max(0, Math.trunc(leadMinutes))}:${startIso}`;
}

export function makeAutomationPreReminderKey(
  date: string,
  jobId: string,
  leadMinutes: number,
  runIso: string,
): ReminderKey {
  return `${date}:auto-pre:${jobId}:m${Math.max(1, Math.trunc(leadMinutes))}:${runIso}`;
}

function getBlockCheckpoints(
  block: TimeBlock,
  settings: ReminderSettings,
  fallbackLeadMinutes?: readonly number[],
): {
  readonly checkpointsDesc: readonly number[];
  readonly windowsPopup: boolean;
  readonly speakInCharacter: boolean;
  readonly speechMode: ReminderSpeechMode;
} {
  if (block.notification !== undefined) {
    const resolved = resolveTimedItemNotification({
      settings,
      source: 'block',
      itemNotification: block.notification,
    });
    return {
      checkpointsDesc: resolved.leadMinutes,
      windowsPopup: resolved.windowsPopup,
      speakInCharacter: resolved.speakInCharacter,
      speechMode: resolved.speechMode,
    };
  }
  const checkpointsDesc =
    fallbackLeadMinutes !== undefined
      ? normalizeReminderLeadMinutes(fallbackLeadMinutes)
      : [...DEFAULT_ITEM_LEAD_MINUTES];
  return {
    checkpointsDesc,
    windowsPopup: settings.windowsPopup,
    speakInCharacter: settings.speakInCharacter,
    speechMode: settings.speechMode,
  };
}

function getCalendarEventCheckpoints(
  event: CalendarEventItem,
  settings: ReminderSettings,
  calendarNotifications?: Readonly<CalendarNotificationsMap>,
  fallbackLeadMinutes?: readonly number[],
): {
  readonly checkpointsDesc: readonly number[];
  readonly windowsPopup: boolean;
  readonly speakInCharacter: boolean;
  readonly speechMode: ReminderSpeechMode;
} {
  const entry = calendarNotifications?.[makeCalendarNotificationKey(event.id, event.startIso)];
  if (entry !== undefined) {
    const resolved = resolveTimedItemNotification({
      settings,
      source: 'calendar',
      itemNotification: entry.notification,
    });
    return {
      checkpointsDesc: resolved.leadMinutes,
      windowsPopup: resolved.windowsPopup,
      speakInCharacter: resolved.speakInCharacter,
      speechMode: resolved.speechMode,
    };
  }
  const checkpointsDesc =
    fallbackLeadMinutes !== undefined
      ? normalizeReminderLeadMinutes(fallbackLeadMinutes)
      : [...DEFAULT_ITEM_LEAD_MINUTES];
  return {
    checkpointsDesc,
    windowsPopup: settings.windowsPopup,
    speakInCharacter: settings.speakInCharacter,
    speechMode: settings.speechMode,
  };
}

function collectJobCandidateRuns(job: AutomationJob): readonly string[] {
  if (job.nextRuns && job.nextRuns.length > 0) {
    return job.nextRuns;
  }
  return job.nextRunAt ? [job.nextRunAt] : [];
}

export function evaluateDueReminders(params: EvaluateDueRemindersParams): DueBlockReminder[] {
  const settings = params.settings ?? DEFAULT_REMINDER_SETTINGS;
  const graceMinutes = Math.max(0, Math.trunc(params.graceMinutes ?? DEFAULT_GRACE_MINUTES));
  const startGraceMinutes = Math.max(
    graceMinutes,
    Math.trunc(params.startGraceMinutes ?? graceMinutes),
  );
  const nowMin =
    params.nowMinutesOverride !== undefined && Number.isFinite(params.nowMinutesOverride)
      ? Math.trunc(params.nowMinutesOverride)
      : parseTimeToMinutes(params.nowHHmm);
  const due: DueBlockReminder[] = [];

  for (const block of sortBlocks(params.plan.blocks)) {
    // Only remind on planned blocks. Active blocks were already started, and done/skipped are closed.
    if (block.status !== 'planned') {
      continue;
    }

    const occurrenceKey = makeBlockOccurrenceKey(params.plan.date, block.id, block.startTime);
    if (params.mutedKeys?.has(occurrenceKey)) {
      continue;
    }

    const { checkpointsDesc, windowsPopup, speakInCharacter, speechMode } = getBlockCheckpoints(
      block,
      settings,
      params.leadMinutesList,
    );
    if (checkpointsDesc.length === 0) {
      continue;
    }
    const checkpointsAsc = [...checkpointsDesc].reverse();

    const startMin = parseTimeToMinutes(block.startTime);
    const startKey = makeReminderKey(params.plan.date, block.id, 'start');
    const startSent = params.sentKeys.has(startKey);
    const eventTitle = block.title.trim() || 'Scheduled block';
    const detail = block.instruction.trim();

    for (const cp of checkpointsAsc) {
      if (cp > 0 && (nowMin >= startMin || startSent)) {
        continue;
      }
      const triggerMin = startMin - cp;
      const elapsedMin = nowMin - triggerMin;
      const allowedGrace = cp === 0 ? startGraceMinutes : graceMinutes;
      if (elapsedMin < 0 || elapsedMin > allowedGrace) {
        continue;
      }
      const key = makeBlockCheckpointKey(params.plan.date, block.id, cp);
      if (params.sentKeys.has(key)) {
        break;
      }
      const remainingLeadMinutes = checkpointsDesc.filter((c) => c < cp);
      const normalizedTrigger = ((triggerMin % 1440) + 1440) % 1440;
      const minutesLate = cp === 0 && elapsedMin >= 2 ? Math.trunc(elapsedMin) : undefined;
      due.push({
        source: 'block',
        key,
        occurrenceKey,
        date: params.plan.date,
        phase: cp === 0 ? 'start' : 'lead',
        leadMinutes: cp,
        remainingLeadMinutes,
        block,
        triggerHHmm: formatMinutesToHHmm(normalizedTrigger),
        startHHmm: block.startTime,
        endHHmm: block.endTime,
        minutesUntilStart: cp === 0 ? 0 : Math.max(1, startMin - nowMin),
        ...(minutesLate !== undefined ? { minutesLate } : {}),
        eventTitle,
        detail,
        windowsPopup,
        speakInCharacter,
        speechMode,
      });
      break;
    }
  }

  due.sort((left, right) => {
    if (left.triggerHHmm !== right.triggerHHmm) {
      return left.triggerHHmm < right.triggerHHmm ? -1 : 1;
    }
    if (left.phase !== right.phase) {
      return left.phase === 'start' ? -1 : 1;
    }
    if (left.block.startTime !== right.block.startTime) {
      return left.block.startTime < right.block.startTime ? -1 : 1;
    }
    return left.block.id.localeCompare(right.block.id);
  });

  return due;
}

export function evaluateDueCalendarReminders(
  params: EvaluateDueCalendarRemindersParams,
): DueCalendarReminder[] {
  if (params.events.length === 0) {
    return [];
  }
  const settings = params.settings ?? DEFAULT_REMINDER_SETTINGS;
  const graceMinutes = Math.max(0, Math.trunc(params.graceMinutes ?? DEFAULT_GRACE_MINUTES));
  const startGraceMinutes = Math.max(
    graceMinutes,
    Math.trunc(params.startGraceMinutes ?? graceMinutes),
  );
  const due: DueCalendarReminder[] = [];

  for (const event of params.events) {
    if (event.allDay) continue;
    const startMs = Date.parse(event.startIso);
    if (!Number.isFinite(startMs)) continue;

    const occurrenceKey = makeCalendarOccurrenceKey(params.date, event.id, event.startIso);
    if (params.mutedKeys?.has(occurrenceKey)) {
      continue;
    }

    const { checkpointsDesc, windowsPopup, speakInCharacter, speechMode } =
      getCalendarEventCheckpoints(
        event,
        settings,
        params.calendarNotifications,
        params.leadMinutesList,
      );
    if (checkpointsDesc.length === 0) {
      continue;
    }
    const checkpointsAsc = [...checkpointsDesc].reverse();

    const startKey = makeCalendarReminderKey(params.date, event.id, 0, event.startIso);
    const startSent = params.sentKeys.has(startKey);
    const startDate = new Date(startMs);
    const startHHmm = formatLocalHHmm(startDate, params.timezone);
    const endMs = Date.parse(event.endIso);
    const endHHmm = Number.isFinite(endMs)
      ? formatLocalHHmm(new Date(endMs), params.timezone)
      : startHHmm;
    const eventTitle = event.summary.trim() || 'Calendar event';
    const detail = event.location.trim();

    for (const cp of checkpointsAsc) {
      if (cp > 0 && (params.nowMs >= startMs || startSent)) {
        continue;
      }
      const triggerMs = startMs - cp * 60_000;
      const elapsedMin = (params.nowMs - triggerMs) / 60_000;
      const allowedGrace = cp === 0 ? startGraceMinutes : graceMinutes;
      if (elapsedMin < 0 || elapsedMin > allowedGrace) {
        continue;
      }
      const key = makeCalendarReminderKey(params.date, event.id, cp, event.startIso);
      if (params.sentKeys.has(key)) {
        break;
      }
      const remainingLeadMinutes = checkpointsDesc.filter((c) => c < cp);
      const minutesUntilStart =
        cp === 0 ? 0 : Math.max(1, Math.round((startMs - params.nowMs) / 60_000));
      const minutesLate = cp === 0 && elapsedMin >= 2 ? Math.round(elapsedMin) : undefined;
      due.push({
        source: 'calendar',
        key,
        occurrenceKey,
        date: params.date,
        phase: cp === 0 ? 'start' : 'lead',
        leadMinutes: cp,
        remainingLeadMinutes,
        event,
        triggerHHmm: formatLocalHHmm(new Date(triggerMs), params.timezone),
        startHHmm,
        endHHmm,
        minutesUntilStart,
        ...(minutesLate !== undefined ? { minutesLate } : {}),
        eventTitle,
        detail,
        windowsPopup,
        speakInCharacter,
        speechMode,
      });
      // Emit only the most urgent due checkpoint for this event on a single tick.
      break;
    }
  }

  due.sort((left, right) => {
    if (left.event.startIso !== right.event.startIso) {
      return left.event.startIso < right.event.startIso ? -1 : 1;
    }
    if (left.phase !== right.phase) {
      return left.phase === 'start' ? -1 : 1;
    }
    return left.event.id.localeCompare(right.event.id);
  });

  return due;
}

export function evaluateDueAutomationPreReminders(
  params: EvaluateDueAutomationPreRemindersParams,
): DueAutomationPreReminder[] {
  if (params.automations.length === 0) return [];
  const settings = params.settings ?? DEFAULT_REMINDER_SETTINGS;
  const graceMinutes = Math.max(0, Math.trunc(params.graceMinutes ?? DEFAULT_GRACE_MINUTES));
  const due: DueAutomationPreReminder[] = [];

  for (const job of params.automations) {
    if (!job.enabled) continue;
    const occurrenceKey = makeAutomationOccurrenceKey(job.id);
    const eff = resolveAutomationNotification({
      settings,
      notification: job.notification,
      legacyAnnounceAudio: job.announceAudio,
      muted: params.mutedKeys?.has(occurrenceKey),
    });
    if (!eff.preRunActive || eff.preRunLeadMinutes.length === 0) continue;

    const checkpointsDesc = eff.preRunLeadMinutes;
    const checkpointsAsc = [...checkpointsDesc].reverse();
    const runs = collectJobCandidateRuns(job);

    for (const runIso of runs) {
      const startMs = Date.parse(runIso);
      if (!Number.isFinite(startMs) || params.nowMs >= startMs) continue;
      const tz = job.timezone?.trim() || params.timezone;
      const runDate = formatLocalDate(new Date(startMs), tz);
      const startHHmm = formatLocalHHmm(new Date(startMs), tz);

      for (const cp of checkpointsAsc) {
        const triggerMs = startMs - cp * 60_000;
        const elapsedMin = (params.nowMs - triggerMs) / 60_000;
        if (elapsedMin < 0 || elapsedMin > graceMinutes) {
          continue;
        }
        const key = makeAutomationPreReminderKey(runDate, job.id, cp, runIso);
        if (params.sentKeys.has(key)) {
          break;
        }
        const remainingLeadMinutes = checkpointsDesc.filter((c) => c < cp);
        const minutesUntilStart = Math.max(1, Math.round((startMs - params.nowMs) / 60_000));
        due.push({
          source: 'automation',
          key,
          occurrenceKey,
          date: runDate,
          phase: 'lead',
          leadMinutes: cp,
          remainingLeadMinutes,
          job,
          runIso,
          triggerHHmm: formatLocalHHmm(new Date(triggerMs), tz),
          startHHmm,
          endHHmm: startHHmm,
          minutesUntilStart,
          eventTitle: job.name.trim() || 'Automation',
          detail: job.description.trim(),
          windowsPopup: eff.windowsPopup,
          speakInCharacter: eff.speakInCharacter,
          speechMode: settings.speechMode,
        });
        break;
      }
    }
  }

  due.sort((left, right) => {
    if (left.runIso !== right.runIso) return left.runIso < right.runIso ? -1 : 1;
    return left.job.id.localeCompare(right.job.id);
  });

  return due;
}

export interface NextReminderWakeParams {
  readonly today: string;
  readonly todayPlan: DailyPlan;
  readonly tomorrow?: string;
  readonly tomorrowPlan?: DailyPlan;
  readonly nowMs: number;
  readonly nowHHmm: string;
  readonly timezone: string;
  readonly leadMinutesList?: readonly number[];
  readonly settings?: ReminderSettings;
  readonly calendarNotifications?: Readonly<CalendarNotificationsMap>;
  readonly automations?: readonly AutomationJob[];
  readonly blocksEnabled: boolean;
  readonly calendarEnabled: boolean;
  readonly automationsEnabled?: boolean;
  readonly sentKeys: ReadonlySet<string>;
  readonly mutedKeys: ReadonlySet<string>;
  readonly prefetchedKeys: ReadonlySet<string>;
  readonly prefetchLeadMs: number;
}

export interface NextReminderWakeResult {
  readonly nextDueMs: number | null;
  readonly nextPrefetchAtMs: number | null;
  readonly duePrefetch: readonly DueReminder[];
}

export function findNextReminderWake(params: NextReminderWakeParams): NextReminderWakeResult {
  const settings = params.settings ?? DEFAULT_REMINDER_SETTINGS;
  const nowMin = parseTimeToMinutes(params.nowHHmm);
  const nowMinuteStartMs = params.nowMs - (params.nowMs % 60_000);
  const prefetchLeadMs = Math.max(0, Math.trunc(params.prefetchLeadMs));
  let nextDueMs: number | null = null;
  let nextPrefetchAtMs: number | null = null;
  const duePrefetch: DueReminder[] = [];

  const recordWake = (
    triggerMs: number,
    buildReminder: () => DueReminder,
    key: string,
    shouldPrefetch: boolean,
  ) => {
    if (triggerMs <= params.nowMs) return;
    if (nextDueMs === null || triggerMs < nextDueMs) {
      nextDueMs = triggerMs;
    }
    if (shouldPrefetch && prefetchLeadMs > 0 && !params.prefetchedKeys.has(key)) {
      const prefetchAt = triggerMs - prefetchLeadMs;
      if (prefetchAt <= params.nowMs) {
        duePrefetch.push(buildReminder());
      } else if (nextPrefetchAtMs === null || prefetchAt < nextPrefetchAtMs) {
        nextPrefetchAtMs = prefetchAt;
      }
    }
  };

  const scanBlocks = (plan: DailyPlan, dayOffsetMin: number) => {
    for (const block of plan.blocks) {
      if (block.status !== 'planned') continue;
      const occurrenceKey = makeBlockOccurrenceKey(plan.date, block.id, block.startTime);
      if (params.mutedKeys.has(occurrenceKey)) continue;
      const startKey = makeReminderKey(plan.date, block.id, 'start');
      if (params.sentKeys.has(startKey)) continue;
      const { checkpointsDesc, windowsPopup, speakInCharacter, speechMode } = getBlockCheckpoints(
        block,
        settings,
        params.leadMinutesList,
      );
      if (checkpointsDesc.length === 0) continue;
      const startMin = parseTimeToMinutes(block.startTime);
      const eventTitle = block.title.trim() || 'Scheduled block';
      const detail = block.instruction.trim();
      for (const cp of checkpointsDesc) {
        const key = makeBlockCheckpointKey(plan.date, block.id, cp);
        if (params.sentKeys.has(key)) continue;
        const triggerMin = dayOffsetMin + startMin - cp;
        const triggerMs = nowMinuteStartMs + (triggerMin - nowMin) * 60_000;
        if (triggerMs <= params.nowMs) continue;
        const normalizedTrigger = (((startMin - cp) % 1440) + 1440) % 1440;
        recordWake(
          triggerMs,
          () => ({
            source: 'block',
            key,
            occurrenceKey,
            date: plan.date,
            phase: cp === 0 ? 'start' : 'lead',
            leadMinutes: cp,
            remainingLeadMinutes: checkpointsDesc.filter((c) => c < cp),
            block,
            triggerHHmm: formatMinutesToHHmm(normalizedTrigger),
            startHHmm: block.startTime,
            endHHmm: block.endTime,
            minutesUntilStart: cp,
            eventTitle,
            detail,
            windowsPopup,
            speakInCharacter,
            speechMode,
          }),
          key,
          speechMode === 'llm',
        );
      }
    }
  };

  const scanCalendar = (date: string, events: readonly CalendarEventItem[]) => {
    for (const event of events) {
      if (event.allDay) continue;
      const startMs = Date.parse(event.startIso);
      if (!Number.isFinite(startMs)) continue;
      const occurrenceKey = makeCalendarOccurrenceKey(date, event.id, event.startIso);
      if (params.mutedKeys.has(occurrenceKey)) continue;
      const startKey = makeCalendarReminderKey(date, event.id, 0, event.startIso);
      if (params.sentKeys.has(startKey)) continue;
      const { checkpointsDesc, windowsPopup, speakInCharacter, speechMode } =
        getCalendarEventCheckpoints(
          event,
          settings,
          params.calendarNotifications,
          params.leadMinutesList,
        );
      if (checkpointsDesc.length === 0) continue;
      const startHHmm = formatLocalHHmm(new Date(startMs), params.timezone);
      const endMs = Date.parse(event.endIso);
      const endHHmm = Number.isFinite(endMs)
        ? formatLocalHHmm(new Date(endMs), params.timezone)
        : startHHmm;
      const eventTitle = event.summary.trim() || 'Calendar event';
      const detail = event.location.trim();
      for (const cp of checkpointsDesc) {
        const key = makeCalendarReminderKey(date, event.id, cp, event.startIso);
        if (params.sentKeys.has(key)) continue;
        const triggerMs = startMs - cp * 60_000;
        if (triggerMs <= params.nowMs) continue;
        recordWake(
          triggerMs,
          () => ({
            source: 'calendar',
            key,
            occurrenceKey,
            date,
            phase: cp === 0 ? 'start' : 'lead',
            leadMinutes: cp,
            remainingLeadMinutes: checkpointsDesc.filter((c) => c < cp),
            event,
            triggerHHmm: formatLocalHHmm(new Date(triggerMs), params.timezone),
            startHHmm,
            endHHmm,
            minutesUntilStart: cp,
            eventTitle,
            detail,
            windowsPopup,
            speakInCharacter,
            speechMode,
          }),
          key,
          speechMode === 'llm',
        );
      }
    }
  };

  const scanAutomations = (jobs: readonly AutomationJob[]) => {
    for (const job of jobs) {
      if (!job.enabled) continue;
      const occurrenceKey = makeAutomationOccurrenceKey(job.id);
      const eff = resolveAutomationNotification({
        settings,
        notification: job.notification,
        legacyAnnounceAudio: job.announceAudio,
        muted: params.mutedKeys.has(occurrenceKey),
      });
      if (!eff.preRunActive || eff.preRunLeadMinutes.length === 0) continue;
      const checkpointsDesc = eff.preRunLeadMinutes;
      const tz = job.timezone?.trim() || params.timezone;
      for (const runIso of collectJobCandidateRuns(job)) {
        const startMs = Date.parse(runIso);
        if (!Number.isFinite(startMs) || startMs <= params.nowMs) continue;
        const runDate = formatLocalDate(new Date(startMs), tz);
        const startHHmm = formatLocalHHmm(new Date(startMs), tz);
        for (const cp of checkpointsDesc) {
          const key = makeAutomationPreReminderKey(runDate, job.id, cp, runIso);
          if (params.sentKeys.has(key)) continue;
          const triggerMs = startMs - cp * 60_000;
          if (triggerMs <= params.nowMs) continue;
          recordWake(
            triggerMs,
            () => ({
              source: 'automation',
              key,
              occurrenceKey,
              date: runDate,
              phase: 'lead',
              leadMinutes: cp,
              remainingLeadMinutes: checkpointsDesc.filter((c) => c < cp),
              job,
              runIso,
              triggerHHmm: formatLocalHHmm(new Date(triggerMs), tz),
              startHHmm,
              endHHmm: startHHmm,
              minutesUntilStart: cp,
              eventTitle: job.name.trim() || 'Automation',
              detail: job.description.trim(),
              windowsPopup: eff.windowsPopup,
              speakInCharacter: eff.speakInCharacter,
              speechMode: settings.speechMode,
            }),
            key,
            settings.speechMode === 'llm',
          );
        }
      }
    }
  };

  if (params.blocksEnabled) {
    scanBlocks(params.todayPlan, 0);
    if (params.tomorrowPlan) scanBlocks(params.tomorrowPlan, 1440);
  }
  if (params.calendarEnabled) {
    scanCalendar(params.today, params.todayPlan.calendarEvents);
    if (params.tomorrow && params.tomorrowPlan) {
      scanCalendar(params.tomorrow, params.tomorrowPlan.calendarEvents);
    }
  }
  if ((params.automationsEnabled ?? settings.automationsEnabled) && params.automations) {
    scanAutomations(params.automations);
  }

  // Dedupe calendar items that appear in both today and tomorrow plans across midnight.
  const uniquePrefetch: DueReminder[] = [];
  const emitted = new Set<string>();
  for (const item of duePrefetch) {
    const id =
      item.source === 'calendar'
        ? `cal:${item.event.id}:${item.event.startIso}:m${item.leadMinutes}`
        : item.source === 'automation'
          ? `auto:${item.key}`
          : `blk:${item.key}`;
    if (emitted.has(id)) continue;
    emitted.add(id);
    uniquePrefetch.push(item);
  }

  return { nextDueMs, nextPrefetchAtMs, duePrefetch: uniquePrefetch };
}

export function formatReminderMessage(reminder: DueReminder): FormattedReminderMessage {
  const timeRange =
    reminder.endHHmm && reminder.endHHmm !== reminder.startHHmm
      ? `${reminder.startHHmm} to ${reminder.endHHmm}`
      : reminder.startHHmm;
  const detail = reminder.detail.trim();

  if (reminder.phase === 'lead') {
    const mins = reminder.minutesUntilStart;
    return {
      title: `In ${mins} min: ${reminder.eventTitle}`,
      body: detail.length > 0 ? `${timeRange} (${detail})` : timeRange,
    };
  }

  if (reminder.minutesLate !== undefined && reminder.minutesLate >= 2) {
    return {
      title: `Started ${reminder.minutesLate} min ago: ${reminder.eventTitle}`,
      body: detail.length > 0 ? `${timeRange} (${detail})` : `${timeRange} (missed while asleep)`,
    };
  }

  return {
    title: `Now: ${reminder.eventTitle}`,
    body:
      detail.length > 0
        ? `${timeRange} (${detail})`
        : reminder.source === 'calendar'
          ? `${timeRange} (starting now)`
          : `${timeRange} (time to start)`,
  };
}

export function formatCheckInPrompt(reminder: DueBlockReminder): string {
  const { block, date } = reminder;
  const instruction = block.instruction.trim();
  if (instruction.length > 0) {
    return `Daily Space check-in (${date} ${block.startTime} to ${block.endTime}): "${block.title}". Instruction: ${instruction}`;
  }
  return `Daily Space check-in (${date} ${block.startTime} to ${block.endTime}): "${block.title}". Help me start this scheduled block.`;
}
