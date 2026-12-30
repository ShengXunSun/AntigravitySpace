import {
  describeCron,
  makeAutomationOccurrenceKey,
  makeBlockOccurrenceKey,
  makeCalendarNotificationKey,
  makeCalendarOccurrenceKey,
  normalizeAutomationNotification,
  normalizeTimedItemNotification,
  type AutomationJob,
  type AutomationNotification,
  type CalendarNotificationsMap,
  type ReminderSettings,
  type TimedItemNotification,
} from '@antigravity-space/shared';
import {
  formatLocalHHmm,
  parseTimeToMinutes,
  type CalendarEventItem,
  type TimeBlock,
} from '@daily-space/core/browser';
import { memo, useMemo, useState, type ReactElement } from 'react';
import { useI18n, type UiLanguage } from '../../i18n/index.js';
import { formatDateTime } from '../automations/formatters.js';
import { BellIcon, BellOffIcon, ClockIcon } from './Icons';
import {
  AutomationNotificationPicker,
  TimedNotificationPicker,
  formatAutomationNotificationSummary,
  formatReminderLeadLabel,
  formatTimedNotificationSummary,
} from './NotificationTimingPicker.js';

export { formatReminderLeadLabel };

export interface RemindersCardProps {
  readonly date: string;
  readonly timezone: string;
  readonly blocks: readonly TimeBlock[];
  readonly events: readonly CalendarEventItem[];
  readonly automations?: readonly AutomationJob[];
  readonly settings: ReminderSettings;
  readonly mutedKeys: readonly string[];
  readonly calendarNotifications?: Readonly<CalendarNotificationsMap>;
  readonly activeShortName?: string;
  readonly hasVoiceSample?: boolean;
  readonly onSaveSettings: (patch: Partial<ReminderSettings>) => void;
  readonly onSetMuted: (occurrenceKey: string, muted: boolean) => void;
  readonly onUpdateBlockNotification?: (
    date: string,
    block: TimeBlock,
    notification: TimedItemNotification,
  ) => void;
  readonly onSetCalendarNotification?: (
    eventId: string,
    startIso: string,
    notification: TimedItemNotification | null,
  ) => void;
  readonly onUpdateAutomationNotification?: (
    jobId: string,
    notification: AutomationNotification,
  ) => void;
  readonly onSendTest: () => void;
}

type UnifiedReminderItem =
  | {
      readonly occurrenceKey: string;
      readonly source: 'schedule';
      readonly timeLabel: string;
      readonly sortMin: number;
      readonly title: string;
      readonly sourceEnabled: boolean;
      readonly block: TimeBlock;
      readonly notification: TimedItemNotification;
    }
  | {
      readonly occurrenceKey: string;
      readonly source: 'calendar';
      readonly timeLabel: string;
      readonly sortMin: number;
      readonly title: string;
      readonly sourceEnabled: boolean;
      readonly event: CalendarEventItem;
      readonly notification: TimedItemNotification;
    };

export function formatReminderSummary(
  settings: ReminderSettings,
  lang: UiLanguage = 'en',
): string {
  if (!settings.enabled) return lang === 'zh' ? '关闭' : 'Off';
  return lang === 'zh' ? '按项设置' : 'Per item';
}

function formatNextRun(
  iso: string,
  timezone: string,
  lang: UiLanguage,
  locale: 'en-US' | 'zh-CN',
): string {
  if (lang !== 'zh') {
    return formatDateTime(iso, timezone);
  }
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  try {
    return new Intl.DateTimeFormat(locale, {
      timeZone: timezone || undefined,
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toLocaleString(locale, { hourCycle: 'h23' });
  }
}

export const RemindersCard = memo(function RemindersCard({
  date,
  timezone,
  blocks,
  events,
  automations = [],
  settings,
  mutedKeys,
  calendarNotifications,
  activeShortName,
  hasVoiceSample,
  onSaveSettings,
  onSetMuted,
  onUpdateBlockNotification,
  onSetCalendarNotification,
  onUpdateAutomationNotification,
  onSendTest,
}: RemindersCardProps): ReactElement {
  const { lang, locale, t, pick } = useI18n();
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const mutedSet = useMemo<ReadonlySet<string>>(() => new Set(mutedKeys), [mutedKeys]);
  const summary = formatReminderSummary(settings, lang);

  const upcomingItems = useMemo<readonly UnifiedReminderItem[]>(() => {
    const items: UnifiedReminderItem[] = [];
    for (const block of blocks) {
      if (block.status !== 'planned') continue;
      items.push({
        occurrenceKey: makeBlockOccurrenceKey(date, block.id, block.startTime),
        source: 'schedule',
        timeLabel: block.startTime,
        sortMin: parseTimeToMinutes(block.startTime),
        title: block.title.trim() || pick('Scheduled block', '已安排日程'),
        sourceEnabled: settings.blocksEnabled,
        block,
        notification: normalizeTimedItemNotification(block.notification),
      });
    }
    for (const event of events) {
      if (event.allDay) continue;
      const startMs = Date.parse(event.startIso);
      if (!Number.isFinite(startMs)) continue;
      const startHHmm = formatLocalHHmm(new Date(startMs), timezone);
      const notifKey = makeCalendarNotificationKey(event.id, event.startIso);
      const saved = calendarNotifications?.[notifKey]?.notification;
      items.push({
        occurrenceKey: makeCalendarOccurrenceKey(date, event.id, event.startIso),
        source: 'calendar',
        timeLabel: startHHmm,
        sortMin: parseTimeToMinutes(startHHmm),
        title: event.summary.trim() || pick('(No title)', '（无标题）'),
        sourceEnabled: settings.calendarEnabled,
        event,
        notification: normalizeTimedItemNotification(saved),
      });
    }
    items.sort((a, b) => {
      if (a.sortMin !== b.sortMin) return a.sortMin - b.sortMin;
      return a.title.localeCompare(b.title);
    });
    return items;
  }, [
    blocks,
    calendarNotifications,
    date,
    events,
    pick,
    settings.blocksEnabled,
    settings.calendarEnabled,
    timezone,
  ]);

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

  const toggleExpanded = (key: string) => {
    setExpandedKey((prev) => (prev === key ? null : key));
  };

  return (
    <section className="ds-card ds-card--reminders" aria-label={t('notif.title')}>
      <div className="ds-card-head">
        <div className="ds-card-title-group">
          {settings.enabled ? (
            <BellIcon size={16} className="ds-card-icon" />
          ) : (
            <BellOffIcon size={16} className="ds-card-icon" />
          )}
          <h2 className="ds-card-title">{t('notif.title')}</h2>
          <span className="ds-pill ds-pill--subtle ds-tabular">{summary}</span>
        </div>
        <button
          type="button"
          className="ds-btn ds-btn--secondary ds-btn--sm"
          onClick={onSendTest}
        >
          <BellIcon size={13} />
          <span>{t('notif.sendTest')}</span>
        </button>
      </div>

      <div className="ds-rem-body ds-rem-body--standalone">
        <label className="ds-rem-check">
          <input
            type="checkbox"
            checked={settings.enabled}
            onChange={(e) => onSaveSettings({ enabled: e.target.checked })}
          />
          <span>{t('notif.enable')}</span>
        </label>

        <div className="ds-rem-group" aria-disabled={!settings.enabled}>
          <span className="ds-rem-label">{t('notif.sources')}</span>
          <div className="ds-rem-inline">
            <label className="ds-rem-check">
              <input
                type="checkbox"
                checked={settings.calendarEnabled}
                disabled={!settings.enabled}
                onChange={(e) => onSaveSettings({ calendarEnabled: e.target.checked })}
              />
              <span>{t('notif.source.calendar')}</span>
            </label>
            <label className="ds-rem-check">
              <input
                type="checkbox"
                checked={settings.blocksEnabled}
                disabled={!settings.enabled}
                onChange={(e) => onSaveSettings({ blocksEnabled: e.target.checked })}
              />
              <span>{t('notif.source.blocks')}</span>
            </label>
            <label className="ds-rem-check">
              <input
                type="checkbox"
                checked={settings.automationsEnabled}
                disabled={!settings.enabled}
                onChange={(e) => onSaveSettings({ automationsEnabled: e.target.checked })}
              />
              <span>{t('notif.source.automations')}</span>
            </label>
            <label className="ds-rem-check">
              <input
                type="checkbox"
                checked={settings.clockEnabled}
                disabled={!settings.enabled}
                onChange={(e) => onSaveSettings({ clockEnabled: e.target.checked })}
              />
              <span>{t('notif.source.clock')}</span>
            </label>
          </div>
          <p className="ds-rem-note">
            {pick(
              'Each schedule block, calendar event, and automation has its own notification timing (default: Now / On finish). Click any timing badge below or edit directly in Schedule, Calendar, or Automations.',
              '每个日程时间块、日历事件和自动化任务均独立设置提醒时机（默认：开始时 / 完成时）。点击下方任意提醒标签即可调整，也可在日程、日历或自动化中分别编辑。',
            )}
          </p>
        </div>

        <div className="ds-rem-group">
          <span className="ds-rem-label">{t('notif.alerts')}</span>
          <div className="ds-rem-inline">
            <label className={settings.enabled ? 'ds-rem-check' : 'ds-rem-check is-disabled'}>
              <input
                type="checkbox"
                checked={settings.windowsPopup}
                disabled={!settings.enabled}
                onChange={(e) => onSaveSettings({ windowsPopup: e.target.checked })}
              />
              <span>{t('notif.windowsPopup')}</span>
            </label>
            <label className={settings.enabled ? 'ds-rem-check' : 'ds-rem-check is-disabled'}>
              <input
                type="checkbox"
                checked={settings.speakInCharacter}
                disabled={!settings.enabled}
                onChange={(e) => onSaveSettings({ speakInCharacter: e.target.checked })}
              />
              <span>{t('notif.speakInCharacter')}</span>
            </label>
            <label className="ds-rem-check">
              <input
                type="checkbox"
                checked={settings.scheduleReactionsEnabled}
                onChange={(e) =>
                  onSaveSettings({ scheduleReactionsEnabled: e.target.checked })
                }
              />
              <span>{t('notif.reactScheduleGoals')}</span>
            </label>
          </div>
          {hasVoiceSample === false &&
            ((settings.enabled && settings.speakInCharacter) ||
              settings.scheduleReactionsEnabled) && (
              <p className="ds-rem-note">
                {pick(
                  `${activeShortName || 'Active character'} has no voice sample; pop-up and bubble only.`,
                  `${activeShortName || '当前角色'} 暂无语音样本，仅显示弹窗与气泡提示。`,
                )}
              </p>
            )}
        </div>

        <div className="ds-rem-group" aria-disabled={!settings.enabled}>
          <span className="ds-rem-label">{t('notif.spokenWording')}</span>
          <div className="ds-rem-seg" role="group" aria-label={pick('Spoken wording mode', '播报文案模式')}>
            <button
              type="button"
              className={
                settings.speechMode === 'llm' ? 'ds-rem-seg-btn is-active' : 'ds-rem-seg-btn'
              }
              aria-pressed={settings.speechMode === 'llm'}
              disabled={!settings.enabled}
              onClick={() => onSaveSettings({ speechMode: 'llm' })}
            >
              {t('notif.wording.llm')}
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
              {t('notif.wording.template')}
            </button>
          </div>
        </div>
      </div>

      <div className="ds-rem-upcoming">
        <div className="ds-rem-upcoming-head">
          <span className="ds-rem-label">{t('notif.queuedToday')}</span>
          <span className="ds-pill ds-pill--subtle ds-tabular">{upcomingItems.length}</span>
        </div>
        {upcomingItems.length > 0 ? (
          <ul className="ds-rem-up-list" aria-label={pick('Queued notification items', '待提醒项目列表')}>
            {upcomingItems.map((item) => {
              const isMuted = mutedSet.has(item.occurrenceKey);
              const inactive = !settings.enabled || !item.sourceEnabled;
              const isExpanded = expandedKey === item.occurrenceKey;
              const canEdit =
                item.source === 'schedule'
                  ? Boolean(onUpdateBlockNotification)
                  : Boolean(onSetCalendarNotification);
              const timingSummary = formatTimedNotificationSummary(item.notification, lang, {
                muted: isMuted,
              });
              return (
                <li
                  key={item.occurrenceKey}
                  className={
                    inactive
                      ? 'ds-rem-up-item ds-rem-up-item--stack is-dim'
                      : 'ds-rem-up-item ds-rem-up-item--stack'
                  }
                >
                  <div className="ds-rem-up-row">
                    <span className="ds-tabular ds-rem-up-time">{item.timeLabel}</span>
                    <span className={`ds-rem-src ds-rem-src--${item.source}`}>
                      {item.source === 'calendar' ? t('notif.badge.calendar') : t('notif.badge.schedule')}
                    </span>
                    <span className="ds-rem-up-title">{item.title}</span>
                    <button
                      type="button"
                      className={
                        isExpanded
                          ? 'ds-rem-row-btn ds-rem-timing-btn is-active'
                          : 'ds-rem-row-btn ds-rem-timing-btn'
                      }
                      aria-expanded={isExpanded}
                      disabled={!canEdit}
                      onClick={() => toggleExpanded(item.occurrenceKey)}
                      aria-label={pick(
                        `Configure notification timing for ${item.title}`,
                        `设置「${item.title}」的提醒时机`,
                      )}
                      title={pick('Set notification times', '设置提醒时机')}
                    >
                      <ClockIcon size={11} />
                      <span>{timingSummary}</span>
                    </button>
                    <button
                      type="button"
                      className={isMuted ? 'ds-rem-row-btn is-muted' : 'ds-rem-row-btn'}
                      onClick={() => onSetMuted(item.occurrenceKey, !isMuted)}
                      aria-label={
                        isMuted
                          ? pick(`Resume reminders for ${item.title}`, `恢复「${item.title}」的提醒`)
                          : pick(`Stop reminders for ${item.title}`, `停止「${item.title}」的提醒`)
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
                  </div>

                  {isExpanded && canEdit && (
                    <div className="ds-rem-up-editor">
                      <TimedNotificationPicker
                        compact
                        value={item.notification}
                        ariaLabel={pick(
                          `Notification timings for ${item.title}`,
                          `「${item.title}」的提醒时机`,
                        )}
                        onChange={(nextNotif) => {
                          if (item.source === 'schedule') {
                            onUpdateBlockNotification?.(date, item.block, nextNotif);
                          } else {
                            onSetCalendarNotification?.(
                              item.event.id,
                              item.event.startIso,
                              nextNotif,
                            );
                          }
                        }}
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="ds-rem-note">
            {pick(
              `No planned Schedule blocks or timed Calendar events for ${date}.`,
              `${date} 暂无待进行的日程时间块或定时日历事件。`,
            )}
          </p>
        )}
      </div>

      <div className="ds-rem-upcoming ds-rem-auto-section">
        <div className="ds-rem-upcoming-head">
          <span className="ds-rem-label">{t('nav.automations')}</span>
          <span className="ds-pill ds-pill--subtle ds-tabular">{enabledAutomations.length}</span>
        </div>
        {enabledAutomations.length > 0 ? (
          <ul
            className="ds-rem-up-list"
            aria-label={pick('Enabled automation notifications', '已启用的自动化通知')}
          >
            {enabledAutomations.map((job) => {
              const occKey = makeAutomationOccurrenceKey(job.id);
              const isMuted = mutedSet.has(occKey);
              const inactive = !settings.enabled || !settings.automationsEnabled;
              const isExpanded = expandedKey === occKey;
              const canEdit = Boolean(onUpdateAutomationNotification);
              const autoSummary = formatAutomationNotificationSummary(job, lang, {
                muted: isMuted,
              });
              const nextLabel = job.nextRunAt
                ? formatNextRun(job.nextRunAt, job.timezone || timezone, lang, locale)
                : describeCron(job.cron);
              return (
                <li
                  key={job.id}
                  className={
                    inactive
                      ? 'ds-rem-up-item ds-rem-up-item--stack is-dim'
                      : 'ds-rem-up-item ds-rem-up-item--stack'
                  }
                >
                  <div className="ds-rem-up-row">
                    <span className="ds-rem-src ds-rem-src--automation">
                      {t('notif.badge.automation')}
                    </span>
                    <span className="ds-rem-src ds-rem-src--runner">
                      {job.runner === 'character' ? t('nav.character') : t('nav.gemini')}
                    </span>
                    <div className="ds-rem-up-meta">
                      <span className="ds-rem-up-title">{job.name}</span>
                      <span className="ds-rem-up-sub ds-tabular">{nextLabel}</span>
                    </div>
                    <button
                      type="button"
                      className={
                        isExpanded
                          ? 'ds-rem-row-btn ds-rem-timing-btn is-active'
                          : 'ds-rem-row-btn ds-rem-timing-btn'
                      }
                      aria-expanded={isExpanded}
                      disabled={!canEdit}
                      onClick={() => toggleExpanded(occKey)}
                      aria-label={pick(
                        `Configure notification timing for ${job.name}`,
                        `设置「${job.name}」的通知时机`,
                      )}
                      title={pick('Set notification times', '设置提醒时机')}
                    >
                      <ClockIcon size={11} />
                      <span>{autoSummary}</span>
                    </button>
                    <button
                      type="button"
                      className={isMuted ? 'ds-rem-row-btn is-muted' : 'ds-rem-row-btn'}
                      onClick={() => onSetMuted(occKey, !isMuted)}
                      aria-label={
                        isMuted
                          ? pick(`Resume notifications for ${job.name}`, `恢复「${job.name}」的通知`)
                          : pick(`Mute notifications for ${job.name}`, `静音「${job.name}」的通知`)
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
                  </div>

                  {isExpanded && canEdit && (
                    <div className="ds-rem-up-editor">
                      <AutomationNotificationPicker
                        compact
                        runner={job.runner}
                        value={normalizeAutomationNotification(job.notification, job.announceAudio)}
                        ariaLabel={pick(
                          `Notification settings for ${job.name}`,
                          `「${job.name}」的通知设置`,
                        )}
                        onChange={(nextNotif) => {
                          onUpdateAutomationNotification?.(job.id, nextNotif);
                        }}
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="ds-rem-note">
            {pick(
              'No enabled automations. Enable an automation in Automations to manage its alerts here.',
              '暂无已启用的自动化任务。在“自动化”中启用后，可在此管理其提醒。',
            )}
          </p>
        )}
      </div>
    </section>
  );
});
