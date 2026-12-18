import { useEffect, useState } from 'react';
import {
  COMPANION_CUE_IDS,
  CUE_LABELS,
  DEFAULT_AGENT_MODEL,
  DEFAULT_THOUGHT_LEVEL,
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
  type TtsHealth,
  type TtsProvider,
} from '@antigravity-space/shared';
import type { GakumasIdolOption } from '../avatar/AvatarAdapter.js';
import { DEFAULT_KOTONE_AVATAR_URL } from '../avatar/SpriteAvatarAdapter.js';
import type {
  CompanionSettings,
  GakumasCacheStats,
  TtsConfigPatch,
} from '../hooks/useCompanion.js';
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

function formatBubbleDelayPreview(ms: number): string {
  if (ms <= 0) return 'Immediate';
  const secs = ms / 1000;
  return Number.isInteger(secs) ? `${secs.toFixed(1)}s` : `${Number(secs.toFixed(3))}s`;
}

export function TweakPanel(props: TweakPanelProps) {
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
  const activeShortName =
    activeRoster?.shortName ??
    props.activeCharacterName?.trim().split(/\s+/).pop() ??
    'Kotone';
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
    ? `No voice sample for ${activeShortName}`
    : activeVoicePresets.length > 0
      ? `${activeShortName} voice ready (${activeVoicePresets.length} presets)`
      : props.ttsVoices.length === 0 && ttsProcess?.hasKotoneVoice && effectiveVoice === 'kotone'
        ? `${activeShortName} voice pack detected`
        : effectiveVoice
          ? `Voice "${effectiveVoice}" not loaded`
          : 'No voice selected';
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
      ? 'Ready'
      : procState === 'starting'
        ? 'Starting...'
        : procState === 'stopping'
          ? 'Stopping...'
          : procState === 'not_installed'
            ? 'Not installed'
            : procState === 'error'
              ? 'Error'
              : 'Stopped';
  const procPillClass =
    procState === 'ready'
      ? 'is-ok'
      : procState === 'starting'
        ? 'is-starting'
        : procState === 'error'
          ? 'is-error'
          : 'is-offline';

  return (
    <aside className={`dock-card ${props.embedded ? 'dock-card--embedded' : ''}`} aria-label="Tweak Studio">
      {!props.embedded && (
        <div className="drawer-header">
          <h2>Tweak Studio</h2>
          <div className="drawer-header-actions">
            <button type="button" className="btn-ghost" onClick={props.onReset}>
              Reset
            </button>
            <button type="button" className="btn-ghost" onClick={props.onClose}>
              Close
            </button>
          </div>
        </div>
      )}

      <div className="tab-strip">
        {(['stage', 'avatar', 'voice', 'agent'] as const).map((t) => (
          <button
            key={t}
            type="button"
            className={`tab-btn ${tab === t ? 'active' : ''}`}
            onClick={() => setTab(t)}
          >
            {t === 'stage'
              ? 'Stage'
              : t === 'avatar'
                ? 'Avatar'
                : t === 'voice'
                  ? 'Voice'
                  : 'Agent'}
          </button>
        ))}
      </div>

      <div className="drawer-body">
        {tab === 'stage' && (
          <div className="control-group">
            <label className="field-label">Dorm lighting</label>
            <div className="segmented">
              {(['auto', 'day', 'night'] as StageConfig['lighting'][]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={settings.stage.lighting === mode ? 'active' : ''}
                  onClick={() => props.onUpdateStage({ lighting: mode })}
                >
                  {mode}
                </button>
              ))}
            </div>
            <p className="hint-text">
              Auto uses the daytime dorm room from 06:00 to 18:59 and the nighttime room from
              19:00 to 05:59.
            </p>

            <label className="field-label">Background image</label>
            <div className="row-actions">
              <label className="btn-primary file-btn">
                Upload image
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
                Dorm room default
              </button>
            </div>

            <label className="slider-row">
              <span>Background blur ({settings.wallpaper.blurPx}px)</span>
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
              <span>Background dimming ({Math.round(settings.wallpaper.dimOpacity * 100)}%)</span>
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
              <span>Show seconds in clock pill</span>
              <input
                type="checkbox"
                checked={settings.stage.showClockSeconds}
                onChange={(e) => props.onUpdateStage({ showClockSeconds: e.target.checked })}
              />
            </label>

            <label className="toggle-row">
              <span>Show speech bubble subtitle</span>
              <input
                type="checkbox"
                checked={settings.stage.showSubtitles}
                onChange={(e) => props.onUpdateStage({ showSubtitles: e.target.checked })}
              />
            </label>

            <label className="number-row">
              <span>
                Speech bubble hide delay ({formatBubbleDelayPreview(settings.stage.bubbleAutoHideMs)})
              </span>
              <span className="number-input-wrap">
                <input
                  type="number"
                  className="number-input"
                  aria-label="Speech bubble hide delay (ms)"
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
                <span className="number-input-unit">ms</span>
              </span>
            </label>

            <label className="toggle-row">
              <span>Show tap hint above input bar</span>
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
            <label className="field-label">Character renderer</label>
            <div className="segmented segmented--two">
              <button
                type="button"
                className={settings.avatarRenderer === '3d' ? 'active' : ''}
                onClick={() => {
                  props.onClearFallback();
                  props.onUpdate({ avatarRenderer: '3d' });
                }}
              >
                3D (Gakumas)
              </button>
              <button
                type="button"
                className={settings.avatarRenderer === '2d' ? 'active' : ''}
                onClick={() => props.onUpdate({ avatarRenderer: '2d' })}
              >
                2D (Sprite)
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
                  Idol ({props.gakumasCatalog.length || 16} available)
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
                        const labelName = roster ? roster.name : idol.name;
                        const voiceTag =
                          roster?.voiceId === null
                            ? 'no voice sample'
                            : roster?.voiceId
                              ? 'voice ready'
                              : 'custom';
                        return (
                          <option key={idol.id} value={idol.id}>
                            {labelName} ({idol.id}) - {idol.costumes.length} outfits · {voiceTag}
                          </option>
                        );
                      })
                    : IDOL_ROSTER.map((roster) => (
                        <option key={roster.idolId} value={roster.idolId}>
                          {roster.name} ({roster.idolId}) ·{' '}
                          {roster.voiceId ? 'voice ready' : 'no voice sample'}
                        </option>
                      ))}
                </select>
                <p className="hint-text">
                  Switching idol also switches the character card, chat history, and TTS voice.
                </p>
                {activeVoiceBase === null && (
                  <p className="hint-text">
                    No local voice sample is bundled for {activeShortName}. Speech stays paused
                    until you add a <code>.voice.gguf</code> preset or pick a voice in the Voice
                    tab.
                  </p>
                )}

                {selectedIdol && !selectedIdol.hasDedicatedVisemes && (
                  <p className="hint-text">
                    Lip-sync uses fallback mouth morph profiles for this idol. Only Fujita Kotone
                    has explicit A/I/U/E/O visemes in the upstream catalog.
                  </p>
                )}

                <label className="field-label" htmlFor="gakumas-costume-select">
                  Outfit ({selectedIdol?.costumes.length ?? 1})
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

                <label className="field-label">3D texture quality</label>
                <div className="segmented segmented--two">
                  <button
                    type="button"
                    className={settings.rendererQuality === 'high' ? 'active' : ''}
                    onClick={() => props.onUpdate({ rendererQuality: 'high' })}
                  >
                    High (2K)
                  </button>
                  <button
                    type="button"
                    className={settings.rendererQuality === 'balanced' ? 'active' : ''}
                    onClick={() => props.onUpdate({ rendererQuality: 'balanced' })}
                  >
                    Balanced (1K)
                  </button>
                </div>

                <div className="row-actions" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                  <label className="field-label" style={{ margin: 0 }}>
                    Preview motion cue ({allowedCues.length} in-character)
                  </label>
                  <button
                    type="button"
                    className="btn-ghost"
                    style={{ fontSize: '12px', padding: '2px 8px' }}
                    onClick={() => setShowAllCues((v) => !v)}
                  >
                    {showAllCues ? 'In-character only' : `Show all (${COMPANION_CUE_IDS.length})`}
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
                      {CUE_LABELS[cue]}
                    </button>
                  ))}
                </div>

                <label className="field-label">3D asset cache</label>
                <div className="gakumas-cache-box">
                  {props.gakumasCache ? (
                    <>
                      <div className="gakumas-cache-row">
                        <span>Stored on disk</span>
                        <strong>
                          {formatMb(props.gakumasCache.totalBytes)} ({props.gakumasCache.fileCount}{' '}
                          files)
                        </strong>
                      </div>
                      <div className="gakumas-cache-row">
                        <span>Starter pack ({activeShortName})</span>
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
                          Downloading starter pack ({props.gakumasCache.prefetchDone}/
                          {props.gakumasCache.prefetchTotal})...
                        </p>
                      )}
                      {props.gakumasCache.prefetchError && (
                        <div className="tts-error-box">{props.gakumasCache.prefetchError}</div>
                      )}
                    </>
                  ) : (
                    <p className="hint-text">Cache status unavailable.</p>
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
                        ? 'Starter cached'
                        : props.gakumasCache?.prefetching
                          ? 'Downloading...'
                          : 'Download starter pack'}
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={props.gakumasCacheBusy || Boolean(props.gakumasCache?.prefetching)}
                      onClick={() => void props.onClearGakumasCache()}
                    >
                      Clear cache
                    </button>
                  </div>
                </div>
              </>
            )}

            <label className="field-label">
              {settings.avatarRenderer === '3d'
                ? '2D fallback cutout (PNG or WebP)'
                : 'Character cutout (transparent PNG or WebP)'}
            </label>
            <div className="row-actions">
              <label className="btn-primary file-btn">
                Replace PNG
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
                Kotone default
              </button>
            </div>

            <label className="slider-row">
              <span>Scale ({settings.avatarTransform.scale.toFixed(2)}x)</span>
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
              <span>Horizontal offset ({settings.avatarTransform.offsetX}px)</span>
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
              <span>Vertical offset ({settings.avatarTransform.offsetY}px)</span>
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
              <span>Talk bounce ({settings.avatarTransform.bounceIntensity.toFixed(2)}x)</span>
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
              <span>Aura glow ({Math.round(settings.avatarTransform.auraIntensity * 100)}%)</span>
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

            <label className="field-label">Preview mood</label>
            <div className="chip-grid">
              {MOODS.map((mood) => (
                <button
                  key={mood}
                  type="button"
                  className="btn-secondary"
                  onClick={() => props.onPreviewMood(mood)}
                >
                  {mood}
                </button>
              ))}
            </div>
          </div>
        )}

        {tab === 'voice' && (
          <div className="control-group">
            <label className="field-label">Companion voice engine</label>
            <div className="segmented segmented--two">
              {(
                [
                  ['irodori_http', 'Irodori-TTS'],
                  ['off', 'Off'],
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
              Voice applies only to the active character. Gemini Assistant always stays silent.
            </p>

            {props.ttsError && <div className="tts-error-box">{props.ttsError}</div>}

            {ttsConfig.provider === 'irodori_http' && (
              <div className="tts-section">
                <div className="tts-health-row">
                  <span className={`tts-health-pill ${procPillClass}`}>{procLabel}</span>
                  <span className="hint-text tts-health-detail">
                    {ttsProcess?.servedModelId
                      ? `${ttsProcess.servedModelId}${totalVoiceCount > 0 ? ` · ${totalVoiceCount} voice presets loaded` : ''}`
                      : ttsProcess?.lastError ?? ttsHealth?.detail ?? 'Not checked yet.'}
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
                    Check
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
                      Start
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={props.ttsBusy || procState === 'stopped' || procState === 'not_installed'}
                      onClick={() => void props.onStopTtsServer?.()}
                    >
                      Stop
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={props.ttsBusy || !ttsProcess.installed}
                      onClick={() => void props.onRestartTtsServer?.()}
                    >
                      Restart
                    </button>
                  </div>
                )}

                <label className="field-label">Local runtime backend</label>
                <div className="segmented segmented--two">
                  {(
                    [
                      ['speech_cpp', 'speech.cpp (GGUF)'],
                      ['irodori_server', 'Python server'],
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
                    <strong>Auto-start with AntigravitySpace</strong>
                    <span className="toggle-sub">
                      Launch the bundled local engine on startup and stop it on exit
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

                <label className="field-label">Engine folder</label>
                <input
                  type="text"
                  className="text-input"
                  value={serverDirDraft}
                  placeholder="resources\\speech-cpp or D:\\AI Projects\\speech-cpp"
                  onChange={(e) => setServerDirDraft(e.target.value)}
                />

                {ttsConfig.backend === 'speech_cpp' && (
                  <>
                    <div className="two-col">
                      <div>
                        <label className="field-label">GGUF model file</label>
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
                        <label className="field-label">Compute device</label>
                        <select
                          className="select-input"
                          value={deviceDraft}
                          onChange={(e) => setDeviceDraft(e.target.value)}
                        >
                          <option value="auto">Auto (first GPU)</option>
                          <option value="Vulkan0">Vulkan0 (RTX 5080)</option>
                          <option value="Vulkan1">Vulkan1 (AMD iGPU)</option>
                          <option value="cpu">CPU only (0 VRAM)</option>
                        </select>
                      </div>
                    </div>

                    <label className="slider-row">
                      <span>Sampling steps ({ttsConfig.steps}, RF v5 only)</span>
                      <input
                        type="range"
                        min={8}
                        max={50}
                        step={2}
                        value={ttsConfig.steps}
                        onChange={(e) =>
                          void props.onUpdateTtsConfig({ steps: Number(e.target.value) })
                        }
                      />
                    </label>
                    <p className="hint-text">
                      Drop any Irodori-TTS v5 GGUF into the folder's models directory and restart to
                      switch quality or speed. Lower steps (such as 16) respond faster.
                    </p>
                  </>
                )}

                <label className="field-label">Loopback server URL</label>
                <input
                  type="url"
                  className="text-input"
                  value={endpointDraft}
                  placeholder="http://127.0.0.1:8088"
                  onChange={(e) => setEndpointDraft(e.target.value)}
                />
                <p className="hint-text">
                  Only 127.0.0.1, localhost, or [::1] http:// URLs are allowed. See
                  docs/irodori-tts-setup.md.
                </p>

                <div className="two-col">
                  <div>
                    <label className="field-label" htmlFor="tts-voice-id-input">
                      Voice ID
                    </label>
                    {props.ttsVoices.length > 0 ? (
                      <select
                        id="tts-voice-id-input"
                        className="select-input"
                        value={voiceDraft}
                        onChange={(e) => setVoiceDraft(e.target.value)}
                      >
                        <option value="">No voice (silent for this character)</option>
                        {props.ttsVoices.map((v) => {
                          const isBase = getIdolByVoiceId(v)?.voiceId === v;
                          return (
                            <option key={v} value={v}>
                              {isBase ? `${v} (auto emotion)` : v}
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
                        placeholder={isUnvoicedCharacter ? 'No voice assigned' : 'kotone'}
                        onChange={(e) => setVoiceDraft(e.target.value)}
                      />
                    )}
                  </div>
                  <div>
                    <label className="field-label">Model</label>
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
                    Refresh voices
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={props.ttsBusy}
                    onClick={() => void saveIrodoriConnection()}
                  >
                    Save TTS settings
                  </button>
                </div>

                <label className="slider-row">
                  <span>Speed ({ttsConfig.speed.toFixed(2)}x)</span>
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
                    <strong>Stream SSE audio chunks</strong>
                    <span className="toggle-sub">
                      Play each synthesized sentence as soon as it arrives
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
                  Optional API key {ttsConfig.hasApiKey ? '(saved encrypted)' : '(none)'}
                </label>
                <div className="row-actions">
                  <input
                    type="password"
                    className="text-input tts-key-input"
                    value={apiKeyDraft}
                    placeholder={ttsConfig.hasApiKey ? 'Enter new key to replace' : 'Optional bearer key'}
                    onChange={(e) => setApiKeyDraft(e.target.value)}
                  />
                  {ttsConfig.hasApiKey && (
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => void props.onUpdateTtsConfig({ clearApiKey: true })}
                    >
                      Clear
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
                        props.onTestVoice(sample, `${activeShortName} voice test`, {
                          styleCaption: '明るく自然なあいさつの話し方。',
                          voice: resolveVoiceForEmotion(targetVoice, 'happy', 'glad', props.ttsVoices),
                        });
                      })();
                    }}
                  >
                    Test Japanese voice
                  </button>
                </div>

                {ttsProcess && ttsProcess.logs.length > 0 && (
                  <details className="tts-logs-details">
                    <summary>Engine logs ({ttsProcess.logs.length} lines)</summary>
                    <pre className="tts-logs-pre">{ttsProcess.logs.join('\n')}</pre>
                  </details>
                )}
              </div>
            )}

            <label className="slider-row">
              <span>Volume ({Math.round(settings.voice.volume * 100)}%)</span>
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
                Gemini Assistant (silent)
              </label>
              <select
                id="gemini-model-select"
                aria-label="Gemini Assistant model"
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
                Thinking level
              </label>
              <select
                id="gemini-thought-select"
                aria-label="Gemini Assistant thinking level"
                className="select-input"
                value={props.currentThoughtLevel}
                onChange={(e) => props.onSetThoughtLevel(e.target.value)}
              >
                {ensureModelOptions(props.thoughtLevels, props.currentThoughtLevel).map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="tts-section">
              <label className="field-label" htmlFor="companion-model-select">
                Character chat (all characters)
              </label>
              <select
                id="companion-model-select"
                aria-label="Character chat model"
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
                Thinking level
              </label>
              <select
                id="companion-thought-select"
                aria-label="Character chat thinking level"
                className="select-input"
                value={props.companionThoughtLevel?.trim() || DEFAULT_THOUGHT_LEVEL}
                onChange={(e) => props.onSetCompanionThoughtLevel?.(e.target.value)}
              >
                {ensureModelOptions(
                  props.thoughtLevels,
                  props.companionThoughtLevel?.trim() || DEFAULT_THOUGHT_LEVEL,
                ).map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.name}
                  </option>
                ))}
              </select>
              <p className="hint-text">
                Both model choices are saved across restarts and session rotations.
              </p>
            </div>

            <div className="tts-section">
              <label className="field-label">Local permissions</label>
              <label className="toggle-row">
                <div>
                  <strong>Gemini turbo local permissions</strong>
                  <span className="toggle-sub">
                    Auto-approve all local tools, files, commands, and Workspace requests for Gemini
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
                  <strong>Character chat turbo local permissions</strong>
                  <span className="toggle-sub">
                    Auto-approve all local tools, files, commands, and Workspace requests for the
                    active character chat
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
                  Turbo mode skips confirmation prompts for the enabled channel. Turn it off anytime
                  to return to per-action prompts.
                </p>
              )}
              <p className="hint-text">
                When off, Daily Space, Automations, and read-only Workspace lookups are approved
                automatically and other actions ask first.
              </p>
            </div>

            <div className="row-actions">
              <button type="button" className="btn-primary" onClick={props.onNewSession}>
                New conversation
              </button>
              {props.onOpenCompanionHistory && (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={props.onOpenCompanionHistory}
                >
                  Character chat history
                </button>
              )}
              {props.onOpenReminders && (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={props.onOpenReminders}
                >
                  Notifications
                </button>
              )}
              {props.canLogout && (
                <button type="button" className="btn-secondary" onClick={props.onLogout}>
                  Sign out
                </button>
              )}
            </div>

            <label className="field-label">Recent Gemini sessions</label>
            <div className="session-list">
              {props.sessions.length === 0 ? (
                <p className="hint-text">No previous CLI sessions found in this folder.</p>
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
