import { useMemo, useState } from 'react';
import type { SessionSummary } from '@antigravity-space/shared';
import { useI18n, type I18nContextValue } from '../i18n/index.js';

export interface ConversationsPanelProps {
  readonly sessions: readonly SessionSummary[];
  readonly activeSessionId: string;
  onNewSession(): void;
  onLoadSession(sessionId: string): void;
  onRenameSession(sessionId: string, title: string): void;
  onDeleteSession(sessionId: string): void;
  onClose(): void;
}

function formatUpdatedAt(
  iso: string | undefined,
  locale: I18nContextValue['locale'],
  pick: I18nContextValue['pick'],
): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  const diffMin = Math.floor((Date.now() - ts) / 60_000);
  if (diffMin < 1) return pick('just now', '刚刚');
  if (diffMin < 60) return pick(`${diffMin}m ago`, `${diffMin} 分钟前`);
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return pick(`${diffHours}h ago`, `${diffHours} 小时前`);
  return new Date(ts).toLocaleDateString(locale);
}

export function ConversationsPanel(props: ConversationsPanelProps) {
  const { locale, t, pick } = useI18n();
  const [query, setQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return props.sessions;
    return props.sessions.filter(
      (s) =>
        s.title.toLowerCase().includes(q) || s.sessionId.toLowerCase().includes(q),
    );
  }, [props.sessions, query]);

  return (
    <aside className="dock-card" aria-label={pick('Saved Conversations', '已保存的对话')}>
      <div className="drawer-header">
        <h2>{pick('Conversations', '对话列表')}</h2>
        <div className="drawer-header-actions">
          <button type="button" className="btn-primary" onClick={props.onNewSession}>
            {pick('+ New', '+ 新建')}
          </button>
          <button type="button" className="btn-ghost" onClick={props.onClose}>
            {t('common.close')}
          </button>
        </div>
      </div>

      <div className="drawer-body">
        <input
          className="text-input"
          placeholder={pick('Search saved agy conversations...', '搜索已保存的 agy 对话...')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />

        <p className="hint-text">
          {pick(
            'Conversations are saved automatically by agy CLI. Click any thread to restore its chat history and context.',
            '对话会由 agy CLI 自动保存。点击任意对话即可恢复聊天记录和上下文。',
          )}
        </p>

        <div className="conv-list">
          {filtered.length === 0 ? (
            <p className="hint-text">
              {pick('No saved conversations match your filter.', '没有符合筛选条件的已保存对话。')}
            </p>
          ) : (
            filtered.map((s) => {
              const isActive = s.sessionId === props.activeSessionId;
              const isEditing = editingId === s.sessionId;
              return (
                <div
                  key={s.sessionId}
                  className={`conv-item ${isActive ? 'conv-item-active' : ''}`}
                >
                  {isEditing ? (
                    <form
                      className="conv-rename-form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (draftTitle.trim()) {
                          props.onRenameSession(s.sessionId, draftTitle.trim());
                        }
                        setEditingId(null);
                      }}
                    >
                      <input
                        className="text-input"
                        value={draftTitle}
                        onChange={(e) => setDraftTitle(e.target.value)}
                        autoFocus
                      />
                      <button type="submit" className="btn-primary">
                        {t('common.save')}
                      </button>
                      <button
                        type="button"
                        className="btn-ghost"
                        onClick={() => setEditingId(null)}
                      >
                        {t('common.cancel')}
                      </button>
                    </form>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="conv-select-btn"
                        onClick={() => props.onLoadSession(s.sessionId)}
                      >
                        <span className="conv-title">{s.title}</span>
                        <span className="conv-meta">
                          {formatUpdatedAt(s.updatedAt, locale, pick)} · {s.sessionId.slice(0, 8)}
                        </span>
                      </button>
                      <div className="conv-item-actions">
                        <button
                          type="button"
                          className="btn-ghost"
                          onClick={() => {
                            setEditingId(s.sessionId);
                            setDraftTitle(s.title);
                          }}
                        >
                          {pick('Rename', '重命名')}
                        </button>
                        <button
                          type="button"
                          className="btn-ghost danger"
                          onClick={() => props.onDeleteSession(s.sessionId)}
                        >
                          {t('common.delete')}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </aside>
  );
}
