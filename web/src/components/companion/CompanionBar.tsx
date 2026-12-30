import { useEffect, useRef, useState } from 'react';
import {
  DEFAULT_AGENT_MODEL,
  DEFAULT_THOUGHT_LEVEL,
  type ChatImageAttachment,
  type IrodoriProcessStatus,
  type ModelOption,
  type TtsHealth,
  type TtsProvider,
} from '@antigravity-space/shared';
import { mergeDictatedText } from '../../audio/voiceDictation.js';
import type { CompanionTurnPhase } from '../../hooks/useCompanion.js';
import { useVoiceDictation } from '../../hooks/useVoiceDictation.js';
import { useI18n, type I18nContextValue } from '../../i18n/index.js';
import { toWireChatImages } from '../../utils/chatImages.js';
import {
  ensureModelOptions,
  formatModelName,
  formatShortModelName,
  formatThoughtName,
} from '../../utils/modelLabels.js';
import {
  AttachImageButton,
  StagedImageStrip,
  useStagedChatImages,
} from '../space/ChatImageAttachments.js';
import { ChevronDownIcon, ClockIcon, SparklesIcon, XIcon } from '../space/Icons.js';
import { VoiceDictateControl } from '../space/VoiceDictateControl.js';

export interface CompanionBarProps {
  readonly characterName: string;
  readonly shortName?: string;
  readonly hasVoiceSample?: boolean;
  readonly phase: CompanionTurnPhase;
  readonly ttsProvider: TtsProvider;
  readonly ttsHealth: TtsHealth | null;
  readonly ttsProcess?: IrodoriProcessStatus | null;
  readonly muted: boolean;
  readonly showPetHint: boolean;
  readonly turnCount: number;
  readonly historyOpen: boolean;
  readonly companionModel?: string;
  readonly companionThoughtLevel?: string;
  readonly models?: readonly ModelOption[];
  readonly thoughtLevels?: readonly ModelOption[];
  readonly onSetCompanionModel?: (model: string) => void;
  readonly onSetCompanionThoughtLevel?: (level: string) => void;
  readonly onSend: (text: string, images?: readonly ChatImageAttachment[]) => void;
  readonly onCancel: () => void;
  readonly onToggleHistory: () => void;
  readonly onOpenCharacter: () => void;
  readonly shortcutEnabled?: boolean;
  readonly recentContext?: string;
}

const THOUGHT_LABELS_ZH: Readonly<Record<string, string>> = {
  off: '关',
  none: '无',
  auto: '自动',
  minimal: '极低',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '极高',
  max: '最高',
};

function localizeThoughtName(value: string, fallback: string, isZh: boolean): string {
  if (!isZh) return fallback;
  return THOUGHT_LABELS_ZH[value.trim().toLowerCase()] ?? fallback;
}

function getVoiceDotState(
  provider: TtsProvider,
  health: TtsHealth | null,
  proc: IrodoriProcessStatus | null | undefined,
  muted: boolean,
  pick: I18nContextValue['pick'],
  hasVoiceSample?: boolean,
): { readonly cls: string; readonly label: string } {
  if (muted || provider === 'off') {
    return {
      cls: 'voice-dot--muted',
      label: muted ? pick('Voice muted', '语音已静音') : pick('Voice off', '语音已关闭'),
    };
  }
  if (hasVoiceSample === false) {
    return {
      cls: 'voice-dot--muted',
      label: pick('No voice sample for this character', '该角色暂无语音样本'),
    };
  }
  if (health?.ok || proc?.state === 'ready') {
    return { cls: 'voice-dot--ok', label: pick('Voice: Irodori-TTS ready', '语音：Irodori-TTS 已就绪') };
  }
  if (proc?.state === 'starting') {
    return {
      cls: 'voice-dot--starting',
      label: pick('Voice starting (loading model)...', '语音启动中（正在加载模型）...'),
    };
  }
  return { cls: 'voice-dot--warn', label: pick('Voice offline', '语音服务离线') };
}

export function CompanionBar({
  characterName,
  shortName: shortNameProp,
  hasVoiceSample,
  phase,
  ttsProvider,
  ttsHealth,
  ttsProcess,
  muted,
  showPetHint,
  turnCount,
  historyOpen,
  companionModel,
  companionThoughtLevel,
  models = [],
  thoughtLevels = [],
  onSetCompanionModel,
  onSetCompanionThoughtLevel,
  onSend,
  onCancel,
  onToggleHistory,
  onOpenCharacter,
  shortcutEnabled = false,
  recentContext,
}: CompanionBarProps) {
  const { lang, isZh, t, pick } = useI18n();
  const [draft, setDraft] = useState('');
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const modelWrapRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const draftRef = useRef('');
  draftRef.current = draft;
  const imageStage = useStagedChatImages({
    globalPasteEnabled: shortcutEnabled,
    focusRef: inputRef,
  });

  const dictation = useVoiceDictation({
    channel: 'companion',
    shortcutEnabled,
    lang,
    getExistingDraft: () => draftRef.current,
    getRecentContext: () => recentContext ?? '',
    onTranscript: (text) => {
      setDraft((prev) => mergeDictatedText(prev, text));
      window.requestAnimationFrame(() => {
        const el = inputRef.current;
        if (el) {
          el.focus();
          const len = el.value.length;
          el.setSelectionRange?.(len, len);
        }
      });
    },
  });

  useEffect(() => {
    if (!shortcutEnabled && dictation.status === 'recording') {
      dictation.cancel();
    }
  }, [shortcutEnabled, dictation.status, dictation.cancel]);
  const busy = phase === 'thinking' || phase === 'speaking';
  const voiceDot = getVoiceDotState(ttsProvider, ttsHealth, ttsProcess, muted, pick, hasVoiceSample);
  const shortName =
    shortNameProp?.trim() || characterName.trim().split(/\s+/).pop() || pick('Kotone', '藤田琴音');
  const activeModel = companionModel?.trim() || DEFAULT_AGENT_MODEL;
  const activeThought = companionThoughtLevel?.trim() || DEFAULT_THOUGHT_LEVEL;
  const modelOptions = ensureModelOptions(models, activeModel);
  const thoughtOptions = ensureModelOptions(thoughtLevels, activeThought);
  const shortModelLabel = formatShortModelName(modelOptions, activeModel);
  const fullModelLabel = formatModelName(modelOptions, activeModel);
  const thoughtLabel = localizeThoughtName(
    activeThought,
    formatThoughtName(thoughtOptions, activeThought),
    isZh,
  );

  useEffect(() => {
    if (historyOpen) setModelMenuOpen(false);
  }, [historyOpen]);

  useEffect(() => {
    if (!modelMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (modelWrapRef.current && !modelWrapRef.current.contains(event.target as Node)) {
        setModelMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setModelMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [modelMenuOpen]);

  const submit = () => {
    const clean = draft.trim();
    const hasImages = imageStage.stagedImages.length > 0;
    if (!clean && !hasImages) return;
    if (dictation.status !== 'idle') {
      dictation.cancel();
    }
    const wireImages = hasImages ? toWireChatImages(imageStage.stagedImages) : undefined;
    onSend(clean, wireImages);
    setDraft('');
    imageStage.clearImages();
  };

  return (
    <div
      className={imageStage.dragOver ? 'companion-bar-wrap is-image-drag-over' : 'companion-bar-wrap'}
      data-chat-image-drop="true"
      onDragOver={imageStage.handleDragOver}
      onDragLeave={imageStage.handleDragLeave}
      onDrop={imageStage.handleDrop}
    >
      {dictation.error && (
        <div className="voice-dictate-error voice-dictate-error--companion" role="alert">
          <span>{dictation.error}</span>
          <button
            type="button"
            className="voice-dictate-error-close"
            aria-label={pick('Dismiss voice error', '关闭语音错误提示')}
            onClick={dictation.clearError}
          >
            <XIcon size={12} />
          </button>
        </div>
      )}
      <StagedImageStrip
        variant="companion"
        images={imageStage.stagedImages}
        error={imageStage.error}
        onRemove={imageStage.removeImage}
        onDismissError={imageStage.dismissError}
      />
      {showPetHint &&
        !busy &&
        !modelMenuOpen &&
        dictation.status === 'idle' &&
        !dictation.error &&
        imageStage.stagedImages.length === 0 &&
        !imageStage.error && (
        <div className="companion-pet-hint">
          {pick(`Click ${shortName} to say hi`, `点击${shortName}打个招呼`)}
        </div>
      )}
      <div
        className="companion-bar"
        role="region"
        aria-label={pick(`Chat with ${characterName}`, `与 ${characterName} 对话`)}
      >
        <button
          type="button"
          className="companion-name-chip"
          onClick={onOpenCharacter}
          title={`${characterName} (${voiceDot.label})`}
        >
          <span className={`voice-dot ${voiceDot.cls}`} aria-hidden="true" />
          <span>{shortName}</span>
        </button>

        <input
          ref={inputRef}
          type="text"
          className="companion-input"
          value={draft}
          placeholder={
            dictation.status === 'recording'
              ? pick('Listening... speak naturally', '正在聆听...请自然说话')
              : dictation.status === 'transcribing'
                ? pick('Organizing your voice text...', '正在整理语音文本...')
                : pick(`Talk to ${shortName}...`, `和${shortName}说点什么...`)
          }
          aria-label={pick(`Message ${characterName}`, `向 ${characterName} 发送消息`)}
          onChange={(e) => setDraft(e.target.value)}
          onPaste={imageStage.handlePaste}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
        />

        <div ref={modelWrapRef} className="companion-model-wrap">
          <button
            type="button"
            className={`companion-model-tab ${modelMenuOpen ? 'is-active' : ''}`}
            onClick={() => setModelMenuOpen((v) => !v)}
            aria-label={pick('Character chat model and thinking level', '角色对话模型与思考深度')}
            aria-expanded={modelMenuOpen}
            aria-haspopup="dialog"
            title={pick(
              `Character chat model: ${fullModelLabel} (${thoughtLabel})`,
              `角色对话模型：${fullModelLabel}（${thoughtLabel}）`,
            )}
          >
            <SparklesIcon size={13} />
            <span className="companion-model-tab-label">{shortModelLabel}</span>
            <span className="companion-model-tab-sep" aria-hidden="true">
              ·
            </span>
            <span className="companion-model-tab-thought">{thoughtLabel}</span>
            <ChevronDownIcon size={12} />
          </button>

          {modelMenuOpen && (
            <div
              className="companion-model-popover"
              role="dialog"
              aria-label={pick('Character chat model settings', '角色对话模型设置')}
            >
              <div className="companion-model-popover-head">
                <strong>{pick('Character chat model', '角色对话模型')}</strong>
                <span>{pick('Shared across all 16 characters', '所有 16 位角色共用')}</span>
              </div>

              <label className="companion-model-field" htmlFor="companion-bar-model-select">
                <span>{pick('Model', '模型')}</span>
                <select
                  id="companion-bar-model-select"
                  className="companion-model-select"
                  value={activeModel}
                  onChange={(e) => onSetCompanionModel?.(e.target.value)}
                >
                  {modelOptions.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>

              <div className="companion-model-field">
                <span>{pick('Thinking level', '思考深度')}</span>
                {thoughtOptions.length <= 6 ? (
                  <div
                    className="companion-thought-pills"
                    role="radiogroup"
                    aria-label={pick('Character chat thinking level', '角色对话思考深度')}
                  >
                    {thoughtOptions.map((opt) => {
                      const selected = opt.value === activeThought;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          className={`companion-thought-pill ${selected ? 'is-selected' : ''}`}
                          onClick={() => onSetCompanionThoughtLevel?.(opt.value)}
                        >
                          {localizeThoughtName(opt.value, opt.name, isZh)}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <select
                    aria-label={pick('Character chat thinking level', '角色对话思考深度')}
                    className="companion-model-select"
                    value={activeThought}
                    onChange={(e) => onSetCompanionThoughtLevel?.(e.target.value)}
                  >
                    {thoughtOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {localizeThoughtName(opt.value, opt.name, isZh)}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          className={`companion-icon-btn companion-history-btn ${historyOpen ? 'is-active' : ''}`}
          onClick={onToggleHistory}
          aria-label={pick('Toggle companion history', '切换角色聊天记录')}
          aria-pressed={historyOpen}
          title={pick(
            `Character chat history (${turnCount} ${turnCount === 1 ? 'turn' : 'turns'})`,
            `角色聊天记录（共 ${turnCount} 轮）`,
          )}
        >
          <ClockIcon size={15} />
          <span>{t('nav.history')}</span>
          {turnCount > 0 && <span className="companion-count ds-tabular">{turnCount}</span>}
        </button>

        <AttachImageButton
          variant="companion"
          disabled={dictation.status !== 'idle'}
          count={imageStage.stagedImages.length}
          onFilesSelected={(files) => void imageStage.addFiles(files)}
        />

        <VoiceDictateControl
          status={dictation.status}
          elapsedSec={dictation.elapsedSec}
          level={dictation.level}
          variant="companion"
          onToggle={dictation.toggle}
          onCancel={dictation.cancel}
        />

        {busy ? (
          <button type="button" className="companion-stop-btn" onClick={onCancel}>
            {t('common.stop')}
          </button>
        ) : (
          <button
            type="button"
            className="companion-send-btn"
            onClick={submit}
            disabled={
              (draft.trim().length === 0 && imageStage.stagedImages.length === 0) ||
              dictation.status !== 'idle'
            }
          >
            {t('common.send')}
          </button>
        )}
      </div>
    </div>
  );
}
