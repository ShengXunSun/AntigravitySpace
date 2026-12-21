import { memo, type ReactElement } from 'react';
import { useI18n } from '../../i18n/index.js';
import type { VoiceDictationStatus } from '../../hooks/useVoiceDictation.js';
import { MicIcon, StopSquareIcon, XIcon } from './Icons.js';

export interface VoiceDictateControlProps {
  readonly status: VoiceDictationStatus;
  readonly elapsedSec: number;
  readonly level: number;
  readonly variant: 'companion' | 'composer';
  readonly disabled?: boolean;
  readonly onToggle: () => void;
  readonly onCancel: () => void;
}

function formatTimer(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const VoiceDictateControl = memo(function VoiceDictateControl({
  status,
  elapsedSec,
  level,
  variant,
  disabled = false,
  onToggle,
  onCancel,
}: VoiceDictateControlProps): ReactElement {
  const { pick } = useI18n();

  if (status === 'recording') {
    const bar1 = Math.max(24, Math.min(100, Math.round(28 + level * 72)));
    const bar2 = Math.max(32, Math.min(100, Math.round(42 + level * 58)));
    const bar3 = Math.max(20, Math.min(100, Math.round(24 + level * 66)));
    return (
      <div className={`voice-rec-group voice-rec-group--${variant}`} role="status" aria-live="polite">
        <button
          type="button"
          className={`voice-rec-pill voice-rec-pill--${variant}`}
          onClick={onToggle}
          aria-label={pick('Stop recording and organize text', '停止录音并整理文本')}
          title={pick('Click or press Ctrl+M to stop and organize text', '点击或按 Ctrl+M 停止录音并整理文本')}
        >
          <span className="voice-rec-dot" aria-hidden="true" />
          <span className="voice-rec-bars" aria-hidden="true">
            <span style={{ height: `${bar1}%` }} />
            <span style={{ height: `${bar2}%` }} />
            <span style={{ height: `${bar3}%` }} />
          </span>
          <span className="voice-rec-time ds-tabular">{formatTimer(elapsedSec)}</span>
          <StopSquareIcon size={12} />
        </button>
        <button
          type="button"
          className={`voice-cancel-btn voice-cancel-btn--${variant}`}
          onClick={onCancel}
          aria-label={pick('Discard recording', '取消录音')}
          title={pick('Discard recording (Esc)', '取消录音 (Esc)')}
        >
          <XIcon size={13} />
        </button>
      </div>
    );
  }

  if (status === 'transcribing') {
    return (
      <div className={`voice-rec-group voice-rec-group--${variant}`} role="status" aria-live="polite">
        <span className={`voice-busy-pill voice-busy-pill--${variant}`}>
          <span className="voice-spinner" aria-hidden="true" />
          <span>{pick('Organizing...', '整理中...')}</span>
        </span>
        <button
          type="button"
          className={`voice-cancel-btn voice-cancel-btn--${variant}`}
          onClick={onCancel}
          aria-label={pick('Cancel transcription', '取消语音整理')}
          title={pick('Cancel (Esc)', '取消 (Esc)')}
        >
          <XIcon size={13} />
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      className={`voice-mic-btn voice-mic-btn--${variant}`}
      disabled={disabled}
      onClick={onToggle}
      aria-label={pick('Voice dictation (Ctrl+M)', '语音输入（Ctrl+M）')}
      title={pick(
        'Record voice and organize text into the input box (Ctrl+M)',
        '录音并智能整理文字到输入框（Ctrl+M）',
      )}
    >
      <MicIcon size={15} />
    </button>
  );
});
