import { useEffect, useState } from 'react';
import {
  COMPANION_CUE_IDS,
  DEFAULT_AGENT_MODEL,
  DEFAULT_THOUGHT_LEVEL,
  DEFAULT_TTS_TUNING,
  IDOL_ROSTER,
  MAX_BUBBLE_AUTO_HIDE_MS,
  MIN_BUBBLE_AUTO_HIDE_MS,
  clampBubbleAutoHideMs,
  getAllowedCuesForIdol,
  getIdolByCardId,
  getIdolById,
  getIdolByVoiceId,
  getIdolVoiceBase,
  getVoicesForBase,
  resolveVoiceForEmotion,
  type AvatarMood,
  type ChannelPermissions,
  type CharacterProfile,
  type CompanionCue,
  type IrodoriProcessStatus,
  type IrodoriTtsConfig,
  type ModelOption,
  type SessionSummary,
  type StageConfig,
  type TtsBackend,
  type TtsCfgGuidanceMode,
  type TtsHealth,
  type TtsProvider,
  type UiLanguage,
} from '@antigravity-space/shared';
import type { GakumasIdolOption } from '../avatar/AvatarAdapter.js';
import { DEFAULT_KOTONE_AVATAR_URL } from '../avatar/SpriteAvatarAdapter.js';
import type {
  CompanionSettings,
  GakumasCacheStats,
  TtsConfigPatch,
} from '../hooks/useCompanion.js';
import {
  getLocalizedCueLabel,
  getLocalizedIdolName,
  getLocalizedIdolShortName,
  getLocalizedMoodLabel,
  useI18n,
} from '../i18n/index.js';
import { ensureModelOptions } from '../utils/modelLabels.js';

export interface TweakPanelProps {
  readonly settings: CompanionSettings;
  readonly currentModel: string;
  readonly models: readonly ModelOption[];
  readonly currentThoughtLevel: string;
  readonly thoughtLevels: readonly ModelOption[];
  readonly companionModel?: string;
  readonly companionThoughtLevel?: string;
  readonly channelPermissions: ChannelPermissions;
  readonly sessions: readonly SessionSummary[];
  readonly sessionId: string;
  readonly canLogout: boolean;
  readonly ttsConfig: IrodoriTtsConfig;
  readonly ttsHealth: TtsHealth | null;
  readonly ttsProcess?: IrodoriProcessStatus | null;
  readonly ttsVoices: readonly string[];
  readonly ttsError: string | null;
  readonly ttsBusy: boolean;
  readonly gakumasCatalog: readonly GakumasIdolOption[];
  readonly rendererFallbackReason: string | null;
  readonly gakumasCache: GakumasCacheStats | null;
  readonly gakumasCacheBusy: boolean;
  readonly activeCharacterName?: string;
  readonly activeCharacterCard?: CharacterProfile | null;
  readonly embedded?: boolean;
  onUpdate(patch: Partial<CompanionSettings>): void;
  onSelectIdol?(idolId: string): void;
  onUpdateStage(patch: Partial<StageConfig>): void;
  onReset(): void;
  onUploadWallpaper(file: File): Promise<void>;
  onUploadAvatar(file: File): Promise<void>;
  onPreviewMood(mood: AvatarMood): void;
  onTriggerCue(cue: CompanionCue): void;
  onClearFallback(): void;
  onRefreshGakumasCache(): Promise<void>;
  onPrefetchGakumasStarter(): Promise<void>;
  onClearGakumasCache(): Promise<void>;
  onTestVoice(sample: string, subtitle?: string, opts?: { readonly styleCaption?: string; readonly voice?: string }): void;
  onUpdateTtsConfig(patch: TtsConfigPatch): Promise<boolean>;
  onRefreshTtsHealth(): Promise<void>;
  onRefreshTtsVoices(): Promise<void>;
  onRefreshTtsProcess?(): Promise<void>;
  onStartTtsServer?(): Promise<void>;
  onStopTtsServer?(): Promise<void>;
  onRestartTtsServer?(): Promise<void>;
  onSetModel(model: string): void;
  onSetThoughtLevel(level: string): void;
  onSetCompanionModel?(model: string): void;
  onSetCompanionThoughtLevel?(level: string): void;
  onOpenCompanionHistory?(): void;
  onOpenReminders?(): void;
  onUpdateChannelPermissions(patch: {
    readonly geminiTurbo?: boolean;
    readonly companionTurbo?: boolean;
  }): void;
  onNewSession(): void;
  onLoadSession(sessionId: string): void;
  onLogout(): void;
  onClose(): void;
}

type TweakTab = 'stage' | 'avatar' | 'voice' | 'agent';

const MOODS: readonly AvatarMood[] = ['neutral', 'happy', 'thinking', 'surprised', 'apologetic'];

function formatBubbleDelayPreview(
  ms: number,
  immediateLabel: string,
  secUnit: string,
): string {
  if (ms <= 0) return immediateLabel;
  const secs = ms / 1000;
  const value = Number.isInteger(secs) ? secs.toFixed(1) : String(Number(secs.toFixed(3)));
  return `${value}${secUnit}`;
}

export function TweakPanel(props: TweakPanelProps) {
  const { lang, t, pick } = useI18n();
  const [tab, setTab] = useState<TweakTab>('voice');
  const [showAllCues, setShowAllCues] = useState(false);
  const { settings, ttsConfig, ttsHealth, ttsProcess } = props;

  const [endpointDraft, setEndpointDraft] = useState(ttsConfig.endpointUrl);
  const [serverDirDraft, setServerDirDraft] = useState(ttsConfig.serverDir);
  const [modelFileDraft, setModelFileDraft] = useState(ttsConfig.modelFile);
  const [deviceDraft, setDeviceDraft] = useState(ttsConfig.device);
  const [modelDraft, setModelDraft] = useState(ttsConfig.model);
  const [voiceDraft, setVoiceDraft] = useState(ttsConfig.voice);
  const [bubbleDelayDraft, setBubbleDelayDraft] = useState(() =>
    String(clampBubbleAutoHideMs(settings.stage.bubbleAutoHideMs)),
  );
  const [apiKeyDraft, setApiKeyDraft] = useState('');

  useEffect(() => {
    setEndpointDraft(ttsConfig.endpointUrl);
  }, [ttsConfig.endpointUrl]);

  useEffect(() => {
    setServerDirDraft(ttsConfig.serverDir);
  }, [ttsConfig.serverDir]);

  useEffect(() => {
    setModelFileDraft(ttsConfig.modelFile);
  }, [ttsConfig.modelFile]);

  useEffect(() => {
    setDeviceDraft(ttsConfig.device);
  }, [ttsConfig.device]);

  useEffect(() => {
    setModelDraft(ttsConfig.model);
  }, [ttsConfig.model]);

  useEffect(() => {
    setVoiceDraft(ttsConfig.voice);
  }, [ttsConfig.voice]);

  useEffect(() => {
    setBubbleDelayDraft(String(clampBubbleAutoHideMs(settings.stage.bubbleAutoHideMs)));
  }, [settings.stage.bubbleAutoHideMs]);

  useEffect(() => {
    if (tab === 'avatar') {
      void props.onRefreshGakumasCache();
    } else if (tab === 'voice') {
      void props.onRefreshTtsProcess?.();
    }
    // Refresh disk cache or voice engine stats whenever the matching tab becomes active.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const selectedIdol =
    props.gakumasCatalog.find((item) => item.id === settings.idolId) ?? null;
  const activeRoster =
    getIdolById(props.activeCharacterCard?.idolId) ??
    getIdolByCardId(props.activeCharacterCard?.id) ??
    getIdolById(settings.idolId);
  const allowedCues = getAllowedCuesForIdol(activeRoster?.idolId ?? settings.idolId);
  const visibleCues = showAllCues ? COMPANION_CUE_IDS : allowedCues;
  const fallbackShortName =
    props.activeCharacterName?.trim().split(/\s+/).pop() ?? pick('Kotone', '琴音');
  const activeShortName = getLocalizedIdolShortName(activeRoster, lang, fallbackShortName);
  const activeVoiceBase = getIdolVoiceBase(props.activeCharacterCard, settings.idolId);
  const effectiveVoice = (voiceDraft || ttsConfig.voice).trim();
  const activeVoicePresets = getVoicesForBase(
    effectiveVoice || (activeVoiceBase ?? ''),
    props.ttsVoices,
  );
  const totalVoiceCount = props.ttsVoices.length || ttsProcess?.voiceCount || 0;
  const isUnvoicedCharacter = activeVoiceBase === null && !effectiveVoice;
  const voiceBadgeOk =
    !isUnvoicedCharacter &&
    (activeVoicePresets.length > 0 ||
      Boolean(props.ttsVoices.length === 0 && ttsProcess?.hasKotoneVoice && effectiveVoice === 'kotone'));
  const voiceBadgeLabel = isUnvoicedCharacter
    ? pick(`No voice sample for ${activeShortName}`, `${activeShortName} 暂无语音样本`)
    : activeVoicePresets.length > 0
      ? pick(
          `${activeShortName} voice ready (${activeVoicePresets.length} presets)`,
          `${activeShortName} 语音已就绪（${activeVoicePresets.length} 个预设）`,
        )
      : props.ttsVoices.length === 0 && ttsProcess?.hasKotoneVoice && effectiveVoice === 'kotone'
        ? pick(`${activeShortName} voice pack detected`, `已检测到 ${activeShortName} 语音包`)
        : effectiveVoice
          ? pick(`Voice "${effectiveVoice}" not loaded`, `未加载语音“${effectiveVoice}”`)
          : pick('No voice selected', '未选择语音');
  const formatMb = (bytes: number): string => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

  const saveIrodoriConnection = async () => {
    const ok = await props.onUpdateTtsConfig({
      endpointUrl: endpointDraft,
      serverDir: serverDirDraft,
      modelFile: modelFileDraft,
      device: deviceDraft,
      model: modelDraft,
      voice: voiceDraft,
      ...(apiKeyDraft.trim() ? { apiKey: apiKeyDraft.trim() } : {}),
    });
    if (ok) {
      setApiKeyDraft('');
      await props.onRefreshTtsProcess?.();
      await props.onRefreshTtsHealth();
    }
  };

  const procState = ttsProcess?.state ?? (ttsHealth?.ok ? 'ready' : 'stopped');
  const procLabel =
    procState === 'ready'
      ? pick('Ready', '就绪')
      : procState === 'starting'
        ? pick('Starting...', '启动中...')
        : procState === 'stopping'
          ? pick('Stopping...', '停止中...')
          : procState === 'not_installed'
            ? pick('Not installed', '未安装')
            : procState === 'error'
              ? pick('Error', '错误')
              : pick('Stopped', '已停止');
  const procPillClass =
    procState === 'ready'
      ? 'is-ok'
      : procState === 'starting'
        ? 'is-starting'
        : procState === 'error'
          ? 'is-error'
          : 'is-offline';

  const currentLanguage: UiLanguage = settings.stage.language === 'zh' ? 'zh' : 'en';

  return (
    <aside
      className={`dock-card ${props.embedded ? 'dock-card--embedded' : ''}`}
      aria-label={t('tweaks.title')}
    >
      {!props.embedded && (
        <div className="drawer-header">
          <h2>{t('tweaks.title')}</h2>
          <div className="drawer-header-actions">
            <button type="button" className="btn-ghost" onClick={props.onReset}>
              {t('common.reset')}
            </button>
            <button type="button" className="btn-ghost" onClick={props.onClose}>
              {t('common.close')}
            </button>
          </div>
        </div>
      )}

      <div className="tab-strip">
        {(['stage', 'avatar', 'voice', 'agent'] as const).map((tabId) => (
          <button
            key={tabId}
            type="button"
            className={`tab-btn ${tab === tabId ? 'active' : ''}`}
            onClick={() => setTab(tabId)}
          >
            {tabId === 'stage'
              ? t('tweaks.tab.stage')
              : tabId === 'avatar'
                ? t('tweaks.tab.avatar')
                : tabId === 'voice'
                  ? t('tweaks.tab.voice')
                  : t('tweaks.tab.agent')}
          </button>
        ))}
      </div>

      <div className="drawer-body">
        {tab === 'stage' && (
          <div className="control-group">
            <label className="field-label">{t('tweaks.language')}</label>
            <div className="segmented segmented--two" role="group" aria-label={t('tweaks.language')}>
              {(
                [
                  ['en', 'English'],
                  ['zh', '简体中文'],
                ] as readonly (readonly [UiLanguage, string])[]
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  className={currentLanguage === mode ? 'active' : ''}
                  aria-pressed={currentLanguage === mode}
                  onClick={() => props.onUpdateStage({ language: mode })}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="hint-text">{t('tweaks.languageHint')}</p>

            <label className="field-label">{pick('Dorm lighting', '宿舍光照')}</label>
            <div className="segmented">
              {(['auto', 'day', 'night'] as StageConfig['lighting'][]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={settings.stage.lighting === mode ? 'active' : ''}
                  onClick={() => props.onUpdateStage({ lighting: mode })}
                >
                  {mode === 'auto'
                    ? pick('auto', t('titlebar.auto'))
                    : mode === 'day'
                      ? pick('day', t('titlebar.day'))
                      : pick('night', t('titlebar.night'))}
                </button>
              ))}
            </div>
            <p className="hint-text">
              {pick(
                'Auto uses the daytime dorm room from 06:00 to 18:59 and the nighttime room from 19:00 to 05:59.',
                '自动模式在 06:00–18:59 使用白天宿舍，在 19:00–05:59 使用夜晚宿舍。',
              )}
            </p>

            <label className="field-label">{pick('Background image', '背景图片')}</label>
            <div className="row-actions">
              <label className="btn-primary file-btn">
                {pick('Upload image', '上传图片')}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void props.onUploadWallpaper(file);
                  }}
                />
              </label>
              <button
                type="button"
                className="btn-secondary"
                onClick={() =>
                  props.onUpdate({ wallpaper: { ...settings.wallpaper, imageUrl: null } })
                }
              >
                {pick('Dorm room default', '恢复默认宿舍')}
              </button>
            </div>

            <label className="slider-row">
              <span>
                {pick(
                  `Background blur (${settings.wallpaper.blurPx}px)`,
                  `背景模糊（${settings.wallpaper.blurPx}px）`,
                )}
              </span>
              <input
                type="range"
                min={0}
                max={24}
                step={1}
                value={settings.wallpaper.blurPx}
                onChange={(e) =>
                  props.onUpdate({
                    wallpaper: { ...settings.wallpaper, blurPx: Number(e.target.value) },
                  })
                }
              />
            </label>

            <label className="slider-row">
              <span>
                {pick(
                  `Background dimming (${Math.round(settings.wallpaper.dimOpacity * 100)}%)`,
                  `背景压暗（${Math.round(settings.wallpaper.dimOpacity * 100)}%）`,
                )}
              </span>
              <input
                type="range"
                min={0}
                max={0.8}
                step={0.04}
                value={settings.wallpaper.dimOpacity}
                onChange={(e) =>
                  props.onUpdate({
                    wallpaper: { ...settings.wallpaper, dimOpacity: Number(e.target.value) },
                  })
                }
              />
            </label>

            <label className="toggle-row">
              <span>{pick('Show seconds in clock pill', '时钟胶囊显示秒数')}</span>
              <input
                type="checkbox"
                checked={settings.stage.showClockSeconds}
                onChange={(e) => props.onUpdateStage({ showClockSeconds: e.target.checked })}
              />
            </label>

            <label className="toggle-row">
              <span>{pick('Show speech bubble subtitle', '显示对话框字幕')}</span>
              <input
                type="checkbox"
                checked={settings.stage.showSubtitles}
                onChange={(e) => props.onUpdateStage({ showSubtitles: e.target.checked })}
              />
            </label>

            <label className="number-row">
              <span>
                {pick(
                  `Speech bubble hide delay (${formatBubbleDelayPreview(settings.stage.bubbleAutoHideMs, t('tweaks.immediate'), 's')})`,
                  `对话框自动隐藏延迟（${formatBubbleDelayPreview(settings.stage.bubbleAutoHideMs, t('tweaks.immediate'), '秒')}）`,
                )}
              </span>
              <span className="number-input-wrap">
                <input
                  type="number"
                  className="number-input"
                  aria-label={pick('Speech bubble hide delay (ms)', '对话框自动隐藏延迟（毫秒）')}
                  min={MIN_BUBBLE_AUTO_HIDE_MS}
                  max={MAX_BUBBLE_AUTO_HIDE_MS}
                  step={100}
                  value={bubbleDelayDraft}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setBubbleDelayDraft(raw);
                    if (raw.trim() === '') return;
                    const parsed = Number(raw);
                    if (Number.isFinite(parsed) && parsed >= MIN_BUBBLE_AUTO_HIDE_MS) {
                      props.onUpdateStage({ bubbleAutoHideMs: clampBubbleAutoHideMs(parsed) });
                    }
                  }}
                  onBlur={() => {
                    const trimmed = bubbleDelayDraft.trim();
                    if (trimmed === '') {
                      setBubbleDelayDraft(String(clampBubbleAutoHideMs(settings.stage.bubbleAutoHideMs)));
                      return;
                    }
                    const clamped = clampBubbleAutoHideMs(Number(trimmed));
                    props.onUpdateStage({ bubbleAutoHideMs: clamped });
                    setBubbleDelayDraft(String(clamped));
                  }}
                />
                <span className="number-input-unit">{pick('ms', '毫秒')}</span>
              </span>
            </label>

            <label className="toggle-row">
              <span>{pick('Show tap hint above input bar', '在输入框上方显示轻触提示')}</span>
              <input
                type="checkbox"
                checked={settings.stage.showPetHint}
                onChange={(e) => props.onUpdateStage({ showPetHint: e.target.checked })}
              />
            </label>
          </div>
        )}

        {tab === 'avatar' && (
          <div className="control-group">
            <label className="field-label">{pick('Character renderer', '角色渲染器')}</label>
            <div className="segmented segmented--two">
              <button
                type="button"
                className={settings.avatarRenderer === '3d' ? 'active' : ''}
                onClick={() => {
                  props.onClearFallback();
                  props.onUpdate({ avatarRenderer: '3d' });
                }}
              >
                {pick('3D (Gakumas)', '3D（Gakumas）')}
              </button>
              <button
                type="button"
                className={settings.avatarRenderer === '2d' ? 'active' : ''}
                onClick={() => props.onUpdate({ avatarRenderer: '2d' })}
              >
                {pick('2D (Sprite)', '2D（立绘）')}
              </button>
            </div>

            {props.rendererFallbackReason && (
              <div className="gakumas-fallback-note" role="status">
                {props.rendererFallbackReason}
              </div>
            )}

            {settings.avatarRenderer === '3d' && (
              <>
                <label className="field-label" htmlFor="gakumas-idol-select">
                  {pick(
                    `Idol (${props.gakumasCatalog.length || 16} available)`,
                    `偶像（共 ${props.gakumasCatalog.length || 16} 位）`,
                  )}
                </label>
                <select
                  id="gakumas-idol-select"
                  className="select-input"
                  value={settings.idolId}
                  onChange={(e) =>
                    props.onSelectIdol
                      ? props.onSelectIdol(e.target.value)
                      : props.onUpdate({ idolId: e.target.value, costume: 'Default' })
                  }
                >
                  {props.gakumasCatalog.length > 0
                    ? props.gakumasCatalog.map((idol) => {
                        const roster = getIdolById(idol.id);
                        const labelName = roster
                          ? getLocalizedIdolName(roster, lang, idol.name)
                          : idol.name;
                        const voiceTag =
                          roster?.voiceId === null
                            ? pick('no voice sample', '无语音样本')
                            : roster?.voiceId
                              ? pick('voice ready', '语音就绪')
                              : pick('custom', '自定义');
                        return (
                          <option key={idol.id} value={idol.id}>
                            {pick(
                              `${labelName} (${idol.id}) - ${idol.costumes.length} outfits · ${voiceTag}`,
                              `${labelName} (${idol.id}) - ${idol.costumes.length} 套服装 · ${voiceTag}`,
                            )}
                          </option>
                        );
                      })
                    : IDOL_ROSTER.map((roster) => (
                        <option key={roster.idolId} value={roster.idolId}>
                          {getLocalizedIdolName(roster, lang)} ({roster.idolId}) ·{' '}
                          {roster.voiceId
                            ? pick('voice ready', '语音就绪')
                            : pick('no voice sample', '无语音样本')}
                        </option>
                      ))}
                </select>
                <p className="hint-text">
                  {pick(
                    'Switching idol also switches the character card, chat history, and TTS voice.',
                    '切换偶像会同步切换角色卡、聊天记录与 TTS 语音。',
                  )}
                </p>
                {activeVoiceBase === null && (
                  <p className="hint-text">
                    {lang === 'zh' ? (
                      <>
                        未内置 {activeShortName} 的本地语音样本。请先添加{' '}
                        <code>.voice.gguf</code> 预设或在“语音”标签页中选择语音，此前语音播报将保持暂停。
                      </>
                    ) : (
                      <>
                        No local voice sample is bundled for {activeShortName}. Speech stays paused
                        until you add a <code>.voice.gguf</code> preset or pick a voice in the Voice
                        tab.
                      </>
                    )}
                  </p>
                )}

                {selectedIdol && !selectedIdol.hasDedicatedVisemes && (
                  <p className="hint-text">
                    {pick(
                      'Lip-sync uses fallback mouth morph profiles for this idol. Only Fujita Kotone has explicit A/I/U/E/O visemes in the upstream catalog.',
                      '该偶像使用通用口型同步方案。上游模型目录中仅藤田琴音带有专属 A/I/U/E/O 口型预设。',
                    )}
                  </p>
                )}

                <label className="field-label" htmlFor="gakumas-costume-select">
                  {pick(
                    `Outfit (${selectedIdol?.costumes.length ?? 1})`,
                    `服装（${selectedIdol?.costumes.length ?? 1}）`,
                  )}
                </label>
                <select
                  id="gakumas-costume-select"
                  className="select-input"
                  value={settings.costume}
                  onChange={(e) => props.onUpdate({ costume: e.target.value })}
                >
                  {selectedIdol ? (
                    selectedIdol.costumes.map((outfit) => (
                      <option key={outfit.id} value={outfit.id}>
                        {outfit.label}
                      </option>
                    ))
                  ) : (
                    <option value={settings.costume}>{settings.costume}</option>
                  )}
                </select>

                <label className="field-label">{pick('3D texture quality', '3D 贴图画质')}</label>
                <div className="segmented segmented--two">
                  <button
                    type="button"
                    className={settings.rendererQuality === 'high' ? 'active' : ''}
                    onClick={() => props.onUpdate({ rendererQuality: 'high' })}
                  >
                    {pick('High (2K)', '高画质 (2K)')}
                  </button>
                  <button
                    type="button"
                    className={settings.rendererQuality === 'balanced' ? 'active' : ''}
                    onClick={() => props.onUpdate({ rendererQuality: 'balanced' })}
                  >
                    {pick('Balanced (1K)', '均衡 (1K)')}
                  </button>
                </div>

                <div className="row-actions" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                  <label className="field-label" style={{ margin: 0 }}>
                    {pick(
                      `Preview motion cue (${allowedCues.length} in-character)`,
                      `预览动作（${allowedCues.length} 个符合人设）`,
                    )}
                  </label>
                  <button
                    type="button"
                    className="btn-ghost"
                    style={{ fontSize: '12px', padding: '2px 8px' }}
                    onClick={() => setShowAllCues((v) => !v)}
                  >
                    {showAllCues
                      ? pick('In-character only', '仅显示人设动作')
                      : pick(
                          `Show all (${COMPANION_CUE_IDS.length})`,
                          `显示全部（${COMPANION_CUE_IDS.length}）`,
                        )}
                  </button>
                </div>
                <div className="cue-preview-grid">
                  {visibleCues.map((cue) => (
                    <button
                      key={cue}
                      type="button"
                      className="btn-secondary cue-preview-btn"
                      onClick={() => props.onTriggerCue(cue)}
                    >
                      {getLocalizedCueLabel(cue, lang)}
                    </button>
                  ))}
                </div>

                <label className="field-label">{pick('3D asset cache', '3D 资源缓存')}</label>
                <div className="gakumas-cache-box">
                  {props.gakumasCache ? (
                    <>
                      <div className="gakumas-cache-row">
                        <span>{pick('Stored on disk', '本地已缓存')}</span>
                        <strong>
                          {pick(
                            `${formatMb(props.gakumasCache.totalBytes)} (${props.gakumasCache.fileCount} files)`,
                            `${formatMb(props.gakumasCache.totalBytes)}（${props.gakumasCache.fileCount} 个文件）`,
                          )}
                        </strong>
                      </div>
                      <div className="gakumas-cache-row">
                        <span>
                          {pick(`Starter pack (${activeShortName})`, `初始资源包（${activeShortName}）`)}
                        </span>
                        <span>
                          {props.gakumasCache.starterCachedFiles}/
                          {props.gakumasCache.starterTotalFiles} (
                          {formatMb(props.gakumasCache.starterCachedBytes)} /{' '}
                          {formatMb(props.gakumasCache.starterTotalBytes)})
                        </span>
                      </div>
                      <div className="gakumas-cache-bar" aria-hidden="true">
                        <div
                          className="gakumas-cache-fill"
                          style={{
                            width: `${
                              props.gakumasCache.starterTotalBytes > 0
                                ? Math.min(
                                    100,
                                    Math.round(
                                      (props.gakumasCache.starterCachedBytes /
                                        props.gakumasCache.starterTotalBytes) *
                                        100,
                                    ),
                                  )
                                : 0
                            }%`,
                          }}
                        />
                      </div>
                      {props.gakumasCache.prefetching && (
                        <p className="hint-text">
                          {pick(
                            `Downloading starter pack (${props.gakumasCache.prefetchDone}/${props.gakumasCache.prefetchTotal})...`,
                            `正在下载初始资源包（${props.gakumasCache.prefetchDone}/${props.gakumasCache.prefetchTotal}）...`,
                          )}
                        </p>
                      )}
                      {props.gakumasCache.prefetchError && (
                        <div className="tts-error-box">{props.gakumasCache.prefetchError}</div>
                      )}
                    </>
                  ) : (
                    <p className="hint-text">{pick('Cache status unavailable.', '无法获取缓存状态。')}</p>
                  )}
                  <div className="row-actions">
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={
                        props.gakumasCacheBusy ||
                        Boolean(props.gakumasCache?.prefetching) ||
                        Boolean(props.gakumasCache?.starterReady)
                      }
                      onClick={() => void props.onPrefetchGakumasStarter()}
                    >
                      {props.gakumasCache?.starterReady
                        ? pick('Starter cached', '已缓存初始包')
                        : props.gakumasCache?.prefetching
                          ? pick('Downloading...', '下载中...')
                          : pick('Download starter pack', '下载初始资源包')}
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={props.gakumasCacheBusy || Boolean(props.gakumasCache?.prefetching)}
                      onClick={() => void props.onClearGakumasCache()}
                    >
                      {pick('Clear cache', '清除缓存')}
                    </button>
                  </div>
                </div>
              </>
            )}

            <label className="field-label">
              {settings.avatarRenderer === '3d'
                ? pick('2D fallback cutout (PNG or WebP)', '2D 备用立绘（PNG 或 WebP）')
                : pick('Character cutout (transparent PNG or WebP)', '角色立绘（透明 PNG 或 WebP）')}
            </label>
            <div className="row-actions">
              <label className="btn-primary file-btn">
                {pick('Replace PNG', '替换图片')}
                <input
                  type="file"
                  accept="image/png,image/webp"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void props.onUploadAvatar(file);
                  }}
                />
              </label>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => props.onUpdate({ avatarUrl: DEFAULT_KOTONE_AVATAR_URL })}
              >
                {pick('Kotone default', '琴音默认立绘')}
              </button>
            </div>

            <label className="slider-row">
              <span>
                {pick(
                  `Scale (${settings.avatarTransform.scale.toFixed(2)}x)`,
                  `缩放（${settings.avatarTransform.scale.toFixed(2)}x）`,
                )}
              </span>
              <input
                type="range"
                min={0.6}
                max={1.5}
                step={0.02}
                value={settings.avatarTransform.scale}
                onChange={(e) =>
                  props.onUpdate({
                    avatarTransform: {
                      ...settings.avatarTransform,
                      scale: Number(e.target.value),
                    },
                  })
                }
              />
            </label>

            <label className="slider-row">
              <span>
                {pick(
                  `Horizontal offset (${settings.avatarTransform.offsetX}px)`,
                  `水平偏移（${settings.avatarTransform.offsetX}px）`,
                )}
              </span>
              <input
                type="range"
                min={-260}
                max={260}
                step={4}
                value={settings.avatarTransform.offsetX}
                onChange={(e) =>
                  props.onUpdate({
                    avatarTransform: {
                      ...settings.avatarTransform,
                      offsetX: Number(e.target.value),
                    },
                  })
                }
              />
            </label>

            <label className="slider-row">
              <span>
                {pick(
                  `Vertical offset (${settings.avatarTransform.offsetY}px)`,
                  `垂直偏移（${settings.avatarTransform.offsetY}px）`,
                )}
              </span>
              <input
                type="range"
                min={-160}
                max={180}
                step={4}
                value={settings.avatarTransform.offsetY}
                onChange={(e) =>
                  props.onUpdate({
                    avatarTransform: {
                      ...settings.avatarTransform,
                      offsetY: Number(e.target.value),
                    },
                  })
                }
              />
            </label>

            <label className="slider-row">
              <span>
                {pick(
                  `Talk bounce (${settings.avatarTransform.bounceIntensity.toFixed(2)}x)`,
                  `说话弹跳幅度（${settings.avatarTransform.bounceIntensity.toFixed(2)}x）`,
                )}
              </span>
              <input
                type="range"
                min={0}
                max={2}
                step={0.1}
                value={settings.avatarTransform.bounceIntensity}
                onChange={(e) =>
                  props.onUpdate({
                    avatarTransform: {
                      ...settings.avatarTransform,
                      bounceIntensity: Number(e.target.value),
                    },
                  })
                }
              />
            </label>

            <label className="slider-row">
              <span>
                {pick(
                  `Aura glow (${Math.round(settings.avatarTransform.auraIntensity * 100)}%)`,
                  `角色光晕强度（${Math.round(settings.avatarTransform.auraIntensity * 100)}%）`,
                )}
              </span>
              <input
                type="range"
                min={0}
                max={1.4}
                step={0.05}
                value={settings.avatarTransform.auraIntensity}
                onChange={(e) =>
                  props.onUpdate({
                    avatarTransform: {
                      ...settings.avatarTransform,
                      auraIntensity: Number(e.target.value),
                    },
                  })
                }
              />
            </label>

            <label className="field-label">{pick('Preview mood', '预览表情')}</label>
            <div className="chip-grid">
              {MOODS.map((mood) => (
                <button
                  key={mood}
                  type="button"
                  className="btn-secondary"
                  onClick={() => props.onPreviewMood(mood)}
                >
                  {getLocalizedMoodLabel(mood, lang)}
                </button>
              ))}
            </div>
          </div>
        )}

        {tab === 'voice' && (
          <div className="control-group">
            <label className="field-label">{pick('Companion voice engine', '角色语音引擎')}</label>
            <div className="segmented segmented--two">
              {(
                [
                  ['irodori_http', 'Irodori-TTS'],
                  ['off', pick('Off', '关闭')],
                ] as readonly (readonly [TtsProvider, string])[]
              ).map(([provider, label]) => (
                <button
                  key={provider}
                  type="button"
                  className={ttsConfig.provider === provider ? 'active' : ''}
                  onClick={() => void props.onUpdateTtsConfig({ provider })}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="hint-text">
              {pick(
                'Voice applies only to the active character. Gemini Assistant always stays silent.',
                '语音仅用于当前角色，Gemini 助手始终保持静默。',
              )}
            </p>

            {props.ttsError && <div className="tts-error-box">{props.ttsError}</div>}

            {ttsConfig.provider === 'irodori_http' && (
              <div className="tts-section">
                <div className="tts-health-row">
                  <span className={`tts-health-pill ${procPillClass}`}>{procLabel}</span>
                  <span className="hint-text tts-health-detail">
                    {ttsProcess?.servedModelId
                      ? totalVoiceCount > 0
                        ? pick(
                            `${ttsProcess.servedModelId} · ${totalVoiceCount} voice presets loaded`,
                            `${ttsProcess.servedModelId} · 已加载 ${totalVoiceCount} 个语音预设`,
                          )
                        : ttsProcess.servedModelId
                      : ttsProcess?.lastError ??
                        ttsHealth?.detail ??
                        pick('Not checked yet.', '尚未检查。')}
                  </span>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={props.ttsBusy}
                    onClick={() => {
                      void props.onRefreshTtsProcess?.();
                      void props.onRefreshTtsHealth();
                    }}
                  >
                    {pick('Check', '检查')}
                  </button>
                </div>

                {ttsProcess && (
                  <div className="row-actions">
                    <span className={`tts-voice-badge ${voiceBadgeOk ? 'is-ok' : ''}`}>
                      {voiceBadgeLabel}
                    </span>
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={props.ttsBusy || !ttsProcess.installed || procState === 'starting' || procState === 'ready'}
                      onClick={() => void props.onStartTtsServer?.()}
                    >
                      {pick('Start', '启动')}
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={props.ttsBusy || procState === 'stopped' || procState === 'not_installed'}
                      onClick={() => void props.onStopTtsServer?.()}
                    >
                      {t('common.stop')}
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={props.ttsBusy || !ttsProcess.installed}
                      onClick={() => void props.onRestartTtsServer?.()}
                    >
                      {pick('Restart', '重启')}
                    </button>
                  </div>
                )}

                <label className="field-label">{pick('Local runtime backend', '本地运行后端')}</label>
                <div className="segmented segmented--two">
                  {(
                    [
                      ['speech_cpp', 'speech.cpp (GGUF)'],
                      ['irodori_server', pick('Python server', 'Python 服务')],
                    ] as readonly (readonly [TtsBackend, string])[]
                  ).map(([backend, label]) => (
                    <button
                      key={backend}
                      type="button"
                      className={ttsConfig.backend === backend ? 'active' : ''}
                      onClick={() =>
                        void props.onUpdateTtsConfig({
                          backend,
                          model: backend === 'speech_cpp' ? 'Irodori-TTS-v5-Small' : 'irodori-tts',
                        })
                      }
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <label className="toggle-row">
                  <div>
                    <strong>{pick('Auto-start with AntigravitySpace', '随 AntigravitySpace 自动启动')}</strong>
                    <span className="toggle-sub">
                      {pick(
                        'Launch the bundled local engine on startup and stop it on exit',
                        '启动时自动运行内置本地语音引擎，退出时自动停止',
                      )}
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={ttsConfig.autoStart}
                    onChange={(e) =>
                      void props.onUpdateTtsConfig({ autoStart: e.target.checked })
                    }
                  />
                </label>

                <label className="field-label">{pick('Engine folder', '引擎目录')}</label>
                <input
                  type="text"
                  className="text-input"
                  value={serverDirDraft}
                  placeholder={pick(
                    'resources\\speech-cpp',
                    'resources\\speech-cpp',
                  )}
                  onChange={(e) => setServerDirDraft(e.target.value)}
                />

                {ttsConfig.backend === 'speech_cpp' && (
                  <>
                    <div className="two-col">
                      <div>
                        <label className="field-label">{pick('GGUF model file', 'GGUF 模型文件')}</label>
                        {ttsProcess && ttsProcess.availableModels.length > 0 ? (
                          <select
                            className="select-input"
                            value={modelFileDraft}
                            onChange={(e) => setModelFileDraft(e.target.value)}
                          >
                            {ttsProcess.availableModels.map((m) => (
                              <option key={m} value={m}>
                                {m}
                              </option>
                            ))}
                            {!ttsProcess.availableModels.includes(modelFileDraft) && modelFileDraft && (
                              <option value={modelFileDraft}>{modelFileDraft}</option>
                            )}
                          </select>
                        ) : (
                          <input
                            type="text"
                            className="text-input"
                            value={modelFileDraft}
                            placeholder="Irodori-TTS-1.3B-v5-F16.gguf"
                            onChange={(e) => setModelFileDraft(e.target.value)}
                          />
                        )}
                      </div>
                      <div>
                        <label className="field-label">{pick('Compute device', '计算设备')}</label>
                        <select
                          className="select-input"
                          value={deviceDraft}
                          onChange={(e) => setDeviceDraft(e.target.value)}
                        >
                          <option value="auto">{pick('Auto (first GPU)', '自动（首个 GPU）')}</option>
                          <option value="Vulkan0">Vulkan0 (RTX 5080)</option>
                          <option value="Vulkan1">Vulkan1 (AMD iGPU)</option>
                          <option value="cpu">{pick('CPU only (0 VRAM)', '仅 CPU（0 显存占用）')}</option>
                        </select>
                      </div>
                    </div>

                    <label className="slider-row">
                      <span>
                        {pick(
                          `Sampling steps (${ttsConfig.steps}, RF v5 only)`,
                          `采样步数（${ttsConfig.steps}，仅 RF v5 有效）`,
                        )}
                      </span>
                      <input
                        type="range"
                        min={8}
                        max={80}
                        step={2}
                        value={ttsConfig.steps}
                        onChange={(e) =>
                          void props.onUpdateTtsConfig({ steps: Number(e.target.value) })
                        }
                      />
                    </label>
                    <p className="hint-text">
                      {pick(
                        "Default T2 tuning uses 64 steps with alternating CFG (2.4/3.6/2.5/2.5), truncation 0.85, and keep_tail for clean, smooth voice output. Drop to 16-32 steps if you prefer faster replies.",
                        '默认 T2 调优使用 64 步、alternating 交替 CFG（2.4/3.6/2.5/2.5）、截断系数 0.85 与 keep_tail，可大幅减少电音并保留尾音。如需更快响应可降至 16-32 步。',
                      )}
                    </p>

                    <details className="tts-tuning-details">
                      <summary>
                        {pick(
                          `Synthesis tuning (${ttsConfig.cfgGuidanceMode}, CFG ${ttsConfig.cfgScaleText.toFixed(1)}/${ttsConfig.cfgScaleSpeaker.toFixed(1)}/${ttsConfig.cfgScaleInstructions.toFixed(1)}/${ttsConfig.cfgScaleTag.toFixed(1)}, trunc ${ttsConfig.truncationFactor.toFixed(2)})`,
                          `高级合成参数（${ttsConfig.cfgGuidanceMode}，CFG ${ttsConfig.cfgScaleText.toFixed(1)}/${ttsConfig.cfgScaleSpeaker.toFixed(1)}/${ttsConfig.cfgScaleInstructions.toFixed(1)}/${ttsConfig.cfgScaleTag.toFixed(1)}，截断 ${ttsConfig.truncationFactor.toFixed(2)}）`,
                        )}
                      </summary>
                      <div className="tts-tuning-body">
                        <label className="field-label">{pick('CFG guidance mode', 'CFG 引导模式')}</label>
                        <select
                          className="select-input"
                          value={ttsConfig.cfgGuidanceMode}
                          onChange={(e) =>
                            void props.onUpdateTtsConfig({
                              cfgGuidanceMode: e.target.value as TtsCfgGuidanceMode,
                            })
                          }
                        >
                          <option value="alternating">
                            {pick('alternating (T2 recommended, smoother)', 'alternating（T2 推荐，更顺滑少电音）')}
                          </option>
                          <option value="independent">
                            {pick('independent (model stock default)', 'independent（模型原始默认）')}
                          </option>
                        </select>

                        <label className="slider-row">
                          <span>
                            {pick(
                              `Text CFG (${ttsConfig.cfgScaleText.toFixed(1)})`,
                              `文本 CFG（${ttsConfig.cfgScaleText.toFixed(1)}）`,
                            )}
                          </span>
                          <input
                            type="range"
                            min={0}
                            max={6}
                            step={0.1}
                            value={ttsConfig.cfgScaleText}
                            onChange={(e) =>
                              void props.onUpdateTtsConfig({ cfgScaleText: Number(e.target.value) })
                            }
                          />
                        </label>

                        <label className="slider-row">
                          <span>
                            {pick(
                              `Speaker CFG (${ttsConfig.cfgScaleSpeaker.toFixed(1)})`,
                              `音色 CFG（${ttsConfig.cfgScaleSpeaker.toFixed(1)}）`,
                            )}
                          </span>
                          <input
                            type="range"
                            min={0}
                            max={8}
                            step={0.1}
                            value={ttsConfig.cfgScaleSpeaker}
                            onChange={(e) =>
                              void props.onUpdateTtsConfig({
                                cfgScaleSpeaker: Number(e.target.value),
                              })
                            }
                          />
                        </label>

                        <label className="slider-row">
                          <span>
                            {pick(
                              `Instructions CFG (${ttsConfig.cfgScaleInstructions.toFixed(1)})`,
                              `风格指令 CFG（${ttsConfig.cfgScaleInstructions.toFixed(1)}）`,
                            )}
                          </span>
                          <input
                            type="range"
                            min={0}
                            max={8}
                            step={0.1}
                            value={ttsConfig.cfgScaleInstructions}
                            onChange={(e) =>
                              void props.onUpdateTtsConfig({
                                cfgScaleInstructions: Number(e.target.value),
                              })
                            }
                          />
                        </label>

                        <label className="slider-row">
                          <span>
                            {pick(
                              `Tag CFG (${ttsConfig.cfgScaleTag.toFixed(1)})`,
                              `情绪标签 CFG（${ttsConfig.cfgScaleTag.toFixed(1)}）`,
                            )}
                          </span>
                          <input
                            type="range"
                            min={0}
                            max={8}
                            step={0.1}
                            value={ttsConfig.cfgScaleTag}
                            onChange={(e) =>
                              void props.onUpdateTtsConfig({ cfgScaleTag: Number(e.target.value) })
                            }
                          />
                        </label>

                        <label className="slider-row">
                          <span>
                            {pick(
                              `Truncation factor (${ttsConfig.truncationFactor.toFixed(2)})`,
                              `噪声截断系数（${ttsConfig.truncationFactor.toFixed(2)}）`,
                            )}
                          </span>
                          <input
                            type="range"
                            min={0.5}
                            max={1.2}
                            step={0.05}
                            value={ttsConfig.truncationFactor}
                            onChange={(e) =>
                              void props.onUpdateTtsConfig({
                                truncationFactor: Number(e.target.value),
                              })
                            }
                          />
                        </label>

                        <label className="toggle-row">
                          <div>
                            <strong>{pick('Keep trailing tail (keep_tail)', '保留句尾尾音（keep_tail）')}</strong>
                            <span className="toggle-sub">
                              {pick(
                                'Avoids cutting off soft breathy sentence endings',
                                '防止截断轻声气声或句尾尾音',
                              )}
                            </span>
                          </div>
                          <input
                            type="checkbox"
                            checked={ttsConfig.keepTail}
                            onChange={(e) =>
                              void props.onUpdateTtsConfig({ keepTail: e.target.checked })
                            }
                          />
                        </label>

                        <div className="row-actions">
                          <button
                            type="button"
                            className="btn-secondary"
                            disabled={props.ttsBusy}
                            onClick={() =>
                              void props.onUpdateTtsConfig({
                                steps: DEFAULT_TTS_TUNING.steps,
                                cfgGuidanceMode: DEFAULT_TTS_TUNING.cfgGuidanceMode,
                                cfgScaleText: DEFAULT_TTS_TUNING.cfgScaleText,
                                cfgScaleSpeaker: DEFAULT_TTS_TUNING.cfgScaleSpeaker,
                                cfgScaleInstructions: DEFAULT_TTS_TUNING.cfgScaleInstructions,
                                cfgScaleTag: DEFAULT_TTS_TUNING.cfgScaleTag,
                                truncationFactor: DEFAULT_TTS_TUNING.truncationFactor,
                                keepTail: DEFAULT_TTS_TUNING.keepTail,
                              })
                            }
                          >
                            {pick('Reset to T2 defaults', '恢复 T2 默认参数')}
                          </button>
                        </div>
                      </div>
                    </details>
                  </>
                )}

                <label className="field-label">{pick('Loopback server URL', '本地回环服务地址')}</label>
                <input
                  type="url"
                  className="text-input"
                  value={endpointDraft}
                  placeholder="http://127.0.0.1:8088"
                  onChange={(e) => setEndpointDraft(e.target.value)}
                />
                <p className="hint-text">
                  {pick(
                    'Only 127.0.0.1, localhost, or [::1] http:// URLs are allowed. See docs/irodori-tts-setup.md.',
                    '仅允许 127.0.0.1、localhost 或 [::1] 的 http:// 地址。详见 docs/irodori-tts-setup.md。',
                  )}
                </p>

                <div className="two-col">
                  <div>
                    <label className="field-label" htmlFor="tts-voice-id-input">
                      {pick('Voice ID', '语音 ID')}
                    </label>
                    {props.ttsVoices.length > 0 ? (
                      <select
                        id="tts-voice-id-input"
                        className="select-input"
                        value={voiceDraft}
                        onChange={(e) => setVoiceDraft(e.target.value)}
                      >
                        <option value="">
                          {pick('No voice (silent for this character)', '无语音（该角色静默）')}
                        </option>
                        {props.ttsVoices.map((v) => {
                          const isBase = getIdolByVoiceId(v)?.voiceId === v;
                          return (
                            <option key={v} value={v}>
                              {isBase ? pick(`${v} (auto emotion)`, `${v}（自动情感）`) : v}
                            </option>
                          );
                        })}
                        {!props.ttsVoices.includes(voiceDraft) && voiceDraft && (
                          <option value={voiceDraft}>{voiceDraft}</option>
                        )}
                      </select>
                    ) : (
                      <input
                        id="tts-voice-id-input"
                        type="text"
                        className="text-input"
                        value={voiceDraft}
                        placeholder={
                          isUnvoicedCharacter ? pick('No voice assigned', '未分配语音') : 'kotone'
                        }
                        onChange={(e) => setVoiceDraft(e.target.value)}
                      />
                    )}
                  </div>
                  <div>
                    <label className="field-label">{pick('Model', '模型')}</label>
                    <input
                      type="text"
                      className="text-input"
                      value={modelDraft}
                      placeholder="irodori-tts"
                      onChange={(e) => setModelDraft(e.target.value)}
                    />
                  </div>
                </div>

                <div className="row-actions">
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={props.ttsBusy}
                    onClick={() => void props.onRefreshTtsVoices()}
                  >
                    {pick('Refresh voices', '刷新语音')}
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={props.ttsBusy}
                    onClick={() => void saveIrodoriConnection()}
                  >
                    {pick('Save TTS settings', '保存语音设置')}
                  </button>
                </div>

                <label className="slider-row">
                  <span>
                    {pick(`Speed (${ttsConfig.speed.toFixed(2)}x)`, `语速（${ttsConfig.speed.toFixed(2)}x）`)}
                  </span>
                  <input
                    type="range"
                    min={0.5}
                    max={2.0}
                    step={0.05}
                    value={ttsConfig.speed}
                    onChange={(e) =>
                      void props.onUpdateTtsConfig({ speed: Number(e.target.value) })
                    }
                  />
                </label>

                <label className="toggle-row">
                  <div>
                    <strong>{pick('Stream SSE audio chunks', '流式 SSE 音频分块')}</strong>
                    <span className="toggle-sub">
                      {pick(
                        'Play each synthesized sentence as soon as it arrives',
                        '每合成一句即刻播放，降低等待延迟',
                      )}
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={ttsConfig.streamSse}
                    onChange={(e) =>
                      void props.onUpdateTtsConfig({ streamSse: e.target.checked })
                    }
                  />
                </label>

                <label className="field-label">
                  {pick('Optional API key', '可选 API 密钥')}{' '}
                  {ttsConfig.hasApiKey
                    ? pick('(saved encrypted)', '（已加密保存）')
                    : pick('(none)', '（未设置）')}
                </label>
                <div className="row-actions">
                  <input
                    type="password"
                    className="text-input tts-key-input"
                    value={apiKeyDraft}
                    placeholder={
                      ttsConfig.hasApiKey
                        ? pick('Enter new key to replace', '输入新密钥以替换')
                        : pick('Optional bearer key', '可选 Bearer 密钥')
                    }
                    onChange={(e) => setApiKeyDraft(e.target.value)}
                  />
                  {ttsConfig.hasApiKey && (
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => void props.onUpdateTtsConfig({ clearApiKey: true })}
                    >
                      {pick('Clear', '清除')}
                    </button>
                  )}
                </div>

                <div className="row-actions">
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={props.ttsBusy || !voiceDraft.trim()}
                    onClick={() => {
                      void (async () => {
                        const targetVoice = voiceDraft.trim();
                        if (!targetVoice) return;
                        if (targetVoice !== ttsConfig.voice) {
                          const saved = await props.onUpdateTtsConfig({ voice: targetVoice });
                          if (!saved) return;
                        }
                        const address = activeRoster?.userAddress ?? 'プロデューサー';
                        const greeting = (props.activeCharacterCard?.firstMessage ?? '')
                          .replace(/\{\{\s*user\s*\}\}/gi, address)
                          .trim();
                        const sample = greeting
                          ? `[cheerful]${greeting}`
                          : `[cheerful, animated]おはよう、${address}！今日もよろしくね！`;
                        props.onTestVoice(
                          sample,
                          pick(`${activeShortName} voice test`, `${activeShortName} 语音测试`),
                          {
                            styleCaption: '明るく自然なあいさつの話し方。',
                            voice: resolveVoiceForEmotion(targetVoice, 'happy', 'glad', props.ttsVoices),
                          },
                        );
                      })();
                    }}
                  >
                    {pick('Test Japanese voice', '测试日语语音')}
                  </button>
                </div>

                {ttsProcess && ttsProcess.logs.length > 0 && (
                  <details className="tts-logs-details">
                    <summary>
                      {pick(
                        `Engine logs (${ttsProcess.logs.length} lines)`,
                        `引擎日志（${ttsProcess.logs.length} 行）`,
                      )}
                    </summary>
                    <pre className="tts-logs-pre">{ttsProcess.logs.join('\n')}</pre>
                  </details>
                )}
              </div>
            )}

            <label className="slider-row">
              <span>
                {pick(
                  `Volume (${Math.round(settings.voice.volume * 100)}%)`,
                  `音量（${Math.round(settings.voice.volume * 100)}%）`,
                )}
              </span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.voice.volume}
                onChange={(e) => {
                  const volume = Number(e.target.value);
                  props.onUpdate({ voice: { ...settings.voice, volume } });
                  void props.onUpdateTtsConfig({ volume });
                }}
              />
            </label>
          </div>
        )}

        {tab === 'agent' && (
          <div className="control-group">
            <div className="tts-section">
              <label className="field-label" htmlFor="gemini-model-select">
                {pick('Gemini Assistant (silent)', 'Gemini 助手（静默）')}
              </label>
              <select
                id="gemini-model-select"
                aria-label={pick('Gemini Assistant model', 'Gemini 助手模型')}
                className="select-input"
                value={props.currentModel}
                onChange={(e) => props.onSetModel(e.target.value)}
              >
                {ensureModelOptions(props.models, props.currentModel).map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.name}
                  </option>
                ))}
              </select>

              <label className="field-label" htmlFor="gemini-thought-select">
                {pick('Thinking level', '思考深度')}
              </label>
              <select
                id="gemini-thought-select"
                aria-label={pick('Gemini Assistant thinking level', 'Gemini 助手思考深度')}
                className="select-input"
                value={props.currentThoughtLevel}
                onChange={(e) => props.onSetThoughtLevel(e.target.value)}
              >
                {ensureModelOptions(props.thoughtLevels, props.currentThoughtLevel).map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="tts-section">
              <label className="field-label" htmlFor="companion-model-select">
                {pick('Character chat (all characters)', '角色聊天（全部角色）')}
              </label>
              <select
                id="companion-model-select"
                aria-label={pick('Character chat model', '角色聊天模型')}
                className="select-input"
                value={props.companionModel?.trim() || DEFAULT_AGENT_MODEL}
                onChange={(e) => props.onSetCompanionModel?.(e.target.value)}
              >
                {ensureModelOptions(
                  props.models,
                  props.companionModel?.trim() || DEFAULT_AGENT_MODEL,
                ).map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.name}
                  </option>
                ))}
              </select>

              <label className="field-label" htmlFor="companion-thought-select">
                {pick('Thinking level', '思考深度')}
              </label>
              <select
                id="companion-thought-select"
                aria-label={pick('Character chat thinking level', '角色聊天思考深度')}
                className="select-input"
                value={props.companionThoughtLevel?.trim() || DEFAULT_THOUGHT_LEVEL}
                onChange={(e) => props.onSetCompanionThoughtLevel?.(e.target.value)}
              >
                {ensureModelOptions(
                  props.thoughtLevels,
                  props.companionThoughtLevel?.trim() || DEFAULT_THOUGHT_LEVEL,
                ).map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.name}
                  </option>
                ))}
              </select>
              <p className="hint-text">
                {pick(
                  'Both model choices are saved across restarts and session rotations.',
                  '两项模型设置都会在重启与会话轮换后持久保留。',
                )}
              </p>
            </div>

            <div className="tts-section">
              <label className="field-label">{pick('Local permissions', '本地权限')}</label>
              <label className="toggle-row">
                <div>
                  <strong>{pick('Gemini turbo local permissions', 'Gemini 极速本地权限')}</strong>
                  <span className="toggle-sub">
                    {pick(
                      'Auto-approve all local tools, files, commands, and Workspace requests for Gemini',
                      '自动批准 Gemini 的所有本地工具、文件、命令及 Workspace 请求',
                    )}
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={props.channelPermissions.geminiTurbo}
                  onChange={(e) =>
                    props.onUpdateChannelPermissions({ geminiTurbo: e.target.checked })
                  }
                />
              </label>

              <label className="toggle-row">
                <div>
                  <strong>
                    {pick('Character chat turbo local permissions', '角色聊天极速本地权限')}
                  </strong>
                  <span className="toggle-sub">
                    {pick(
                      'Auto-approve all local tools, files, commands, and Workspace requests for the active character chat',
                      '自动批准当前角色聊天的所有本地工具、文件、命令及 Workspace 请求',
                    )}
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={props.channelPermissions.companionTurbo}
                  onChange={(e) =>
                    props.onUpdateChannelPermissions({ companionTurbo: e.target.checked })
                  }
                />
              </label>

              {(props.channelPermissions.geminiTurbo || props.channelPermissions.companionTurbo) && (
                <p className="permission-turbo-warn">
                  {pick(
                    'Turbo mode skips confirmation prompts for the enabled channel. Turn it off anytime to return to per-action prompts.',
                    '极速模式会跳过已开启频道的确认弹窗。随时关闭即可恢复逐项确认。',
                  )}
                </p>
              )}
              <p className="hint-text">
                {pick(
                  'When off, Daily Space, Automations, and read-only Workspace lookups are approved automatically and other actions ask first.',
                  '关闭时，Daily Space、自动化及只读 Workspace 查询会自动批准，其他操作将先询问确认。',
                )}
              </p>
            </div>

            <div className="row-actions">
              <button type="button" className="btn-primary" onClick={props.onNewSession}>
                {pick('New conversation', '新对话')}
              </button>
              {props.onOpenCompanionHistory && (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={props.onOpenCompanionHistory}
                >
                  {pick('Character chat history', '角色聊天记录')}
                </button>
              )}
              {props.onOpenReminders && (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={props.onOpenReminders}
                >
                  {t('notif.title')}
                </button>
              )}
              {props.canLogout && (
                <button type="button" className="btn-secondary" onClick={props.onLogout}>
                  {pick('Sign out', '退出登录')}
                </button>
              )}
            </div>

            <label className="field-label">{pick('Recent Gemini sessions', '最近的 Gemini 会话')}</label>
            <div className="session-list">
              {props.sessions.length === 0 ? (
                <p className="hint-text">
                  {pick(
                    'No previous CLI sessions found in this folder.',
                    '此目录下未找到历史 CLI 会话。',
                  )}
                </p>
              ) : (
                props.sessions.map((s) => (
                  <button
                    key={s.sessionId}
                    type="button"
                    className={`session-item ${s.sessionId === props.sessionId ? 'active' : ''}`}
                    onClick={() => props.onLoadSession(s.sessionId)}
                  >
                    <span className="session-title">{s.title}</span>
                    <span className="session-id">{s.sessionId.slice(0, 8)}</span>
                  </button>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
