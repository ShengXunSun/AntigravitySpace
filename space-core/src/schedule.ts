import {
  isSafeHttpUrl,
  isValidLocalDate,
  isValidLocalTime,
  type BlockConflict,
  type CalendarEventItem,
  type DailyGoal,
  type DailyPlan,
  type GoalDraft,
  type GoalStatus,
  type NowAndNext,
  type SpaceMutation,
  type SpaceProfile,
  type SpaceStoreState,
  type TimeBlock,
  type TimeBlockDraft,
  type TimedItemNotification,
  type WidgetPlacement,
} from './schema.js';

export type SpaceDomainErrorCode =
  | 'INVALID_TIME'
  | 'INVALID_TIME_RANGE'
  | 'INVALID_URL'
  | 'INVALID_INPUT'
  | 'NOT_FOUND';

export class SpaceDomainError extends Error {
  readonly code: SpaceDomainErrorCode;

  constructor(code: SpaceDomainErrorCode, message: string) {
    super(message);
    this.name = 'SpaceDomainError';
    this.code = code;
  }
}

export type IdGenerator = (prefix: string) => string;

const WEEKDAY_MAP: Readonly<Record<string, number>> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

function defaultMakeId(prefix: string): string {
  const randomUuid = globalThis.crypto?.randomUUID?.();
  if (randomUuid) {
    return `${prefix}_${randomUuid}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function parseTimeToMinutes(hhmm: string): number {
  if (!isValidLocalTime(hhmm)) {
    throw new SpaceDomainError(
      'INVALID_TIME',
      `Expected time formatted as HH:mm between 00:00 and 23:59, got "${hhmm}"`,
    );
  }
  const hours = Number(hhmm.slice(0, 2));
  const minutes = Number(hhmm.slice(3, 5));
  return hours * 60 + minutes;
}

export function formatMinutesToHHmm(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.trunc(totalMinutes)));
  const hours = String(Math.floor(clamped / 60)).padStart(2, '0');
  const minutes = String(clamped % 60).padStart(2, '0');
  return `${hours}:${minutes}`;
}

function readDatePart(parts: readonly Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes): string {
  return parts.find((part) => part.type === type)?.value ?? '';
}

export function formatLocalDate(date: Date, timezone: string): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = formatter.formatToParts(date);
  return `${readDatePart(parts, 'year')}-${readDatePart(parts, 'month')}-${readDatePart(parts, 'day')}`;
}

export function formatLocalHHmm(date: Date, timezone: string): string {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(date);
  const rawHour = readDatePart(parts, 'hour');
  const hour = rawHour === '24' ? '00' : rawHour;
  const minute = readDatePart(parts, 'minute');
  return `${hour}:${minute}`;
}

export function getLocalWeekday(date: Date | string, timezone: string): number {
  if (typeof date === 'string') {
    if (!isValidLocalDate(date)) {
      throw new SpaceDomainError('INVALID_INPUT', `Invalid local date "${date}"`);
    }
    const year = Number(date.slice(0, 4));
    const month = Number(date.slice(5, 7));
    const day = Number(date.slice(8, 10));
    return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  }
  const shortName = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    weekday: 'short',
  }).format(date);
  const weekday = WEEKDAY_MAP[shortName];
  if (weekday === undefined) {
    throw new SpaceDomainError('INVALID_INPUT', `Could not resolve weekday for timezone "${timezone}"`);
  }
  return weekday;
}

export function enumerateLocalDates(
  startDate: string,
  endDate: string,
  maxDays = 42,
): string[] {
  if (!isValidLocalDate(startDate) || !isValidLocalDate(endDate)) {
    throw new SpaceDomainError(
      'INVALID_INPUT',
      `Invalid date range "${startDate}" to "${endDate}"`,
    );
  }
  if (startDate > endDate) {
    throw new SpaceDomainError(
      'INVALID_INPUT',
      `Range startDate (${startDate}) must be on or before endDate (${endDate})`,
    );
  }
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ey, em, ed] = endDate.split('-').map(Number);
  const startMs = Date.UTC(sy ?? 1970, (sm ?? 1) - 1, sd ?? 1);
  const endMs = Date.UTC(ey ?? 1970, (em ?? 1) - 1, ed ?? 1);
  const totalDays = Math.floor((endMs - startMs) / 86_400_000) + 1;
  if (totalDays > maxDays) {
    throw new SpaceDomainError(
      'INVALID_INPUT',
      `Date range spans ${totalDays} days, exceeding maximum of ${maxDays} days`,
    );
  }
  const out: string[] = [];
  for (let i = 0; i < totalDays; i += 1) {
    const dt = new Date(startMs + i * 86_400_000);
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const d = String(dt.getUTCDate()).padStart(2, '0');
    out.push(`${y}-${m}-${d}`);
  }
  return out;
}

export function resolveActiveProfileId(state: SpaceStoreState, dateOrNow: Date | string): string {
  const fallback =
    state.profiles.find((profile) => profile.id === state.activeProfileId)?.id ??
    state.profiles[0]?.id ??
    state.activeProfileId;

  if (!state.autoSwitchProfileByDay) {
    return fallback;
  }

  const weekday = getLocalWeekday(dateOrNow, state.settings.timezone);
  const matched = state.profiles.find((profile) => profile.activeDays.includes(weekday));
  return matched?.id ?? fallback;
}

export function getOrCreateDayPlan(state: SpaceStoreState, date: string): DailyPlan {
  const existing = state.days[date];
  if (existing) {
    return existing;
  }
  return {
    date,
    goals: [],
    blocks: [],
    calendarEvents: [],
    calendarSyncedAt: null,
  };
}

export function sortBlocks(blocks: readonly TimeBlock[]): TimeBlock[] {
  return [...blocks].sort((left, right) => {
    if (left.startTime !== right.startTime) {
      return left.startTime < right.startTime ? -1 : 1;
    }
    if (left.endTime !== right.endTime) {
      return left.endTime < right.endTime ? -1 : 1;
    }
    const titleOrder = left.title.localeCompare(right.title);
    if (titleOrder !== 0) {
      return titleOrder;
    }
    return left.id.localeCompare(right.id);
  });
}

function projectEventToDayMinutes(
  event: CalendarEventItem,
  date: string,
  timezone: string,
): { readonly startMin: number; readonly endMin: number } | null {
  if (event.allDay) {
    return null;
  }
  const startDate = new Date(event.startIso);
  const endDate = new Date(event.endIso);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
    return null;
  }
  if (endDate.getTime() <= startDate.getTime()) {
    return null;
  }
  const startLocalDate = formatLocalDate(startDate, timezone);
  const endLocalDate = formatLocalDate(endDate, timezone);
  if (endLocalDate < date || startLocalDate > date) {
    return null;
  }
  const startMin = startLocalDate < date ? 0 : parseTimeToMinutes(formatLocalHHmm(startDate, timezone));
  const endMin = endLocalDate > date ? 1440 : parseTimeToMinutes(formatLocalHHmm(endDate, timezone));
  if (endMin <= startMin) {
    return null;
  }
  return { startMin, endMin };
}

export function detectConflicts(
  blocks: readonly TimeBlock[],
  calendarEvents: readonly CalendarEventItem[],
  date: string,
  timezone: string,
): BlockConflict[] {
  const activeOrPlanned = sortBlocks(blocks)
    .filter((block) => block.status === 'planned' || block.status === 'active')
    .map((block) => ({
      block,
      startMin: parseTimeToMinutes(block.startTime),
      endMin: parseTimeToMinutes(block.endTime),
    }));

  const projectedEvents: Array<{
    readonly event: CalendarEventItem;
    readonly startMin: number;
    readonly endMin: number;
  }> = [];
  for (const event of calendarEvents) {
    const window = projectEventToDayMinutes(event, date, timezone);
    if (window) {
      projectedEvents.push({ event, startMin: window.startMin, endMin: window.endMin });
    }
  }

  const conflicts: BlockConflict[] = [];

  for (const entry of activeOrPlanned) {
    for (const cal of projectedEvents) {
      const overlapStart = Math.max(entry.startMin, cal.startMin);
      const overlapEnd = Math.min(entry.endMin, cal.endMin);
      if (overlapEnd > overlapStart) {
        conflicts.push({
          kind: 'calendar',
          blockId: entry.block.id,
          calendarEventId: cal.event.id,
          calendarSummary: cal.event.summary,
          overlapStart: formatMinutesToHHmm(overlapStart),
          overlapEnd: formatMinutesToHHmm(overlapEnd),
          overlapMinutes: overlapEnd - overlapStart,
        });
      }
    }
  }

  for (let i = 0; i < activeOrPlanned.length; i += 1) {
    const left = activeOrPlanned[i];
    if (!left) {
      continue;
    }
    for (let j = i + 1; j < activeOrPlanned.length; j += 1) {
      const right = activeOrPlanned[j];
      if (!right) {
        continue;
      }
      if (right.startMin >= left.endMin) {
        break;
      }
      const overlapStart = Math.max(left.startMin, right.startMin);
      const overlapEnd = Math.min(left.endMin, right.endMin);
      if (overlapEnd > overlapStart) {
        conflicts.push({
          kind: 'block',
          blockId: left.block.id,
          otherBlockId: right.block.id,
          otherBlockTitle: right.block.title,
          overlapStart: formatMinutesToHHmm(overlapStart),
          overlapEnd: formatMinutesToHHmm(overlapEnd),
          overlapMinutes: overlapEnd - overlapStart,
        });
      }
    }
  }

  return conflicts;
}

export function resolveNowAndNext(blocks: readonly TimeBlock[], currentHHmm: string): NowAndNext {
  const nowMin = parseTimeToMinutes(currentHHmm);
  const remaining = sortBlocks(blocks)
    .filter((block) => block.status === 'planned' || block.status === 'active')
    .map((block) => ({
      block,
      startMin: parseTimeToMinutes(block.startTime),
      endMin: parseTimeToMinutes(block.endTime),
    }));

  const explicitActive =
    remaining.find(
      (entry) => entry.block.status === 'active' && entry.startMin <= nowMin && nowMin < entry.endMin,
    ) ?? remaining.find((entry) => entry.block.status === 'active');

  const scheduledActive = remaining.find(
    (entry) => entry.startMin <= nowMin && nowMin < entry.endMin,
  );

  const activeEntry = explicitActive ?? scheduledActive ?? null;
  const nextEntry =
    remaining.find(
      (entry) => entry.block.id !== activeEntry?.block.id && entry.startMin > nowMin,
    ) ?? null;

  let activeRemainingMinutes: number | null = null;
  let progressRatio: number | null = null;
  if (activeEntry) {
    const duration = activeEntry.endMin - activeEntry.startMin;
    activeRemainingMinutes = Math.max(0, activeEntry.endMin - nowMin);
    progressRatio = duration > 0 ? Math.max(0, Math.min(1, (nowMin - activeEntry.startMin) / duration)) : 1;
  }

  const nextStartsInMinutes = nextEntry ? Math.max(0, nextEntry.startMin - nowMin) : null;

  return {
    currentTime: currentHHmm,
    activeBlock: activeEntry?.block ?? null,
    nextBlock: nextEntry?.block ?? null,
    activeRemainingMinutes,
    nextStartsInMinutes,
    progressRatio,
  };
}

function normalizeGoalTitle(title: string): string {
  return title.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function carryOverUnfinishedGoals(
  fromGoals: readonly DailyGoal[],
  toGoals: readonly DailyGoal[],
  nowIso: string,
): DailyGoal[] {
  const existingIds = new Set(toGoals.map((goal) => goal.id));
  const existingTitles = new Set(toGoals.map((goal) => normalizeGoalTitle(goal.title)));
  const merged = [...toGoals];

  for (const goal of fromGoals) {
    if (goal.done) {
      continue;
    }
    const normalized = normalizeGoalTitle(goal.title);
    if (existingIds.has(goal.id) || existingTitles.has(normalized)) {
      continue;
    }
    merged.push({
      id: goal.id,
      title: goal.title,
      priority: goal.priority,
      done: false,
      status: goal.status === 'future' ? 'future' : 'active',
      targetDate: goal.targetDate ?? null,
      notes: goal.notes,
      createdAt: nowIso,
      completedAt: null,
      updatedAt: nowIso,
    });
    existingIds.add(goal.id);
    existingTitles.add(normalized);
  }

  return merged;
}

function assertValidTimeRange(startTime: string, endTime: string): void {
  const startMin = parseTimeToMinutes(startTime);
  const endMin = parseTimeToMinutes(endTime);
  if (startMin >= endMin) {
    throw new SpaceDomainError(
      'INVALID_TIME_RANGE',
      `Block startTime (${startTime}) must be strictly before endTime (${endTime})`,
    );
  }
}

export function migrateLegacyDayGoals(state: SpaceStoreState): SpaceStoreState {
  const sortedDates = Object.keys(state.days).sort();
  const byId = new Map<string, DailyGoal>();
  for (const date of sortedDates) {
    const plan = state.days[date];
    if (!plan) continue;
    for (const goal of plan.goals) {
      byId.set(goal.id, goal);
    }
  }
  if (byId.size === 0) {
    return state;
  }
  return {
    ...state,
    goals: [...byId.values()].slice(0, 200),
  };
}

function materializeGoal(
  draft: GoalDraft,
  existingById: ReadonlyMap<string, DailyGoal>,
  nowIso: string,
  makeId: IdGenerator,
): DailyGoal {
  const existing = draft.id ? existingById.get(draft.id) : undefined;
  let status: GoalStatus;
  if (draft.status !== undefined) {
    status = draft.status;
  } else if (draft.done !== undefined) {
    status = draft.done ? 'done' : existing?.status === 'future' ? 'future' : 'active';
  } else {
    status = existing?.status ?? 'active';
  }
  const done = status === 'done';
  const completedAt = done ? (existing?.completedAt ?? nowIso) : null;
  return {
    id: draft.id ?? makeId('goal'),
    title: draft.title.trim(),
    priority: draft.priority ?? existing?.priority ?? 'medium',
    done,
    status,
    targetDate: draft.targetDate === undefined ? (existing?.targetDate ?? null) : draft.targetDate,
    notes: draft.notes ?? existing?.notes ?? '',
    createdAt: existing?.createdAt ?? nowIso,
    completedAt,
    updatedAt: nowIso,
  };
}

function normalizeNotificationLeadMinutes(values: readonly number[]): number[] {
  const unique = new Set<number>();
  for (const v of values) {
    if (Number.isFinite(v)) {
      const n = Math.trunc(v);
      if (n >= 0 && n <= 120) unique.add(n);
    }
  }
  return [...unique].sort((a, b) => b - a);
}

function normalizeTimedItemNotification(raw: TimedItemNotification): TimedItemNotification {
  return {
    leadMinutes: normalizeNotificationLeadMinutes(raw.leadMinutes),
    ...(raw.windowsPopup !== undefined ? { windowsPopup: raw.windowsPopup } : {}),
    ...(raw.speakInCharacter !== undefined ? { speakInCharacter: raw.speakInCharacter } : {}),
    ...(raw.speechMode !== undefined ? { speechMode: raw.speechMode } : {}),
  };
}

function materializeBlock(
  draft: TimeBlockDraft,
  existingById: ReadonlyMap<string, TimeBlock>,
  defaultLeadMinutes: SpaceStoreState['settings']['reminderLeadMinutes'],
  makeId: IdGenerator,
): TimeBlock {
  assertValidTimeRange(draft.startTime, draft.endTime);
  const existing = draft.id ? existingById.get(draft.id) : undefined;
  const notification: TimedItemNotification =
    draft.notification !== undefined
      ? normalizeTimedItemNotification(draft.notification)
      : existing?.notification !== undefined
        ? normalizeTimedItemNotification(existing.notification)
        : { leadMinutes: [0] };
  return {
    id: draft.id ?? makeId('block'),
    startTime: draft.startTime,
    endTime: draft.endTime,
    title: draft.title.trim(),
    instruction: draft.instruction ?? existing?.instruction ?? '',
    status: draft.status ?? existing?.status ?? 'planned',
    goalId: draft.goalId === undefined ? (existing?.goalId ?? null) : draft.goalId,
    remindLeadMinutes: draft.remindLeadMinutes ?? existing?.remindLeadMinutes ?? defaultLeadMinutes,
    notification,
    triggerAgentCheckIn: draft.triggerAgentCheckIn ?? existing?.triggerAgentCheckIn ?? false,
  };
}

function withUpdatedDay(
  state: SpaceStoreState,
  date: string,
  updater: (plan: DailyPlan) => DailyPlan,
): SpaceStoreState {
  const current = getOrCreateDayPlan(state, date);
  const next = updater(current);
  if (next === current && state.days[date] === current) {
    return state;
  }
  return {
    ...state,
    days: {
      ...state.days,
      [date]: next,
    },
  };
}

function withUpdatedProfile(
  state: SpaceStoreState,
  profileId: string,
  updater: (profile: SpaceProfile) => SpaceProfile,
): SpaceStoreState {
  const index = state.profiles.findIndex((profile) => profile.id === profileId);
  if (index === -1) {
    throw new SpaceDomainError('NOT_FOUND', `Profile "${profileId}" not found`);
  }
  const current = state.profiles[index];
  if (!current) {
    throw new SpaceDomainError('NOT_FOUND', `Profile "${profileId}" not found`);
  }
  const updated = updater(current);
  const profiles = [...state.profiles];
  profiles[index] = updated;
  return { ...state, profiles };
}

function normalizeWidgets(widgets: readonly WidgetPlacement[]): WidgetPlacement[] {
  return [...widgets]
    .sort((left, right) => left.order - right.order)
    .map((widget, index) => ({ ...widget, order: index }));
}

function sortCalendarEvents(events: readonly CalendarEventItem[]): CalendarEventItem[] {
  return [...events].sort((left, right) => {
    if (left.allDay !== right.allDay) {
      return left.allDay ? -1 : 1;
    }
    if (left.startIso !== right.startIso) {
      return left.startIso < right.startIso ? -1 : 1;
    }
    return left.id.localeCompare(right.id);
  });
}

export function applyMutation(
  state: SpaceStoreState,
  mutation: SpaceMutation,
  nowIso: string,
  makeId: IdGenerator = defaultMakeId,
): SpaceStoreState {
  switch (mutation.kind) {
    case 'toggle_goal': {
      const index = state.goals.findIndex((goal) => goal.id === mutation.goalId);
      if (index === -1) {
        throw new SpaceDomainError('NOT_FOUND', `Goal "${mutation.goalId}" not found`);
      }
      const goals = state.goals.map((goal) => {
        if (goal.id !== mutation.goalId) return goal;
        const nextDone = mutation.done ?? !goal.done;
        const nextStatus: GoalStatus = nextDone ? 'done' : 'active';
        return {
          ...goal,
          done: nextDone,
          status: nextStatus,
          completedAt: nextDone ? (goal.completedAt ?? nowIso) : null,
          updatedAt: nowIso,
        };
      });
      return { ...state, goals };
    }

    case 'set_goal_status': {
      const index = state.goals.findIndex((goal) => goal.id === mutation.goalId);
      if (index === -1) {
        throw new SpaceDomainError('NOT_FOUND', `Goal "${mutation.goalId}" not found`);
      }
      const goals = state.goals.map((goal) => {
        if (goal.id !== mutation.goalId) return goal;
        const done = mutation.status === 'done';
        return {
          ...goal,
          status: mutation.status,
          done,
          targetDate:
            mutation.targetDate === undefined ? goal.targetDate : mutation.targetDate,
          completedAt: done ? (goal.completedAt ?? nowIso) : null,
          updatedAt: nowIso,
        };
      });
      return { ...state, goals };
    }

    case 'set_goal_priority': {
      const index = state.goals.findIndex((goal) => goal.id === mutation.goalId);
      if (index === -1) {
        throw new SpaceDomainError('NOT_FOUND', `Goal "${mutation.goalId}" not found`);
      }
      const goals = state.goals.map((goal) =>
        goal.id === mutation.goalId
          ? { ...goal, priority: mutation.priority, updatedAt: nowIso }
          : goal,
      );
      return { ...state, goals };
    }

    case 'upsert_goal': {
      const existingById = new Map(state.goals.map((goal) => [goal.id, goal]));
      const nextGoal = materializeGoal(mutation.goal, existingById, nowIso, makeId);
      const exists = existingById.has(nextGoal.id);
      const goals = exists
        ? state.goals.map((goal) => (goal.id === nextGoal.id ? nextGoal : goal))
        : [...state.goals, nextGoal].slice(0, 200);
      return { ...state, goals };
    }

    case 'delete_goal': {
      if (!state.goals.some((goal) => goal.id === mutation.goalId)) {
        return state;
      }
      const goals = state.goals.filter((goal) => goal.id !== mutation.goalId);
      let daysChanged = false;
      const nextDays: Record<string, DailyPlan> = {};
      for (const [dayKey, dayPlan] of Object.entries(state.days)) {
        const hasDanglingBlock = dayPlan.blocks.some((b) => b.goalId === mutation.goalId);
        const hasLegacyGoal = dayPlan.goals.some((g) => g.id === mutation.goalId);
        if (hasDanglingBlock || hasLegacyGoal) {
          daysChanged = true;
          nextDays[dayKey] = {
            ...dayPlan,
            goals: hasLegacyGoal
              ? dayPlan.goals.filter((g) => g.id !== mutation.goalId)
              : dayPlan.goals,
            blocks: hasDanglingBlock
              ? dayPlan.blocks.map((block) =>
                  block.goalId === mutation.goalId ? { ...block, goalId: null } : block,
                )
              : dayPlan.blocks,
          };
        } else {
          nextDays[dayKey] = dayPlan;
        }
      }
      return {
        ...state,
        goals,
        days: daysChanged ? nextDays : state.days,
      };
    }

    case 'set_goals': {
      const existingById = new Map(state.goals.map((goal) => [goal.id, goal]));
      if (mutation.replace === false) {
        const updated = [...state.goals];
        for (const draft of mutation.goals) {
          const nextGoal = materializeGoal(draft, existingById, nowIso, makeId);
          const idx = updated.findIndex((g) => g.id === nextGoal.id);
          if (idx >= 0) {
            updated[idx] = nextGoal;
          } else {
            updated.push(nextGoal);
          }
          existingById.set(nextGoal.id, nextGoal);
        }
        return { ...state, goals: updated.slice(0, 200) };
      }
      const goals = mutation.goals.map((draft) =>
        materializeGoal(draft, existingById, nowIso, makeId),
      );
      return { ...state, goals };
    }

    case 'carry_over_goals': {
      if (mutation.fromDate === mutation.toDate) {
        return state;
      }
      const sourcePlan = state.days[mutation.fromDate];
      if (!sourcePlan || sourcePlan.goals.length === 0) {
        return state;
      }
      const merged = carryOverUnfinishedGoals(sourcePlan.goals, state.goals, nowIso);
      if (merged.length === state.goals.length) {
        return state;
      }
      return {
        ...state,
        goals: merged.slice(0, 200),
      };
    }

    case 'upsert_block': {
      const destDate = mutation.targetDate ?? mutation.date;
      if (destDate === mutation.date) {
        return withUpdatedDay(state, mutation.date, (plan) => {
          const existingById = new Map(plan.blocks.map((block) => [block.id, block]));
          const nextBlock = materializeBlock(
            mutation.block,
            existingById,
            state.settings.reminderLeadMinutes,
            makeId,
          );
          const exists = existingById.has(nextBlock.id);
          const blocks = exists
            ? plan.blocks.map((block) => (block.id === nextBlock.id ? nextBlock : block))
            : [...plan.blocks, nextBlock];
          return { ...plan, blocks: sortBlocks(blocks) };
        });
      }

      const sourcePlan = getOrCreateDayPlan(state, mutation.date);
      const destPlan = getOrCreateDayPlan(state, destDate);
      const mergedExisting = new Map<string, TimeBlock>([
        ...sourcePlan.blocks.map((b) => [b.id, b] as const),
        ...destPlan.blocks.map((b) => [b.id, b] as const),
      ]);
      const nextBlock = materializeBlock(
        mutation.block,
        mergedExisting,
        state.settings.reminderLeadMinutes,
        makeId,
      );
      const nextSourceBlocks = sourcePlan.blocks.filter((b) => b.id !== nextBlock.id);
      const nextDestBlocks = sortBlocks([
        ...destPlan.blocks.filter((b) => b.id !== nextBlock.id),
        nextBlock,
      ]);
      return {
        ...state,
        days: {
          ...state.days,
          [mutation.date]: { ...sourcePlan, blocks: nextSourceBlocks },
          [destDate]: { ...destPlan, blocks: nextDestBlocks },
        },
      };
    }

    case 'set_block_status': {
      return withUpdatedDay(state, mutation.date, (plan) => {
        if (!plan.blocks.some((block) => block.id === mutation.blockId)) {
          throw new SpaceDomainError(
            'NOT_FOUND',
            `Block "${mutation.blockId}" not found on ${mutation.date}`,
          );
        }
        const blocks = plan.blocks.map((block) =>
          block.id === mutation.blockId ? { ...block, status: mutation.status } : block,
        );
        return { ...plan, blocks };
      });
    }

    case 'delete_block': {
      const existingPlan = state.days[mutation.date];
      if (!existingPlan || !existingPlan.blocks.some((block) => block.id === mutation.blockId)) {
        return state;
      }
      return {
        ...state,
        days: {
          ...state.days,
          [mutation.date]: {
            ...existingPlan,
            blocks: existingPlan.blocks.filter((block) => block.id !== mutation.blockId),
          },
        },
      };
    }

    case 'plan_day': {
      return withUpdatedDay(state, mutation.date, (plan) => {
        const existingById = new Map(plan.blocks.map((block) => [block.id, block]));
        const materialized = mutation.blocks.map((draft) =>
          materializeBlock(draft, existingById, state.settings.reminderLeadMinutes, makeId),
        );
        const replace = mutation.replace ?? true;
        if (replace) {
          return { ...plan, blocks: sortBlocks(materialized) };
        }
        const merged = new Map(existingById);
        for (const block of materialized) {
          merged.set(block.id, block);
        }
        return { ...plan, blocks: sortBlocks([...merged.values()]) };
      });
    }

    case 'sync_calendar': {
      return withUpdatedDay(state, mutation.date, (plan) => {
        const events: CalendarEventItem[] = mutation.events.map((event) => {
          const htmlLink = event.htmlLink ?? '';
          if (htmlLink.length > 0 && !isSafeHttpUrl(htmlLink)) {
            throw new SpaceDomainError(
              'INVALID_URL',
              `Calendar event "${event.id}" has unsafe htmlLink "${htmlLink}"`,
            );
          }
          return {
            id: event.id,
            summary: event.summary.trim(),
            startIso: event.startIso,
            endIso: event.endIso,
            allDay: event.allDay,
            location: event.location ?? '',
            htmlLink,
          };
        });
        return {
          ...plan,
          calendarEvents: sortCalendarEvents(events),
          calendarSyncedAt: mutation.syncedAt ?? nowIso,
        };
      });
    }

    case 'update_widget': {
      const targetProfileId = mutation.profileId ?? state.activeProfileId;
      return withUpdatedProfile(state, targetProfileId, (profile) => {
        if (!profile.widgets.some((widget) => widget.id === mutation.widgetId)) {
          throw new SpaceDomainError(
            'NOT_FOUND',
            `Widget "${mutation.widgetId}" not found in profile "${targetProfileId}"`,
          );
        }
        const widgets = profile.widgets.map((widget) =>
          widget.id === mutation.widgetId
            ? {
                ...widget,
                enabled: mutation.enabled ?? widget.enabled,
                span: mutation.span ?? widget.span,
              }
            : widget,
        );
        return { ...profile, widgets };
      });
    }

    case 'reorder_widgets': {
      const targetProfileId = mutation.profileId ?? state.activeProfileId;
      return withUpdatedProfile(state, targetProfileId, (profile) => {
        const byId = new Map(profile.widgets.map((widget) => [widget.id, widget]));
        const seen = new Set<string>();
        const ordered: WidgetPlacement[] = [];

        for (const widgetId of mutation.orderedIds) {
          if (seen.has(widgetId)) {
            throw new SpaceDomainError(
              'INVALID_INPUT',
              `Duplicate widget ID "${widgetId}" in reorder_widgets`,
            );
          }
          const widget = byId.get(widgetId);
          if (!widget) {
            throw new SpaceDomainError(
              'NOT_FOUND',
              `Widget "${widgetId}" not found in profile "${targetProfileId}"`,
            );
          }
          seen.add(widgetId);
          ordered.push(widget);
        }

        const remaining = [...profile.widgets]
          .filter((widget) => !seen.has(widget.id))
          .sort((left, right) => left.order - right.order);

        const widgets = [...ordered, ...remaining].map((widget, index) => ({
          ...widget,
          order: index,
        }));
        return { ...profile, widgets };
      });
    }

    case 'set_active_profile': {
      if (!state.profiles.some((profile) => profile.id === mutation.profileId)) {
        throw new SpaceDomainError('NOT_FOUND', `Profile "${mutation.profileId}" not found`);
      }
      return {
        ...state,
        activeProfileId: mutation.profileId,
        autoSwitchProfileByDay:
          mutation.disableAutoSwitch === true ? false : state.autoSwitchProfileByDay,
      };
    }

    case 'set_auto_switch_profile': {
      if (state.autoSwitchProfileByDay === mutation.enabled) {
        return state;
      }
      return { ...state, autoSwitchProfileByDay: mutation.enabled };
    }

    case 'upsert_profile': {
      const normalized: SpaceProfile = {
        id: mutation.profile.id.trim(),
        name: mutation.profile.name.trim(),
        activeDays: [...new Set(mutation.profile.activeDays)].sort((a, b) => a - b),
        widgets: normalizeWidgets(mutation.profile.widgets),
      };
      const exists = state.profiles.some((profile) => profile.id === normalized.id);
      const profiles = exists
        ? state.profiles.map((profile) => (profile.id === normalized.id ? normalized : profile))
        : [...state.profiles, normalized];
      return { ...state, profiles };
    }

    case 'update_settings': {
      return {
        ...state,
        settings: {
          ...state.settings,
          ...mutation.settings,
        },
      };
    }

    case 'add_news_link': {
      const url = mutation.link.url.trim();
      if (!isSafeHttpUrl(url)) {
        throw new SpaceDomainError('INVALID_URL', `News link URL must use http or https: "${url}"`);
      }
      const existing = state.newsLinks.find(
        (item) => (mutation.link.id !== undefined && item.id === mutation.link.id) || item.url === url,
      );
      const rssUrl =
        mutation.link.rssUrl === undefined
          ? (existing?.rssUrl ?? null)
          : mutation.link.rssUrl === null
            ? null
            : mutation.link.rssUrl.trim();
      if (rssUrl !== null && !isSafeHttpUrl(rssUrl)) {
        throw new SpaceDomainError(
          'INVALID_URL',
          `News link rssUrl must use http or https: "${rssUrl}"`,
        );
      }
      const nextLink = {
        id: mutation.link.id ?? existing?.id ?? makeId('news'),
        name: mutation.link.name.trim(),
        url,
        rssUrl,
        category: mutation.link.category?.trim() ?? existing?.category ?? 'General',
      };
      const newsLinks = existing
        ? state.newsLinks.map((item) => (item.id === existing.id ? nextLink : item))
        : [...state.newsLinks, nextLink];
      return { ...state, newsLinks };
    }

    case 'delete_news_link': {
      if (!state.newsLinks.some((item) => item.id === mutation.linkId)) {
        return state;
      }
      return {
        ...state,
        newsLinks: state.newsLinks.filter((item) => item.id !== mutation.linkId),
      };
    }

    default: {
      const _exhaustive: never = mutation;
      throw new SpaceDomainError('INVALID_INPUT', `Unhandled mutation: ${JSON.stringify(_exhaustive)}`);
    }
  }
}
