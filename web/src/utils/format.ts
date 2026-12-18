import {
  formatLocalHHmm,
  sortBlocks,
  type CalendarEventItem,
  type GoalPriority,
  type RemindLeadMinutes,
  type SpaceSnapshot,
  type WidgetId,
} from '@daily-space/core/browser';

export interface WidgetMeta {
  readonly label: string;
  readonly description: string;
}

export const WIDGET_META: Readonly<Record<WidgetId, WidgetMeta>> = {
  clock_now: {
    label: 'Clock & Now',
    description: 'Live local time with your active and next time-block instruction.',
  },
  weather: {
    label: 'Weather',
    description: 'Current temperature, conditions, high/low, and city picker.',
  },
  goals: {
    label: 'Daily Goals',
    description: 'Prioritized goals for today with completion tracking and carry-over.',
  },
  schedule: {
    label: 'Schedule',
    description: 'Time-blocked tasks with step-by-step instructions and reminder leads.',
  },
  calendar: {
    label: 'Calendar',
    description: 'Synced Google Calendar agenda with overlap and conflict indicators.',
  },
  reminders: {
    label: 'Notifications',
    description: 'Shared pop-up and spoken notification settings for Schedule, Calendar, and Automations.',
  },
  news: {
    label: 'News & Media',
    description: 'Curated external news outlets and recent RSS headline previews.',
  },
};

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export function formatDurationMinutes(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  if (safe < 60) {
    return `${safe} min`;
  }
  const hours = Math.floor(safe / 60);
  const rem = safe % 60;
  return rem === 0 ? `${hours}h` : `${hours}h ${rem}m`;
}

export function formatRelativeTime(iso: string | null, nowMs: number = Date.now()): string {
  if (!iso) {
    return '';
  }
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) {
    return '';
  }
  const diffSec = Math.floor((nowMs - parsed) / 1000);
  if (diffSec < 60) {
    return 'Just now';
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return `${diffMin}m ago`;
  }
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) {
    return `${diffHours}h ago`;
  }
  if (diffHours < 48) {
    return 'Yesterday';
  }
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(new Date(parsed));
}

export function formatWeekdays(days: readonly number[]): string {
  const unique = [...new Set(days)].filter((day) => day >= 0 && day <= 6).sort((a, b) => a - b);
  if (unique.length === 0) {
    return 'Manual';
  }
  if (unique.length === 7) {
    return 'Every day';
  }
  const joined = unique.join(',');
  if (joined === '1,2,3,4,5') {
    return 'Mon–Fri';
  }
  if (joined === '0,6') {
    return 'Sat–Sun';
  }
  return unique
    .map((day) => WEEKDAY_SHORT[day])
    .filter((label) => label !== undefined)
    .join(', ');
}

export function formatTimezoneLabel(timezone: string): string {
  return timezone.replaceAll('_', ' ');
}

export function toErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message.trim();
  }
  return fallback;
}

export function shiftLocalDate(dateStr: string, deltaDays: number): string {
  const year = Number(dateStr.slice(0, 4));
  const month = Number(dateStr.slice(5, 7));
  const day = Number(dateStr.slice(8, 10));
  const shifted = new Date(Date.UTC(year, month - 1, day + deltaDays));
  const y = String(shifted.getUTCFullYear()).padStart(4, '0');
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatPlanDateLabel(dateStr: string, todayDate: string): string {
  if (dateStr === todayDate) {
    return 'Today';
  }
  if (dateStr === shiftLocalDate(todayDate, -1)) {
    return 'Yesterday';
  }
  if (dateStr === shiftLocalDate(todayDate, 1)) {
    return 'Tomorrow';
  }
  const year = Number(dateStr.slice(0, 4));
  const month = Number(dateStr.slice(5, 7));
  const day = Number(dateStr.slice(8, 10));
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).format(new Date(Date.UTC(year, month - 1, day, 12)));
}

export function formatEventTimeRange(
  event: Pick<CalendarEventItem, 'allDay' | 'startIso' | 'endIso'>,
  timezone: string,
): string {
  if (event.allDay) {
    return 'All day';
  }
  const start = new Date(event.startIso);
  const end = new Date(event.endIso);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return '';
  }
  return `${formatLocalHHmm(start, timezone)}–${formatLocalHHmm(end, timezone)}`;
}

export function parseGoalPriority(value: string): GoalPriority {
  if (value === 'high' || value === 'low') {
    return value;
  }
  return 'medium';
}

export function parseRemindLead(value: string): RemindLeadMinutes {
  const parsed = Number(value);
  if (parsed === 0 || parsed === 10 || parsed === 15) {
    return parsed;
  }
  return 5;
}

export function buildPlanSummary(snapshot: SpaceSnapshot): string {
  const { date, activeProfile, settings, plan } = snapshot;
  const lines: string[] = [
    `Daily Space (${date}, ${activeProfile.name}, ${settings.timezone})`,
    '',
  ];

  if (plan.goals.length === 0) {
    lines.push('Goals: none');
  } else {
    const done = plan.goals.filter((goal) => goal.done).length;
    lines.push(`Goals (${done}/${plan.goals.length} done):`);
    for (const goal of plan.goals) {
      const mark = goal.done ? 'x' : ' ';
      const note = goal.notes.trim().length > 0 ? ` (${goal.notes.trim()})` : '';
      lines.push(`- [${mark}] [${goal.priority}] ${goal.title}${note}`);
    }
  }

  lines.push('');
  const orderedBlocks = sortBlocks(plan.blocks);
  if (orderedBlocks.length === 0) {
    lines.push('Schedule: none');
  } else {
    lines.push('Schedule:');
    for (const block of orderedBlocks) {
      const instruction = block.instruction.trim().length > 0 ? ` | ${block.instruction.trim()}` : '';
      lines.push(`- ${block.startTime}-${block.endTime} [${block.status}] ${block.title}${instruction}`);
    }
  }

  lines.push('');
  if (plan.calendarEvents.length === 0) {
    lines.push(plan.calendarSyncedAt === null ? 'Calendar: not synced' : 'Calendar: none');
  } else {
    lines.push('Calendar:');
    for (const event of plan.calendarEvents) {
      const range = formatEventTimeRange(event, settings.timezone);
      const summary = event.summary.trim() || '(No title)';
      const location = event.location.trim().length > 0 ? ` (${event.location.trim()})` : '';
      lines.push(`- ${range} ${summary}${location}`);
    }
  }

  return lines.join('\n');
}
