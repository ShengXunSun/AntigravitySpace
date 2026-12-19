import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import {
  DEFAULT_AGENT_MODEL,
  DEFAULT_THOUGHT_LEVEL,
  getIdolByCardId,
  getIdolById,
  type CompanionReactionAction,
} from '@antigravity-space/shared';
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
import { GoalsCard } from './components/space/GoalsCard.js';
import {
  BellIcon,
  CalendarIcon,
  ListBlocksIcon,
  NewspaperIcon,
  PartlyCloudyIcon,
  SlidersIcon,
  SparklesIcon,
  TargetIcon,
  XIcon,
} from './components/space/Icons.js';
import { NewsCard } from './components/space/NewsCard.js';
import { RemindersCard, formatReminderSummary } from './components/space/RemindersCard.js';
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

export type ActiveToolId =
  | 'goals'
  | 'schedule'
  | 'calendar'
  | 'reminders'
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

function formatReactionActionLabel(action: CompanionReactionAction): string {
  if (action === 'active') return 'Started';
  if (action === 'done') return 'Done';
  if (action === 'skipped') return 'Skipped';
  if (action === 'goal_done') return 'Goal Done!';
  return 'Future';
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

export function App({ companionOptions, create3dAdapter }: AppProps = {}) {
  const c = useCompanion(companionOptions);
  const [activeTool, setActiveTool] = useState<ActiveToolId | null>(null);
  const [geminiShowSessions, setGeminiShowSessions] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [localHour, setLocalHour] = useState(() => new Date().getHours());

  useEffect(() => {
    const timer = window.setInterval(() => setLocalHour(new Date().getHours()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const resolvedLighting = resolveLighting(c.settings.stage.lighting, localHour);

  useLayoutEffect(() => {
    document.documentElement.dataset.lighting = resolvedLighting;
    document.documentElement.dataset.theme = resolvedLighting === 'day' ? 'light' : 'dark';
  }, [resolvedLighting]);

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
    const file = e.dataTransfer.files[0];
    if (file && file.type.startsWith('image/')) {
      void c.uploadWallpaper(file);
    }
  };

  const snap = c.spaceSnapshot;
  const allGoals = snap ? (snap.goals ?? snap.plan.goals) : [];
  const openGoalsCount = allGoals.filter(
    (g) => (g.status ?? (g.done ? 'done' : 'active')) === 'active',
  ).length;
  const hasActiveOrNextBlock = Boolean(
    snap && (snap.nowAndNext.activeBlock || snap.nowAndNext.nextBlock),
  );
  const calendarCount = snap ? snap.plan.calendarEvents.length : 0;
  const enabledLoopsCount = c.loops.filter((l) => l.enabled).length;
  const connectedWorkspaceCount = c.workspace.services.filter((s) => s.connected).length;
  const canSyncCalendar = c.workspace.services.some((s) => s.id === 'gcalendar' && s.connected);
  const geminiBusy = c.turnState.phase === 'thinking' || c.turnState.phase === 'awaiting_permission';

  const leftItems: readonly LauncherItem[] = [
    {
      id: 'goals',
      label: 'Goals',
      icon: <TargetIcon size={20} />,
      badgeCount: openGoalsCount,
      active: activeTool === 'goals',
      onClick: () => toggleTool('goals'),
    },
    {
      id: 'schedule',
      label: 'Schedule',
      icon: <ListBlocksIcon size={20} />,
      dot: hasActiveOrNextBlock ? 'alert' : undefined,
      active: activeTool === 'schedule',
      onClick: () => toggleTool('schedule'),
    },
    {
      id: 'calendar',
      label: 'Calendar',
      icon: <CalendarIcon size={20} />,
      badgeCount: calendarCount,
      active: activeTool === 'calendar',
      onClick: () => toggleTool('calendar'),
    },
    {
      id: 'reminders',
      label: 'Notifications',
      icon: <BellIcon size={20} />,
      badgeText: !c.reminderSettings.enabled ? 'Off' : undefined,
      active: activeTool === 'reminders',
      onClick: () => toggleTool('reminders'),
    },
    {
      id: 'weather',
      label: 'Weather',
      icon: <PartlyCloudyIcon size={20} />,
      active: activeTool === 'weather',
      onClick: () => toggleTool('weather'),
    },
    {
      id: 'news',
      label: 'News',
      icon: <NewspaperIcon size={20} />,
      active: activeTool === 'news',
      onClick: () => toggleTool('news'),
    },
  ];

  const rightItems: readonly LauncherItem[] = [
    {
      id: 'gemini',
      label: 'Gemini',
      icon: <SparklesIcon size={20} />,
      badgeText: 'Silent',
      dot: geminiBusy ? 'accent' : undefined,
      active: activeTool === 'gemini',
      onClick: () => toggleTool('gemini'),
    },
    {
      id: 'character',
      label: 'Character',
      icon: <HeartUserIcon />,
      active: activeTool === 'character',
      onClick: () => toggleTool('character'),
    },
    {
      id: 'loops',
      label: 'Automations',
      icon: <RepeatClockIcon />,
      badgeCount: enabledLoopsCount,
      active: activeTool === 'loops',
      onClick: () => toggleTool('loops'),
    },
    {
      id: 'plugins',
      label: 'Plugins',
      icon: <PlugIcon />,
      badgeCount: connectedWorkspaceCount,
      active: activeTool === 'plugins',
      onClick: () => toggleTool('plugins'),
    },
    {
      id: 'usage',
      label: 'Usage',
      icon: <GaugeIcon />,
      active: activeTool === 'usage',
      onClick: () => toggleTool('usage'),
    },
    {
      id: 'tweaks',
      label: 'Tweaks',
      icon: <SlidersIcon size={20} />,
      active: activeTool === 'tweaks',
      onClick: () => toggleTool('tweaks'),
    },
  ];

  const activeCard = c.companionState?.card ?? null;
  const characterName = activeCard?.name ?? 'Fujita Kotone';
  const activeRoster =
    getIdolById(activeCard?.idolId) ??
    getIdolByCardId(activeCard?.id) ??
    getIdolById(c.settings.idolId);
  const characterShortName = activeRoster?.shortName;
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
        <div className="drop-overlay">Drop an image to use as your stage background</div>
      )}

      {c.errorBanner && (
        <div className="stage-error-toast" role="alert">
          <span>{c.errorBanner}</span>
          <button
            type="button"
            className="btn-ghost"
            aria-label="Dismiss error"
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
              ? `Next: ${remaining.map((m) => (m === 0 ? 'at start' : `${m}m`)).join(', ')}`
              : '';
            return (
              <div key={r.key} className="stage-toast stage-toast--reminder">
                <div className="stage-toast-head">
                  <strong>{r.title}</strong>
                  <button
                    type="button"
                    className="btn-ghost"
                    aria-label="Dismiss reminder"
                    onClick={() => c.dismissReminderToast(r.key)}
                  >
                    <XIcon size={13} />
                  </button>
                </div>
                <p>{r.subtitle?.trim() || r.body}</p>
                {r.mutedConfirmed ? (
                  <div className="stage-toast-muted-row">
                    <span>Future reminders stopped.</span>
                    {r.occurrenceKey && (
                      <button
                        type="button"
                        className="stage-toast-undo"
                        onClick={() => c.setReminderMuted(r.occurrenceKey!, false)}
                      >
                        Undo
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
                        Keep reminding
                      </button>
                      <button
                        type="button"
                        className="stage-toast-btn stage-toast-btn--stop"
                        onClick={() => c.setReminderMuted(r.occurrenceKey!, true)}
                      >
                        Stop reminders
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
                  {formatReactionActionLabel(c.activeReaction.action)}
                </span>
              </div>
              <button
                type="button"
                className="btn-ghost"
                aria-label="Dismiss character reaction"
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
            onOpenWeather={() => toggleTool('weather')}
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

          <LauncherRail side="left" ariaLabel="Daily Space tools" items={leftItems} />
          <LauncherRail side="right" ariaLabel="Assistant and settings" items={rightItems} />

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
          hasLegacyData={c.hasLegacySpaceData}
          importMessage={c.spaceImportMessage}
          weatherLoading={c.weatherLoading}
          weatherError={c.weatherError}
          newsLoading={c.newsLoading}
          newsNotice={c.newsNotice}
          canSyncCalendar={canSyncCalendar}
          reminderSettings={c.reminderSettings}
          mutedReminderKeys={c.mutedReminderKeys}
          automations={c.loops}
          activeShortName={characterShortName ?? characterName}
          hasVoiceSample={hasActiveVoiceSample}
          onSaveReminderSettings={c.saveReminderSettings}
          onSetReminderMuted={c.setReminderMuted}
          onSendTestReminder={c.sendTestReminder}
          onMutate={c.mutateSpace}
          onRefreshWeather={c.refreshWeather}
          onRefreshNews={c.refreshNews}
          onGeocodeCity={c.geocodeCity}
          onSyncCalendar={() => c.syncCalendar()}
          onLoadDate={c.loadSpaceDate}
          onImportLegacy={c.importLegacySpace}
          onOpenLink={openExternalLink}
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
      <ToolModal open={activeTool === 'goals'} title="Goals" onClose={closeTool}>
        {snap ? (
          <div className="ds-scope">
            <GoalsCard
              date={snap.date}
              goals={allGoals}
              blocks={snap.plan.blocks}
              onMutate={c.mutateSpace}
              onCarryOver={handleCarryOver}
            />
          </div>
        ) : (
          <div className="space-modal-empty">Connecting to Daily Space...</div>
        )}
      </ToolModal>

      <ToolModal
        open={activeTool === 'schedule'}
        title="Schedule"
        size="lg"
        onClose={closeTool}
      >
        {snap ? (
          <div className="ds-scope">
            <ScheduleCard
              date={snap.date}
              blocks={snap.plan.blocks}
              goals={allGoals}
              conflicts={snap.conflicts}
              defaultLeadMinutes={snap.settings.reminderLeadMinutes}
              reminderSummary={
                c.reminderSettings.blocksEnabled ? formatReminderSummary(c.reminderSettings) : 'Off'
              }
              mutedReminderKeys={c.mutedReminderKeys}
              onSetReminderMuted={c.setReminderMuted}
              onMutate={c.mutateSpace}
            />
          </div>
        ) : (
          <div className="space-modal-empty">Connecting to Daily Space...</div>
        )}
      </ToolModal>

      <ToolModal open={activeTool === 'calendar'} title="Calendar" onClose={closeTool}>
        {snap ? (
          <div className="ds-scope">
            <CalendarCard
              date={snap.date}
              events={snap.plan.calendarEvents}
              syncedAt={snap.plan.calendarSyncedAt}
              timezone={snap.settings.timezone}
              conflicts={snap.conflicts}
              blocks={snap.plan.blocks}
              canSendMessage={canSyncCalendar}
              mutedReminderKeys={c.mutedReminderKeys}
              onSetReminderMuted={c.setReminderMuted}
              onOpenLink={openExternalLink}
              onSyncCalendar={() => c.syncCalendar()}
            />
          </div>
        ) : (
          <div className="space-modal-empty">Connecting to Daily Space...</div>
        )}
      </ToolModal>

      <ToolModal open={activeTool === 'reminders'} title="Notifications" onClose={closeTool}>
        {snap ? (
          <div className="ds-scope">
            <RemindersCard
              date={snap.date}
              timezone={snap.settings.timezone}
              blocks={snap.plan.blocks}
              events={snap.plan.calendarEvents}
              automations={c.loops}
              settings={c.reminderSettings}
              mutedKeys={c.mutedReminderKeys}
              activeShortName={characterShortName ?? characterName}
              hasVoiceSample={hasActiveVoiceSample}
              onSaveSettings={c.saveReminderSettings}
              onSetMuted={c.setReminderMuted}
              onSendTest={c.sendTestReminder}
            />
          </div>
        ) : (
          <div className="space-modal-empty">Connecting to Daily Space...</div>
        )}
      </ToolModal>

      <ToolModal open={activeTool === 'weather'} title="Weather" onClose={closeTool}>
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
          <div className="space-modal-empty">Connecting to Daily Space...</div>
        )}
      </ToolModal>

      <ToolModal open={activeTool === 'news'} title="News and Media" size="lg" onClose={closeTool}>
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
          <div className="space-modal-empty">Connecting to Daily Space...</div>
        )}
      </ToolModal>

      {/* Companion modals */}
      <ToolModal
        open={activeTool === 'character'}
        title="Character and Memory"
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
        title="Character Chat History"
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
        title="Gemini Assistant"
        badge="Silent"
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
            {geminiShowSessions ? 'Back to chat' : `Sessions (${c.sessions.length})`}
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
              onSend={c.sendPrompt}
              onStop={c.bargeInStop}
            />
          </div>
        )}
      </ToolModal>

      {/* Automations dashboard modal */}
      <ToolModal
        open={activeTool === 'loops'}
        title="Automations"
        badge={enabledLoopsCount > 0 ? `${enabledLoopsCount} active` : undefined}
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
        title="Plugins and Workspace"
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
        title="Usage and Quota"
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
        title="Tweak Studio"
        tone="dark"
        size="drawer"
        bareBody
        headerExtra={
          <button type="button" className="btn-ghost" onClick={c.resetSettings}>
            Reset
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
