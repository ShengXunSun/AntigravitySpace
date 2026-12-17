import { useEffect, useState } from 'react';
import { stripIrodoriTags, type CompanionTurn } from '@antigravity-space/shared';
import { stripMemorySummaryForUi } from '../../hooks/useCompanion.js';
import { TrashIcon } from '../space/Icons.js';

export interface CompanionHistoryModalProps {
  readonly characterName: string;
  readonly turns: readonly CompanionTurn[];
  readonly onEditSummary: (turnId: string, summary: string) => void;
  readonly onRollback: (turnId: string, inclusive: boolean) => void;
}

export function CompanionHistoryModal({
  characterName,
  turns,
  onEditSummary,
  onRollback,
}: CompanionHistoryModalProps) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [confirmTurnId, setConfirmTurnId] = useState<string | null>(null);
  const [savedTurnId, setSavedTurnId] = useState<string | null>(null);

  useEffect(() => {
    setDrafts((prev) => {
      const next: Record<string, string> = {};
      for (const turn of turns) {
        next[turn.turnId] = prev[turn.turnId] ?? turn.memorySummary ?? '';
      }
      return next;
    });
  }, [turns]);

  if (turns.length === 0) {
    return (
      <div className="cm-empty">
        No saved companion turns yet. Type a message in the bottom bar to start chatting with{' '}
        {characterName}.
      </div>
    );
  }

  return (
    <div className="ch-list ds-scope">
      {turns.map((turn, idx) => {
        const spoken = stripIrodoriTags(stripMemorySummaryForUi(turn.spokenText));
        const subtitle = stripMemorySummaryForUi(turn.displayText);
        const draft = drafts[turn.turnId] ?? turn.memorySummary ?? '';
        const isLast = idx === turns.length - 1;
        const dirty = draft.trim() !== (turn.memorySummary ?? '').trim();

        return (
          <article key={turn.turnId} className="ch-turn" data-testid={`turn-${turn.turnId}`}>
            <div className="ch-turn-head">
              <span className="ds-tabular">
                Turn {turn.index} · {turn.mood}
              </span>
              {confirmTurnId === turn.turnId ? (
                <div className="ch-summary-controls">
                  <button
                    type="button"
                    className="ds-btn ds-btn--sm"
                    onClick={() => setConfirmTurnId(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="ds-btn ds-btn--sm ds-btn--danger"
                    onClick={() => {
                      onRollback(turn.turnId, !isLast);
                      setConfirmTurnId(null);
                    }}
                  >
                    {isLast ? 'Confirm delete turn' : 'Confirm roll back'}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="ds-btn ds-btn--sm"
                  onClick={() => setConfirmTurnId(turn.turnId)}
                  title={
                    isLast
                      ? 'Delete this latest turn and refresh the session'
                      : 'Keep up to this turn and discard newer turns'
                  }
                >
                  <TrashIcon size={12} />
                  <span>{isLast ? 'Delete turn' : 'Roll back here'}</span>
                </button>
              )}
            </div>

            <div className="ch-msg">
              <span className="ch-msg-label">{turn.userName || 'You'}:</span>
              <span>{turn.userMessage}</span>
            </div>

            <div className="ch-msg">
              <span className="ch-msg-label">{characterName}:</span>
              <span>{spoken || subtitle}</span>
              {spoken && subtitle && subtitle !== spoken && (
                <div className="ch-subtitle">{subtitle}</div>
              )}
            </div>

            <div className="ch-summary-row">
              <label className="cm-label" htmlFor={`summary-${turn.turnId}`}>
                Memory summary
              </label>
              <div className="ch-summary-controls">
                <input
                  id={`summary-${turn.turnId}`}
                  type="text"
                  className="ds-input"
                  value={draft}
                  placeholder="One-line summary remembered after session rotation..."
                  onChange={(e) =>
                    setDrafts((prev) => ({ ...prev, [turn.turnId]: e.target.value }))
                  }
                />
                <button
                  type="button"
                  className="ds-btn ds-btn--sm ds-btn--primary"
                  disabled={!dirty}
                  onClick={() => {
                    onEditSummary(turn.turnId, draft);
                    setSavedTurnId(turn.turnId);
                    window.setTimeout(() => {
                      setSavedTurnId((cur) => (cur === turn.turnId ? null : cur));
                    }, 1800);
                  }}
                >
                  {savedTurnId === turn.turnId ? 'Saved' : 'Save summary'}
                </button>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
