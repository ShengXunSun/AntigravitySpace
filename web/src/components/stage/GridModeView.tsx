import { useMemo, useState } from 'react';
import type { AutomationJob, ReminderSettings } from '@antigravity-space/shared';
import type {
  GeocodedCity,
  SpaceMutation,
  SpaceSnapshot,
  WidgetId,
} from '@daily-space/core/browser';
import { useI18n } from '../../i18n/index.js';
import { formatPlanDateLabel, shiftLocalDate } from '../../utils/format.js';
import { CalendarCard } from '../space/CalendarCard.js';
import { ClockNowCard } from '../space/ClockNowCard.js';
import { CustomizeDrawer } from '../space/CustomizeDrawer.js';
import { GoalsCard } from '../space/GoalsCard.js';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  SlidersIcon,
} from '../space/Icons.js';
import { NewsCard } from '../space/NewsCard.js';
import { RemindersCard, formatReminderSummary } from '../space/RemindersCard.js';
import { ScheduleCard } from '../space/ScheduleCard.js';
import { WeatherCard } from '../space/WeatherCard.js';

export interface GridModeViewProps {
  readonly snapshot: SpaceSnapshot | null;
  readonly hasLegacyData: boolean;
  readonly importMessage: string | null;
  readonly weatherLoading: boolean;
  readonly weatherError: string | null;
  readonly newsLoading: boolean;
  readonly newsNotice: string | null;
  readonly canSyncCalendar: boolean;
  readonly reminderSettings?: ReminderSettings;
  readonly mutedReminderKeys?: readonly string[];
  readonly automations?: readonly AutomationJob[];
  readonly activeShortName?: string;
  readonly hasVoiceSample?: boolean;
  readonly onSaveReminderSettings?: (patch: Partial<ReminderSettings>) => void;
  readonly onSetReminderMuted?: (occurrenceKey: string, muted: boolean) => void;
  readonly onSendTestReminder?: () => void;
  readonly onMutate: (mutation: SpaceMutation) => Promise<boolean>;
  readonly onRefreshWeather: (force: boolean) => Promise<void>;
  readonly onRefreshNews: (force: boolean) => Promise<void>;
  readonly onGeocodeCity: (query: string) => Promise<readonly GeocodedCity[]>;
  readonly onSyncCalendar: () => void;
  readonly onLoadDate: (date?: string) => void;
  readonly onImportLegacy: () => void;
  readonly onOpenLink: (url: string) => Promise<void>;
}

export function GridModeView({
  snapshot,
  hasLegacyData,
  importMessage,
  weatherLoading,
  weatherError,
  newsLoading,
  newsNotice,
  canSyncCalendar,
  reminderSettings,
  mutedReminderKeys,
  automations,
  activeShortName,
  hasVoiceSample,
  onSaveReminderSettings,
  onSetReminderMuted,
  onSendTestReminder,
  onMutate,
  onRefreshWeather,
  onRefreshNews,
  onGeocodeCity,
  onSyncCalendar,
  onLoadDate,
  onImportLegacy,
  onOpenLink,
}: GridModeViewProps) {
  const { lang, pick } = useI18n();
  const [customizeOpen, setCustomizeOpen] = useState(false);

  const visibleWidgets = useMemo(() => {
    if (!snapshot) return [];
    return [...snapshot.activeProfile.widgets]
      .filter((w) => w.enabled)
      .sort((a, b) => a.order - b.order);
  }, [snapshot]);

  const handleCarryOver = async (fromDate: string, toDate: string): Promise<void> => {
    await onMutate({ kind: 'carry_over_goals', fromDate, toDate });
  };

  if (!snapshot) {
    return (
      <div className="grid-mode-scroll ds-scope">
        <div className="ds-container grid-mode-empty">
          {pick('Loading Daily Space...', '正在加载 Daily Space...')}
        </div>
      </div>
    );
  }

  const renderWidget = (id: WidgetId) => {
    switch (id) {
      case 'clock_now':
        return (
          <ClockNowCard
            plan={snapshot.plan}
            settings={snapshot.settings}
            todayDate={snapshot.todayDate}
          />
        );
      case 'weather':
        return (
          <WeatherCard
            weather={snapshot.weather}
            settings={snapshot.settings}
            loading={weatherLoading}
            error={weatherError}
            onMutate={onMutate}
            onRefresh={onRefreshWeather}
            onGeocodeCity={onGeocodeCity}
          />
        );
      case 'goals':
        return (
          <GoalsCard
            date={snapshot.date}
            goals={snapshot.goals ?? snapshot.plan.goals}
            blocks={snapshot.plan.blocks}
            onMutate={onMutate}
            onCarryOver={handleCarryOver}
          />
        );
      case 'schedule':
        return (
          <ScheduleCard
            date={snapshot.date}
            blocks={snapshot.plan.blocks}
            goals={snapshot.goals ?? snapshot.plan.goals}
            conflicts={snapshot.conflicts}
            defaultLeadMinutes={snapshot.settings.reminderLeadMinutes}
            reminderSummary={
              reminderSettings
                ? reminderSettings.blocksEnabled
                  ? formatReminderSummary(reminderSettings, lang)
                  : pick('Off', '关闭')
                : undefined
            }
            mutedReminderKeys={mutedReminderKeys}
            onSetReminderMuted={onSetReminderMuted}
            onMutate={onMutate}
          />
        );
      case 'calendar':
        return (
          <CalendarCard
            date={snapshot.date}
            events={snapshot.plan.calendarEvents}
            syncedAt={snapshot.plan.calendarSyncedAt}
            timezone={snapshot.settings.timezone}
            conflicts={snapshot.conflicts}
            blocks={snapshot.plan.blocks}
            canSendMessage={canSyncCalendar}
            mutedReminderKeys={mutedReminderKeys}
            onSetReminderMuted={onSetReminderMuted}
            onOpenLink={onOpenLink}
            onSyncCalendar={onSyncCalendar}
          />
        );
      case 'reminders':
        return reminderSettings && onSaveReminderSettings && onSetReminderMuted && onSendTestReminder ? (
          <RemindersCard
            date={snapshot.date}
            timezone={snapshot.settings.timezone}
            blocks={snapshot.plan.blocks}
            events={snapshot.plan.calendarEvents}
            automations={automations ?? []}
            settings={reminderSettings}
            mutedKeys={mutedReminderKeys ?? []}
            activeShortName={activeShortName}
            hasVoiceSample={hasVoiceSample}
            onSaveSettings={onSaveReminderSettings}
            onSetMuted={onSetReminderMuted}
            onSendTest={onSendTestReminder}
          />
        ) : null;
      case 'news':
        return (
          <NewsCard
            links={snapshot.newsLinks}
            headlines={snapshot.headlines}
            loading={newsLoading}
            notice={newsNotice}
            onOpenLink={onOpenLink}
            onRefresh={onRefreshNews}
            onMutate={onMutate}
          />
        );
      default: {
        const _exhaustive: never = id;
        return _exhaustive;
      }
    }
  };

  return (
    <main className="grid-mode-scroll ds-scope">
      <div className="ds-container grid-mode-container">
        <div className="ds-header grid-mode-header">
          <div className="ds-header-bar">
            <div className="ds-header-brand">
              <h1 className="ds-title">Daily Space</h1>
              <span className="ds-saving-indicator">{snapshot.activeProfile.name}</span>
            </div>
            <div className="ds-header-controls">
              <div className="ds-date-nav">
                <button
                  type="button"
                  className="ds-icon-btn"
                  aria-label={pick('Previous day', '前一天')}
                  onClick={() => onLoadDate(shiftLocalDate(snapshot.date, -1))}
                >
                  <ChevronLeftIcon size={15} />
                </button>
                <button
                  type="button"
                  className={`ds-date-btn ${snapshot.date === snapshot.todayDate ? 'is-today' : ''}`}
                  onClick={() => onLoadDate(snapshot.todayDate)}
                >
                  {formatPlanDateLabel(snapshot.date, snapshot.todayDate, lang)}
                </button>
                <button
                  type="button"
                  className="ds-icon-btn"
                  aria-label={pick('Next day', '后一天')}
                  onClick={() => onLoadDate(shiftLocalDate(snapshot.date, 1))}
                >
                  <ChevronRightIcon size={15} />
                </button>
              </div>
              <button
                type="button"
                className="ds-btn"
                onClick={() => setCustomizeOpen(true)}
              >
                <SlidersIcon size={14} />
                <span>{pick('Customize', '自定义')}</span>
              </button>
            </div>
          </div>
        </div>

        {(hasLegacyData || importMessage) && (
          <div className="grid-import-banner">
            <span>
              {importMessage ??
                pick(
                  'Found an existing Daily Space plugin spaces.json file. Import a copy into AntigravitySpace?',
                  '检测到现有的 Daily Space 插件 spaces.json 文件。是否导入一份副本到 AntigravitySpace？',
                )}
            </span>
            {hasLegacyData && (
              <button type="button" className="ds-btn ds-btn--primary" onClick={onImportLegacy}>
                {pick('Import legacy data', '导入旧版数据')}
              </button>
            )}
          </div>
        )}

        <div className="ds-grid">
          {visibleWidgets.map((placement) => (
            <div
              key={placement.id}
              className={`ds-slot ${placement.span === 'full' ? 'span-full' : 'span-half'}`}
            >
              {renderWidget(placement.id)}
            </div>
          ))}
        </div>
      </div>

      <CustomizeDrawer
        open={customizeOpen}
        activeProfile={snapshot.activeProfile}
        profiles={snapshot.profiles}
        autoSwitchProfileByDay={snapshot.autoSwitchProfileByDay}
        onClose={() => setCustomizeOpen(false)}
        onMutate={onMutate}
      />
    </main>
  );
}
