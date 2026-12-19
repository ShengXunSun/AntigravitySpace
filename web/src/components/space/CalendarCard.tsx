import { makeCalendarOccurrenceKey } from '@antigravity-space/shared';
import type { BlockConflict, CalendarEventItem, TimeBlock } from '@daily-space/core/browser';
import { memo, useMemo, type ReactElement } from 'react';
import { useI18n, type UiLanguage } from '../../i18n/index.js';
import { formatEventTimeRange, formatRelativeTime } from '../../utils/format.js';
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
  readonly events: readonly CalendarEventItem[];
  readonly syncedAt: string | null;
  readonly timezone: string;
  readonly conflicts: readonly BlockConflict[];
  readonly blocks: readonly TimeBlock[];
  readonly canSendMessage: boolean;
  readonly mutedReminderKeys?: readonly string[];
  readonly onSetReminderMuted?: (occurrenceKey: string, muted: boolean) => void;
  readonly onOpenLink: (url: string) => Promise<void>;
  readonly onSyncCalendar: () => void;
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

export const CalendarCard = memo(function CalendarCard({
  date,
  events,
  syncedAt,
  timezone,
  conflicts,
  blocks,
  canSendMessage,
  mutedReminderKeys,
  onSetReminderMuted,
  onOpenLink,
  onSyncCalendar,
}: CalendarCardProps): ReactElement {
  const { lang, t, pick } = useI18n();
  const mutedSet = useMemo<ReadonlySet<string>>(
    () => new Set(mutedReminderKeys ?? []),
    [mutedReminderKeys],
  );
  const conflictsByEvent = useMemo<ReadonlyMap<string, readonly string[]>>(() => {
    const map = new Map<string, string[]>();
    if (conflicts.length === 0) {
      return map;
    }
    const blockTitleById = new Map<string, string>(blocks.map((block) => [block.id, block.title]));
    for (const conflict of conflicts) {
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
  }, [blocks, conflicts, pick]);

  const timeLabels = useMemo<ReadonlyMap<string, string>>(
    () => new Map(events.map((event) => [event.id, formatEventTimeRange(event, timezone, lang)])),
    [events, timezone, lang],
  );

  const countLabel =
    events.length === 1
      ? pick('1 event', '1 个日程')
      : pick(`${events.length} events`, `${events.length} 个日程`);
  const syncLabel = syncedAt
    ? pick(
        `Synced ${formatRelativeTime(syncedAt, undefined, lang)}`,
        `已同步 · ${formatRelativeTime(syncedAt, undefined, lang)}`,
      )
    : pick('Not synced yet', '尚未同步');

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
          {canSendMessage && events.length > 0 && (
            <button
              type="button"
              className="ds-icon-btn ds-icon-btn--sm"
              onClick={onSyncCalendar}
              aria-label={pick('Sync calendar', '同步日历')}
              title={pick('Sync calendar', '同步日历')}
            >
              <RefreshIcon size={13} />
            </button>
          )}
        </div>
      </div>

      {events.length > 0 ? (
        <ul className="ds-cal-list" aria-label={pick('Google Calendar events', 'Google 日历事件')}>
          {events.map((event) => {
            const summary = event.summary.trim() || pick('(No title)', '（无标题）');
            const location = event.location.trim();
            const link = event.htmlLink.trim();
            const linkLabel =
              link.length > 0 ? formatCalendarLinkLabel(link, summary, lang) : null;
            const warnings = conflictsByEvent.get(event.id) ?? [];
            const timeText = timeLabels.get(event.id) ?? '';
            const occKey =
              !event.allDay && date && onSetReminderMuted
                ? makeCalendarOccurrenceKey(date, event.id, event.startIso)
                : null;
            const isMuted = occKey ? mutedSet.has(occKey) : false;

            return (
              <li
                key={event.id}
                className={warnings.length > 0 ? 'ds-cal-item is-conflict' : 'ds-cal-item'}
                data-event-id={event.id}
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
      ) : syncedAt === null ? (
        <div className="ds-card-empty">
          <p className="ds-muted-copy">
            {pick('Google Calendar is not synced yet.', '尚未同步 Google 日历。')}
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
              onClick={onSyncCalendar}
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
      )}
    </section>
  );
});
