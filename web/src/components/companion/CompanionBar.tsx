import { useEffect, useRef, useState } from 'react';
import {
  DEFAULT_AGENT_MODEL,
  DEFAULT_THOUGHT_LEVEL,
  type IrodoriProcessStatus,
  type ModelOption,
  type TtsHealth,
  type TtsProvider,
} from '@antigravity-space/shared';
import type { CompanionTurnPhase } from '../../hooks/useCompanion.js';
import {
  ensureModelOptions,
  formatModelName,
  formatShortModelName,
  formatThoughtName,
} from '../../utils/modelLabels.js';
import { ChevronDownIcon, ClockIcon, SparklesIcon } from '../space/Icons.js';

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
}: CompanionBarProps) {
  const [draft, setDraft] = useState('');
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const modelWrapRef = useRef<HTMLDivElement | null>(null);
  const busy = phase === 'thinking' || phase === 'speaking';
  const voiceDot = getVoiceDotState(ttsProvider, ttsHealth, ttsProcess, muted, hasVoiceSample);
  const shortName = shortNameProp?.trim() || characterName.trim().split(/\s+/).pop() || 'Kotone';
  const activeModel = companionModel?.trim() || DEFAULT_AGENT_MODEL;
  const activeThought = companionThoughtLevel?.trim() || DEFAULT_THOUGHT_LEVEL;
  const modelOptions = ensureModelOptions(models, activeModel);
  const thoughtOptions = ensureModelOptions(thoughtLevels, activeThought);
  const shortModelLabel = formatShortModelName(modelOptions, activeModel);
  const fullModelLabel = formatModelName(modelOptions, activeModel);
  const thoughtLabel = formatThoughtName(thoughtOptions, activeThought);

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
    if (!clean) return;
    onSend(clean);
    setDraft('');
  };

  return (
    <div className="companion-bar-wrap">
      {showPetHint && !busy && !modelMenuOpen && (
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

        <div ref={modelWrapRef} className="companion-model-wrap">
          <button
            type="button"
            className={`companion-model-tab ${modelMenuOpen ? 'is-active' : ''}`}
            onClick={() => setModelMenuOpen((v) => !v)}
            aria-label="Character chat model and thinking level"
            aria-expanded={modelMenuOpen}
            aria-haspopup="dialog"
            title={`Character chat model: ${fullModelLabel} (${thoughtLabel})`}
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
              aria-label="Character chat model settings"
            >
              <div className="companion-model-popover-head">
                <strong>Character chat model</strong>
                <span>Shared across all 16 characters</span>
              </div>

              <label className="companion-model-field" htmlFor="companion-bar-model-select">
                <span>Model</span>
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
                <span>Thinking level</span>
                {thoughtOptions.length <= 6 ? (
                  <div
                    className="companion-thought-pills"
                    role="radiogroup"
                    aria-label="Character chat thinking level"
                  >
                    {thoughtOptions.map((t) => {
                      const selected = t.value === activeThought;
                      return (
                        <button
                          key={t.value}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          className={`companion-thought-pill ${selected ? 'is-selected' : ''}`}
                          onClick={() => onSetCompanionThoughtLevel?.(t.value)}
                        >
                          {t.name}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <select
                    aria-label="Character chat thinking level"
                    className="companion-model-select"
                    value={activeThought}
                    onChange={(e) => onSetCompanionThoughtLevel?.(e.target.value)}
                  >
                    {thoughtOptions.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.name}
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
          aria-label="Toggle companion history"
          aria-pressed={historyOpen}
          title={`Character chat history (${turnCount} ${turnCount === 1 ? 'turn' : 'turns'})`}
        >
          <ClockIcon size={15} />
          <span>History</span>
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
