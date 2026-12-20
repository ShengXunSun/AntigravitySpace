import { enumerateLocalDates, formatLocalDate, type CalendarEventInput } from '@daily-space/core';

export interface CalendarListClient {
  gcalListEvents(args: {
    readonly calendarId?: string;
    readonly timeMin?: string;
    readonly timeMax?: string;
    readonly maxResults?: number;
  }): Promise<{
    readonly events: ReadonlyArray<{
      readonly id: string;
      readonly summary: string;
      readonly start: string;
      readonly end: string;
      readonly location: string;
      readonly htmlLink: string;
    }>;
  }>;
}

function isLocalDateOnly(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value.trim());
}

function isSafeHttpLink(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const u = new URL(trimmed);
    return u.protocol === 'http:' || u.protocol === 'https:' ? trimmed : '';
  } catch {
    return '';
  }
}

function shiftUtcDate(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + deltaDays));
  return dt.toISOString();
}

export async function fetchGoogleCalendarEventsForDate(params: {
  readonly apis: CalendarListClient;
  readonly date: string;
  readonly timezone: string;
  readonly calendarId?: string;
}): Promise<CalendarEventInput[]> {
  // Pad +/- 1 day in UTC to cover any local timezone offset, then filter to the target local date.
  const timeMin = shiftUtcDate(params.date, -1);
  const timeMax = shiftUtcDate(params.date, 2);
  const result = await params.apis.gcalListEvents({
    calendarId: params.calendarId ?? 'primary',
    timeMin,
    timeMax,
    maxResults: 50,
  });

  const out: CalendarEventInput[] = [];
  for (const ev of result.events) {
    if (!ev.id || !ev.start) continue;
    const allDay = isLocalDateOnly(ev.start);
    if (allDay) {
      const endDate = isLocalDateOnly(ev.end) ? ev.end : ev.start;
      if (params.date < ev.start || (endDate > ev.start && params.date >= endDate)) {
        continue;
      }
      out.push({
        id: ev.id,
        summary: (ev.summary || '(untitled)').slice(0, 300),
        startIso: ev.start,
        endIso: endDate,
        allDay: true,
        location: (ev.location || '').slice(0, 500),
        htmlLink: isSafeHttpLink(ev.htmlLink || ''),
      });
      continue;
    }

    const startDateObj = new Date(ev.start);
    if (Number.isNaN(startDateObj.getTime())) continue;
    const startLocal = formatLocalDate(startDateObj, params.timezone);
    const endDateObj = ev.end ? new Date(ev.end) : startDateObj;
    const endIso = Number.isNaN(endDateObj.getTime())
      ? startDateObj.toISOString()
      : endDateObj.toISOString();
    const endLocal = formatLocalDate(new Date(endIso), params.timezone);

    if (startLocal !== params.date && endLocal !== params.date) continue;
    out.push({
      id: ev.id,
      summary: (ev.summary || '(untitled)').slice(0, 300),
      startIso: startDateObj.toISOString(),
      endIso,
      allDay: false,
      location: (ev.location || '').slice(0, 500),
      htmlLink: isSafeHttpLink(ev.htmlLink || ''),
    });
  }
  return out;
}

export async function fetchGoogleCalendarEventsForRange(params: {
  readonly apis: CalendarListClient;
  readonly startDate: string;
  readonly endDate: string;
  readonly timezone: string;
  readonly calendarId?: string;
}): Promise<Record<string, CalendarEventInput[]>> {
  const dates = enumerateLocalDates(params.startDate, params.endDate, 42);
  const byDate: Record<string, CalendarEventInput[]> = {};
  for (const d of dates) {
    byDate[d] = [];
  }

  const timeMin = shiftUtcDate(params.startDate, -1);
  const timeMax = shiftUtcDate(params.endDate, 2);
  const result = await params.apis.gcalListEvents({
    calendarId: params.calendarId ?? 'primary',
    timeMin,
    timeMax,
    maxResults: 250,
  });

  for (const ev of result.events) {
    if (!ev.id || !ev.start) continue;
    const allDay = isLocalDateOnly(ev.start);
    if (allDay) {
      const endDate = isLocalDateOnly(ev.end) ? ev.end : ev.start;
      const item: CalendarEventInput = {
        id: ev.id,
        summary: (ev.summary || '(untitled)').slice(0, 300),
        startIso: ev.start,
        endIso: endDate,
        allDay: true,
        location: (ev.location || '').slice(0, 500),
        htmlLink: isSafeHttpLink(ev.htmlLink || ''),
      };
      for (const d of dates) {
        if (d < ev.start) continue;
        if (endDate > ev.start ? d >= endDate : d > ev.start) continue;
        byDate[d]?.push(item);
      }
      continue;
    }

    const startDateObj = new Date(ev.start);
    if (Number.isNaN(startDateObj.getTime())) continue;
    const startLocal = formatLocalDate(startDateObj, params.timezone);
    const endDateObj = ev.end ? new Date(ev.end) : startDateObj;
    const endIso = Number.isNaN(endDateObj.getTime())
      ? startDateObj.toISOString()
      : endDateObj.toISOString();
    const endLocal = formatLocalDate(new Date(endIso), params.timezone);

    const item: CalendarEventInput = {
      id: ev.id,
      summary: (ev.summary || '(untitled)').slice(0, 300),
      startIso: startDateObj.toISOString(),
      endIso,
      allDay: false,
      location: (ev.location || '').slice(0, 500),
      htmlLink: isSafeHttpLink(ev.htmlLink || ''),
    };

    const touched = new Set<string>([startLocal, endLocal]);
    for (const d of touched) {
      if (byDate[d]) {
        byDate[d].push(item);
      }
    }
  }

  return byDate;
}
