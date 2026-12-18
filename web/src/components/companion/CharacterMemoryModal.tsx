import { useEffect, useState } from 'react';
import {
  DEFAULT_AGENT_MODEL,
  DEFAULT_THOUGHT_LEVEL,
  getIdolByCardId,
  getIdolById,
  getIdolVoiceBase,
  type CharacterProfile,
  type CompanionMemoryConfig,
  type CompanionStateSnapshot,
  type MemoryEntry,
  type ModelOption,
  type UserPersona,
} from '@antigravity-space/shared';
import { ensureModelOptions } from '../../utils/modelLabels.js';
import { ClockIcon, PlusIcon, RefreshIcon, TrashIcon } from '../space/Icons.js';

export interface CharacterMemoryModalProps {
  readonly state: CompanionStateSnapshot | null;
  readonly models?: readonly ModelOption[];
  readonly thoughtLevels?: readonly ModelOption[];
  readonly onSaveCard: (card: CharacterProfile) => void;
  readonly onSelectCard: (cardId: string) => void;
  readonly onSavePersona: (persona: UserPersona) => void;
  readonly onUpsertMemory: (entry: MemoryEntry) => void;
  readonly onDeleteMemory: (id: string) => void;
  readonly onSaveConfig: (patch: Partial<CompanionMemoryConfig>) => void;
  readonly onImportCard: (
    format: 'json' | 'png_base64',
    payload: string,
    fallbackName?: string,
  ) => void;
  readonly onCreateSlot: () => void;
  readonly onSwitchSlot: (slotId: string) => void;
  readonly onDeleteSlot: (slotId: string) => void;
  readonly onRotateSession: () => void;
  readonly onOpenHistory?: () => void;
}

type MemoryTab = 'character' | 'you' | 'memories' | 'context';

interface MemoryDraft {
  readonly id: string | null;
  readonly title: string;
  readonly content: string;
  readonly constant: boolean;
  readonly keysText: string;
  readonly order: number;
  readonly enabled: boolean;
}

const EMPTY_MEMORY_DRAFT: MemoryDraft = {
  id: null,
  title: '',
  content: '',
  constant: false,
  keysText: '',
  order: 50,
  enabled: true,
};

function parseKeys(raw: string): string[] {
  return raw
    .split(/[,、\n]/)
    .map((k) => k.trim())
    .filter((k) => k.length > 0)
    .slice(0, 40);
}

export function CharacterMemoryModal(props: CharacterMemoryModalProps) {
  const { state } = props;
  const [tab, setTab] = useState<MemoryTab>('character');
  const [cardDraft, setCardDraft] = useState<CharacterProfile | null>(state?.card ?? null);
  const [personaDraft, setPersonaDraft] = useState<UserPersona | null>(state?.persona ?? null);
  const [noteEnabled, setNoteEnabled] = useState(state?.card.authorsNoteEnabled ?? false);
  const [noteText, setNoteText] = useState(state?.card.authorsNote ?? '');
  const [memoryDraft, setMemoryDraft] = useState<MemoryDraft>(EMPTY_MEMORY_DRAFT);
  const [memoryFormOpen, setMemoryFormOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const cardSyncKey = state ? `${state.card.id}:${state.card.updatedAt}` : '';
  const personaSyncKey = state ? `${state.persona.name}:${state.persona.updatedAt}` : '';

  useEffect(() => {
    if (!state) return;
    setCardDraft(state.card);
    setNoteEnabled(state.card.authorsNoteEnabled);
    setNoteText(state.card.authorsNote);
  }, [cardSyncKey]);

  useEffect(() => {
    if (!state) return;
    setPersonaDraft(state.persona);
  }, [personaSyncKey]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 2600);
    return () => window.clearTimeout(t);
  }, [notice]);

  if (!state || !cardDraft || !personaDraft) {
    return <div className="cm-empty">Loading companion profile and memory...</div>;
  }

  const flash = (msg: string) => setNotice(msg);

  const handleSaveCard = () => {
    props.onSaveCard({
      ...cardDraft,
      name: cardDraft.name.trim() || state.card.name,
      authorsNoteEnabled: noteEnabled,
      authorsNote: noteText,
      updatedAt: new Date().toISOString(),
    });
    flash('Character saved. Next turn refreshes the session anchor.');
  };

  const handleSaveNote = () => {
    props.onSaveCard({
      ...state.card,
      authorsNoteEnabled: noteEnabled,
      authorsNote: noteText,
      updatedAt: new Date().toISOString(),
    });
    flash("Author's Note saved.");
  };

  const handleSavePersona = () => {
    props.onSavePersona({
      ...personaDraft,
      name: personaDraft.name.trim() || 'プロデューサー',
      updatedAt: new Date().toISOString(),
    });
    flash('Persona saved.');
  };

  const handleSaveMemory = () => {
    const title = memoryDraft.title.trim();
    const content = memoryDraft.content.trim();
    if (!title || !content) return;
    const id = memoryDraft.id ?? `mem-${Date.now().toString(36)}`;
    props.onUpsertMemory({
      id,
      title,
      content,
      constant: memoryDraft.constant,
      keys: parseKeys(memoryDraft.keysText),
      secondaryKeys: [],
      enabled: memoryDraft.enabled,
      order: Number.isFinite(memoryDraft.order) ? memoryDraft.order : 50,
      updatedAt: new Date().toISOString(),
    });
    setMemoryDraft(EMPTY_MEMORY_DRAFT);
    setMemoryFormOpen(false);
    flash(memoryDraft.id ? 'Memory updated.' : 'Memory added.');
  };

  const handleImportFile = (file: File) => {
    const lower = file.name.toLowerCase();
    const fallbackName = file.name.replace(/\.(png|json)$/i, '');
    const reader = new FileReader();
    if (lower.endsWith('.json')) {
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          props.onImportCard('json', reader.result, fallbackName);
          flash('Imported JSON card.');
        }
      };
      reader.readAsText(file);
    } else if (lower.endsWith('.png')) {
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          const comma = reader.result.indexOf(',');
          const b64 = comma === -1 ? reader.result : reader.result.slice(comma + 1);
          props.onImportCard('png_base64', b64, fallbackName);
          flash('Imported PNG card.');
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const ratioPct = Math.round(state.contextRatio * 100);
  const rotatePct = Math.round(state.config.rotateAtContextRatio * 100);
  const linkedRoster = getIdolById(state.card.idolId) ?? getIdolByCardId(state.card.id);
  const linkedVoice = getIdolVoiceBase(state.card);

  return (
    <div className="cm-root ds-scope">
      <div className="cm-tabs" role="tablist" aria-label="Character and memory sections">
        {(
          [
            ['character', 'Character'],
            ['you', 'You'],
            ['memories', `Memories (${state.memories.length})`],
            ['context', 'Context'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={`cm-tab ${tab === id ? 'is-active' : ''}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
        {props.onOpenHistory && (
          <button
            type="button"
            className="cm-tab cm-tab--history"
            onClick={props.onOpenHistory}
            title="Open character conversation history"
          >
            <ClockIcon size={13} />
            <span>History{state.totalTurns > 0 ? ` (${state.totalTurns})` : ''}</span>
          </button>
        )}
      </div>

      {notice && (
        <div className="cm-notice" role="status">
          {notice}
        </div>
      )}

      {tab === 'character' && (
        <div className="cm-panel" role="tabpanel">
          <div className="cm-row-between">
            <label className="cm-field cm-field--grow">
              <span className="cm-label">Active card</span>
              <select
                className="ds-input"
                aria-label="Active character card"
                value={state.card.id}
                onChange={(e) => props.onSelectCard(e.target.value)}
              >
                {state.cards.map((c) => {
                  const voice = getIdolVoiceBase(c);
                  return (
                    <option key={c.id} value={c.id}>
                      {voice === null ? `${c.name} (no voice sample)` : c.name}
                    </option>
                  );
                })}
              </select>
            </label>
            <label className="ds-btn cm-import-btn">
              Import V2/V3 JSON or PNG
              <input
                type="file"
                accept=".json,.png,application/json,image/png"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleImportFile(f);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
          <p className="cm-hint">
            {linkedRoster
              ? `Linked 3D avatar: ${linkedRoster.name} (${linkedRoster.idolId}) · Linked voice: ${linkedVoice ?? 'none (silent)'}. Switching cards updates both.`
              : 'Custom card. Switching keeps your current 3D avatar and TTS voice.'}
          </p>
          <p className="cm-hint">
            Imported cards keep text fields and lorebook entries only. Scripts, regex rules, and
            extensions are stripped automatically.
          </p>

          <label className="cm-field">
            <span className="cm-label">Name</span>
            <input
              type="text"
              className="ds-input"
              value={cardDraft.name}
              onChange={(e) => setCardDraft({ ...cardDraft, name: e.target.value })}
            />
          </label>

          <label className="cm-field">
            <span className="cm-label">Description</span>
            <textarea
              className="ds-input cm-textarea"
              rows={3}
              value={cardDraft.description}
              onChange={(e) => setCardDraft({ ...cardDraft, description: e.target.value })}
            />
          </label>

          <label className="cm-field">
            <span className="cm-label">Personality</span>
            <textarea
              className="ds-input cm-textarea"
              rows={2}
              value={cardDraft.personality}
              onChange={(e) => setCardDraft({ ...cardDraft, personality: e.target.value })}
            />
          </label>

          <label className="cm-field">
            <span className="cm-label">Scenario</span>
            <textarea
              className="ds-input cm-textarea"
              rows={2}
              value={cardDraft.scenario}
              onChange={(e) => setCardDraft({ ...cardDraft, scenario: e.target.value })}
            />
          </label>

          <label className="cm-field">
            <span className="cm-label">Opening greeting</span>
            <textarea
              className="ds-input cm-textarea"
              rows={2}
              value={cardDraft.firstMessage}
              onChange={(e) => setCardDraft({ ...cardDraft, firstMessage: e.target.value })}
            />
          </label>

          <label className="cm-field">
            <span className="cm-label">Example dialogue</span>
            <textarea
              className="ds-input cm-textarea cm-mono"
              rows={3}
              value={cardDraft.messageExample}
              onChange={(e) => setCardDraft({ ...cardDraft, messageExample: e.target.value })}
            />
          </label>

          <label className="cm-field">
            <span className="cm-label">System prompt</span>
            <textarea
              className="ds-input cm-textarea"
              rows={2}
              value={cardDraft.systemPrompt}
              onChange={(e) => setCardDraft({ ...cardDraft, systemPrompt: e.target.value })}
            />
          </label>

          <label className="cm-field">
            <span className="cm-label">Post-history reply rules</span>
            <textarea
              className="ds-input cm-textarea"
              rows={2}
              value={cardDraft.postHistoryInstructions}
              onChange={(e) =>
                setCardDraft({ ...cardDraft, postHistoryInstructions: e.target.value })
              }
            />
          </label>

          <div className="cm-footer-actions">
            <button type="button" className="ds-btn ds-btn--primary" onClick={handleSaveCard}>
              Save character
            </button>
          </div>
        </div>
      )}

      {tab === 'you' && (
        <div className="cm-panel" role="tabpanel">
          <p className="cm-hint">
            Used whenever {'{{user}}'} or {'{{persona}}'} appears in the character prompt.
          </p>
          <label className="cm-field">
            <span className="cm-label">Your name</span>
            <input
              type="text"
              className="ds-input"
              value={personaDraft.name}
              onChange={(e) => setPersonaDraft({ ...personaDraft, name: e.target.value })}
            />
          </label>
          <label className="cm-field">
            <span className="cm-label">About you</span>
            <textarea
              className="ds-input cm-textarea"
              rows={5}
              value={personaDraft.description}
              onChange={(e) => setPersonaDraft({ ...personaDraft, description: e.target.value })}
            />
          </label>
          <div className="cm-footer-actions">
            <button type="button" className="ds-btn ds-btn--primary" onClick={handleSavePersona}>
              Save persona
            </button>
          </div>
        </div>
      )}

      {tab === 'memories' && (
        <div className="cm-panel" role="tabpanel">
          <div className="cm-card">
            <div className="cm-row-between">
              <strong className="cm-section-title">Author&apos;s Note</strong>
              <label className="cm-check">
                <input
                  type="checkbox"
                  checked={noteEnabled}
                  onChange={(e) => setNoteEnabled(e.target.checked)}
                />
                <span>Inject every turn</span>
              </label>
            </div>
            <textarea
              className="ds-input cm-textarea"
              aria-label="Author's Note"
              rows={2}
              placeholder="Optional tone reminder placed right before the latest message..."
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
            />
            <div className="cm-footer-actions">
              <button type="button" className="ds-btn ds-btn--primary" onClick={handleSaveNote}>
                Save Author&apos;s Note
              </button>
            </div>
          </div>

          <div className="cm-row-between">
            <strong className="cm-section-title">Pinned and keyword memories</strong>
            <button
              type="button"
              className="ds-btn"
              onClick={() => {
                setMemoryDraft(EMPTY_MEMORY_DRAFT);
                setMemoryFormOpen((v) => !v);
              }}
            >
              <PlusIcon size={14} />
              <span>Add memory</span>
            </button>
          </div>

          {memoryFormOpen && (
            <div className="cm-card cm-card--accent">
              <label className="cm-field">
                <span className="cm-label">Title</span>
                <input
                  type="text"
                  className="ds-input"
                  value={memoryDraft.title}
                  onChange={(e) => setMemoryDraft({ ...memoryDraft, title: e.target.value })}
                />
              </label>
              <label className="cm-field">
                <span className="cm-label">Fact or note</span>
                <textarea
                  className="ds-input cm-textarea"
                  rows={2}
                  value={memoryDraft.content}
                  onChange={(e) => setMemoryDraft({ ...memoryDraft, content: e.target.value })}
                />
              </label>
              <div className="cm-row-between cm-wrap">
                <label className="cm-field cm-field--grow">
                  <span className="cm-label">Keywords (comma-separated)</span>
                  <input
                    type="text"
                    className="ds-input"
                    placeholder="tea, hojicha, favorite drink"
                    value={memoryDraft.keysText}
                    onChange={(e) => setMemoryDraft({ ...memoryDraft, keysText: e.target.value })}
                  />
                </label>
                <label className="cm-field cm-field--narrow">
                  <span className="cm-label">Priority</span>
                  <input
                    type="number"
                    className="ds-input"
                    value={memoryDraft.order}
                    onChange={(e) =>
                      setMemoryDraft({ ...memoryDraft, order: Number(e.target.value) || 0 })
                    }
                  />
                </label>
              </div>
              <label className="cm-check">
                <input
                  type="checkbox"
                  checked={memoryDraft.constant}
                  onChange={(e) => setMemoryDraft({ ...memoryDraft, constant: e.target.checked })}
                />
                <span>Pin always (ignore keywords)</span>
              </label>
              <div className="cm-footer-actions">
                <button
                  type="button"
                  className="ds-btn"
                  onClick={() => {
                    setMemoryFormOpen(false);
                    setMemoryDraft(EMPTY_MEMORY_DRAFT);
                  }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="ds-btn ds-btn--primary"
                  disabled={!memoryDraft.title.trim() || !memoryDraft.content.trim()}
                  onClick={handleSaveMemory}
                >
                  {memoryDraft.id ? 'Update memory' : 'Save memory'}
                </button>
              </div>
            </div>
          )}

          {state.memories.length === 0 ? (
            <p className="cm-hint">
              No memory entries yet. Add pinned facts {state.card.name} should always remember or
              keyword notes recalled when a topic comes up.
            </p>
          ) : (
            <div className="cm-list">
              {state.memories.map((entry) => (
                <div
                  key={entry.id}
                  className={`cm-mem-item ${entry.enabled ? '' : 'is-disabled'}`}
                >
                  <div className="cm-mem-head">
                    <div className="cm-mem-title-row">
                      <strong>{entry.title}</strong>
                      <span className={`cm-pill ${entry.constant ? 'cm-pill--pin' : ''}`}>
                        {entry.constant ? 'Pinned' : entry.keys.join(', ') || 'No keywords'}
                      </span>
                    </div>
                    <div className="cm-mem-actions">
                      <button
                        type="button"
                        className="ds-btn ds-btn--sm"
                        onClick={() =>
                          props.onUpsertMemory({
                            ...entry,
                            constant: !entry.constant,
                            updatedAt: new Date().toISOString(),
                          })
                        }
                      >
                        {entry.constant ? 'Unpin' : 'Pin'}
                      </button>
                      <button
                        type="button"
                        className="ds-btn ds-btn--sm"
                        onClick={() =>
                          props.onUpsertMemory({
                            ...entry,
                            enabled: !entry.enabled,
                            updatedAt: new Date().toISOString(),
                          })
                        }
                      >
                        {entry.enabled ? 'Disable' : 'Enable'}
                      </button>
                      <button
                        type="button"
                        className="ds-btn ds-btn--sm"
                        onClick={() => {
                          setMemoryDraft({
                            id: entry.id,
                            title: entry.title,
                            content: entry.content,
                            constant: entry.constant,
                            keysText: entry.keys.join(', '),
                            order: entry.order,
                            enabled: entry.enabled,
                          });
                          setMemoryFormOpen(true);
                        }}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="ds-icon-btn"
                        aria-label={`Delete ${entry.title}`}
                        onClick={() => props.onDeleteMemory(entry.id)}
                      >
                        <TrashIcon size={14} />
                      </button>
                    </div>
                  </div>
                  <p className="cm-mem-body">{entry.content}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'context' && (
        <div className="cm-panel" role="tabpanel">
          <div className="cm-card">
            <div className="cm-row-between">
              <strong className="cm-section-title">Active session context</strong>
              <span className="ds-tabular cm-hint">
                {ratioPct}% of window (rotates at {rotatePct}%)
              </span>
            </div>
            <div className="cm-meter" aria-label={`Context usage ${ratioPct} percent`}>
              <div
                className={`cm-meter-fill ${ratioPct >= rotatePct ? 'is-high' : ''}`}
                style={{ width: `${Math.min(100, ratioPct)}%` }}
              />
              <div
                className="cm-meter-marker"
                style={{ left: `${rotatePct}%` }}
                title={`Auto-rotation threshold: ${rotatePct}%`}
              />
            </div>
            <div className="cm-stats-grid ds-tabular">
              <div>
                <span className="cm-stat-label">Saved turns</span>
                <strong>{state.totalTurns}</strong>
              </div>
              <div>
                <span className="cm-stat-label">Since rotation</span>
                <strong>
                  {state.turnsSinceRotation} / {state.config.rotateEveryTurns}
                </strong>
              </div>
              <div>
                <span className="cm-stat-label">Tokens used</span>
                <strong>
                  {state.contextUsed.toLocaleString()} / {state.contextSize.toLocaleString()}
                </strong>
              </div>
            </div>
            <div className="cm-footer-actions">
              {props.onOpenHistory && (
                <button type="button" className="ds-btn" onClick={props.onOpenHistory}>
                  Open turn history
                </button>
              )}
              <button
                type="button"
                className="ds-btn ds-btn--primary"
                onClick={() => {
                  props.onRotateSession();
                  flash('Queued fresh memory session for next reply.');
                }}
              >
                <RefreshIcon size={14} />
                <span>Refresh Memory Session</span>
              </button>
            </div>
          </div>

          <div className="cm-card">
            <label className="cm-field">
              <span className="cm-label">
                Recent verbatim floors ({state.config.recentFullFloors})
              </span>
              <input
                type="range"
                min={1}
                max={60}
                step={1}
                value={state.config.recentFullFloors}
                onChange={(e) =>
                  props.onSaveConfig({ recentFullFloors: Number(e.target.value) })
                }
              />
              <span className="cm-hint">
                Older turns stay in the JSONL archive and are rehydrated as concise summaries.
              </span>
            </label>

            <div className="cm-two-col">
              <label className="cm-field">
                <span className="cm-label">Reply language</span>
                <select
                  className="ds-input"
                  value={state.config.replyLanguage}
                  onChange={(e) =>
                    props.onSaveConfig({
                      replyLanguage: e.target.value as CompanionMemoryConfig['replyLanguage'],
                    })
                  }
                >
                  <option value="ja_with_subtitle">Japanese speech + subtitle</option>
                  <option value="ja_only">Japanese only</option>
                </select>
              </label>

              <label className="cm-field">
                <span className="cm-label">Subtitle language</span>
                <select
                  className="ds-input"
                  value={state.config.subtitleLanguage}
                  disabled={state.config.replyLanguage === 'ja_only'}
                  onChange={(e) =>
                    props.onSaveConfig({
                      subtitleLanguage: e.target.value as CompanionMemoryConfig['subtitleLanguage'],
                    })
                  }
                >
                  <option value="en">English</option>
                  <option value="zh">Chinese</option>
                </select>
              </label>
            </div>

            <div className="cm-two-col">
              <label className="cm-field">
                <span className="cm-label">Character chat model</span>
                <select
                  className="ds-input"
                  aria-label="Character chat model"
                  value={state.config.model?.trim() || DEFAULT_AGENT_MODEL}
                  onChange={(e) => props.onSaveConfig({ model: e.target.value })}
                >
                  {ensureModelOptions(
                    props.models ?? [],
                    state.config.model?.trim() || DEFAULT_AGENT_MODEL,
                  ).map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="cm-field">
                <span className="cm-label">Thinking level</span>
                <select
                  className="ds-input"
                  aria-label="Character chat thinking level"
                  value={state.config.thoughtLevel?.trim() || DEFAULT_THOUGHT_LEVEL}
                  onChange={(e) => props.onSaveConfig({ thoughtLevel: e.target.value })}
                >
                  {ensureModelOptions(
                    props.thoughtLevels ?? [],
                    state.config.thoughtLevel?.trim() || DEFAULT_THOUGHT_LEVEL,
                  ).map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <span className="cm-hint">
              Shared across all 16 characters and saved across restarts (also selectable next to the
              chat box and in Tweaks).
            </span>
          </div>

          <div className="cm-card">
            <div className="cm-row-between">
              <strong className="cm-section-title">Archive slots</strong>
              <button type="button" className="ds-btn ds-btn--sm" onClick={props.onCreateSlot}>
                <PlusIcon size={13} />
                <span>New slot</span>
              </button>
            </div>
            <div className="cm-list">
              {state.slots.map((slot) => {
                const active = slot.slotId === state.activeSlotId;
                return (
                  <div key={slot.slotId} className={`cm-slot-row ${active ? 'is-active' : ''}`}>
                    <div>
                      <strong>{slot.label}</strong>
                    </div>
                    <div className="cm-mem-actions">
                      {!active && (
                        <button
                          type="button"
                          className="ds-btn ds-btn--sm"
                          onClick={() => props.onSwitchSlot(slot.slotId)}
                        >
                          Switch
                        </button>
                      )}
                      {active && <span className="cm-pill cm-pill--pin">Active</span>}
                      {slot.slotId !== 'default' && (
                        <button
                          type="button"
                          className="ds-icon-btn"
                          aria-label={`Delete slot ${slot.label}`}
                          onClick={() => props.onDeleteSlot(slot.slotId)}
                        >
                          <TrashIcon size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
