import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  DEFAULT_AGENT_MODEL,
  DEFAULT_THOUGHT_LEVEL,
  getIdolByCardId,
  getIdolById,
  type AutomationNotification,
  type ClockMode,
  type CompanionReactionAction,
  type TimedItemNotification,
} from '@antigravity-space/shared';
import {
  formatLocalHHmm,
  resolveNowAndNext,
  type SpaceRangeDay,
  type TimeBlock,
} from '@daily-space/core/browser';
import type { AvatarAdapter } from './avatar/AvatarAdapter.js';
import { AuthGate } from './components/AuthGate.js';
import { BackgroundLayer } from './components/BackgroundLayer.js';
import { ChatTranscript, ComposerBar } from './components/ChatPanel.js';
import { CharacterMemoryModal } from './components/companion/CharacterMemoryModal.js';
import { CompanionBar } from './components/companion/CompanionBar.js';
import { CompanionHistoryModal } from './components/companion/CompanionHistoryModal.js';
import { ControlStrip } from './components/ControlStrip.js';
import { ConversationsPanel } from './components/ConversationsPanel.js';
import { AutomationsDashboard } from './components/automations/AutomationsDashboard.js';
import { PermissionCard } from './components/PermissionCard.js';
import { PluginsPanel } from './components/PluginsPanel.js';
import { CalendarCard } from './components/space/CalendarCard.js';
import { ClockCard } from './components/space/ClockCard.js';
import { GoalsCard } from './components/space/GoalsCard.js';
import {
  BellIcon,
  CalendarIcon,
  ClockIcon,
  ListBlocksIcon,
  NewspaperIcon,
  PartlyCloudyIcon,
  SlidersIcon,
  SparklesIcon,
  TargetIcon,
  XIcon,
} from './components/space/Icons.js';
import { NewsCard } from './components/space/NewsCard.js';
import { RemindersCard } from './components/space/RemindersCard.js';
import { ScheduleCard } from './components/space/ScheduleCard.js';
import { WeatherCard } from './components/space/WeatherCard.js';
import { CelebrationBurst } from './components/stage/CelebrationBurst.js';
import { FloatingClockPill } from './components/stage/FloatingClockPill.js';
import { GridModeView } from './components/stage/GridModeView.js';
import { LauncherRail, type LauncherItem } from './components/stage/LauncherRail.js';
import { SpeechBubble } from './components/stage/SpeechBubble.js';
import { ToolModal } from './components/stage/ToolModal.js';
import { StageAvatar } from './components/StageAvatar.js';
import { TitleBar, type LightingSetting } from './components/TitleBar.js';
import { TweakPanel } from './components/TweakPanel.js';
import { UsagePanel } from './components/UsagePanel.js';
import { useCompanion, type UseCompanionOptions } from './hooks/useCompanion.js';
import {
  I18nProvider,
  getLocalizedIdolName,
  getLocalizedIdolShortName,
  useI18n,
  type I18nContextValue,
} from './i18n/index.js';

export type ActiveToolId =
  | 'goals'
  | 'schedule'
  | 'calendar'
  | 'reminders'
  | 'clock'
  | 'weather'
  | 'news'
  | 'gemini'
  | 'character'
  | 'history'
  | 'loops'
  | 'plugins'
  | 'usage'
  | 'tweaks';

const DORM_DAY_URL = '/assets/companion/dorm-day.jpg';
const DORM_NIGHT_URL = '/assets/companion/dorm-night.jpg';

function resolveLighting(setting: LightingSetting, hour: number): 'day' | 'night' {
  if (setting === 'day' || setting === 'night') return setting;
  return hour >= 6 && hour < 19 ? 'day' : 'night';
}

function nextLighting(setting: LightingSetting): LightingSetting {
  if (setting === 'auto') return 'day';
  if (setting === 'day') return 'night';
  return 'auto';
}

function formatReactionActionLabel(
  action: CompanionReactionAction,
  t: I18nContextValue['t'],
): string {
  if (action === 'active') return t('reaction.active');
  if (action === 'done') return t('reaction.done');
  if (action === 'skipped') return t('reaction.skipped');
  if (action === 'goal_done') return t('reaction.goal_done');
  if (action === 'clock_countdown_start') return t('reaction.clock_countdown_start');
  if (action === 'clock_stopwatch_start') return t('reaction.clock_stopwatch_start');
  return t('reaction.goal_future');
}

function HeartUserIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="8" r="4" />
      <path d="M5 20a7 7 0 0 1 14 0" />
    </svg>
  );
}

function PlugIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 22v-5" />
      <path d="M9 8V2" />
      <path d="M15 8V2" />
      <path d="M18 8v5a6 6 0 0 1-12 0V8Z" />
    </svg>
  );
}

function GaugeIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m12 14 4-4" />
      <path d="M3.34 19a10 10 0 1 1 17.32 0" />
    </svg>
  );
}

function RepeatClockIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 12a9 9 0 1 1-2.64-6.36L21 8" />
      <path d="M21 3v5h-5" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

export interface AppProps {
  readonly companionOptions?: UseCompanionOptions;
  readonly create3dAdapter?: () => AvatarAdapter;
}

type CompanionHookState = ReturnType<typeof useCompanion>;

export function App({ companionOptions, create3dAdapter }: AppProps = {}) {
  const c = useCompanion(companionOptions);
  return (
    <I18nProvider lang={c.settings.stage.language}>
      <AppContent c={c} create3dAdapter={create3dAdapter} />
    </I18nProvider>
  );
}

function AppContent({
  c,
  create3dAdapter,
}: {
  readonly c: CompanionHookState;
  readonly create3dAdapter?: () => AvatarAdapter;
}) {
  const { lang, t, pick } = useI18n();
  const [activeTool, setActiveTool] = useState<ActiveToolId | null>(null);
  const [clockInitialTab, setClockInitialTab] = useState<ClockMode>('countdown');
  const [geminiShowSessions, setGeminiShowSessions] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [localHour, setLocalHour] = useState(() => new Date().getHours());
  const [scheduleDate, setScheduleDate] = useState<string | null>(null);
  const [calendarDate, setCalendarDate] = useState<string | null>(null);
  const prevTodayDateRef = useRef<string | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setLocalHour(new Date().getHours()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const resolvedLighting = resolveLighting(c.settings.stage.lighting, localHour);

  useLayoutEffect(() => {
    document.documentElement.dataset.lighting = resolvedLighting;
    document.documentElement.dataset.theme = resolvedLighting === 'day' ? 'light' : 'dark';
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  }, [resolvedLighting, lang]);

  const openExternalLink = useCallback(async (url: string): Promise<void> => {
    window.open(url, '_blank', 'noopener,noreferrer');
  }, []);

  const handleCarryOver = useCallback(
    async (fromDate: string, toDate: string): Promise<void> => {
      await c.mutateSpace({ kind: 'carry_over_goals', fromDate, toDate });
    },
    [c],
  );

  const toggleTool = useCallback((id: ActiveToolId) => {
    setActiveTool((prev) => (prev === id ? null : id));
  }, []);

  const closeTool = useCallback(() => {
    setActiveTool(null);
    setGeminiShowSessions(false);
  }, []);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    const target = e.target as HTMLElement | null;
    if (target?.closest?.('[data-chat-image-drop="true"]')) {
      return;
    }
    const file = e.dataTransfer.files[0];
    if (file && file.type.startsWith('image/')) {
      void c.uploadWallpaper(file);
    }
  };

  const snap = c.spaceSnapshot;
  const todayDate = snap?.todayDate ?? snap?.date ?? '';
  useEffect(() => {
    if (!todayDate) return;
    const prev = prevTodayDateRef.current;
    prevTodayDateRef.current = todayDate;
    if (prev && prev !== todayDate) {
      setScheduleDate((cur) => (cur === prev ? todayDate : cur));
      setCalendarDate((cur) => (cur === prev ? todayDate : cur));
    }
  }, [todayDate]);

  const effectiveScheduleDate = scheduleDate ?? todayDate;
  const effectiveCalendarDate = calendarDate ?? todayDate;
  const todayDay: SpaceRangeDay | null =
    c.todaySpaceDay ??
    (snap && snap.date === todayDate
      ? { date: snap.date, plan: snap.plan, conflicts: snap.conflicts }
      : null);
  const scheduleDay: SpaceRangeDay | null =
    (effectiveScheduleDate ? c.spaceDaysByDate[effectiveScheduleDate] : undefined) ??
    (snap && snap.date === effectiveScheduleDate
      ? { date: snap.date, plan: snap.plan, conflicts: snap.conflicts }
      : null);
  const calendarDay: SpaceRangeDay | null =
    (effectiveCalendarDate ? c.spaceDaysByDate[effectiveCalendarDate] : undefined) ??
    (snap && snap.date === effectiveCalendarDate
      ? { date: snap.date, plan: snap.plan, conflicts: snap.conflicts }
      : null);

  const allGoals = snap ? (snap.goals ?? snap.plan.goals) : [];
  const openGoalsCount = allGoals.filter(
    (g) => (g.status ?? (g.done ? 'done' : 'active')) === 'active',
  ).length;
  const todayBlocks = todayDay?.plan.blocks ?? (snap && snap.date === todayDate ? snap.plan.blocks : []);
  const todayEvents =
    todayDay?.plan.calendarEvents ?? (snap && snap.date === todayDate ? snap.plan.calendarEvents : []);
  const todayNowAndNext = snap
    ? snap.date === todayDate
      ? snap.nowAndNext
      : resolveNowAndNext(todayBlocks, formatLocalHHmm(new Date(), snap.settings.timezone))
    : null;
  const hasActiveOrNextBlock = Boolean(
    todayNowAndNext && (todayNowAndNext.activeBlock || todayNowAndNext.nextBlock),
  );
  const calendarCount = todayEvents.length;
  const enabledLoopsCount = c.loops.filter((l) => l.enabled).length;
  const connectedWorkspaceCount = c.workspace.services.filter((s) => s.connected).length;
  const handleUpdateBlockNotification = useCallback(
    (blockDate: string, block: TimeBlock, notification: TimedItemNotification) => {
      void c.mutateSpace(
        {
          kind: 'upsert_block',
          date: blockDate,
          block: {
            id: block.id,
            startTime: block.startTime,
            endTime: block.endTime,
            title: block.title,
            instruction: block.instruction,
            status: block.status,
            goalId: block.goalId,
            remindLeadMinutes: block.remindLeadMinutes,
            notification,
            triggerAgentCheckIn: block.triggerAgentCheckIn,
          },
        },
        blockDate,
      );
    },
    [c.mutateSpace],
  );

  const handleUpdateAutomationNotification = useCallback(
    (jobId: string, notification: AutomationNotification) => {
      c.updateLoop(jobId, { notification });
    },
    [c.updateLoop],
  );

  const canSyncCalendar = c.workspace.services.some((s) => s.id === 'gcalendar' && s.connected);
  const geminiBusy = c.turnState.phase === 'thinking' || c.turnState.phase === 'awaiting_permission';
  const anyClockRunning =
    c.clockState.countdown.status === 'running' || c.clockState.stopwatch.status === 'running';
  const countdownFinished = c.clockState.countdown.status === 'finished';

  const openClockModal = useCallback((mode?: ClockMode) => {
    if (mode) setClockInitialTab(mode);
    setActiveTool('clock');
  }, []);

  const leftItems: readonly LauncherItem[] = [
    {
      id: 'goals',
      label: t('nav.goals'),
      icon: <TargetIcon size={20} />,
      badgeCount: openGoalsCount,
      active: activeTool === 'goals',
      onClick: () => toggleTool('goals'),
    },
    {
      id: 'schedule',
      label: t('nav.schedule'),
      icon: <ListBlocksIcon size={20} />,
      dot: hasActiveOrNextBlock ? 'alert' : undefined,
      active: activeTool === 'schedule',
      onClick: () => toggleTool('schedule'),
    },
    {
      id: 'calendar',
      label: t('nav.calendar'),
      icon: <CalendarIcon size={20} />,
      badgeCount: calendarCount,
      active: activeTool === 'calendar',
      onClick: () => toggleTool('calendar'),
    },
    {
      id: 'reminders',
      label: t('nav.notifications'),
      icon: <BellIcon size={20} />,
      badgeText: !c.reminderSettings.enabled ? t('nav.off') : undefined,
      active: activeTool === 'reminders',
      onClick: () => toggleTool('reminders'),
    },
    {
      id: 'clock',
      label: t('nav.clock'),
      icon: <ClockIcon size={20} />,
      badgeText: countdownFinished ? '!' : undefined,
      dot: anyClockRunning ? 'accent' : undefined,
      active: activeTool === 'clock',
      onClick: () => {
        if (activeTool === 'clock') {
          setActiveTool(null);
          return;
        }
        if (c.clockState.countdown.status === 'idle' && c.clockState.stopwatch.status !== 'idle') {
          setClockInitialTab('stopwatch');
        }
        setActiveTool('clock');
      },
    },
    {
      id: 'weather',
      label: t('nav.weather'),
      icon: <PartlyCloudyIcon size={20} />,
      active: activeTool === 'weather',
      onClick: () => toggleTool('weather'),
    },
    {
      id: 'news',
      label: t('nav.news'),
      icon: <NewspaperIcon size={20} />,
      active: activeTool === 'news',
      onClick: () => toggleTool('news'),
    },
  ];

  const rightItems: readonly LauncherItem[] = [
    {
      id: 'gemini',
      label: t('nav.gemini'),
      icon: <SparklesIcon size={20} />,
      badgeText: t('nav.silent'),
      dot: geminiBusy ? 'accent' : undefined,
      active: activeTool === 'gemini',
      onClick: () => toggleTool('gemini'),
    },
    {
      id: 'character',
      label: t('nav.character'),
      icon: <HeartUserIcon />,
      active: activeTool === 'character',
      onClick: () => toggleTool('character'),
    },
    {
      id: 'loops',
      label: t('nav.automations'),
      icon: <RepeatClockIcon />,
      badgeCount: enabledLoopsCount,
      active: activeTool === 'loops',
      onClick: () => toggleTool('loops'),
    },
    {
      id: 'plugins',
      label: t('nav.plugins'),
      icon: <PlugIcon />,
      badgeCount: connectedWorkspaceCount,
      active: activeTool === 'plugins',
      onClick: () => toggleTool('plugins'),
    },
    {
      id: 'usage',
      label: t('nav.usage'),
      icon: <GaugeIcon />,
      active: activeTool === 'usage',
      onClick: () => toggleTool('usage'),
    },
    {
      id: 'tweaks',
      label: t('nav.tweaks'),
      icon: <SlidersIcon size={20} />,
      active: activeTool === 'tweaks',
      onClick: () => toggleTool('tweaks'),
    },
  ];

  const activeCard = c.companionState?.card ?? null;
  const cardRoster = getIdolById(activeCard?.idolId) ?? getIdolByCardId(activeCard?.id);
  const activeRoster = cardRoster ?? getIdolById(c.settings.idolId);
  const characterName = activeCard
    ? cardRoster && activeCard.name === cardRoster.name
      ? getLocalizedIdolName(cardRoster, lang)
      : activeCard.name
    : getLocalizedIdolName(activeRoster, lang, pick('Fujita Kotone', '藤田琴音'));
  const characterShortName = activeRoster
    ? getLocalizedIdolShortName(activeRoster, lang)
    : undefined;
  const hasActiveVoiceSample = Boolean(c.ttsConfig.voice.trim());
  const companionModel = c.companionState?.config.model?.trim() || DEFAULT_AGENT_MODEL;
  const companionThoughtLevel =
    c.companionState?.config.thoughtLevel?.trim() || DEFAULT_THOUGHT_LEVEL;
  const showReactionOverlay = Boolean(
    c.activeReaction && (activeTool !== null || c.settings.stage.viewMode === 'grid'),
  );

  useEffect(() => {
    if (!showReactionOverlay) {
      c.setCompanionBubblePaused(false);
    }
  }, [showReactionOverlay, c.setCompanionBubblePaused]);

  return (
    <div
      className="app-shell"
      data-lighting={resolvedLighting}
      onDragOver={(e) => {
        e.preventDefault();
        const target = e.target as HTMLElement | null;
        if (target?.closest?.('[data-chat-image-drop="true"]')) {
          if (dragOver) setDragOver(false);
          return;
        }
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
    >
      <BackgroundLayer
        wallpaper={c.settings.wallpaper}
        dayImageUrl={DORM_DAY_URL}
        nightImageUrl={DORM_NIGHT_URL}
        lighting={resolvedLighting}
        extraDim={c.settings.stage.viewMode === 'grid'}
      />

      <TitleBar
        connected={c.connected}
        viewMode={c.settings.stage.viewMode}
        lighting={c.settings.stage.lighting}
        resolvedLighting={resolvedLighting}
        muted={c.settings.voice.muted}
        geminiBusy={geminiBusy}
        onChangeViewMode={(viewMode) => {
          closeTool();
          c.updateStage({ viewMode });
        }}
        onCycleLighting={() =>
          c.updateStage({ lighting: nextLighting(c.settings.stage.lighting) })
        }
        onToggleMute={c.toggleMute}
      />

      {dragOver && (
        <div className="drop-overlay">{t('nav.dropWallpaper')}</div>
      )}

      {c.errorBanner && (
        <div className="stage-error-toast" role="alert">
          <span>{c.errorBanner}</span>
          <button
            type="button"
            className="btn-ghost"
            aria-label={pick('Dismiss error', '关闭错误提示')}
            onClick={c.clearErrorBanner}
          >
            <XIcon size={14} />
          </button>
        </div>
      )}

      {c.reminderToasts.length > 0 && (
        <div className="stage-toast-stack">
          {c.reminderToasts.map((r) => {
            const remaining = r.remainingLeadMinutes ?? [];
            const hasMore = remaining.length > 0 && Boolean(r.occurrenceKey);
            const nextLabel = hasMore
              ? t('toast.next', {
                  leads: remaining
                    .map((m) => (m === 0 ? t('toast.atStart') : pick(`${m}m`, `${m}分钟`)))
                    .join(pick(', ', '、')),
                })
              : '';
            return (
              <div key={r.key} className="stage-toast stage-toast--reminder">
                <div className="stage-toast-head">
                  <strong>{r.title}</strong>
                  <button
                    type="button"
                    className="btn-ghost"
                    aria-label={t('toast.dismissReminder')}
                    onClick={() => c.dismissReminderToast(r.key)}
                  >
                    <XIcon size={13} />
                  </button>
                </div>
                <p>{r.subtitle?.trim() || r.body}</p>
                {r.mutedConfirmed ? (
                  <div className="stage-toast-muted-row">
                    <span>{t('toast.futureStopped')}</span>
                    {r.occurrenceKey && (
                      <button
                        type="button"
                        className="stage-toast-undo"
                        onClick={() => c.setReminderMuted(r.occurrenceKey!, false)}
                      >
                        {t('common.undo')}
                      </button>
                    )}
                  </div>
                ) : hasMore ? (
                  <>
                    <p className="stage-toast-next">{nextLabel}</p>
                    <div className="stage-toast-actions">
                      <button
                        type="button"
                        className="stage-toast-btn stage-toast-btn--keep"
                        onClick={() => c.dismissReminderToast(r.key)}
                      >
                        {t('toast.keepReminding')}
                      </button>
                      <button
                        type="button"
                        className="stage-toast-btn stage-toast-btn--stop"
                        onClick={() => c.setReminderMuted(r.occurrenceKey!, true)}
                      >
                        {t('toast.stopReminders')}
                      </button>
                    </div>
                  </>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      <CelebrationBurst burstKey={c.celebrationPulse} />

      {showReactionOverlay && c.activeReaction && (
        <div className="stage-reaction-float">
          <div
            className={
              c.activeReaction.celebrate
                ? 'stage-toast stage-toast--reaction stage-toast--celebration'
                : 'stage-toast stage-toast--reaction'
            }
            role="status"
            aria-live="polite"
            onMouseEnter={() => c.setCompanionBubblePaused(true)}
            onMouseLeave={() => c.setCompanionBubblePaused(false)}
          >
            <div className="stage-toast-head stage-toast-reaction-head">
              <div className="stage-toast-reaction-meta">
                <strong>{characterShortName ?? characterName}</strong>
                <span
                  className={`stage-toast-action-pill stage-toast-action-pill--${c.activeReaction.action}`}
                >
                  {formatReactionActionLabel(c.activeReaction.action, t)}
                </span>
              </div>
              <button
                type="button"
                className="btn-ghost"
                aria-label={t('reaction.dismiss')}
                onClick={c.dismissActiveReaction}
              >
                <XIcon size={13} />
              </button>
            </div>
            {c.activeReaction.spokenPreview ? (
              <p className="stage-toast-reaction-primary">{c.activeReaction.spokenPreview}</p>
            ) : c.activeReaction.subtitle ? (
              <p className="stage-toast-reaction-primary">{c.activeReaction.subtitle}</p>
            ) : null}
            {c.activeReaction.spokenPreview &&
              c.settings.stage.showSubtitles &&
              c.activeReaction.subtitle &&
              c.activeReaction.subtitle !== c.activeReaction.spokenPreview && (
                <p className="stage-toast-reaction-sub">{c.activeReaction.subtitle}</p>
              )}
          </div>
        </div>
      )}

      {c.settings.stage.viewMode === 'stage' ? (
        <main className="stage-viewport">
          <FloatingClockPill
            timezone={snap?.settings.timezone}
            showSeconds={c.settings.stage.showClockSeconds}
            weather={snap?.weather ?? null}
            tempUnit={snap?.settings.tempUnit ?? 'C'}
            clock={c.clockState}
            clockOffsetMs={c.clockOffsetMs}
            onOpenWeather={() => toggleTool('weather')}
            onOpenClock={openClockModal}
          />

          <div className="stage-bubble-anchor">
            <SpeechBubble
              bubble={c.companionBubble}
              visible={c.companionBubbleVisible}
              phase={c.companionTurnPhase}
              showSubtitles={c.settings.stage.showSubtitles}
              muted={c.settings.voice.muted}
              ttsProvider={c.ttsConfig.provider}
              ttsVoice={c.ttsConfig.voice}
              ttsProcess={c.ttsProcess}
              ttsError={c.ttsError}
              companionError={c.companionError}
              onReplay={c.replayCompanionBubble}
              onToggleMute={c.toggleMute}
              onOpenVoiceSettings={() => setActiveTool('tweaks')}
              onHoverChange={c.setCompanionBubblePaused}
            />
          </div>

          <div className="stage-character-layer">
            <StageAvatar
              avatarUrl={c.settings.avatarUrl}
              rendererMode={c.settings.avatarRenderer}
              idolId={c.settings.idolId}
              costume={c.settings.costume}
              quality={c.settings.rendererQuality}
              lighting={resolvedLighting}
              transform={c.settings.avatarTransform}
              mood={c.companionMood}
              phase={c.companionTurnPhase}
              cueTrigger={c.companionCue}
              mouthProfileHint={c.mouthProfileHint}
              subscribeMouth={c.subscribeMouth}
              onPetClick={c.pokePet}
              onClickZone={c.pokeZone}
              onCatalogLoaded={c.setGakumasCatalog}
              onRendererFallback={c.handleRendererFallback}
              onSwitchTo2d={() => c.updateSettings({ avatarRenderer: '2d' })}
              create3dAdapter={create3dAdapter}
            />
          </div>

          <LauncherRail side="left" ariaLabel={pick('Daily Space tools', 'Daily Space 工具')} items={leftItems} />
          <LauncherRail side="right" ariaLabel={pick('Assistant and settings', '助手与设置')} items={rightItems} />

          <CompanionBar
            characterName={characterName}
            shortName={characterShortName}
            hasVoiceSample={hasActiveVoiceSample}
            phase={c.companionTurnPhase}
            ttsProvider={c.ttsConfig.provider}
            ttsHealth={c.ttsHealth}
            ttsProcess={c.ttsProcess}
            muted={c.settings.voice.muted}
            showPetHint={c.settings.stage.showPetHint}
            turnCount={c.companionState?.totalTurns ?? 0}
            historyOpen={activeTool === 'history'}
            shortcutEnabled={activeTool === null && c.settings.stage.viewMode === 'stage'}
            companionModel={companionModel}
            companionThoughtLevel={companionThoughtLevel}
            models={c.models}
            thoughtLevels={c.thoughtLevels}
            onSetCompanionModel={(model) => c.saveCompanionConfig({ model })}
            onSetCompanionThoughtLevel={(thoughtLevel) =>
              c.saveCompanionConfig({ thoughtLevel })
            }
            onSend={c.sendCompanionPrompt}
            onCancel={c.cancelCompanion}
            onToggleHistory={() => toggleTool('history')}
            onOpenCharacter={() => toggleTool('character')}
          />
        </main>
      ) : (
        <GridModeView
          snapshot={snap}
          todaySpaceDay={todayDay}
          spaceDaysByDate={c.spaceDaysByDate}
          scheduleDate={effectiveScheduleDate}
          calendarDate={effectiveCalendarDate}
          hasLegacyData={c.hasLegacySpaceData}
          importMessage={c.spaceImportMessage}
          weatherLoading={c.weatherLoading}
          weatherError={c.weatherError}
          newsLoading={c.newsLoading}
          newsNotice={c.newsNotice}
          canSyncCalendar={canSyncCalendar}
          reminderSettings={c.reminderSettings}
          mutedReminderKeys={c.mutedReminderKeys}
          calendarNotifications={c.calendarNotifications}
          automations={c.loops}
          activeShortName={characterShortName ?? characterName}
          hasVoiceSample={hasActiveVoiceSample}
          onSaveReminderSettings={c.saveReminderSettings}
          onSetReminderMuted={c.setReminderMuted}
          onSetCalendarNotification={c.setCalendarNotification}
          onCreateCalendarEvent={c.createCalendarEvent}
          onUpdateCalendarEvent={c.updateCalendarEvent}
          onDeleteCalendarEvent={c.deleteCalendarEvent}
          onUpdateBlockNotification={handleUpdateBlockNotification}
          onUpdateAutomationNotification={handleUpdateAutomationNotification}
          onSendTestReminder={c.sendTestReminder}
          onSelectScheduleDate={setScheduleDate}
          onSelectCalendarDate={setCalendarDate}
          onLoadRange={c.loadSpaceRange}
          onMutate={c.mutateSpace}
          onRefreshWeather={c.refreshWeather}
          onRefreshNews={c.refreshNews}
          onGeocodeCity={c.geocodeCity}
          onSyncCalendar={c.syncCalendar}
          onSyncCalendarRange={c.syncCalendarRange}
          onLoadDate={c.loadSpaceDate}
          onImportLegacy={c.importLegacySpace}
          onOpenLink={openExternalLink}
          onOpenClock={() => openClockModal()}
        />
      )}

      {(c.companionPendingPermission ||
        (c.turnState.pendingPermission && activeTool !== 'gemini')) && (
        <div className="stage-permission-float">
          {c.companionPendingPermission && (
            <PermissionCard
              request={c.companionPendingPermission}
              channelLabel={characterName}
              onSelect={(optionId) =>
                c.answerPermission(c.companionPendingPermission!.requestId, optionId)
              }
            />
          )}
          {c.turnState.pendingPermission && activeTool !== 'gemini' && (
            <PermissionCard
              request={c.turnState.pendingPermission}
              channelLabel="Gemini"
              onSelect={(optionId) =>
                c.answerPermission(c.turnState.pendingPermission!.requestId, optionId)
              }
            />
          )}
        </div>
      )}

      {/* Daily Space modals (hidden until rail icon clicked) */}
      <ToolModal open={activeTool === 'goals'} title={t('nav.goals')} onClose={closeTool}>
        {snap ? (
          <div className="ds-scope">
            <GoalsCard
              date={todayDate}
              goals={allGoals}
              blocks={todayBlocks}
              onMutate={c.mutateSpace}
              onCarryOver={handleCarryOver}
            />
          </div>
        ) : (
          <div className="space-modal-empty">{t('common.connectingSpace')}</div>
        )}
      </ToolModal>

      <ToolModal
        open={activeTool === 'schedule'}
        title={t('nav.schedule')}
        size="lg"
        onClose={closeTool}
      >
        {snap ? (
          <div className="ds-scope">
            <ScheduleCard
              date={effectiveScheduleDate}
              todayDate={todayDate}
              blocks={scheduleDay?.plan.blocks ?? []}
              goals={allGoals}
              conflicts={scheduleDay?.conflicts ?? []}
              daysByDate={c.spaceDaysByDate}
              defaultLeadMinutes={snap.settings.reminderLeadMinutes}
              reminderSummary={
                !c.reminderSettings.enabled || !c.reminderSettings.blocksEnabled
                  ? t('nav.off')
                  : undefined
              }
              mutedReminderKeys={c.mutedReminderKeys}
              onSelectDate={setScheduleDate}
              onLoadRange={c.loadSpaceRange}
              onSetReminderMuted={c.setReminderMuted}
              onMutate={c.mutateSpace}
            />
          </div>
        ) : (
          <div className="space-modal-empty">{t('common.connectingSpace')}</div>
        )}
      </ToolModal>

      <ToolModal
        open={activeTool === 'calendar'}
        title={t('nav.calendar')}
        size="lg"
        onClose={closeTool}
      >
        {snap ? (
          <div className="ds-scope">
            <CalendarCard
              date={effectiveCalendarDate}
              todayDate={todayDate}
              events={calendarDay?.plan.calendarEvents ?? []}
              syncedAt={calendarDay?.plan.calendarSyncedAt ?? null}
              timezone={snap.settings.timezone}
              conflicts={calendarDay?.conflicts ?? []}
              blocks={calendarDay?.plan.blocks ?? []}
              daysByDate={c.spaceDaysByDate}
              canSendMessage={canSyncCalendar}
              mutedReminderKeys={c.mutedReminderKeys}
              calendarNotifications={c.calendarNotifications}
              onSelectDate={setCalendarDate}
              onLoadRange={c.loadSpaceRange}
              onSetReminderMuted={c.setReminderMuted}
              onSetCalendarNotification={c.setCalendarNotification}
              onCreateCalendarEvent={c.createCalendarEvent}
              onUpdateCalendarEvent={c.updateCalendarEvent}
              onDeleteCalendarEvent={c.deleteCalendarEvent}
              onOpenLink={openExternalLink}
              onSyncCalendar={c.syncCalendar}
              onSyncCalendarRange={c.syncCalendarRange}
            />
          </div>
        ) : (
          <div className="space-modal-empty">{t('common.connectingSpace')}</div>
        )}
      </ToolModal>

      <ToolModal open={activeTool === 'reminders'} title={t('nav.notifications')} onClose={closeTool}>
        {snap ? (
          <div className="ds-scope">
            <RemindersCard
              date={todayDate}
              timezone={snap.settings.timezone}
              blocks={todayBlocks}
              events={todayEvents}
              automations={c.loops}
              settings={c.reminderSettings}
              mutedKeys={c.mutedReminderKeys}
              calendarNotifications={c.calendarNotifications}
              activeShortName={characterShortName ?? characterName}
              hasVoiceSample={hasActiveVoiceSample}
              onSaveSettings={c.saveReminderSettings}
              onSetMuted={c.setReminderMuted}
              onUpdateBlockNotification={handleUpdateBlockNotification}
              onSetCalendarNotification={c.setCalendarNotification}
              onUpdateAutomationNotification={handleUpdateAutomationNotification}
              onSendTest={c.sendTestReminder}
            />
          </div>
        ) : (
          <div className="space-modal-empty">{t('common.connectingSpace')}</div>
        )}
      </ToolModal>

      <ToolModal open={activeTool === 'clock'} title={t('nav.clock')} onClose={closeTool}>
        <div className="ds-scope">
          <ClockCard
            clock={c.clockState}
            clockOffsetMs={c.clockOffsetMs}
            initialTab={clockInitialTab}
            onConfigureCountdown={c.configureCountdown}
            onControlCountdown={c.controlCountdown}
            onAddCountdownReminder={c.addCountdownReminder}
            onToggleCountdownReminder={c.toggleCountdownReminder}
            onRemoveCountdownReminder={c.removeCountdownReminder}
            onConfigureStopwatch={c.configureStopwatch}
            onControlStopwatch={c.controlStopwatch}
            onAddStopwatchReminder={c.addStopwatchReminder}
            onToggleStopwatchReminder={c.toggleStopwatchReminder}
            onRemoveStopwatchReminder={c.removeStopwatchReminder}
          />
        </div>
      </ToolModal>

      <ToolModal open={activeTool === 'weather'} title={t('nav.weather')} onClose={closeTool}>
        {snap ? (
          <div className="ds-scope">
            <WeatherCard
              weather={snap.weather}
              settings={snap.settings}
              loading={c.weatherLoading}
              error={c.weatherError}
              onMutate={c.mutateSpace}
              onRefresh={c.refreshWeather}
              onGeocodeCity={c.geocodeCity}
            />
          </div>
        ) : (
          <div className="space-modal-empty">{t('common.connectingSpace')}</div>
        )}
      </ToolModal>

      <ToolModal open={activeTool === 'news'} title={pick('News and Media', '资讯与媒体')} size="lg" onClose={closeTool}>
        {snap ? (
          <div className="ds-scope">
            <NewsCard
              links={snap.newsLinks}
              headlines={snap.headlines}
              loading={c.newsLoading}
              notice={c.newsNotice}
              onOpenLink={openExternalLink}
              onRefresh={c.refreshNews}
              onMutate={c.mutateSpace}
            />
          </div>
        ) : (
          <div className="space-modal-empty">{t('common.connectingSpace')}</div>
        )}
      </ToolModal>

      {/* Companion modals */}
      <ToolModal
        open={activeTool === 'character'}
        title={pick('Character and Memory', '角色与记忆')}
        size="lg"
        onClose={closeTool}
      >
        <CharacterMemoryModal
          state={c.companionState}
          models={c.models}
          thoughtLevels={c.thoughtLevels}
          onSaveCard={c.saveCard}
          onSelectCard={c.selectCard}
          onSavePersona={c.savePersona}
          onUpsertMemory={c.upsertMemory}
          onDeleteMemory={c.deleteMemory}
          onSaveConfig={c.saveCompanionConfig}
          onImportCard={c.importCard}
          onCreateSlot={c.createSlot}
          onSwitchSlot={c.switchSlot}
          onDeleteSlot={c.deleteSlot}
          onRotateSession={c.rotateCompanionSession}
          onOpenHistory={() => setActiveTool('history')}
        />
      </ToolModal>

      <ToolModal
        open={activeTool === 'history'}
        title={t('nav.historyModalTitle')}
        size="xl"
        bareBody
        onClose={closeTool}
      >
        <CompanionHistoryModal
          activeCardId={activeCard?.id ?? 'kotone-default'}
          activeCardName={characterName}
          activeSlotId={c.companionState?.activeSlotId ?? 'default'}
          activeSlots={c.companionState?.slots ?? []}
          activeTurns={c.companionState?.turns ?? []}
          activeTotalTurns={c.companionState?.totalTurns ?? 0}
          cards={c.companionState?.cards ?? []}
          models={c.models}
          onFetchConversations={c.fetchCompanionConversations}
          onFetchHistory={c.fetchCompanionHistory}
          onContinueInChat={(cardId, slotId) => {
            c.openCompanionConversation(cardId, slotId);
            closeTool();
          }}
          onCreateSlot={c.createSlot}
          onDeleteSlot={c.deleteSlot}
          onEditSummary={c.editSummary}
          onRollback={c.rollbackCompanion}
          onReplayVoice={c.replayCompanionText}
        />
      </ToolModal>

      {/* Gemini Assistant drawer (strictly silent) */}
      <ToolModal
        open={activeTool === 'gemini'}
        title={t('nav.geminiModalTitle')}
        badge={t('nav.silent')}
        tone="dark"
        size="drawer"
        bareBody
        hideInnerHeader
        headerExtra={
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setGeminiShowSessions((v) => !v)}
          >
            {geminiShowSessions
              ? pick('Back to chat', '返回对话')
              : pick(`Sessions (${c.sessions.length})`, `会话 (${c.sessions.length})`)}
          </button>
        }
        onClose={closeTool}
      >
        {geminiShowSessions ? (
          <ConversationsPanel
            sessions={c.sessions}
            activeSessionId={c.sessionId}
            onNewSession={() => {
              c.startNewSession();
              setGeminiShowSessions(false);
            }}
            onLoadSession={(sid) => {
              c.loadSession(sid);
              setGeminiShowSessions(false);
            }}
            onRenameSession={c.renameSession}
            onDeleteSession={c.deleteSession}
            onClose={() => setGeminiShowSessions(false)}
          />
        ) : (
          <div className="gemini-drawer-body">
            <ControlStrip
              currentModel={c.currentModel}
              models={c.models}
              currentThoughtLevel={c.currentThoughtLevel}
              thoughtLevels={c.thoughtLevels}
              contextUsage={c.contextUsage}
              quota={c.quota}
              glassOpacity={c.settings.glassOpacity}
              usageOpen={false}
              onSetModel={c.setModel}
              onSetThoughtLevel={c.setThoughtLevel}
              onOpenUsage={() => setActiveTool('usage')}
            />
            <ChatTranscript messages={c.messages} glassOpacity={c.settings.glassOpacity} />
            {c.turnState.pendingPermission && (
              <PermissionCard
                request={c.turnState.pendingPermission}
                channelLabel="Gemini"
                onSelect={(optionId) =>
                  c.answerPermission(c.turnState.pendingPermission!.requestId, optionId)
                }
              />
            )}
            <ComposerBar
              phase={c.turnState.phase}
              glassOpacity={c.settings.glassOpacity}
              shortcutEnabled={activeTool === 'gemini' && !geminiShowSessions}
              recentContext={c.messages
                .slice(-4)
                .map(
                  (m) =>
                    `${m.role === 'user' ? 'User' : 'Gemini'}: ${(m.text || (m.images?.length ? '[Image]' : '')).slice(0, 220)}`,
                )
                .join('\n')}
              onSend={c.sendPrompt}
              onStop={c.bargeInStop}
            />
          </div>
        )}
      </ToolModal>

      {/* Automations dashboard modal */}
      <ToolModal
        open={activeTool === 'loops'}
        title={t('nav.automations')}
        badge={
          enabledLoopsCount > 0
            ? pick(`${enabledLoopsCount} active`, `${enabledLoopsCount} 个已启用`)
            : undefined
        }
        tone="adaptive"
        size="xl"
        bareBody
        onClose={closeTool}
      >
        <AutomationsDashboard
          automations={c.loops}
          models={c.models}
          defaultTimezone={snap?.settings.timezone}
          runsById={c.automationRunsById}
          runsLoading={c.automationRunsLoading}
          onCreate={c.createLoop}
          onUpdate={c.updateLoop}
          onToggle={c.toggleLoop}
          onRunNow={c.runLoopNow}
          onDelete={c.deleteLoop}
          onFetchRuns={c.fetchAutomationRuns}
        />
      </ToolModal>

      <ToolModal
        open={activeTool === 'plugins'}
        title={pick('Plugins and Workspace', '插件与工作区')}
        tone="dark"
        size="drawer"
        bareBody
        hideInnerHeader
        onClose={closeTool}
      >
        <PluginsPanel
          workspace={c.workspace}
          cliPlugins={c.cliPlugins}
          pluginsBusy={c.pluginsBusy}
          onSaveOAuthClient={c.saveWorkspaceOAuthClient}
          onImportOAuthJson={c.importWorkspaceOAuthJson}
          onClearOAuthClient={c.clearWorkspaceOAuthClient}
          onConnectServices={c.connectWorkspaceServices}
          onDisconnect={c.disconnectWorkspace}
          onTestService={c.testWorkspaceService}
          onRefreshPlugins={c.refreshCliPlugins}
          onTogglePlugin={c.toggleCliPlugin}
          onInstallPlugin={c.installCliPlugin}
          onClose={closeTool}
        />
      </ToolModal>

      <ToolModal
        open={activeTool === 'usage'}
        title={pick('Usage and Quota', '用量与额度')}
        tone="dark"
        size="drawer"
        bareBody
        hideInnerHeader
        onClose={closeTool}
      >
        <UsagePanel
          tierName={c.tierName}
          currentModel={c.currentModel}
          contextUsage={c.contextUsage}
          quota={c.quota}
          refreshingQuota={c.refreshingQuota}
          onRefreshQuota={c.refreshQuota}
          onClose={closeTool}
        />
      </ToolModal>

      <ToolModal
        open={activeTool === 'tweaks'}
        title={t('tweaks.title')}
        tone="dark"
        size="drawer"
        bareBody
        headerExtra={
          <button type="button" className="btn-ghost" onClick={c.resetSettings}>
            {t('common.reset')}
          </button>
        }
        onClose={closeTool}
      >
        <TweakPanel
          embedded
          settings={c.settings}
          currentModel={c.currentModel}
          models={c.models}
          currentThoughtLevel={c.currentThoughtLevel}
          thoughtLevels={c.thoughtLevels}
          companionModel={companionModel}
          companionThoughtLevel={companionThoughtLevel}
          channelPermissions={c.channelPermissions}
          sessions={c.sessions}
          sessionId={c.sessionId}
          canLogout={c.canLogout}
          ttsConfig={c.ttsConfig}
          ttsHealth={c.ttsHealth}
          ttsProcess={c.ttsProcess}
          ttsVoices={c.ttsVoices}
          ttsError={c.ttsError}
          ttsBusy={c.ttsBusy}
          gakumasCatalog={c.gakumasCatalog}
          rendererFallbackReason={c.rendererFallbackReason}
          gakumasCache={c.gakumasCache}
          gakumasCacheBusy={c.gakumasCacheBusy}
          activeCharacterName={characterName}
          activeCharacterCard={activeCard}
          onUpdate={c.updateSettings}
          onSelectIdol={c.selectIdol}
          onUpdateStage={c.updateStage}
          onReset={c.resetSettings}
          onUploadWallpaper={c.uploadWallpaper}
          onUploadAvatar={c.uploadAvatar}
          onPreviewMood={c.previewMood}
          onTriggerCue={c.triggerCue}
          onClearFallback={c.clearRendererFallback}
          onRefreshGakumasCache={c.refreshGakumasCache}
          onPrefetchGakumasStarter={c.prefetchGakumasStarter}
          onClearGakumasCache={c.clearGakumasCache}
          onTestVoice={c.testVoice}
          onUpdateTtsConfig={c.updateTtsConfig}
          onRefreshTtsHealth={c.refreshTtsHealth}
          onRefreshTtsVoices={c.refreshTtsVoices}
          onRefreshTtsProcess={c.refreshTtsProcess}
          onStartTtsServer={c.startTtsServer}
          onStopTtsServer={c.stopTtsServer}
          onRestartTtsServer={c.restartTtsServer}
          onSetModel={c.setModel}
          onSetThoughtLevel={c.setThoughtLevel}
          onSetCompanionModel={(model) => c.saveCompanionConfig({ model })}
          onSetCompanionThoughtLevel={(thoughtLevel) =>
            c.saveCompanionConfig({ thoughtLevel })
          }
          onOpenCompanionHistory={() => setActiveTool('history')}
          onOpenReminders={() => setActiveTool('reminders')}
          onUpdateChannelPermissions={c.updateChannelPermissions}
          onNewSession={c.startNewSession}
          onLoadSession={(sid) => {
            c.loadSession(sid);
            setActiveTool('gemini');
          }}
          onLogout={() => {
            closeTool();
            c.logout();
          }}
          onClose={closeTool}
        />
      </ToolModal>

      <AuthGate
        authPrompt={c.authPrompt}
        setupPrompt={c.setupPrompt}
        onAuthenticate={c.authenticate}
        onRetryConnect={c.retryConnect}
      />
    </div>
  );
}
