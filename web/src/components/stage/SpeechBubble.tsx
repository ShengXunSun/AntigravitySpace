import { useEffect } from 'react';
import { hasJapaneseText, stripIrodoriTags, type IrodoriProcessStatus, type TtsProvider } from '@antigravity-space/shared';
import {
  stripMemorySummaryForUi,
  type CompanionBubbleState,
  type CompanionTurnPhase,
} from '../../hooks/useCompanion.js';
import { useI18n } from '../../i18n/index.js';
import { RefreshIcon } from '../space/Icons.js';

export interface SpeechBubbleProps {
  readonly bubble: CompanionBubbleState;
  readonly visible?: boolean;
  readonly phase: CompanionTurnPhase;
  readonly showSubtitles: boolean;
  readonly muted: boolean;
  readonly ttsProvider?: TtsProvider;
  readonly ttsVoice?: string;
  readonly ttsProcess?: IrodoriProcessStatus | null;
  readonly ttsError: string | null;
  readonly companionError: string | null;
  readonly onReplay: () => void;
  readonly onToggleMute: () => void;
  readonly onOpenVoiceSettings?: () => void;
  readonly onHoverChange?: (hovered: boolean) => void;
}

export function SpeechBubble({
  bubble,
  visible = true,
  phase,
  showSubtitles,
  muted,
  ttsProvider,
  ttsVoice,
  ttsProcess,
  ttsError,
  companionError,
  onReplay,
  onToggleMute,
  onOpenVoiceSettings,
  onHoverChange,
}: SpeechBubbleProps) {
  const { pick } = useI18n();

  useEffect(() => {
    if (!visible) {
      onHoverChange?.(false);
    }
  }, [visible, onHoverChange]);

  useEffect(() => () => onHoverChange?.(false), [onHoverChange]);

  const spoken = stripIrodoriTags(stripMemorySummaryForUi(bubble.spokenPreview));
  const subtitle = stripMemorySummaryForUi(bubble.displayText);
  const hasDistinctSubtitle =
    showSubtitles && subtitle.length > 0 && spoken.length > 0 && subtitle !== spoken;
  const primaryLine = spoken || subtitle;
  const noVoiceAssigned =
    ttsProvider === 'irodori_http' && ttsVoice !== undefined && !ttsVoice.trim();
  const canReplay =
    !noVoiceAssigned &&
    hasJapaneseText(bubble.spokenRaw || spoken || subtitle) &&
    phase !== 'thinking';

  if (!visible || (!primaryLine && phase !== 'thinking' && !companionError)) {
    return null;
  }

  return (
    <div
      className={`speech-bubble ${phase === 'speaking' ? 'is-speaking' : ''}`}
      role="status"
      aria-live="polite"
      data-testid="speech-bubble"
      onMouseEnter={() => onHoverChange?.(true)}
      onMouseLeave={() => onHoverChange?.(false)}
    >
      <div className="speech-bubble-content">
        {companionError ? (
          <p className="speech-bubble-error">{companionError}</p>
        ) : phase === 'thinking' && !primaryLine ? (
          <p className="speech-bubble-thinking">
            <span className="spinner-dot" />
            <span>{pick('Thinking...', '思考中...')}</span>
          </p>
        ) : (
          <>
            <p className="speech-bubble-primary">{primaryLine}</p>
            {hasDistinctSubtitle && <p className="speech-bubble-subtitle">{subtitle}</p>}
          </>
        )}
        {ttsProvider !== 'off' && !muted && ttsProcess?.state === 'starting' && (
          <p className="speech-bubble-tts-note">{pick('Voice starting...', '语音服务启动中...')}</p>
        )}
        {noVoiceAssigned && !muted && ttsProcess?.state !== 'starting' && !ttsError && (
          <p className="speech-bubble-tts-note">
            {onOpenVoiceSettings ? (
              <button type="button" className="speech-bubble-tts-link" onClick={onOpenVoiceSettings}>
                {pick(
                  'No voice sample for this character (open Voice settings)',
                  '该角色暂无语音样本（打开语音设置）',
                )}
              </button>
            ) : (
              pick('No voice sample for this character', '该角色暂无语音样本')
            )}
          </p>
        )}
        {ttsProvider !== 'off' && !muted && ttsProcess?.state !== 'starting' && ttsError && (
          <p className="speech-bubble-tts-note" title={ttsError}>
            {onOpenVoiceSettings ? (
              <button type="button" className="speech-bubble-tts-link" onClick={onOpenVoiceSettings}>
                {pick('Voice offline (open Voice settings)', '语音服务未连接（打开语音设置）')}
              </button>
            ) : (
              pick('Voice offline', '语音服务未连接')
            )}
          </p>
        )}
      </div>

      <div className="speech-bubble-actions">
        {phase === 'speaking' && (
          <span
            className="speech-wave-dot"
            aria-label={pick('Speaking', '正在说话')}
            title={pick('Speaking', '正在说话')}
          />
        )}
        {canReplay && (
          <button
            type="button"
            className="speech-icon-btn"
            onClick={onReplay}
            aria-label={pick('Replay voice line', '重播语音')}
            title={pick('Replay', '重播')}
          >
            <RefreshIcon size={13} />
          </button>
        )}
        <button
          type="button"
          className={`speech-icon-btn ${muted ? 'is-muted' : ''}`}
          onClick={onToggleMute}
          aria-label={muted ? pick('Unmute voice', '取消静音') : pick('Mute voice', '静音')}
          title={muted ? pick('Unmute', '取消静音') : pick('Mute', '静音')}
        >
          {muted ? (
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M11 5 6 9H2v6h4l5 4V5Z" />
              <line x1="22" x2="16" y1="9" y2="15" />
              <line x1="16" x2="22" y1="9" y2="15" />
            </svg>
          ) : (
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M11 5 6 9H2v6h4l5 4V5Z" />
              <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
              <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
            </svg>
          )}
        </button>
      </div>
      <span className="speech-bubble-tail" aria-hidden="true" />
    </div>
  );
}
