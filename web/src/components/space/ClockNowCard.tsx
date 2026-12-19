import {
  formatLocalHHmm,
  resolveNowAndNext,
  type DailyPlan,
  type SpaceSettings,
} from '@daily-space/core/browser';
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { useI18n } from '../../i18n/index.js';
import { formatDurationMinutes, formatPlanDateLabel, formatTimezoneLabel } from '../../utils/format.js';
import { CheckIcon, ClockIcon } from './Icons';

export interface ClockNowCardProps {
  readonly plan: DailyPlan;
  readonly settings: SpaceSettings;
  readonly todayDate?: string;
}

interface ClockFormatters {
  readonly seconds: Intl.DateTimeFormat;
  readonly weekday: Intl.DateTimeFormat;
  readonly date: Intl.DateTimeFormat;
}

function createClockFormatters(
  timezone: string,
  locale: 'en-US' | 'zh-CN',
): ClockFormatters {
  return {
    seconds: new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      second: '2-digit',
    }),
    weekday: new Intl.DateTimeFormat(locale, {
      timeZone: timezone,
      weekday: 'long',
    }),
    date: new Intl.DateTimeFormat(locale, {
      timeZone: timezone,
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    }),
  };
}

export function ClockNowCard({ plan, settings, todayDate }: ClockNowCardProps): ReactElement {
  const { lang, locale, isZh, pick } = useI18n();
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, []);

  const formatters = useMemo(
    () => createClockFormatters(settings.timezone, locale),
    [settings.timezone, locale],
  );
  const currentHHmm = formatLocalHHmm(now, settings.timezone);
  const currentSeconds = formatters.seconds.format(now).padStart(2, '0');
  const weekdayLabel = formatters.weekday.format(now);
  const dateLabel = formatters.date.format(now);
  const isToday = !todayDate || plan.date === todayDate;
  const viewingLabel =
    todayDate && !isToday ? formatPlanDateLabel(plan.date, todayDate, lang) : null;
  const nowAndNext = useMemo(
    () => resolveNowAndNext(plan.blocks, currentHHmm),
    [plan.blocks, currentHHmm],
  );

  const { activeBlock, nextBlock, activeRemainingMinutes, nextStartsInMinutes, progressRatio } =
    nowAndNext;
  const progressPercent =
    progressRatio !== null ? Math.round(Math.max(0, Math.min(1, progressRatio)) * 100) : 0;

  return (
    <section
      className="ds-card ds-card--hero"
      aria-label={pick('Clock and current instruction', '时钟与当前任务')}
    >
      <div className="ds-hero-layout">
        <div className="ds-clock-panel">
          <div
            className="ds-clock-time"
            aria-label={pick(`Current time ${currentHHmm}`, `当前时间 ${currentHHmm}`)}
          >
            <span className="ds-clock-hm">{currentHHmm}</span>
            <span className="ds-clock-sec">:{currentSeconds}</span>
          </div>
          <p className="ds-clock-date">
            <span className="ds-clock-weekday">{weekdayLabel}</span>
            <span className="ds-clock-date-sep" aria-hidden="true">
              {' · '}
            </span>
            <span>{dateLabel}</span>
          </p>
          <span className="ds-pill ds-pill--subtle ds-tz-chip">
            <ClockIcon size={12} />
            <span>{formatTimezoneLabel(settings.timezone)}</span>
          </span>
        </div>

        <div className="ds-focus-panel">
          {activeBlock ? (
            <div className="ds-focus-active" data-testid="now-banner-active">
              <div className="ds-focus-meta">
                <span className="ds-status-badge ds-status-badge--active">
                  <span className="ds-status-dot" aria-hidden="true" />
                  {viewingLabel ?? pick('Now', '进行中')}
                </span>
                <span className="ds-tabular ds-focus-window">
                  {activeBlock.startTime} – {activeBlock.endTime}
                </span>
                {activeRemainingMinutes !== null && (
                  <span className="ds-tabular ds-focus-remaining">
                    {pick(
                      `${formatDurationMinutes(activeRemainingMinutes, lang)} left`,
                      `剩余 ${formatDurationMinutes(activeRemainingMinutes, lang)}`,
                    )}
                  </span>
                )}
              </div>
              <h2 className="ds-focus-title">{activeBlock.title}</h2>
              {activeBlock.instruction.trim().length > 0 && (
                <p className="ds-focus-instruction">{activeBlock.instruction}</p>
              )}
              <div
                className="ds-progress-track"
                role="progressbar"
                aria-label={pick('Current block progress', '当前时段进度')}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progressPercent}
              >
                <div className="ds-progress-fill" style={{ width: `${progressPercent}%` }} />
              </div>
              {nextBlock && nextStartsInMinutes !== null && (
                <p className="ds-focus-upnext-line">
                  <span className="ds-focus-upnext-label">{pick('Next', '下一个')}</span>
                  <span className="ds-tabular">
                    {nextBlock.startTime}
                  </span>
                  <span className="ds-focus-upnext-title">{nextBlock.title}</span>
                  <span className="ds-tabular ds-focus-upnext-in">
                    {pick(
                      `in ${formatDurationMinutes(nextStartsInMinutes, lang)}`,
                      `${formatDurationMinutes(nextStartsInMinutes, lang)}后开始`,
                    )}
                  </span>
                </p>
              )}
            </div>
          ) : nextBlock && nextStartsInMinutes !== null ? (
            <div className="ds-focus-next" data-testid="now-banner-next">
              <div className="ds-focus-meta">
                <span className="ds-status-badge ds-status-badge--next">
                  {pick(
                    `Up next in ${formatDurationMinutes(nextStartsInMinutes, lang)}`,
                    `下一项将在 ${formatDurationMinutes(nextStartsInMinutes, lang)}后开始`,
                  )}
                </span>
                <span className="ds-tabular ds-focus-window">
                  {nextBlock.startTime} – {nextBlock.endTime}
                </span>
              </div>
              <h2 className="ds-focus-title">{nextBlock.title}</h2>
              {nextBlock.instruction.trim().length > 0 && (
                <p className="ds-focus-instruction ds-focus-instruction--preview">
                  {nextBlock.instruction}
                </p>
              )}
            </div>
          ) : (
            <div className="ds-focus-empty" data-testid="now-banner-empty">
              <span className="ds-status-badge ds-status-badge--clear">
                <CheckIcon size={12} />
                {pick('Clear', '空闲')}
              </span>
              <p className="ds-focus-empty-title">
                {isZh
                  ? `${viewingLabel ?? '今天'}暂无剩余日程安排`
                  : `No remaining blocks scheduled for ${
                      viewingLabel === 'Yesterday' || viewingLabel === 'Tomorrow'
                        ? viewingLabel.toLowerCase()
                        : (viewingLabel ?? 'today')
                    }`}
              </p>
              <p className="ds-focus-empty-sub">
                {pick(
                  'Add time blocks to keep your current instruction anchored here.',
                  '添加日程时间块后，当前要执行的任务会固定显示在这里。',
                )}
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
