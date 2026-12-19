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
  type UiLanguage,
  type UserPersona,
} from '@antigravity-space/shared';
import { getLocalizedIdolName, useI18n } from '../../i18n/index.js';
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

function getLocalizedCardName(
  card: Pick<CharacterProfile, 'id' | 'idolId' | 'name'>,
  lang: UiLanguage,
): string {
  if (lang !== 'zh') return card.name;
  const roster = getIdolById(card.idolId) ?? getIdolByCardId(card.id);
  if (roster && card.name === roster.name) {
    return getLocalizedIdolName(roster, lang, card.name);
  }
  return card.name;
}

function formatSlotLabel(label: string, lang: UiLanguage): string {
  if (lang !== 'zh') return label;
  const match = /^Slot\s+(\d+)\s*\((\d+)\s+turns?\)$/i.exec(label.trim());
  if (!match) return label;
  return `槽位 ${match[1]}（${match[2]} 轮）`;
}

export function CharacterMemoryModal(props: CharacterMemoryModalProps) {
  const { state } = props;
  const { lang, locale, pick, t } = useI18n();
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
    const timer = window.setTimeout(() => setNotice(null), 2600);
    return () => window.clearTimeout(timer);
  }, [notice]);

  if (!state || !cardDraft || !personaDraft) {
    return (
      <div className="cm-empty">
        {pick('Loading companion profile and memory...', '正在加载角色档案与记忆...')}
      </div>
    );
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
    flash(
      pick(
        'Character saved. Next turn refreshes the session anchor.',
        '已保存角色设定。下一轮对话将刷新会话锚点。',
      ),
    );
  };

  const handleSaveNote = () => {
    props.onSaveCard({
      ...state.card,
      authorsNoteEnabled: noteEnabled,
      authorsNote: noteText,
      updatedAt: new Date().toISOString(),
    });
    flash(pick("Author's Note saved.", '已保存作者注释。'));
  };

  const handleSavePersona = () => {
    props.onSavePersona({
      ...personaDraft,
      name: personaDraft.name.trim() || 'プロデューサー',
      updatedAt: new Date().toISOString(),
    });
    flash(pick('Persona saved.', '已保存个人设定。'));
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
    flash(
      memoryDraft.id
        ? pick('Memory updated.', '记忆已更新。')
        : pick('Memory added.', '已添加记忆。'),
    );
  };

  const handleImportFile = (file: File) => {
    const lower = file.name.toLowerCase();
    const fallbackName = file.name.replace(/\.(png|json)$/i, '');
    const reader = new FileReader();
    if (lower.endsWith('.json')) {
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          props.onImportCard('json', reader.result, fallbackName);
          flash(pick('Imported JSON card.', '已导入 JSON 角色卡。'));
        }
      };
      reader.readAsText(file);
    } else if (lower.endsWith('.png')) {
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          const comma = reader.result.indexOf(',');
          const b64 = comma === -1 ? reader.result : reader.result.slice(comma + 1);
          props.onImportCard('png_base64', b64, fallbackName);
          flash(pick('Imported PNG card.', '已导入 PNG 角色卡。'));
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const ratioPct = Math.round(state.contextRatio * 100);
  const rotatePct = Math.round(state.config.rotateAtContextRatio * 100);
  const linkedRoster = getIdolById(state.card.idolId) ?? getIdolByCardId(state.card.id);
  const linkedVoice = getIdolVoiceBase(state.card);
  const activeCardDisplayName = getLocalizedCardName(state.card, lang);

  return (
    <div className="cm-root ds-scope">
      <div
        className="cm-tabs"
        role="tablist"
        aria-label={pick('Character and memory sections', '角色与记忆分区')}
      >
        {(
          [
            ['character', pick('Character', '角色')],
            ['you', pick('You', '关于你')],
            ['memories', pick(`Memories (${state.memories.length})`, `记忆 (${state.memories.length})`)],
            ['context', pick('Context', '上下文')],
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
            title={pick('Open character conversation history', '打开角色聊天记录')}
          >
            <ClockIcon size={13} />
            <span>
              {pick('History', '记录')}
              {state.totalTurns > 0 ? ` (${state.totalTurns})` : ''}
            </span>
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
              <span className="cm-label">{pick('Active card', '当前角色卡')}</span>
              <select
                className="ds-input"
                aria-label={pick('Active character card', '当前角色卡')}
                value={state.card.id}
                onChange={(e) => props.onSelectCard(e.target.value)}
              >
                {state.cards.map((c) => {
                  const voice = getIdolVoiceBase(c);
                  const displayName = getLocalizedCardName(c, lang);
                  return (
                    <option key={c.id} value={c.id}>
                      {voice === null
                        ? pick(`${displayName} (no voice sample)`, `${displayName}（无语音样本）`)
                        : displayName}
                    </option>
                  );
                })}
              </select>
            </label>
            <label className="ds-btn cm-import-btn">
              {pick('Import V2/V3 JSON or PNG', '导入 V2/V3 JSON 或 PNG')}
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
              ? pick(
                  `Linked 3D avatar: ${linkedRoster.name} (${linkedRoster.idolId}) · Linked voice: ${linkedVoice ?? 'none (silent)'}. Switching cards updates both.`,
                  `关联 3D 形象：${getLocalizedIdolName(linkedRoster, lang)} (${linkedRoster.idolId}) · 关联语音：${linkedVoice ?? '无（静音）'}。切换角色卡会同时更新两者。`,
                )
              : pick(
                  'Custom card. Switching keeps your current 3D avatar and TTS voice.',
                  '自定义角色卡。切换时会保留当前的 3D 形象与语音设置。',
                )}
          </p>
          <p className="cm-hint">
            {pick(
              'Imported cards keep text fields and lorebook entries only. Scripts, regex rules, and extensions are stripped automatically.',
              '导入的角色卡仅保留文本字段与世界书条目，脚本、正则规则和扩展数据会自动移除。',
            )}
          </p>

          <label className="cm-field">
            <span className="cm-label">{pick('Name', '名称')}</span>
            <input
              type="text"
              className="ds-input"
              value={cardDraft.name}
              onChange={(e) => setCardDraft({ ...cardDraft, name: e.target.value })}
            />
          </label>

          <label className="cm-field">
            <span className="cm-label">{pick('Description', '角色简介')}</span>
            <textarea
              className="ds-input cm-textarea"
              rows={3}
              value={cardDraft.description}
              onChange={(e) => setCardDraft({ ...cardDraft, description: e.target.value })}
            />
          </label>

          <label className="cm-field">
            <span className="cm-label">{pick('Personality', '性格特征')}</span>
            <textarea
              className="ds-input cm-textarea"
              rows={2}
              value={cardDraft.personality}
              onChange={(e) => setCardDraft({ ...cardDraft, personality: e.target.value })}
            />
          </label>

          <label className="cm-field">
            <span className="cm-label">{pick('Scenario', '情景设定')}</span>
            <textarea
              className="ds-input cm-textarea"
              rows={2}
              value={cardDraft.scenario}
              onChange={(e) => setCardDraft({ ...cardDraft, scenario: e.target.value })}
            />
          </label>

          <label className="cm-field">
            <span className="cm-label">{pick('Opening greeting', '开场白')}</span>
            <textarea
              className="ds-input cm-textarea"
              rows={2}
              value={cardDraft.firstMessage}
              onChange={(e) => setCardDraft({ ...cardDraft, firstMessage: e.target.value })}
            />
          </label>

          <label className="cm-field">
            <span className="cm-label">{pick('Example dialogue', '示例对话')}</span>
            <textarea
              className="ds-input cm-textarea cm-mono"
              rows={3}
              value={cardDraft.messageExample}
              onChange={(e) => setCardDraft({ ...cardDraft, messageExample: e.target.value })}
            />
          </label>

          <label className="cm-field">
            <span className="cm-label">{pick('System prompt', '系统提示词')}</span>
            <textarea
              className="ds-input cm-textarea"
              rows={2}
              value={cardDraft.systemPrompt}
              onChange={(e) => setCardDraft({ ...cardDraft, systemPrompt: e.target.value })}
            />
          </label>

          <label className="cm-field">
            <span className="cm-label">{pick('Post-history reply rules', '对话后回复规则')}</span>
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
              {pick('Save character', '保存角色')}
            </button>
          </div>
        </div>
      )}

      {tab === 'you' && (
        <div className="cm-panel" role="tabpanel">
          <p className="cm-hint">
            {pick(
              'Used whenever {{user}} or {{persona}} appears in the character prompt.',
              '当角色提示词中出现 {{user}} 或 {{persona}} 时会自动替换。',
            )}
          </p>
          <label className="cm-field">
            <span className="cm-label">{pick('Your name', '你的称呼')}</span>
            <input
              type="text"
              className="ds-input"
              value={personaDraft.name}
              onChange={(e) => setPersonaDraft({ ...personaDraft, name: e.target.value })}
            />
          </label>
          <label className="cm-field">
            <span className="cm-label">{pick('About you', '个人简介')}</span>
            <textarea
              className="ds-input cm-textarea"
              rows={5}
              value={personaDraft.description}
              onChange={(e) => setPersonaDraft({ ...personaDraft, description: e.target.value })}
            />
          </label>
          <div className="cm-footer-actions">
            <button type="button" className="ds-btn ds-btn--primary" onClick={handleSavePersona}>
              {pick('Save persona', '保存个人设定')}
            </button>
          </div>
        </div>
      )}

      {tab === 'memories' && (
        <div className="cm-panel" role="tabpanel">
          <div className="cm-card">
            <div className="cm-row-between">
              <strong className="cm-section-title">{pick("Author's Note", '作者注释')}</strong>
              <label className="cm-check">
                <input
                  type="checkbox"
                  checked={noteEnabled}
                  onChange={(e) => setNoteEnabled(e.target.checked)}
                />
                <span>{pick('Inject every turn', '每轮对话注入')}</span>
              </label>
            </div>
            <textarea
              className="ds-input cm-textarea"
              aria-label={pick("Author's Note", '作者注释')}
              rows={2}
              placeholder={pick(
                'Optional tone reminder placed right before the latest message...',
                '可选的语气或情景提醒，会插入在最新一条消息之前...',
              )}
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
            />
            <div className="cm-footer-actions">
              <button type="button" className="ds-btn ds-btn--primary" onClick={handleSaveNote}>
                {pick("Save Author's Note", '保存作者注释')}
              </button>
            </div>
          </div>

          <div className="cm-row-between">
            <strong className="cm-section-title">
              {pick('Pinned and keyword memories', '常驻与关键词记忆')}
            </strong>
            <button
              type="button"
              className="ds-btn"
              onClick={() => {
                setMemoryDraft(EMPTY_MEMORY_DRAFT);
                setMemoryFormOpen((v) => !v);
              }}
            >
              <PlusIcon size={14} />
              <span>{pick('Add memory', '添加记忆')}</span>
            </button>
          </div>

          {memoryFormOpen && (
            <div className="cm-card cm-card--accent">
              <label className="cm-field">
                <span className="cm-label">{pick('Title', '标题')}</span>
                <input
                  type="text"
                  className="ds-input"
                  value={memoryDraft.title}
                  onChange={(e) => setMemoryDraft({ ...memoryDraft, title: e.target.value })}
                />
              </label>
              <label className="cm-field">
                <span className="cm-label">{pick('Fact or note', '记忆内容')}</span>
                <textarea
                  className="ds-input cm-textarea"
                  rows={2}
                  value={memoryDraft.content}
                  onChange={(e) => setMemoryDraft({ ...memoryDraft, content: e.target.value })}
                />
              </label>
              <div className="cm-row-between cm-wrap">
                <label className="cm-field cm-field--grow">
                  <span className="cm-label">
                    {pick('Keywords (comma-separated)', '触发关键词（用逗号分隔）')}
                  </span>
                  <input
                    type="text"
                    className="ds-input"
                    placeholder={pick('tea, hojicha, favorite drink', '茶, 焙茶, 喜欢的饮品')}
                    value={memoryDraft.keysText}
                    onChange={(e) => setMemoryDraft({ ...memoryDraft, keysText: e.target.value })}
                  />
                </label>
                <label className="cm-field cm-field--narrow">
                  <span className="cm-label">{pick('Priority', '优先级')}</span>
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
                <span>{pick('Pin always (ignore keywords)', '始终常驻（忽略关键词）')}</span>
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
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  className="ds-btn ds-btn--primary"
                  disabled={!memoryDraft.title.trim() || !memoryDraft.content.trim()}
                  onClick={handleSaveMemory}
                >
                  {memoryDraft.id
                    ? pick('Update memory', '更新记忆')
                    : pick('Save memory', '保存记忆')}
                </button>
              </div>
            </div>
          )}

          {state.memories.length === 0 ? (
            <p className="cm-hint">
              {pick(
                `No memory entries yet. Add pinned facts ${state.card.name} should always remember or keyword notes recalled when a topic comes up.`,
                `还没有记忆条目。添加需要 ${activeCardDisplayName} 始终记住的常驻设定，或在聊到相关话题时唤起的关键词笔记。`,
              )}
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
                        {entry.constant
                          ? pick('Pinned', '常驻')
                          : entry.keys.join(lang === 'zh' ? '、' : ', ') ||
                            pick('No keywords', '无关键词')}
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
                        {entry.constant ? pick('Unpin', '取消常驻') : pick('Pin', '设为常驻')}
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
                        {entry.enabled ? pick('Disable', '停用') : pick('Enable', '启用')}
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
                        {t('common.edit')}
                      </button>
                      <button
                        type="button"
                        className="ds-icon-btn"
                        aria-label={pick(`Delete ${entry.title}`, `删除 ${entry.title}`)}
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
              <strong className="cm-section-title">
                {pick('Active session context', '当前会话上下文')}
              </strong>
              <span className="ds-tabular cm-hint">
                {pick(
                  `${ratioPct}% of window (rotates at ${rotatePct}%)`,
                  `窗口占用 ${ratioPct}%（达到 ${rotatePct}% 自动轮换）`,
                )}
              </span>
            </div>
            <div
              className="cm-meter"
              aria-label={pick(`Context usage ${ratioPct} percent`, `上下文占用 ${ratioPct}%`)}
            >
              <div
                className={`cm-meter-fill ${ratioPct >= rotatePct ? 'is-high' : ''}`}
                style={{ width: `${Math.min(100, ratioPct)}%` }}
              />
              <div
                className="cm-meter-marker"
                style={{ left: `${rotatePct}%` }}
                title={pick(`Auto-rotation threshold: ${rotatePct}%`, `自动轮换阈值：${rotatePct}%`)}
              />
            </div>
            <div className="cm-stats-grid ds-tabular">
              <div>
                <span className="cm-stat-label">{pick('Saved turns', '已保存轮次')}</span>
                <strong>{state.totalTurns}</strong>
              </div>
              <div>
                <span className="cm-stat-label">{pick('Since rotation', '距上次轮换')}</span>
                <strong>
                  {state.turnsSinceRotation} / {state.config.rotateEveryTurns}
                </strong>
              </div>
              <div>
                <span className="cm-stat-label">{pick('Tokens used', '已用 Token')}</span>
                <strong>
                  {state.contextUsed.toLocaleString(locale)} /{' '}
                  {state.contextSize.toLocaleString(locale)}
                </strong>
              </div>
            </div>
            <div className="cm-footer-actions">
              {props.onOpenHistory && (
                <button type="button" className="ds-btn" onClick={props.onOpenHistory}>
                  {pick('Open turn history', '打开对话记录')}
                </button>
              )}
              <button
                type="button"
                className="ds-btn ds-btn--primary"
                onClick={() => {
                  props.onRotateSession();
                  flash(
                    pick(
                      'Queued fresh memory session for next reply.',
                      '已排程刷新记忆会话，将在下一条回复生效。',
                    ),
                  );
                }}
              >
                <RefreshIcon size={14} />
                <span>{pick('Refresh Memory Session', '刷新记忆会话')}</span>
              </button>
            </div>
          </div>

          <div className="cm-card">
            <label className="cm-field">
              <span className="cm-label">
                {pick(
                  `Recent verbatim floors (${state.config.recentFullFloors})`,
                  `保留最近完整轮次 (${state.config.recentFullFloors})`,
                )}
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
                {pick(
                  'Older turns stay in the JSONL archive and are rehydrated as concise summaries.',
                  '更早的对话保存在 JSONL 归档中，并以精简摘要形式重新注入上下文。',
                )}
              </span>
            </label>

            <div className="cm-two-col">
              <label className="cm-field">
                <span className="cm-label">{pick('Reply language', '回复语言')}</span>
                <select
                  className="ds-input"
                  value={state.config.replyLanguage}
                  onChange={(e) =>
                    props.onSaveConfig({
                      replyLanguage: e.target.value as CompanionMemoryConfig['replyLanguage'],
                    })
                  }
                >
                  <option value="ja_with_subtitle">
                    {pick('Japanese speech + subtitle', '日语语音 + 字幕')}
                  </option>
                  <option value="ja_only">{pick('Japanese only', '仅日语')}</option>
                </select>
              </label>

              <label className="cm-field">
                <span className="cm-label">{pick('Subtitle language', '字幕语言')}</span>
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
                  <option value="en">{pick('English', '英语')}</option>
                  <option value="zh">{pick('Chinese', '简体中文')}</option>
                </select>
              </label>
            </div>

            <div className="cm-two-col">
              <label className="cm-field">
                <span className="cm-label">{pick('Character chat model', '角色对话模型')}</span>
                <select
                  className="ds-input"
                  aria-label={pick('Character chat model', '角色对话模型')}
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
                <span className="cm-label">{pick('Thinking level', '思考深度')}</span>
                <select
                  className="ds-input"
                  aria-label={pick('Character chat thinking level', '角色对话思考深度')}
                  value={state.config.thoughtLevel?.trim() || DEFAULT_THOUGHT_LEVEL}
                  onChange={(e) => props.onSaveConfig({ thoughtLevel: e.target.value })}
                >
                  {ensureModelOptions(
                    props.thoughtLevels ?? [],
                    state.config.thoughtLevel?.trim() || DEFAULT_THOUGHT_LEVEL,
                  ).map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <span className="cm-hint">
              {pick(
                'Shared across all 16 characters and saved across restarts (also selectable next to the chat box and in Tweaks).',
                '所有 16 位角色共用并在重启后保留（也可在输入框旁及设置中切换）。',
              )}
            </span>
          </div>

          <div className="cm-card">
            <div className="cm-row-between">
              <strong className="cm-section-title">{pick('Archive slots', '存档槽位')}</strong>
              <button type="button" className="ds-btn ds-btn--sm" onClick={props.onCreateSlot}>
                <PlusIcon size={13} />
                <span>{pick('New slot', '新建槽位')}</span>
              </button>
            </div>
            <div className="cm-list">
              {state.slots.map((slot) => {
                const active = slot.slotId === state.activeSlotId;
                const slotLabel = formatSlotLabel(slot.label, lang);
                return (
                  <div key={slot.slotId} className={`cm-slot-row ${active ? 'is-active' : ''}`}>
                    <div>
                      <strong>{slotLabel}</strong>
                    </div>
                    <div className="cm-mem-actions">
                      {!active && (
                        <button
                          type="button"
                          className="ds-btn ds-btn--sm"
                          onClick={() => props.onSwitchSlot(slot.slotId)}
                        >
                          {pick('Switch', '切换')}
                        </button>
                      )}
                      {active && <span className="cm-pill cm-pill--pin">{pick('Active', '当前')}</span>}
                      {slot.slotId !== 'default' && (
                        <button
                          type="button"
                          className="ds-icon-btn"
                          aria-label={pick(`Delete slot ${slot.label}`, `删除槽位 ${slotLabel}`)}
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
