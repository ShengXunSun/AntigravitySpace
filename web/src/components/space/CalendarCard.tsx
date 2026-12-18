import { makeCalendarOccurrenceKey } from '@antigravity-space/shared';
import type { BlockConflict, CalendarEventItem, TimeBlock } from '@daily-space/core/browser';
import { memo, useMemo, type ReactElement } from 'react';
import { formatEventTimeRange, formatRelativeTime } from '../../utils/format';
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
): { readonly title: string; readonly ariaLabel: string } {
  try {
    const { hostname } = new URL(url);
    if (hostname === 'calendar.google.com' || hostname === 'www.google.com') {
      return {
        title: 'Open in Google Calendar',
        ariaLabel: `Open ${summary} in Google Calendar`,
      };
    }
    return {
      title: `Open link on ${hostname}`,
      ariaLabel: `Open ${summary} on ${hostname}`,
    };
  } catch {
    return {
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
      const blockTitle = blockTitleById.get(conflict.blockId)?.trim() || 'scheduled block';
      const label = `Overlaps ${blockTitle} ${conflict.overlapStart}–${conflict.overlapEnd}`;
      const list = map.get(conflict.calendarEventId);
      if (list) {
        list.push(label);
      } else {
        map.set(conflict.calendarEventId, [label]);
      }
    }
    return map;
  }, [blocks, conflicts]);

  const timeLabels = useMemo<ReadonlyMap<string, string>>(
    () => new Map(events.map((event) => [event.id, formatEventTimeRange(event, timezone)])),
    [events, timezone],
  );

  const countLabel = events.length === 1 ? '1 event' : `${events.length} events`;
  const syncLabel = syncedAt ? `Synced ${formatRelativeTime(syncedAt)}` : 'Not synced yet';

  return (
    <section className="ds-card ds-card--calendar" aria-label="Calendar">
      <div className="ds-card-head">
        <div className="ds-card-title-group">
          <CalendarIcon size={16} className="ds-card-icon" />
          <h2 className="ds-card-title">Calendar</h2>
          <span className="ds-pill ds-pill--subtle ds-tabular">{countLabel}</span>
        </div>
        <div className="ds-card-actions">
          <span className="ds-cal-sync">{syncLabel}</span>
          {canSendMessage && events.length > 0 && (
            <button
              type="button"
              className="ds-icon-btn ds-icon-btn--sm"
              onClick={onSyncCalendar}
              aria-label="Sync calendar"
              title="Sync calendar"
            >
              <RefreshIcon size={13} />
            </button>
          )}
        </div>
      </div>

      {events.length > 0 ? (
        <ul className="ds-cal-list" aria-label="Google Calendar events">
          {events.map((event) => {
            const summary = event.summary.trim() || '(No title)';
            const location = event.location.trim();
            const link = event.htmlLink.trim();
            const linkLabel = link.length > 0 ? formatCalendarLinkLabel(link, summary) : null;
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
                    <span className="ds-pill ds-pill--subtle">All day</span>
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
                          ? `Resume reminders for ${summary}`
                          : `Stop reminders for ${summary}`
                      }
                      title={isMuted ? 'Resume reminders' : 'Stop reminders for this event'}
                    >
                      {isMuted ? (
                        <>
                          <BellOffIcon size={12} />
                          <span>Muted · Resume</span>
                        </>
                      ) : (
                        <>
                          <BellIcon size={12} />
                          <span>Mute</span>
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
          <p className="ds-muted-copy">Google Calendar is not synced yet.</p>
          <p className="ds-card-empty-sub">
            Sync to overlay meetings on your day and spot schedule overlaps.
          </p>
          {canSendMessage && (
            <button
              type="button"
              className="ds-btn ds-btn--secondary ds-btn--sm"
              onClick={onSyncCalendar}
            >
              <RefreshIcon size={13} />
              <span>Sync Calendar</span>
            </button>
          )}
        </div>
      ) : (
        <div className="ds-card-empty">
          <p className="ds-muted-copy">No events on Google Calendar for this day.</p>
        </div>
      )}
    </section>
  );
});
