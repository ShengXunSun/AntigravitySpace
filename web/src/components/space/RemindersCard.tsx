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
import { useI18n, type UiLanguage } from '../../i18n/index.js';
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

export function formatReminderLeadLabel(minutes: number, lang: UiLanguage = 'en'): string {
  if (lang === 'zh') {
    return minutes === 0 ? '开始时' : `${minutes}分钟`;
  }
  return minutes === 0 ? 'Now' : `${minutes}m`;
}

export function formatReminderSummary(
  settings: ReminderSettings,
  lang: UiLanguage = 'en',
): string {
  if (!settings.enabled) return lang === 'zh' ? '关闭' : 'Off';
  if (settings.leadMinutes.length === 0) return lang === 'zh' ? '未设时机' : 'No timings';
  return settings.leadMinutes
    .map((mins) => formatReminderLeadLabel(mins, lang))
    .join(lang === 'zh' ? '、' : ', ');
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
  activeShortName,
  hasVoiceSample,
  onSaveSettings,
  onSetMuted,
  onSendTest,
}: RemindersCardProps): ReactElement {
  const { lang, locale, t, pick } = useI18n();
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
        title: event.summary.trim() || pick('(No title)', '（无标题）'),
        sourceEnabled: settings.calendarEnabled,
      });
    }
    items.sort((a, b) => {
      if (a.sortMin !== b.sortMin) return a.sortMin - b.sortMin;
      return a.title.localeCompare(b.title);
    });
    return items;
  }, [blocks, date, events, pick, settings.blocksEnabled, settings.calendarEnabled, timezone]);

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
          </div>
          <p className="ds-rem-note">
            {pick(
              'Muting or unchecking silences notifications only; enabled automations keep running in Automations.',
              '静音或取消勾选仅会静默通知；已启用的自动化任务仍会在“自动化”中继续运行。',
            )}
          </p>
        </div>

        <div className="ds-rem-group" aria-disabled={!settings.enabled}>
          <span className="ds-rem-label">
            {pick('Remind before Calendar and Schedule items', '日历与日程提前提醒时机')}
          </span>
          <div className="ds-rem-pills" role="group" aria-label={pick('Reminder timings', '提醒时机')}>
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
                  {formatReminderLeadLabel(mins, lang)}
                </button>
              );
            })}
          </div>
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
              return (
                <li
                  key={item.occurrenceKey}
                  className={inactive ? 'ds-rem-up-item is-dim' : 'ds-rem-up-item'}
                >
                  <span className="ds-tabular ds-rem-up-time">{item.timeLabel}</span>
                  <span className={`ds-rem-src ds-rem-src--${item.source}`}>
                    {item.source === 'calendar' ? t('notif.badge.calendar') : t('notif.badge.schedule')}
                  </span>
                  <span className="ds-rem-up-title">{item.title}</span>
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
              const nextLabel = job.nextRunAt
                ? formatNextRun(job.nextRunAt, job.timezone || timezone, lang, locale)
                : describeCron(job.cron);
              return (
                <li
                  key={job.id}
                  className={inactive ? 'ds-rem-up-item is-dim' : 'ds-rem-up-item'}
                >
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
