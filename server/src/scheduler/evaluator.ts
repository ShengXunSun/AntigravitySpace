import {
  formatLocalHHmm,
  formatMinutesToHHmm,
  parseTimeToMinutes,
  sortBlocks,
  type CalendarEventItem,
  type DailyPlan,
  type TimeBlock,
} from '@daily-space/core';
import {
  makeBlockOccurrenceKey,
  makeCalendarOccurrenceKey,
  normalizeReminderLeadMinutes,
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
}

export interface DueBlockReminder extends DueReminderBase {
  readonly source: 'block';
  readonly block: TimeBlock;
}

export interface DueCalendarReminder extends DueReminderBase {
  readonly source: 'calendar';
  readonly event: CalendarEventItem;
}

export type DueReminder = DueBlockReminder | DueCalendarReminder;

export interface EvaluateDueRemindersParams {
  readonly plan: DailyPlan;
  readonly nowHHmm: string;
  readonly nowMinutesOverride?: number;
  readonly leadMinutesList?: readonly number[];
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
  readonly leadMinutesList: readonly number[];
  readonly sentKeys: ReadonlySet<string>;
  readonly mutedKeys?: ReadonlySet<string>;
  readonly graceMinutes?: number;
  readonly startGraceMinutes?: number;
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

export function evaluateDueReminders(params: EvaluateDueRemindersParams): DueBlockReminder[] {
  const graceMinutes = Math.max(0, Math.trunc(params.graceMinutes ?? DEFAULT_GRACE_MINUTES));
  const startGraceMinutes = Math.max(
    graceMinutes,
    Math.trunc(params.startGraceMinutes ?? graceMinutes),
  );
  const nowMin =
    params.nowMinutesOverride !== undefined && Number.isFinite(params.nowMinutesOverride)
      ? Math.trunc(params.nowMinutesOverride)
      : parseTimeToMinutes(params.nowHHmm);
  const sharedCheckpointsDesc =
    params.leadMinutesList !== undefined
      ? normalizeReminderLeadMinutes(params.leadMinutesList)
      : null;
  if (sharedCheckpointsDesc !== null && sharedCheckpointsDesc.length === 0) {
    return [];
  }
  const sharedCheckpointsAsc = sharedCheckpointsDesc ? [...sharedCheckpointsDesc].reverse() : null;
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

    const startMin = parseTimeToMinutes(block.startTime);
    const startKey = makeReminderKey(params.plan.date, block.id, 'start');
    const startSent = params.sentKeys.has(startKey);
    const eventTitle = block.title.trim() || 'Scheduled block';
    const detail = block.instruction.trim();

    if (sharedCheckpointsDesc && sharedCheckpointsAsc) {
      for (const cp of sharedCheckpointsAsc) {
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
        const remainingLeadMinutes = sharedCheckpointsDesc.filter((c) => c < cp);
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
        });
        break;
      }
      continue;
    }

    if (!startSent && nowMin >= startMin && nowMin <= startMin + graceMinutes) {
      due.push({
        source: 'block',
        key: startKey,
        occurrenceKey,
        date: params.plan.date,
        phase: 'start',
        leadMinutes: 0,
        remainingLeadMinutes: [],
        block,
        triggerHHmm: block.startTime,
        startHHmm: block.startTime,
        endHHmm: block.endTime,
        minutesUntilStart: 0,
        eventTitle,
        detail,
      });
      continue;
    }

    if (block.remindLeadMinutes <= 0 || nowMin >= startMin || startSent) {
      continue;
    }

    const leadMin = startMin - block.remindLeadMinutes;
    const leadKey = makeReminderKey(params.plan.date, block.id, 'lead');
    if (
      leadMin >= 0 &&
      nowMin >= leadMin &&
      nowMin <= leadMin + graceMinutes &&
      !params.sentKeys.has(leadKey)
    ) {
      due.push({
        source: 'block',
        key: leadKey,
        occurrenceKey,
        date: params.plan.date,
        phase: 'lead',
        leadMinutes: block.remindLeadMinutes,
        remainingLeadMinutes: [0],
        block,
        triggerHHmm: formatMinutesToHHmm(leadMin),
        startHHmm: block.startTime,
        endHHmm: block.endTime,
        minutesUntilStart: startMin - nowMin,
        eventTitle,
        detail,
      });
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
  const checkpointsDesc = normalizeReminderLeadMinutes(params.leadMinutesList);
  if (checkpointsDesc.length === 0 || params.events.length === 0) {
    return [];
  }
  const checkpointsAsc = [...checkpointsDesc].reverse();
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

export interface NextReminderWakeParams {
  readonly today: string;
  readonly todayPlan: DailyPlan;
  readonly tomorrow?: string;
  readonly tomorrowPlan?: DailyPlan;
  readonly nowMs: number;
  readonly nowHHmm: string;
  readonly timezone: string;
  readonly leadMinutesList: readonly number[];
  readonly blocksEnabled: boolean;
  readonly calendarEnabled: boolean;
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
  const checkpointsDesc = normalizeReminderLeadMinutes(params.leadMinutesList);
  if (checkpointsDesc.length === 0) {
    return { nextDueMs: null, nextPrefetchAtMs: null, duePrefetch: [] };
  }
  const nowMin = parseTimeToMinutes(params.nowHHmm);
  const nowMinuteStartMs = params.nowMs - (params.nowMs % 60_000);
  const prefetchLeadMs = Math.max(0, Math.trunc(params.prefetchLeadMs));
  let nextDueMs: number | null = null;
  let nextPrefetchAtMs: number | null = null;
  const duePrefetch: DueReminder[] = [];

  const recordWake = (triggerMs: number, buildReminder: () => DueReminder, key: string) => {
    if (triggerMs <= params.nowMs) return;
    if (nextDueMs === null || triggerMs < nextDueMs) {
      nextDueMs = triggerMs;
    }
    if (prefetchLeadMs > 0 && !params.prefetchedKeys.has(key)) {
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
          }),
          key,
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
          }),
          key,
        );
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

  // Dedupe calendar items that appear in both today and tomorrow plans across midnight.
  const uniquePrefetch: DueReminder[] = [];
  const emitted = new Set<string>();
  for (const item of duePrefetch) {
    const id =
      item.source === 'calendar'
        ? `cal:${item.event.id}:${item.event.startIso}:m${item.leadMinutes}`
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
