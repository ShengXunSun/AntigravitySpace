import { useState } from 'react';
import type { IrodoriProcessStatus, TtsHealth, TtsProvider } from '@antigravity-space/shared';
import type { CompanionTurnPhase } from '../../hooks/useCompanion.js';
import { ClockIcon } from '../space/Icons.js';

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
  readonly onSend: (text: string) => void;
  readonly onCancel: () => void;
  readonly onToggleHistory: () => void;
  readonly onOpenCharacter: () => void;
}

function getVoiceDotState(
  provider: TtsProvider,
  health: TtsHealth | null,
  proc: IrodoriProcessStatus | null | undefined,
  muted: boolean,
  hasVoiceSample?: boolean,
): { readonly cls: string; readonly label: string } {
  if (muted || provider === 'off') {
    return { cls: 'voice-dot--muted', label: muted ? 'Voice muted' : 'Voice off' };
  }
  if (hasVoiceSample === false) {
    return { cls: 'voice-dot--muted', label: 'No voice sample for this character' };
  }
  if (health?.ok || proc?.state === 'ready') {
    return { cls: 'voice-dot--ok', label: 'Voice: Irodori-TTS ready' };
  }
  if (proc?.state === 'starting') {
    return { cls: 'voice-dot--starting', label: 'Voice starting (loading model)...' };
  }
  return { cls: 'voice-dot--warn', label: 'Voice offline' };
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
  onSend,
  onCancel,
  onToggleHistory,
  onOpenCharacter,
}: CompanionBarProps) {
  const [draft, setDraft] = useState('');
  const busy = phase === 'thinking' || phase === 'speaking';
  const voiceDot = getVoiceDotState(ttsProvider, ttsHealth, ttsProcess, muted, hasVoiceSample);
  const shortName = shortNameProp?.trim() || characterName.trim().split(/\s+/).pop() || 'Kotone';

  const submit = () => {
    const clean = draft.trim();
    if (!clean) return;
    onSend(clean);
    setDraft('');
  };

  return (
    <div className="companion-bar-wrap">
      {showPetHint && !busy && (
        <div className="companion-pet-hint">Click {shortName} to say hi</div>
      )}
      <div className="companion-bar" role="region" aria-label={`Chat with ${characterName}`}>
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
          type="text"
          className="companion-input"
          value={draft}
          placeholder={`Talk to ${shortName}...`}
          aria-label={`Message ${characterName}`}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
        />

        <button
          type="button"
          className={`companion-icon-btn ${historyOpen ? 'is-active' : ''}`}
          onClick={onToggleHistory}
          aria-label="Toggle companion history"
          aria-pressed={historyOpen}
          title={`Companion history (${turnCount} turns)`}
        >
          <ClockIcon size={16} />
          {turnCount > 0 && <span className="companion-count ds-tabular">{turnCount}</span>}
        </button>

        {busy ? (
          <button type="button" className="companion-stop-btn" onClick={onCancel}>
            Stop
          </button>
        ) : (
          <button
            type="button"
            className="companion-send-btn"
            onClick={submit}
            disabled={draft.trim().length === 0}
          >
            Send
          </button>
        )}
      </div>
    </div>
  );
}
