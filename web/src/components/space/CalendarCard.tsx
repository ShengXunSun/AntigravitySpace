import { makeCalendarOccurrenceKey } from '@antigravity-space/shared';
import type {
  BlockConflict,
  CalendarEventItem,
  SpaceRangeDay,
  TimeBlock,
} from '@daily-space/core/browser';
import { memo, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { useI18n, type UiLanguage } from '../../i18n/index.js';
import {
  MONDAY_WEEKDAY_HEADERS_EN,
  MONDAY_WEEKDAY_HEADERS_ZH,
  formatDayHeaderLabel,
  formatEventTimeRange,
  formatRelativeTime,
  getMonthGridDatesMonday,
  getWeekDatesMonday,
} from '../../utils/format.js';
import { DateNavBar, type SpaceViewMode } from './DateNavBar.js';
import {
  AlertTriangleIcon,
  BellIcon,
  BellOffIcon,
  CalendarIcon,
  ExternalLinkIcon,
  MapPinIcon,
  RefreshIcon,
} from './Icons';

export interface CalendarCardProps {
  readonly date?: string;
  readonly todayDate?: string;
  readonly events: readonly CalendarEventItem[];
  readonly syncedAt: string | null;
  readonly timezone: string;
  readonly conflicts: readonly BlockConflict[];
  readonly blocks: readonly TimeBlock[];
  readonly daysByDate?: Readonly<Record<string, SpaceRangeDay>>;
  readonly canSendMessage: boolean;
  readonly mutedReminderKeys?: readonly string[];
  readonly onSelectDate?: (date: string) => void;
  readonly onLoadRange?: (startDate: string, endDate: string) => void;
  readonly onSetReminderMuted?: (occurrenceKey: string, muted: boolean) => void;
  readonly onOpenLink: (url: string) => Promise<void>;
  readonly onSyncCalendar: (date?: string) => void;
  readonly onSyncCalendarRange?: (startDate: string, endDate: string) => void;
}

function formatCalendarLinkLabel(
  url: string,
  summary: string,
  lang: UiLanguage,
): { readonly title: string; readonly ariaLabel: string } {
  try {
    const { hostname } = new URL(url);
    if (hostname === 'calendar.google.com' || hostname === 'www.google.com') {
      return lang === 'zh'
        ? {
            title: '在 Google 日历中打开',
            ariaLabel: `在 Google 日历中打开 ${summary}`,
          }
        : {
            title: 'Open in Google Calendar',
            ariaLabel: `Open ${summary} in Google Calendar`,
          };
    }
    return lang === 'zh'
      ? {
          title: `在 ${hostname} 上打开链接`,
          ariaLabel: `在 ${hostname} 上打开 ${summary}`,
        }
      : {
          title: `Open link on ${hostname}`,
          ariaLabel: `Open ${summary} on ${hostname}`,
        };
  } catch {
    return lang === 'zh'
      ? {
          title: '打开外部链接',
          ariaLabel: `打开 ${summary} 的链接`,
        }
      : {
          title: 'Open external link',
          ariaLabel: `Open ${summary} link`,
        };
  }
}

function buildConflictsByEvent(
  dayBlocks: readonly TimeBlock[],
  dayConflicts: readonly BlockConflict[],
  pick: (en: string, zh: string) => string,
): ReadonlyMap<string, readonly string[]> {
  const map = new Map<string, string[]>();
  if (dayConflicts.length === 0) {
    return map;
  }
  const blockTitleById = new Map<string, string>(dayBlocks.map((block) => [block.id, block.title]));
  for (const conflict of dayConflicts) {
    if (conflict.kind !== 'calendar') {
      continue;
    }
    const blockTitle =
      blockTitleById.get(conflict.blockId)?.trim() || pick('scheduled block', '已安排日程');
    const label = pick(
      `Overlaps ${blockTitle} ${conflict.overlapStart}–${conflict.overlapEnd}`,
      `与「${blockTitle}」时间冲突 ${conflict.overlapStart}–${conflict.overlapEnd}`,
    );
    const list = map.get(conflict.calendarEventId);
    if (list) {
      list.push(label);
    } else {
      map.set(conflict.calendarEventId, [label]);
    }
  }
  return map;
}

export const CalendarCard = memo(function CalendarCard({
  date,
  todayDate,
  events,
  syncedAt,
  timezone,
  conflicts,
  blocks,
  daysByDate,
  canSendMessage,
  mutedReminderKeys,
  onSelectDate,
  onLoadRange,
  onSetReminderMuted,
  onOpenLink,
  onSyncCalendar,
  onSyncCalendarRange,
}: CalendarCardProps): ReactElement {
  const { lang, t, pick } = useI18n();
  const effectiveDate = date ?? todayDate ?? '';
  const effectiveToday = todayDate ?? effectiveDate;
  const [viewMode, setViewMode] = useState<SpaceViewMode>('day');
  const lastRequestedRangeRef = useRef<string | null>(null);

  const mutedSet = useMemo<ReadonlySet<string>>(
    () => new Set(mutedReminderKeys ?? []),
    [mutedReminderKeys],
  );

  const weekDates = useMemo(
    () => (effectiveDate ? getWeekDatesMonday(effectiveDate) : []),
    [effectiveDate],
  );
  const monthGrid = useMemo(
    () => (effectiveDate ? getMonthGridDatesMonday(effectiveDate) : null),
    [effectiveDate],
  );

  useEffect(() => {
    if (!onLoadRange || !effectiveDate) return;
    const startDate =
      viewMode === 'month' && monthGrid ? monthGrid.startDate : (weekDates[0] ?? effectiveDate);
    const endDate =
      viewMode === 'month' && monthGrid ? monthGrid.endDate : (weekDates[6] ?? effectiveDate);
    const key = `${startDate}..${endDate}`;
    if (lastRequestedRangeRef.current === key) return;
    lastRequestedRangeRef.current = key;
    onLoadRange(startDate, endDate);
  }, [effectiveDate, viewMode, monthGrid, weekDates, onLoadRange]);

  const getDayData = (
    targetDate: string,
  ): {
    readonly events: readonly CalendarEventItem[];
    readonly syncedAt: string | null;
    readonly blocks: readonly TimeBlock[];
    readonly conflicts: readonly BlockConflict[];
  } => {
    const cached = daysByDate?.[targetDate];
    if (cached) {
      return {
        events: cached.plan.calendarEvents,
        syncedAt: cached.plan.calendarSyncedAt,
        blocks: cached.plan.blocks,
        conflicts: cached.conflicts,
      };
    }
    if (targetDate === effectiveDate) {
      return { events, syncedAt, blocks, conflicts };
    }
    return { events: [], syncedAt: null, blocks: [], conflicts: [] };
  };

  const activeDayData = effectiveDate
    ? getDayData(effectiveDate)
    : { events, syncedAt, blocks, conflicts };

  const visibleCount = useMemo(() => {
    if (!effectiveDate) return events.length;
    if (viewMode === 'week') {
      return weekDates.reduce((sum, d) => sum + getDayData(d).events.length, 0);
    }
    if (viewMode === 'month' && monthGrid) {
      const monthPrefix = effectiveDate.slice(0, 7);
      return monthGrid.dates.reduce(
        (sum, d) => (d.startsWith(monthPrefix) ? sum + getDayData(d).events.length : sum),
        0,
      );
    }
    return activeDayData.events.length;
  }, [viewMode, effectiveDate, weekDates, monthGrid, activeDayData.events.length, daysByDate, events.length]);

  const countLabel =
    visibleCount === 1
      ? pick('1 event', '1 个日程')
      : pick(`${visibleCount} events`, `${visibleCount} 个日程`);
  const syncLabel = activeDayData.syncedAt
    ? pick(
        `Synced ${formatRelativeTime(activeDayData.syncedAt, undefined, lang)}`,
        `已同步 · ${formatRelativeTime(activeDayData.syncedAt, undefined, lang)}`,
      )
    : pick('Not synced yet', '尚未同步');

  const syncButtonLabel =
    viewMode === 'month'
      ? pick('Sync month', '同步本月')
      : viewMode === 'week'
        ? pick('Sync week', '同步本周')
        : pick('Sync day', '同步当日');

  const handleSync = (): void => {
    if (viewMode === 'month' && monthGrid && onSyncCalendarRange) {
      onSyncCalendarRange(monthGrid.startDate, monthGrid.endDate);
      return;
    }
    if (viewMode === 'week' && weekDates.length === 7 && onSyncCalendarRange) {
      onSyncCalendarRange(weekDates[0]!, weekDates[6]!);
      return;
    }
    onSyncCalendar(effectiveDate || undefined);
  };

  const renderEventList = (
    eventDate: string,
    dayEvents: readonly CalendarEventItem[],
    dayBlocks: readonly TimeBlock[],
    dayConflicts: readonly BlockConflict[],
  ): ReactElement => {
    const conflictsByEvent = buildConflictsByEvent(dayBlocks, dayConflicts, pick);
    return (
      <ul className="ds-cal-list" aria-label={pick('Google Calendar events', 'Google 日历事件')}>
        {dayEvents.map((event) => {
          const summary = event.summary.trim() || pick('(No title)', '（无标题）');
          const location = event.location.trim();
          const link = event.htmlLink.trim();
          const linkLabel =
            link.length > 0 ? formatCalendarLinkLabel(link, summary, lang) : null;
          const warnings = conflictsByEvent.get(event.id) ?? [];
          const timeText = formatEventTimeRange(event, timezone, lang);
          const occKey =
            !event.allDay && eventDate && onSetReminderMuted
              ? makeCalendarOccurrenceKey(eventDate, event.id, event.startIso)
              : null;
          const isMuted = occKey ? mutedSet.has(occKey) : false;

          return (
            <li
              key={`${eventDate}:${event.id}`}
              className={warnings.length > 0 ? 'ds-cal-item is-conflict' : 'ds-cal-item'}
              data-event-id={event.id}
              data-event-date={eventDate}
            >
              <div className="ds-cal-time-col">
                {event.allDay ? (
                  <span className="ds-pill ds-pill--subtle">{pick('All day', '全天')}</span>
                ) : (
                  <span className="ds-tabular ds-cal-time">{timeText}</span>
                )}
              </div>
              <div className="ds-cal-body">
                <span className="ds-cal-summary">{summary}</span>
                {location.length > 0 && (
                  <span className="ds-cal-location">
                    <MapPinIcon size={12} />
                    <span>{location}</span>
                  </span>
                )}
                {warnings.map((warning, index) => (
                  <span key={`${index}-${warning}`} className="ds-conflict-badge" role="status">
                    <AlertTriangleIcon size={12} />
                    <span>{warning}</span>
                  </span>
                ))}
              </div>
              <div className="ds-cal-actions">
                {occKey && onSetReminderMuted && (
                  <button
                    type="button"
                    className={isMuted ? 'ds-rem-row-btn is-muted' : 'ds-rem-row-btn'}
                    onClick={() => onSetReminderMuted(occKey, !isMuted)}
                    aria-label={
                      isMuted
                        ? pick(`Resume reminders for ${summary}`, `恢复「${summary}」的提醒`)
                        : pick(`Stop reminders for ${summary}`, `停止「${summary}」的提醒`)
                    }
                    title={
                      isMuted
                        ? pick('Resume reminders', '恢复提醒')
                        : pick('Stop reminders for this event', '停止此事件的提醒')
                    }
                  >
                    {isMuted ? (
                      <>
                        <BellOffIcon size={12} />
                        <span>{pick('Muted · Resume', '已静音 · 恢复')}</span>
                      </>
                    ) : (
                      <>
                        <BellIcon size={12} />
                        <span>{t('notif.mute')}</span>
                      </>
                    )}
                  </button>
                )}
                {linkLabel && (
                  <button
                    type="button"
                    className="ds-icon-btn ds-icon-btn--sm"
                    onClick={() => void onOpenLink(link)}
                    aria-label={linkLabel.ariaLabel}
                    title={linkLabel.title}
                  >
                    <ExternalLinkIcon size={14} />
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    );
  };

  const weekdayHeaders = lang === 'zh' ? MONDAY_WEEKDAY_HEADERS_ZH : MONDAY_WEEKDAY_HEADERS_EN;

  return (
    <section className="ds-card ds-card--calendar" aria-label={t('nav.calendar')}>
      <div className="ds-card-head">
        <div className="ds-card-title-group">
          <CalendarIcon size={16} className="ds-card-icon" />
          <h2 className="ds-card-title">{t('nav.calendar')}</h2>
          <span className="ds-pill ds-pill--subtle ds-tabular">{countLabel}</span>
        </div>
        <div className="ds-card-actions">
          <span className="ds-cal-sync">{syncLabel}</span>
          {canSendMessage && (
            <button
              type="button"
              className="ds-btn ds-btn--secondary ds-btn--xs"
              onClick={handleSync}
              aria-label={syncButtonLabel}
              title={syncButtonLabel}
            >
              <RefreshIcon size={12} />
              <span>{syncButtonLabel}</span>
            </button>
          )}
        </div>
      </div>

      {effectiveDate && onSelectDate && (
        <DateNavBar
          selectedDate={effectiveDate}
          todayDate={effectiveToday}
          viewMode={viewMode}
          onSelectDate={onSelectDate}
          onChangeViewMode={setViewMode}
          ariaPrefix={pick('Calendar', '日历')}
        />
      )}

      {viewMode === 'day' &&
        (activeDayData.events.length > 0 ? (
          renderEventList(
            effectiveDate,
            activeDayData.events,
            activeDayData.blocks,
            activeDayData.conflicts,
          )
        ) : activeDayData.syncedAt === null ? (
          <div className="ds-card-empty">
            <p className="ds-muted-copy">
              {pick('Google Calendar is not synced for this day yet.', '这一天尚未同步 Google 日历。')}
            </p>
            <p className="ds-card-empty-sub">
              {pick(
                'Sync to overlay meetings on your day and spot schedule overlaps.',
                '同步后可将会议叠加到当日日程中，及时发现时间冲突。',
              )}
            </p>
            {canSendMessage && (
              <button
                type="button"
                className="ds-btn ds-btn--secondary ds-btn--sm"
                onClick={handleSync}
              >
                <RefreshIcon size={13} />
                <span>{pick('Sync Calendar', '同步日历')}</span>
              </button>
            )}
          </div>
        ) : (
          <div className="ds-card-empty">
            <p className="ds-muted-copy">
              {pick('No events on Google Calendar for this day.', '这一天在 Google 日历中没有日程。')}
            </p>
          </div>
        ))}

      {viewMode === 'week' && effectiveDate && (
        <div className="ds-week-list" aria-label={pick('Weekly calendar', '每周日历')}>
          {weekDates.map((dayDate) => {
            const dayData = getDayData(dayDate);
            const isToday = dayDate === effectiveToday;
            const isSelected = dayDate === effectiveDate;
            return (
              <div
                key={dayDate}
                className={[
                  'ds-week-day',
                  isToday ? 'is-today' : '',
                  isSelected ? 'is-selected' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                data-week-date={dayDate}
              >
                <div className="ds-week-day-head">
                  <button
                    type="button"
                    className="ds-week-day-title-btn"
                    onClick={() => {
                      onSelectDate?.(dayDate);
                      setViewMode('day');
                    }}
                  >
                    <span>{formatDayHeaderLabel(dayDate, effectiveToday, lang)}</span>
                  </button>
                  <div className="ds-week-day-actions">
                    <span className="ds-pill ds-pill--subtle ds-tabular">
                      {dayData.events.length === 1
                        ? pick('1 event', '1 项')
                        : pick(`${dayData.events.length} events`, `${dayData.events.length} 项`)}
                    </span>
                  </div>
                </div>
                {dayData.events.length > 0 ? (
                  renderEventList(dayDate, dayData.events, dayData.blocks, dayData.conflicts)
                ) : (
                  <p className="ds-week-empty-note">
                    {dayData.syncedAt === null
                      ? pick('Not synced yet.', '尚未同步。')
                      : pick('No calendar events.', '无日历事件。')}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {viewMode === 'month' && effectiveDate && monthGrid && (
        <div className="ds-month-wrap">
          <div className="ds-month-weekdays" aria-hidden="true">
            {weekdayHeaders.map((hdr) => (
              <div key={hdr} className="ds-month-weekday">
                {hdr}
              </div>
            ))}
          </div>
          <div
            className="ds-month-grid"
            role="grid"
            aria-label={pick('Monthly calendar grid', '月视图日历网格')}
          >
            {monthGrid.dates.map((cellDate) => {
              const cellMonth = Number(cellDate.slice(5, 7));
              const dayNum = Number(cellDate.slice(8, 10));
              const cellData = getDayData(cellDate);
              const isOutside = cellMonth !== monthGrid.month;
              const isToday = cellDate === effectiveToday;
              const isSelected = cellDate === effectiveDate;
              const hasConflict = cellData.conflicts.some((c) => c.kind === 'calendar');
              const cellClass = [
                'ds-month-cell',
                isOutside ? 'is-outside' : '',
                isToday ? 'is-today' : '',
                isSelected ? 'is-selected' : '',
                cellData.events.length > 0 ? 'has-items' : '',
                hasConflict ? 'has-conflict' : '',
              ]
                .filter(Boolean)
                .join(' ');
              return (
                <button
                  key={cellDate}
                  type="button"
                  role="gridcell"
                  aria-selected={isSelected}
                  data-grid-date={cellDate}
                  className={cellClass}
                  onClick={() => onSelectDate?.(cellDate)}
                >
                  <div className="ds-month-cell-top">
                    <span className="ds-month-daynum ds-tabular">{dayNum}</span>
                    {cellData.events.length > 0 && (
                      <span className="ds-month-badge ds-month-badge--cal ds-tabular">
                        {cellData.events.length}
                      </span>
                    )}
                  </div>
                  {cellData.events.length > 0 && (
                    <div className="ds-month-chips">
                      {cellData.events.slice(0, 2).map((ev) => {
                        const timeRange = formatEventTimeRange(ev, timezone, lang);
                        const shortTime = ev.allDay ? pick('All day', '全天') : timeRange.split('–')[0] ?? '';
                        const summary = ev.summary.trim() || pick('(No title)', '（无标题）');
                        return (
                          <span key={ev.id} className="ds-month-chip ds-month-chip--event">
                            {shortTime ? `${shortTime} ` : ''}
                            {summary}
                          </span>
                        );
                      })}
                      {cellData.events.length > 2 && (
                        <span className="ds-month-more ds-tabular">
                          +{cellData.events.length - 2}
                        </span>
                      )}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          <div className="ds-month-detail">
            <div className="ds-month-detail-head">
              <div className="ds-month-detail-title-group">
                <h3 className="ds-month-detail-title">
                  {formatDayHeaderLabel(effectiveDate, effectiveToday, lang)}
                </h3>
                <span className="ds-pill ds-pill--subtle ds-tabular">
                  {activeDayData.events.length === 1
                    ? pick('1 event', '1 个日程')
                    : pick(`${activeDayData.events.length} events`, `${activeDayData.events.length} 个日程`)}
                </span>
              </div>
              <div className="ds-month-detail-actions">
                <button
                  type="button"
                  className="ds-btn ds-btn--ghost ds-btn--xs"
                  onClick={() => setViewMode('day')}
                >
                  {pick('Open day view', '进入日视图')}
                </button>
                {canSendMessage && (
                  <button
                    type="button"
                    className="ds-btn ds-btn--secondary ds-btn--xs"
                    onClick={() => onSyncCalendar(effectiveDate)}
                  >
                    <RefreshIcon size={11} />
                    <span>{pick('Sync day', '同步当日')}</span>
                  </button>
                )}
              </div>
            </div>
            {activeDayData.events.length > 0 ? (
              renderEventList(
                effectiveDate,
                activeDayData.events,
                activeDayData.blocks,
                activeDayData.conflicts,
              )
            ) : (
              <p className="ds-week-empty-note">
                {activeDayData.syncedAt === null
                  ? pick('Google Calendar is not synced for this day yet.', '这一天尚未同步 Google 日历。')
                  : pick('No events on Google Calendar for this day.', '这一天在 Google 日历中没有日程。')}
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
});
