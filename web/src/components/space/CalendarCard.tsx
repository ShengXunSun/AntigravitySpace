import {
  REMINDER_LEAD_OPTIONS,
  makeCalendarOccurrenceKey,
  normalizeReminderLeadMinutes,
  type ReminderSettings,
} from '@antigravity-space/shared';
import type { BlockConflict, CalendarEventItem, TimeBlock } from '@daily-space/core/browser';
import { memo, useMemo, useState, type ReactElement } from 'react';
import { formatEventTimeRange, formatRelativeTime } from '../../utils/format';
import {
  AlertTriangleIcon,
  BellIcon,
  BellOffIcon,
  CalendarIcon,
  ChevronDownIcon,
  ChevronRightIcon,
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
  readonly reminderSettings?: ReminderSettings;
  readonly mutedReminderKeys?: readonly string[];
  readonly activeShortName?: string;
  readonly hasVoiceSample?: boolean;
  readonly onSaveReminderSettings?: (patch: Partial<ReminderSettings>) => void;
  readonly onSetReminderMuted?: (occurrenceKey: string, muted: boolean) => void;
  readonly onSendTestReminder?: () => void;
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

function formatLeadLabel(minutes: number): string {
  return minutes === 0 ? 'Now' : `${minutes}m`;
}

export const CalendarCard = memo(function CalendarCard({
  date,
  events,
  syncedAt,
  timezone,
  conflicts,
  blocks,
  canSendMessage,
  reminderSettings,
  mutedReminderKeys,
  activeShortName,
  hasVoiceSample,
  onSaveReminderSettings,
  onSetReminderMuted,
  onSendTestReminder,
  onOpenLink,
  onSyncCalendar,
}: CalendarCardProps): ReactElement {
  const [remindersOpen, setRemindersOpen] = useState(false);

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
  const reminderSummary = reminderSettings
    ? reminderSettings.enabled
      ? reminderSettings.leadMinutes.length > 0
        ? reminderSettings.leadMinutes.map(formatLeadLabel).join(', ')
        : 'No timings'
      : 'Off'
    : '';

  const toggleLeadMinute = (minutes: number): void => {
    if (!reminderSettings || !onSaveReminderSettings) return;
    const exists = reminderSettings.leadMinutes.includes(minutes);
    const next = exists
      ? reminderSettings.leadMinutes.filter((m) => m !== minutes)
      : [...reminderSettings.leadMinutes, minutes];
    onSaveReminderSettings({ leadMinutes: normalizeReminderLeadMinutes(next) });
  };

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

      {reminderSettings && onSaveReminderSettings && (
        <div className="ds-rem-card">
          <button
            type="button"
            className="ds-rem-toggle-head"
            aria-expanded={remindersOpen}
            onClick={() => setRemindersOpen((open) => !open)}
          >
            <span className="ds-rem-toggle-left">
              {remindersOpen ? <ChevronDownIcon size={14} /> : <ChevronRightIcon size={14} />}
              {reminderSettings.enabled ? <BellIcon size={14} /> : <BellOffIcon size={14} />}
              <span>Reminders</span>
            </span>
            <span className="ds-pill ds-pill--subtle ds-tabular">{reminderSummary}</span>
          </button>

          {remindersOpen && (
            <div className="ds-rem-body">
              <label className="ds-rem-check">
                <input
                  type="checkbox"
                  checked={reminderSettings.enabled}
                  onChange={(e) => onSaveReminderSettings({ enabled: e.target.checked })}
                />
                <span>Enable upcoming reminders</span>
              </label>

              <div className="ds-rem-group" aria-disabled={!reminderSettings.enabled}>
                <span className="ds-rem-label">Sources</span>
                <div className="ds-rem-inline">
                  <label className="ds-rem-check">
                    <input
                      type="checkbox"
                      checked={reminderSettings.calendarEnabled}
                      disabled={!reminderSettings.enabled}
                      onChange={(e) => onSaveReminderSettings({ calendarEnabled: e.target.checked })}
                    />
                    <span>Google Calendar</span>
                  </label>
                  <label className="ds-rem-check">
                    <input
                      type="checkbox"
                      checked={reminderSettings.blocksEnabled}
                      disabled={!reminderSettings.enabled}
                      onChange={(e) => onSaveReminderSettings({ blocksEnabled: e.target.checked })}
                    />
                    <span>Schedule blocks</span>
                  </label>
                </div>
              </div>

              <div className="ds-rem-group" aria-disabled={!reminderSettings.enabled}>
                <span className="ds-rem-label">Remind before event</span>
                <div className="ds-rem-pills" role="group" aria-label="Reminder timings">
                  {REMINDER_LEAD_OPTIONS.map((mins) => {
                    const active = reminderSettings.leadMinutes.includes(mins);
                    return (
                      <button
                        key={mins}
                        type="button"
                        className={active ? 'ds-rem-pill is-active' : 'ds-rem-pill'}
                        aria-pressed={active}
                        disabled={!reminderSettings.enabled}
                        onClick={() => toggleLeadMinute(mins)}
                      >
                        {formatLeadLabel(mins)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="ds-rem-group" aria-disabled={!reminderSettings.enabled}>
                <span className="ds-rem-label">Alerts</span>
                <div className="ds-rem-inline">
                  <label className="ds-rem-check">
                    <input
                      type="checkbox"
                      checked={reminderSettings.windowsPopup}
                      disabled={!reminderSettings.enabled}
                      onChange={(e) => onSaveReminderSettings({ windowsPopup: e.target.checked })}
                    />
                    <span>Windows pop-up</span>
                  </label>
                  <label className="ds-rem-check">
                    <input
                      type="checkbox"
                      checked={reminderSettings.speakInCharacter}
                      disabled={!reminderSettings.enabled}
                      onChange={(e) => onSaveReminderSettings({ speakInCharacter: e.target.checked })}
                    />
                    <span>Speak in character</span>
                  </label>
                </div>
                {hasVoiceSample === false && reminderSettings.speakInCharacter && (
                  <p className="ds-rem-note">
                    {activeShortName || 'Active character'} has no voice sample; pop-up and bubble only.
                  </p>
                )}
              </div>

              <div className="ds-rem-group" aria-disabled={!reminderSettings.enabled}>
                <span className="ds-rem-label">Spoken wording</span>
                <div className="ds-rem-seg" role="group" aria-label="Spoken wording mode">
                  <button
                    type="button"
                    className={
                      reminderSettings.speechMode === 'llm'
                        ? 'ds-rem-seg-btn is-active'
                        : 'ds-rem-seg-btn'
                    }
                    aria-pressed={reminderSettings.speechMode === 'llm'}
                    disabled={!reminderSettings.enabled}
                    onClick={() => onSaveReminderSettings({ speechMode: 'llm' })}
                  >
                    AI-written
                  </button>
                  <button
                    type="button"
                    className={
                      reminderSettings.speechMode === 'template'
                        ? 'ds-rem-seg-btn is-active'
                        : 'ds-rem-seg-btn'
                    }
                    aria-pressed={reminderSettings.speechMode === 'template'}
                    disabled={!reminderSettings.enabled}
                    onClick={() => onSaveReminderSettings({ speechMode: 'template' })}
                  >
                    Template only
                  </button>
                </div>
              </div>

              {onSendTestReminder && (
                <div className="ds-rem-footer">
                  <button
                    type="button"
                    className="ds-btn ds-btn--secondary ds-btn--sm"
                    onClick={onSendTestReminder}
                  >
                    <BellIcon size={13} />
                    <span>Send test reminder</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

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
