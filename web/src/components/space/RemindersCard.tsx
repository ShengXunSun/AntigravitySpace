import {
  REMINDER_LEAD_OPTIONS,
  describeCron,
  makeAutomationOccurrenceKey,
  makeBlockOccurrenceKey,
  makeCalendarOccurrenceKey,
  normalizeReminderLeadMinutes,
  type AutomationJob,
  type ReminderSettings,
} from '@antigravity-space/shared';
import {
  formatLocalHHmm,
  parseTimeToMinutes,
  type CalendarEventItem,
  type TimeBlock,
} from '@daily-space/core/browser';
import { memo, useMemo, type ReactElement } from 'react';
import { formatDateTime } from '../automations/formatters.js';
import { BellIcon, BellOffIcon } from './Icons';

export interface RemindersCardProps {
  readonly date: string;
  readonly timezone: string;
  readonly blocks: readonly TimeBlock[];
  readonly events: readonly CalendarEventItem[];
  readonly automations?: readonly AutomationJob[];
  readonly settings: ReminderSettings;
  readonly mutedKeys: readonly string[];
  readonly activeShortName?: string;
  readonly hasVoiceSample?: boolean;
  readonly onSaveSettings: (patch: Partial<ReminderSettings>) => void;
  readonly onSetMuted: (occurrenceKey: string, muted: boolean) => void;
  readonly onSendTest: () => void;
}

interface UnifiedReminderItem {
  readonly occurrenceKey: string;
  readonly source: 'schedule' | 'calendar';
  readonly timeLabel: string;
  readonly sortMin: number;
  readonly title: string;
  readonly sourceEnabled: boolean;
}

export function formatReminderLeadLabel(minutes: number): string {
  return minutes === 0 ? 'Now' : `${minutes}m`;
}

export function formatReminderSummary(settings: ReminderSettings): string {
  if (!settings.enabled) return 'Off';
  if (settings.leadMinutes.length === 0) return 'No timings';
  return settings.leadMinutes.map(formatReminderLeadLabel).join(', ');
}

export const RemindersCard = memo(function RemindersCard({
  date,
  timezone,
  blocks,
  events,
  automations = [],
  settings,
  mutedKeys,
  activeShortName,
  hasVoiceSample,
  onSaveSettings,
  onSetMuted,
  onSendTest,
}: RemindersCardProps): ReactElement {
  const mutedSet = useMemo<ReadonlySet<string>>(() => new Set(mutedKeys), [mutedKeys]);
  const summary = formatReminderSummary(settings);

  const upcomingItems = useMemo<readonly UnifiedReminderItem[]>(() => {
    const items: UnifiedReminderItem[] = [];
    for (const block of blocks) {
      if (block.status !== 'planned') continue;
      items.push({
        occurrenceKey: makeBlockOccurrenceKey(date, block.id, block.startTime),
        source: 'schedule',
        timeLabel: block.startTime,
        sortMin: parseTimeToMinutes(block.startTime),
        title: block.title.trim() || 'Scheduled block',
        sourceEnabled: settings.blocksEnabled,
      });
    }
    for (const event of events) {
      if (event.allDay) continue;
      const startMs = Date.parse(event.startIso);
      if (!Number.isFinite(startMs)) continue;
      const startHHmm = formatLocalHHmm(new Date(startMs), timezone);
      items.push({
        occurrenceKey: makeCalendarOccurrenceKey(date, event.id, event.startIso),
        source: 'calendar',
        timeLabel: startHHmm,
        sortMin: parseTimeToMinutes(startHHmm),
        title: event.summary.trim() || '(No title)',
        sourceEnabled: settings.calendarEnabled,
      });
    }
    items.sort((a, b) => {
      if (a.sortMin !== b.sortMin) return a.sortMin - b.sortMin;
      return a.title.localeCompare(b.title);
    });
    return items;
  }, [blocks, date, events, settings.blocksEnabled, settings.calendarEnabled, timezone]);

  const enabledAutomations = useMemo<readonly AutomationJob[]>(() => {
    return automations
      .filter((job) => job.enabled)
      .sort((a, b) => {
        const aMs = a.nextRunAt ? Date.parse(a.nextRunAt) : Number.POSITIVE_INFINITY;
        const bMs = b.nextRunAt ? Date.parse(b.nextRunAt) : Number.POSITIVE_INFINITY;
        const safeA = Number.isFinite(aMs) ? aMs : Number.POSITIVE_INFINITY;
        const safeB = Number.isFinite(bMs) ? bMs : Number.POSITIVE_INFINITY;
        if (safeA !== safeB) return safeA - safeB;
        return a.name.localeCompare(b.name);
      });
  }, [automations]);

  const toggleLeadMinute = (minutes: number): void => {
    const exists = settings.leadMinutes.includes(minutes);
    const next = exists
      ? settings.leadMinutes.filter((m) => m !== minutes)
      : [...settings.leadMinutes, minutes];
    onSaveSettings({ leadMinutes: normalizeReminderLeadMinutes(next) });
  };

  return (
    <section className="ds-card ds-card--reminders" aria-label="Notifications">
      <div className="ds-card-head">
        <div className="ds-card-title-group">
          {settings.enabled ? (
            <BellIcon size={16} className="ds-card-icon" />
          ) : (
            <BellOffIcon size={16} className="ds-card-icon" />
          )}
          <h2 className="ds-card-title">Notifications</h2>
          <span className="ds-pill ds-pill--subtle ds-tabular">{summary}</span>
        </div>
        <button
          type="button"
          className="ds-btn ds-btn--secondary ds-btn--sm"
          onClick={onSendTest}
        >
          <BellIcon size={13} />
          <span>Send test notification</span>
        </button>
      </div>

      <div className="ds-rem-body ds-rem-body--standalone">
        <label className="ds-rem-check">
          <input
            type="checkbox"
            checked={settings.enabled}
            onChange={(e) => onSaveSettings({ enabled: e.target.checked })}
          />
          <span>Enable notifications</span>
        </label>

        <div className="ds-rem-group" aria-disabled={!settings.enabled}>
          <span className="ds-rem-label">Sources</span>
          <div className="ds-rem-inline">
            <label className="ds-rem-check">
              <input
                type="checkbox"
                checked={settings.calendarEnabled}
                disabled={!settings.enabled}
                onChange={(e) => onSaveSettings({ calendarEnabled: e.target.checked })}
              />
              <span>Google Calendar</span>
            </label>
            <label className="ds-rem-check">
              <input
                type="checkbox"
                checked={settings.blocksEnabled}
                disabled={!settings.enabled}
                onChange={(e) => onSaveSettings({ blocksEnabled: e.target.checked })}
              />
              <span>Schedule blocks</span>
            </label>
            <label className="ds-rem-check">
              <input
                type="checkbox"
                checked={settings.automationsEnabled}
                disabled={!settings.enabled}
                onChange={(e) => onSaveSettings({ automationsEnabled: e.target.checked })}
              />
              <span>Automations</span>
            </label>
          </div>
          <p className="ds-rem-note">
            Muting or unchecking silences notifications only; enabled automations keep running in Automations.
          </p>
        </div>

        <div className="ds-rem-group" aria-disabled={!settings.enabled}>
          <span className="ds-rem-label">Remind before Calendar and Schedule items</span>
          <div className="ds-rem-pills" role="group" aria-label="Reminder timings">
            {REMINDER_LEAD_OPTIONS.map((mins) => {
              const active = settings.leadMinutes.includes(mins);
              return (
                <button
                  key={mins}
                  type="button"
                  className={active ? 'ds-rem-pill is-active' : 'ds-rem-pill'}
                  aria-pressed={active}
                  disabled={!settings.enabled}
                  onClick={() => toggleLeadMinute(mins)}
                >
                  {formatReminderLeadLabel(mins)}
                </button>
              );
            })}
          </div>
        </div>

        <div className="ds-rem-group">
          <span className="ds-rem-label">Alerts</span>
          <div className="ds-rem-inline">
            <label className={settings.enabled ? 'ds-rem-check' : 'ds-rem-check is-disabled'}>
              <input
                type="checkbox"
                checked={settings.windowsPopup}
                disabled={!settings.enabled}
                onChange={(e) => onSaveSettings({ windowsPopup: e.target.checked })}
              />
              <span>Windows pop-up</span>
            </label>
            <label className={settings.enabled ? 'ds-rem-check' : 'ds-rem-check is-disabled'}>
              <input
                type="checkbox"
                checked={settings.speakInCharacter}
                disabled={!settings.enabled}
                onChange={(e) => onSaveSettings({ speakInCharacter: e.target.checked })}
              />
              <span>Speak in character</span>
            </label>
            <label className="ds-rem-check">
              <input
                type="checkbox"
                checked={settings.scheduleReactionsEnabled}
                onChange={(e) =>
                  onSaveSettings({ scheduleReactionsEnabled: e.target.checked })
                }
              />
              <span>React to schedule &amp; goal actions</span>
            </label>
          </div>
          {hasVoiceSample === false &&
            ((settings.enabled && settings.speakInCharacter) ||
              settings.scheduleReactionsEnabled) && (
              <p className="ds-rem-note">
                {activeShortName || 'Active character'} has no voice sample; pop-up and bubble only.
              </p>
            )}
        </div>

        <div className="ds-rem-group" aria-disabled={!settings.enabled}>
          <span className="ds-rem-label">Spoken wording</span>
          <div className="ds-rem-seg" role="group" aria-label="Spoken wording mode">
            <button
              type="button"
              className={
                settings.speechMode === 'llm' ? 'ds-rem-seg-btn is-active' : 'ds-rem-seg-btn'
              }
              aria-pressed={settings.speechMode === 'llm'}
              disabled={!settings.enabled}
              onClick={() => onSaveSettings({ speechMode: 'llm' })}
            >
              AI-written
            </button>
            <button
              type="button"
              className={
                settings.speechMode === 'template' ? 'ds-rem-seg-btn is-active' : 'ds-rem-seg-btn'
              }
              aria-pressed={settings.speechMode === 'template'}
              disabled={!settings.enabled}
              onClick={() => onSaveSettings({ speechMode: 'template' })}
            >
              Template only
            </button>
          </div>
        </div>
      </div>

      <div className="ds-rem-upcoming">
        <div className="ds-rem-upcoming-head">
          <span className="ds-rem-label">Today&apos;s queued items</span>
          <span className="ds-pill ds-pill--subtle ds-tabular">{upcomingItems.length}</span>
        </div>
        {upcomingItems.length > 0 ? (
          <ul className="ds-rem-up-list" aria-label="Queued notification items">
            {upcomingItems.map((item) => {
              const isMuted = mutedSet.has(item.occurrenceKey);
              const inactive = !settings.enabled || !item.sourceEnabled;
              return (
                <li
                  key={item.occurrenceKey}
                  className={inactive ? 'ds-rem-up-item is-dim' : 'ds-rem-up-item'}
                >
                  <span className="ds-tabular ds-rem-up-time">{item.timeLabel}</span>
                  <span className={`ds-rem-src ds-rem-src--${item.source}`}>
                    {item.source === 'calendar' ? 'Calendar' : 'Schedule'}
                  </span>
                  <span className="ds-rem-up-title">{item.title}</span>
                  <button
                    type="button"
                    className={isMuted ? 'ds-rem-row-btn is-muted' : 'ds-rem-row-btn'}
                    onClick={() => onSetMuted(item.occurrenceKey, !isMuted)}
                    aria-label={
                      isMuted
                        ? `Resume reminders for ${item.title}`
                        : `Stop reminders for ${item.title}`
                    }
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
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="ds-rem-note">
            No planned Schedule blocks or timed Calendar events for {date}.
          </p>
        )}
      </div>

      <div className="ds-rem-upcoming ds-rem-auto-section">
        <div className="ds-rem-upcoming-head">
          <span className="ds-rem-label">Automations</span>
          <span className="ds-pill ds-pill--subtle ds-tabular">{enabledAutomations.length}</span>
        </div>
        {enabledAutomations.length > 0 ? (
          <ul className="ds-rem-up-list" aria-label="Enabled automation notifications">
            {enabledAutomations.map((job) => {
              const occKey = makeAutomationOccurrenceKey(job.id);
              const isMuted = mutedSet.has(occKey);
              const inactive = !settings.enabled || !settings.automationsEnabled;
              const nextLabel = job.nextRunAt
                ? formatDateTime(job.nextRunAt, job.timezone || timezone)
                : describeCron(job.cron);
              return (
                <li
                  key={job.id}
                  className={inactive ? 'ds-rem-up-item is-dim' : 'ds-rem-up-item'}
                >
                  <span className="ds-rem-src ds-rem-src--automation">Automation</span>
                  <span className="ds-rem-src ds-rem-src--runner">
                    {job.runner === 'character' ? 'Character' : 'Gemini'}
                  </span>
                  <div className="ds-rem-up-meta">
                    <span className="ds-rem-up-title">{job.name}</span>
                    <span className="ds-rem-up-sub ds-tabular">{nextLabel}</span>
                  </div>
                  <button
                    type="button"
                    className={isMuted ? 'ds-rem-row-btn is-muted' : 'ds-rem-row-btn'}
                    onClick={() => onSetMuted(occKey, !isMuted)}
                    aria-label={
                      isMuted
                        ? `Resume notifications for ${job.name}`
                        : `Mute notifications for ${job.name}`
                    }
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
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="ds-rem-note">
            No enabled automations. Enable an automation in Automations to manage its alerts here.
          </p>
        )}
      </div>
    </section>
  );
});
