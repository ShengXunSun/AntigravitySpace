import { useMemo, useState } from 'react';
import type {
  AutomationJob,
  AutomationNotification,
  CalendarNotificationsMap,
  ReminderSettings,
  TimedItemNotification,
} from '@antigravity-space/shared';
import type {
  GeocodedCity,
  SpaceMutation,
  SpaceRangeDay,
  SpaceSnapshot,
  TimeBlock,
  WidgetId,
} from '@daily-space/core/browser';
import type {
  CalendarEventCreatePayload,
  CalendarEventUpdatePayload,
} from '../../hooks/useCompanion.js';
import { useI18n } from '../../i18n/index.js';
import { formatDayHeaderLabel } from '../../utils/format.js';
import { CalendarCard } from '../space/CalendarCard.js';
import { ClockNowCard } from '../space/ClockNowCard.js';
import { CustomizeDrawer } from '../space/CustomizeDrawer.js';
import { GoalsCard } from '../space/GoalsCard.js';
import { ClockIcon, SlidersIcon } from '../space/Icons.js';
import { NewsCard } from '../space/NewsCard.js';
import { RemindersCard } from '../space/RemindersCard.js';
import { ScheduleCard } from '../space/ScheduleCard.js';
import { WeatherCard } from '../space/WeatherCard.js';

export interface GridModeViewProps {
  readonly snapshot: SpaceSnapshot | null;
  readonly todaySpaceDay?: SpaceRangeDay | null;
  readonly spaceDaysByDate?: Readonly<Record<string, SpaceRangeDay>>;
  readonly scheduleDate?: string;
  readonly calendarDate?: string;
  readonly hasLegacyData: boolean;
  readonly importMessage: string | null;
  readonly weatherLoading: boolean;
  readonly weatherError: string | null;
  readonly newsLoading: boolean;
  readonly newsNotice: string | null;
  readonly canSyncCalendar: boolean;
  readonly reminderSettings?: ReminderSettings;
  readonly mutedReminderKeys?: readonly string[];
  readonly calendarNotifications?: Readonly<CalendarNotificationsMap>;
  readonly automations?: readonly AutomationJob[];
  readonly activeShortName?: string;
  readonly hasVoiceSample?: boolean;
  readonly onSaveReminderSettings?: (patch: Partial<ReminderSettings>) => void;
  readonly onSetReminderMuted?: (occurrenceKey: string, muted: boolean) => void;
  readonly onSetCalendarNotification?: (
    eventId: string,
    startIso: string,
    notification: TimedItemNotification | null,
  ) => void;
  readonly onCreateCalendarEvent?: (input: CalendarEventCreatePayload) => void;
  readonly onUpdateCalendarEvent?: (input: CalendarEventUpdatePayload) => void;
  readonly onDeleteCalendarEvent?: (eventId: string, date: string, startIso: string) => void;
  readonly onUpdateBlockNotification?: (
    date: string,
    block: TimeBlock,
    notification: TimedItemNotification,
  ) => void;
  readonly onUpdateAutomationNotification?: (
    jobId: string,
    notification: AutomationNotification,
  ) => void;
  readonly onSendTestReminder?: () => void;
  readonly onSelectScheduleDate?: (date: string) => void;
  readonly onSelectCalendarDate?: (date: string) => void;
  readonly onLoadRange?: (startDate: string, endDate: string) => void;
  readonly onMutate: (mutation: SpaceMutation, snapshotDate?: string) => Promise<boolean>;
  readonly onRefreshWeather: (force: boolean) => Promise<void>;
  readonly onRefreshNews: (force: boolean) => Promise<void>;
  readonly onGeocodeCity: (query: string) => Promise<readonly GeocodedCity[]>;
  readonly onSyncCalendar: (date?: string) => void;
  readonly onSyncCalendarRange?: (startDate: string, endDate: string) => void;
  readonly onLoadDate?: (date?: string) => void;
  readonly onImportLegacy: () => void;
  readonly onOpenLink: (url: string) => Promise<void>;
  readonly onOpenClock?: () => void;
}

export function GridModeView({
  snapshot,
  todaySpaceDay,
  spaceDaysByDate,
  scheduleDate,
  calendarDate,
  hasLegacyData,
  importMessage,
  weatherLoading,
  weatherError,
  newsLoading,
  newsNotice,
  canSyncCalendar,
  reminderSettings,
  mutedReminderKeys,
  calendarNotifications,
  automations,
  activeShortName,
  hasVoiceSample,
  onSaveReminderSettings,
  onSetReminderMuted,
  onSetCalendarNotification,
  onCreateCalendarEvent,
  onUpdateCalendarEvent,
  onDeleteCalendarEvent,
  onUpdateBlockNotification,
  onUpdateAutomationNotification,
  onSendTestReminder,
  onSelectScheduleDate,
  onSelectCalendarDate,
  onLoadRange,
  onMutate,
  onRefreshWeather,
  onRefreshNews,
  onGeocodeCity,
  onSyncCalendar,
  onSyncCalendarRange,
  onImportLegacy,
  onOpenLink,
  onOpenClock,
}: GridModeViewProps) {
  const { lang, pick } = useI18n();
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [localScheduleDate, setLocalScheduleDate] = useState<string | null>(null);
  const [localCalendarDate, setLocalCalendarDate] = useState<string | null>(null);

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

  const todayDate = snapshot.todayDate;
  const effectiveScheduleDate = scheduleDate ?? localScheduleDate ?? todayDate;
  const effectiveCalendarDate = calendarDate ?? localCalendarDate ?? todayDate;
  const handleSelectScheduleDate = onSelectScheduleDate ?? setLocalScheduleDate;
  const handleSelectCalendarDate = onSelectCalendarDate ?? setLocalCalendarDate;

  const todayDay: SpaceRangeDay =
    todaySpaceDay ??
    spaceDaysByDate?.[todayDate] ??
    (snapshot.date === todayDate
      ? { date: snapshot.date, plan: snapshot.plan, conflicts: snapshot.conflicts }
      : { date: todayDate, plan: snapshot.plan, conflicts: snapshot.conflicts });

  const scheduleDay =
    spaceDaysByDate?.[effectiveScheduleDate] ??
    (snapshot.date === effectiveScheduleDate
      ? { date: snapshot.date, plan: snapshot.plan, conflicts: snapshot.conflicts }
      : null);

  const calendarDay =
    spaceDaysByDate?.[effectiveCalendarDate] ??
    (snapshot.date === effectiveCalendarDate
      ? { date: snapshot.date, plan: snapshot.plan, conflicts: snapshot.conflicts }
      : null);

  const renderWidget = (id: WidgetId) => {
    switch (id) {
      case 'clock_now':
        return (
          <ClockNowCard
            plan={todayDay.plan}
            settings={snapshot.settings}
            todayDate={todayDate}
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
            date={todayDate}
            goals={snapshot.goals ?? snapshot.plan.goals}
            blocks={todayDay.plan.blocks}
            onMutate={onMutate}
            onCarryOver={handleCarryOver}
          />
        );
      case 'schedule':
        return (
          <ScheduleCard
            date={effectiveScheduleDate}
            todayDate={todayDate}
            blocks={scheduleDay?.plan.blocks ?? []}
            goals={snapshot.goals ?? snapshot.plan.goals}
            conflicts={scheduleDay?.conflicts ?? []}
            daysByDate={spaceDaysByDate}
            defaultLeadMinutes={snapshot.settings.reminderLeadMinutes}
            reminderSummary={
              reminderSettings && (!reminderSettings.enabled || !reminderSettings.blocksEnabled)
                ? pick('Off', '关闭')
                : undefined
            }
            mutedReminderKeys={mutedReminderKeys}
            onSelectDate={handleSelectScheduleDate}
            onLoadRange={onLoadRange}
            onSetReminderMuted={onSetReminderMuted}
            onMutate={onMutate}
          />
        );
      case 'calendar':
        return (
          <CalendarCard
            date={effectiveCalendarDate}
            todayDate={todayDate}
            events={calendarDay?.plan.calendarEvents ?? []}
            syncedAt={calendarDay?.plan.calendarSyncedAt ?? null}
            timezone={snapshot.settings.timezone}
            conflicts={calendarDay?.conflicts ?? []}
            blocks={calendarDay?.plan.blocks ?? []}
            daysByDate={spaceDaysByDate}
            canSendMessage={canSyncCalendar}
            mutedReminderKeys={mutedReminderKeys}
            calendarNotifications={calendarNotifications}
            onSelectDate={handleSelectCalendarDate}
            onLoadRange={onLoadRange}
            onSetReminderMuted={onSetReminderMuted}
            onSetCalendarNotification={onSetCalendarNotification}
            onCreateCalendarEvent={onCreateCalendarEvent}
            onUpdateCalendarEvent={onUpdateCalendarEvent}
            onDeleteCalendarEvent={onDeleteCalendarEvent}
            onOpenLink={onOpenLink}
            onSyncCalendar={onSyncCalendar}
            onSyncCalendarRange={onSyncCalendarRange}
          />
        );
      case 'reminders':
        return reminderSettings && onSaveReminderSettings && onSetReminderMuted && onSendTestReminder ? (
          <RemindersCard
            date={todayDate}
            timezone={snapshot.settings.timezone}
            blocks={todayDay.plan.blocks}
            events={todayDay.plan.calendarEvents}
            automations={automations ?? []}
            settings={reminderSettings}
            mutedKeys={mutedReminderKeys ?? []}
            calendarNotifications={calendarNotifications}
            activeShortName={activeShortName}
            hasVoiceSample={hasVoiceSample}
            onSaveSettings={onSaveReminderSettings}
            onSetMuted={onSetReminderMuted}
            onUpdateBlockNotification={onUpdateBlockNotification}
            onSetCalendarNotification={onSetCalendarNotification}
            onUpdateAutomationNotification={onUpdateAutomationNotification}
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
              <span className="ds-pill ds-pill--muted ds-tabular">
                {formatDayHeaderLabel(todayDate, todayDate, lang)}
              </span>
              {onOpenClock && (
                <button
                  type="button"
                  className="ds-btn"
                  onClick={onOpenClock}
                >
                  <ClockIcon size={14} />
                  <span>{pick('Clock', '时钟')}</span>
                </button>
              )}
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
