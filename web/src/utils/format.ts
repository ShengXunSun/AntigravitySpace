import type { UiLanguage } from '@antigravity-space/shared';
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
    label: 'Goals',
    description: 'Persistent active, future, and completed goals with priorities.',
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

const WIDGET_META_ZH: Readonly<Record<WidgetId, WidgetMeta>> = {
  clock_now: {
    label: '时钟与当前任务',
    description: '显示本地实时时间以及当前和下一个日程安排。',
  },
  weather: {
    label: '天气',
    description: '显示当前温度、天气状况、最高/最低温及城市选择。',
  },
  goals: {
    label: '目标',
    description: '长期保存的进行中、未来及已完成目标，支持优先级管理。',
  },
  schedule: {
    label: '日程',
    description: '时间块任务安排、分步说明与提醒设置。',
  },
  calendar: {
    label: '日历',
    description: '同步 Google 日历日程，并提示时间冲突。',
  },
  reminders: {
    label: '通知',
    description: '统一管理日程、日历与自动化的弹窗和语音提醒。',
  },
  news: {
    label: '资讯与媒体',
    description: '自定义外部新闻网站链接与最新 RSS 头条预览。',
  },
};

export function getWidgetMeta(id: WidgetId, lang: UiLanguage = 'en'): WidgetMeta {
  return lang === 'zh' ? WIDGET_META_ZH[id] : WIDGET_META[id];
}

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const WEEKDAY_SHORT_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;

export function formatDurationMinutes(minutes: number, lang: UiLanguage = 'en'): string {
  const safe = Math.max(0, Math.round(minutes));
  if (lang === 'zh') {
    if (safe < 60) return `${safe} 分钟`;
    const hours = Math.floor(safe / 60);
    const rem = safe % 60;
    return rem === 0 ? `${hours} 小时` : `${hours} 小时 ${rem} 分钟`;
  }
  if (safe < 60) {
    return `${safe} min`;
  }
  const hours = Math.floor(safe / 60);
  const rem = safe % 60;
  return rem === 0 ? `${hours}h` : `${hours}h ${rem}m`;
}

export function formatRelativeTime(
  iso: string | null,
  nowMs: number = Date.now(),
  lang: UiLanguage = 'en',
): string {
  if (!iso) {
    return '';
  }
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) {
    return '';
  }
  const diffSec = Math.floor((nowMs - parsed) / 1000);
  if (diffSec < 60) {
    return lang === 'zh' ? '刚刚' : 'Just now';
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return lang === 'zh' ? `${diffMin} 分钟前` : `${diffMin}m ago`;
  }
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) {
    return lang === 'zh' ? `${diffHours} 小时前` : `${diffHours}h ago`;
  }
  if (diffHours < 48) {
    return lang === 'zh' ? '昨天' : 'Yesterday';
  }
  return new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-US', {
    month: 'short',
    day: 'numeric',
  }).format(new Date(parsed));
}

export function formatWeekdays(days: readonly number[], lang: UiLanguage = 'en'): string {
  const unique = [...new Set(days)].filter((day) => day >= 0 && day <= 6).sort((a, b) => a - b);
  if (unique.length === 0) {
    return lang === 'zh' ? '手动' : 'Manual';
  }
  if (unique.length === 7) {
    return lang === 'zh' ? '每天' : 'Every day';
  }
  const joined = unique.join(',');
  if (joined === '1,2,3,4,5') {
    return lang === 'zh' ? '周一至周五' : 'Mon–Fri';
  }
  if (joined === '0,6') {
    return lang === 'zh' ? '周六至周日' : 'Sat–Sun';
  }
  const labels = lang === 'zh' ? WEEKDAY_SHORT_ZH : WEEKDAY_SHORT;
  return unique
    .map((day) => labels[day])
    .filter((label) => label !== undefined)
    .join(lang === 'zh' ? '、' : ', ');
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

export function getLocalWeekdayFromDateStr(dateStr: string): number {
  const year = Number(dateStr.slice(0, 4));
  const month = Number(dateStr.slice(5, 7));
  const day = Number(dateStr.slice(8, 10));
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function getWeekStartMonday(dateStr: string): string {
  const weekday = getLocalWeekdayFromDateStr(dateStr); // 0=Sun..6=Sat
  const offsetFromMonday = weekday === 0 ? -6 : 1 - weekday;
  return shiftLocalDate(dateStr, offsetFromMonday);
}

export function getWeekDatesMonday(dateStr: string): string[] {
  const monday = getWeekStartMonday(dateStr);
  return Array.from({ length: 7 }, (_, i) => shiftLocalDate(monday, i));
}

export function getMonthGridDatesMonday(dateStr: string): {
  readonly year: number;
  readonly month: number;
  readonly startDate: string;
  readonly endDate: string;
  readonly dates: readonly string[];
} {
  const year = Number(dateStr.slice(0, 4));
  const month = Number(dateStr.slice(5, 7)); // 1..12
  const firstOfMonth = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`;
  const lastDayNum = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const lastOfMonth = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(lastDayNum).padStart(2, '0')}`;
  const gridStart = getWeekStartMonday(firstOfMonth);
  const lastWeekday = getLocalWeekdayFromDateStr(lastOfMonth);
  const trailingDays = lastWeekday === 0 ? 0 : 7 - lastWeekday;
  const gridEnd = shiftLocalDate(lastOfMonth, trailingDays);

  const dates: string[] = [];
  let cursor = gridStart;
  while (cursor <= gridEnd && dates.length < 42) {
    dates.push(cursor);
    cursor = shiftLocalDate(cursor, 1);
  }
  return { year, month, startDate: gridStart, endDate: gridEnd, dates };
}

export function shiftLocalMonth(dateStr: string, deltaMonths: number): string {
  const year = Number(dateStr.slice(0, 4));
  const month = Number(dateStr.slice(5, 7));
  const day = Number(dateStr.slice(8, 10));
  const targetFirst = new Date(Date.UTC(year, month - 1 + deltaMonths, 1));
  const targetYear = targetFirst.getUTCFullYear();
  const targetMonth = targetFirst.getUTCMonth() + 1;
  const maxDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  const clampedDay = Math.min(day, maxDay);
  return `${String(targetYear).padStart(4, '0')}-${String(targetMonth).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

export function setLocalYearMonth(dateStr: string, targetYear: number, targetMonth: number): string {
  const day = Number(dateStr.slice(8, 10));
  const maxDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  const clampedDay = Math.min(Math.max(1, day), maxDay);
  return `${String(targetYear).padStart(4, '0')}-${String(targetMonth).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

export function formatMonthYearLabel(
  year: number,
  month: number,
  lang: UiLanguage = 'en',
): string {
  if (lang === 'zh') {
    return `${year}年${month}月`;
  }
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    month: 'long',
    year: 'numeric',
  }).format(new Date(Date.UTC(year, month - 1, 1, 12)));
}

export function formatWeekRangeLabel(
  startDate: string,
  endDate: string,
  lang: UiLanguage = 'en',
): string {
  const sy = Number(startDate.slice(0, 4));
  const sm = Number(startDate.slice(5, 7));
  const sd = Number(startDate.slice(8, 10));
  const ey = Number(endDate.slice(0, 4));
  const em = Number(endDate.slice(5, 7));
  const ed = Number(endDate.slice(8, 10));
  if (lang === 'zh') {
    if (sy === ey && sm === em) {
      return `${sy}年${sm}月${sd}日 – ${ed}日`;
    }
    if (sy === ey) {
      return `${sm}月${sd}日 – ${em}月${ed}日`;
    }
    return `${sy}年${sm}月${sd}日 – ${ey}年${em}月${ed}日`;
  }
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
  });
  const startLabel = fmt.format(new Date(Date.UTC(sy, sm - 1, sd, 12)));
  const endLabel = fmt.format(new Date(Date.UTC(ey, em - 1, ed, 12)));
  return sy === ey ? `${startLabel} – ${endLabel}, ${sy}` : `${startLabel}, ${sy} – ${endLabel}, ${ey}`;
}

export function formatDayHeaderLabel(
  dateStr: string,
  todayDate: string,
  lang: UiLanguage = 'en',
): string {
  const year = Number(dateStr.slice(0, 4));
  const month = Number(dateStr.slice(5, 7));
  const day = Number(dateStr.slice(8, 10));
  const formatted = new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-US', {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).format(new Date(Date.UTC(year, month - 1, day, 12)));
  if (dateStr === todayDate) {
    return lang === 'zh' ? `今天 · ${formatted}` : `Today · ${formatted}`;
  }
  if (dateStr === shiftLocalDate(todayDate, 1)) {
    return lang === 'zh' ? `明天 · ${formatted}` : `Tomorrow · ${formatted}`;
  }
  if (dateStr === shiftLocalDate(todayDate, -1)) {
    return lang === 'zh' ? `昨天 · ${formatted}` : `Yesterday · ${formatted}`;
  }
  return formatted;
}

export const MONDAY_WEEKDAY_HEADERS_EN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
export const MONDAY_WEEKDAY_HEADERS_ZH = ['一', '二', '三', '四', '五', '六', '日'] as const;

export function formatPlanDateLabel(
  dateStr: string,
  todayDate: string,
  lang: UiLanguage = 'en',
): string {
  if (dateStr === todayDate) {
    return lang === 'zh' ? '今天' : 'Today';
  }
  if (dateStr === shiftLocalDate(todayDate, -1)) {
    return lang === 'zh' ? '昨天' : 'Yesterday';
  }
  if (dateStr === shiftLocalDate(todayDate, 1)) {
    return lang === 'zh' ? '明天' : 'Tomorrow';
  }
  const year = Number(dateStr.slice(0, 4));
  const month = Number(dateStr.slice(5, 7));
  const day = Number(dateStr.slice(8, 10));
  return new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-US', {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).format(new Date(Date.UTC(year, month - 1, day, 12)));
}

export function formatEventTimeRange(
  event: Pick<CalendarEventItem, 'allDay' | 'startIso' | 'endIso'>,
  timezone: string,
  lang: UiLanguage = 'en',
): string {
  if (event.allDay) {
    return lang === 'zh' ? '全天' : 'All day';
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
