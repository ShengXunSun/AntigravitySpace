import { useEffect, useMemo, useRef, useState } from 'react';
import {
  getIdolByCardId,
  getIdolById,
  getIdolVoiceBase,
  stripIrodoriTags,
  type AvatarMood,
  type CharacterProfile,
  type CompanionConversationSummary,
  type CompanionHistoryPage,
  type CompanionSlotSummary,
  type CompanionTurn,
  type ModelOption,
  type UiLanguage,
} from '@antigravity-space/shared';
import { stripMemorySummaryForUi } from '../../hooks/useCompanion.js';
import {
  getLocalizedIdolName,
  getLocalizedIdolShortName,
  getLocalizedMoodLabel,
  useI18n,
} from '../../i18n/index.js';
import { formatRelativeTime } from '../../utils/format.js';
import {
  formatModelName,
  formatShortModelName,
  formatTurnTimestamp,
} from '../../utils/modelLabels.js';
import { ChatImageThumbnails } from '../space/ChatImageAttachments.js';
import { PlusIcon, RefreshIcon, SearchIcon, TrashIcon, XIcon } from '../space/Icons.js';

const PAGE_SIZE = 100;

export interface CompanionHistoryModalProps {
  readonly activeCardId: string;
  readonly activeCardName: string;
  readonly activeSlotId: string;
  readonly activeSlots: readonly CompanionSlotSummary[];
  readonly activeTurns: readonly CompanionTurn[];
  readonly activeTotalTurns: number;
  readonly cards: readonly CharacterProfile[];
  readonly models?: readonly ModelOption[];
  readonly onFetchConversations?: () => Promise<CompanionConversationSummary[]>;
  readonly onFetchHistory?: (params?: {
    readonly cardId?: string;
    readonly slotId?: string;
    readonly limit?: number;
    readonly beforeIndex?: number;
    readonly query?: string;
  }) => Promise<CompanionHistoryPage | null>;
  readonly onContinueInChat?: (cardId: string, slotId: string) => void;
  readonly onCreateSlot?: (target?: { readonly cardId?: string; readonly activate?: boolean }) => void;
  readonly onDeleteSlot?: (slotId: string, cardId?: string) => void;
  readonly onEditSummary: (
    turnId: string,
    summary: string,
    target?: { readonly cardId?: string; readonly slotId?: string },
  ) => void;
  readonly onRollback: (
    turnId: string,
    inclusive: boolean,
    target?: { readonly cardId?: string; readonly slotId?: string },
  ) => void;
  readonly onReplayVoice?: (
    text: string,
    opts: { readonly cardId: string; readonly mood: AvatarMood },
  ) => void;
}

function slotBaseTitle(slotId: string, slotIndex: number, lang: UiLanguage): string {
  const num = slotId === 'default' ? 1 : slotIndex + 1;
  return lang === 'zh' ? `槽位 ${num}` : `Slot ${num}`;
}

function getLocalizedConvShortName(
  conv: Pick<CompanionConversationSummary, 'cardId' | 'idolId' | 'shortName'>,
  lang: UiLanguage,
): string {
  if (lang !== 'zh') return conv.shortName;
  const roster = getIdolById(conv.idolId) ?? getIdolByCardId(conv.cardId);
  return roster ? getLocalizedIdolShortName(roster, 'zh', conv.shortName) : conv.shortName;
}

function getLocalizedConvCardName(
  conv: Pick<CompanionConversationSummary, 'cardId' | 'idolId' | 'cardName'> | null,
  fallbackName: string,
  lang: UiLanguage,
): string {
  const raw = conv?.cardName ?? fallbackName;
  if (lang !== 'zh') return raw;
  const roster = getIdolById(conv?.idolId) ?? getIdolByCardId(conv?.cardId);
  if (roster && raw === roster.name) {
    return getLocalizedIdolName(roster, 'zh', raw);
  }
  return raw;
}

function formatLocalizedTurnTimestamp(
  iso: string | undefined,
  lang: UiLanguage,
  locale: 'en-US' | 'zh-CN',
): string {
  if (lang !== 'zh') return formatTurnTimestamp(iso);
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const date = new Date(ts);
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) {
    return new Intl.DateTimeFormat(locale, {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
  }
  const sameYear = date.getFullYear() === now.getFullYear();
  return new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function CompanionHistoryModal({
  activeCardId,
  activeCardName,
  activeSlotId,
  activeSlots,
  activeTurns,
  activeTotalTurns,
  cards,
  models = [],
  onFetchConversations,
  onFetchHistory,
  onContinueInChat,
  onCreateSlot,
  onDeleteSlot,
  onEditSummary,
  onRollback,
  onReplayVoice,
}: CompanionHistoryModalProps) {
  const { lang, locale, pick, t } = useI18n();
  const [selectedCardId, setSelectedCardId] = useState(activeCardId);
  const [selectedSlotId, setSelectedSlotId] = useState(activeSlotId);
  const [filterMode, setFilterMode] = useState<'with_history' | 'all'>('with_history');
  const [conversations, setConversations] = useState<CompanionConversationSummary[] | null>(null);
  const [pageTurns, setPageTurns] = useState<CompanionTurn[] | null>(null);
  const [totalTurns, setTotalTurns] = useState(activeTotalTurns);
  const [matchedTurns, setMatchedTurns] = useState(activeTotalTurns);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [editingTurnId, setEditingTurnId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [confirmTurnId, setConfirmTurnId] = useState<string | null>(null);
  const [confirmDeleteSlotKey, setConfirmDeleteSlotKey] = useState<string | null>(null);
  const [savedTurnId, setSavedTurnId] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const pendingScrollRestoreRef = useRef<number | null>(null);
  const shouldScrollBottomRef = useRef(true);
  const requestSeqRef = useRef(0);

  const isViewingActive = selectedCardId === activeCardId && selectedSlotId === activeSlotId;

  useEffect(() => {
    if (!searchInput.trim()) {
      setDebouncedQuery('');
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 180);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (!onFetchConversations) return;
    let cancelled = false;
    void onFetchConversations().then((list) => {
      if (!cancelled && list.length > 0) {
        setConversations(list);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    onFetchConversations,
    activeCardId,
    activeSlotId,
    activeTotalTurns,
    activeSlots.length,
    refreshTick,
  ]);

  useEffect(() => {
    setEditingTurnId(null);
    setConfirmTurnId(null);
    shouldScrollBottomRef.current = !debouncedQuery;
    if (!onFetchHistory) {
      setPageTurns(null);
      setHasMore(false);
      return;
    }
    const seq = ++requestSeqRef.current;
    setLoading(true);
    void onFetchHistory({
      cardId: selectedCardId,
      slotId: selectedSlotId,
      limit: PAGE_SIZE,
      query: debouncedQuery || undefined,
    })
      .then((page) => {
        if (seq !== requestSeqRef.current) return;
        setLoading(false);
        if (!page) {
          setPageTurns(isViewingActive ? null : []);
          setTotalTurns(isViewingActive ? activeTotalTurns : 0);
          setMatchedTurns(isViewingActive ? activeTotalTurns : 0);
          setHasMore(false);
          return;
        }
        setPageTurns(page.turns);
        setTotalTurns(page.totalTurns);
        setMatchedTurns(page.matchedTurns);
        setHasMore(page.hasMore);
      })
      .catch(() => {
        if (seq !== requestSeqRef.current) return;
        setLoading(false);
      });
  }, [
    onFetchHistory,
    selectedCardId,
    selectedSlotId,
    debouncedQuery,
    activeTotalTurns,
    isViewingActive,
    refreshTick,
  ]);

  const fallbackConversations = useMemo<CompanionConversationSummary[]>(() => {
    if (cards.length === 0) {
      return [
        {
          cardId: activeCardId,
          cardName: activeCardName,
          shortName: activeCardName.trim().split(/\s+/).pop() || activeCardName,
          idolId: null,
          hasVoiceSample: true,
          slots:
            activeSlots.length > 0
              ? [...activeSlots]
              : [
                  {
                    slotId: activeSlotId,
                    storyKey: activeCardId,
                    label:
                      lang === 'zh'
                        ? `槽位 1（${activeTotalTurns} 轮）`
                        : `Slot 1 (${activeTotalTurns} ${activeTotalTurns === 1 ? 'turn' : 'turns'})`,
                    turnCount: activeTotalTurns,
                    updatedAt: '',
                  },
                ],
          totalTurns: activeTotalTurns,
          updatedAt: activeSlots[0]?.updatedAt ?? '',
        },
      ];
    }
    return cards.map((card) => {
      const roster = getIdolById(card.idolId) ?? getIdolByCardId(card.id);
      const isCurrent = card.id === activeCardId;
      const slots: CompanionSlotSummary[] = isCurrent
        ? [...activeSlots]
        : [
            {
              slotId: 'default',
              storyKey: card.id,
              label: lang === 'zh' ? '槽位 1（0 轮）' : 'Slot 1 (0 turns)',
              turnCount: 0,
              updatedAt: '',
            },
          ];
      return {
        cardId: card.id,
        cardName: card.name,
        shortName: roster?.shortName ?? (card.name.trim().split(/\s+/).pop() || card.name),
        idolId: roster?.idolId ?? card.idolId ?? null,
        hasVoiceSample: Boolean(getIdolVoiceBase(card)),
        slots,
        totalTurns: isCurrent ? activeTotalTurns : 0,
        updatedAt: isCurrent ? (activeSlots[0]?.updatedAt ?? '') : '',
      };
    });
  }, [activeCardId, activeCardName, activeSlotId, activeSlots, activeTotalTurns, cards, lang]);

  const allConversations = useMemo(() => {
    const base = conversations && conversations.length > 0 ? conversations : fallbackConversations;
    return base.map((conv) => {
      if (conv.cardId !== activeCardId) return conv;
      if (conv.totalTurns === activeTotalTurns && conv.slots.length === activeSlots.length) {
        return conv;
      }
      return {
        ...conv,
        slots: activeSlots.length > 0 ? [...activeSlots] : conv.slots,
        totalTurns: Math.max(conv.totalTurns, activeTotalTurns),
      };
    });
  }, [conversations, fallbackConversations, activeCardId, activeSlots, activeTotalTurns]);

  const withHistoryCount = useMemo(
    () => allConversations.filter((c) => c.totalTurns > 0).length,
    [allConversations],
  );

  const visibleConversations = useMemo(() => {
    if (filterMode === 'all') return allConversations;
    const filtered = allConversations.filter(
      (c) => c.totalTurns > 0 || c.cardId === selectedCardId || c.cardId === activeCardId,
    );
    return filtered.length > 0 ? filtered : allConversations;
  }, [allConversations, filterMode, selectedCardId, activeCardId]);

  const selectedConv = useMemo(
    () => allConversations.find((c) => c.cardId === selectedCardId) ?? allConversations[0] ?? null,
    [allConversations, selectedCardId],
  );

  const selectedSlot = useMemo(
    () =>
      selectedConv?.slots.find((s) => s.slotId === selectedSlotId) ??
      selectedConv?.slots[0] ??
      null,
    [selectedConv, selectedSlotId],
  );

  const selectedSlotIdx = selectedConv
    ? Math.max(
        0,
        selectedConv.slots.findIndex((s) => s.slotId === selectedSlotId),
      )
    : 0;

  const displayedTurns = useMemo<readonly CompanionTurn[]>(() => {
    if (pageTurns !== null) return pageTurns;
    if (!isViewingActive) return [];
    const needle = debouncedQuery.trim().toLowerCase();
    if (!needle) return activeTurns;
    return activeTurns.filter((t) =>
      [
        t.userMessage,
        stripIrodoriTags(t.spokenText),
        t.displayText,
        t.memorySummary ?? '',
        ...(t.images ?? []).map((img) => img.name),
      ]
        .join('\n')
        .toLowerCase()
        .includes(needle),
    );
  }, [pageTurns, isViewingActive, debouncedQuery, activeTurns]);

  const effectiveTotalTurns = pageTurns !== null ? totalTurns : isViewingActive ? activeTotalTurns : 0;
  const effectiveMatchedTurns = pageTurns !== null ? matchedTurns : displayedTurns.length;
  const selectedCardName = getLocalizedConvCardName(selectedConv, activeCardName, lang);
  const selectedHasVoice = selectedConv?.hasVoiceSample ?? false;

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (pendingScrollRestoreRef.current !== null) {
      const delta = el.scrollHeight - pendingScrollRestoreRef.current;
      el.scrollTop = Math.max(0, delta);
      pendingScrollRestoreRef.current = null;
      return;
    }
    if (shouldScrollBottomRef.current && displayedTurns.length > 0) {
      el.scrollTop = el.scrollHeight;
      shouldScrollBottomRef.current = false;
    }
  }, [displayedTurns, selectedCardId, selectedSlotId]);

  const handleLoadOlder = async () => {
    if (!onFetchHistory || loadingMore || !hasMore || displayedTurns.length === 0) return;
    const oldest = displayedTurns[0];
    if (!oldest) return;
    const el = scrollRef.current;
    pendingScrollRestoreRef.current = el ? el.scrollHeight : null;
    setLoadingMore(true);
    try {
      const older = await onFetchHistory({
        cardId: selectedCardId,
        slotId: selectedSlotId,
        limit: PAGE_SIZE,
        beforeIndex: oldest.index,
        query: debouncedQuery || undefined,
      });
      if (older) {
        setPageTurns((prev) => {
          const base = prev ?? [...displayedTurns];
          const seen = new Set(base.map((t) => t.turnId));
          const merged = [...older.turns.filter((t) => !seen.has(t.turnId)), ...base];
          return merged;
        });
        setHasMore(older.hasMore);
        setTotalTurns(older.totalTurns);
        setMatchedTurns(older.matchedTurns);
      }
    } finally {
      setLoadingMore(false);
    }
  };

  const handleSelectConversation = (cardId: string, slotId: string) => {
    setSelectedCardId(cardId);
    setSelectedSlotId(slotId);
    setConfirmDeleteSlotKey(null);
    setConfirmTurnId(null);
    setEditingTurnId(null);
    if (cardId === activeCardId && slotId === activeSlotId && !debouncedQuery) {
      setPageTurns(null);
    }
  };

  const handleSaveSummary = (turn: CompanionTurn) => {
    const draft = drafts[turn.turnId] ?? turn.memorySummary ?? '';
    const target = isViewingActive
      ? undefined
      : { cardId: selectedCardId, slotId: selectedSlotId };
    onEditSummary(turn.turnId, draft, target);
    const cleaned = draft.trim();
    setPageTurns((prev) =>
      prev
        ? prev.map((t) => {
            if (t.turnId !== turn.turnId) return t;
            if (cleaned) return { ...t, memorySummary: cleaned };
            const { memorySummary: _drop, ...rest } = t;
            return rest;
          })
        : prev,
    );
    setEditingTurnId(null);
    setSavedTurnId(turn.turnId);
    window.setTimeout(() => {
      setSavedTurnId((cur) => (cur === turn.turnId ? null : cur));
    }, 1800);
  };

  const handleRollback = (turn: CompanionTurn, inclusive: boolean) => {
    const target = isViewingActive
      ? undefined
      : { cardId: selectedCardId, slotId: selectedSlotId };
    onRollback(turn.turnId, inclusive, target);
    setConfirmTurnId(null);
    setPageTurns((prev) => {
      if (!prev) return prev;
      const idx = prev.findIndex((t) => t.turnId === turn.turnId);
      if (idx === -1) return prev;
      const kept = inclusive ? prev.slice(0, idx + 1) : prev.slice(0, idx);
      return kept;
    });
    window.setTimeout(() => setRefreshTick((t) => t + 1), 160);
  };

  const handleCreateSlot = (cardId: string) => {
    if (!onCreateSlot) return;
    const isCurrentCard = cardId === activeCardId;
    if (isCurrentCard) {
      onCreateSlot();
    } else {
      onCreateSlot({ cardId, activate: false });
    }
    window.setTimeout(() => setRefreshTick((t) => t + 1), 180);
  };

  const handleDeleteSlot = (cardId: string, slotId: string) => {
    if (!onDeleteSlot || slotId === 'default') return;
    onDeleteSlot(slotId, cardId === activeCardId ? undefined : cardId);
    setConfirmDeleteSlotKey(null);
    if (selectedCardId === cardId && selectedSlotId === slotId) {
      setSelectedSlotId('default');
    }
    window.setTimeout(() => setRefreshTick((t) => t + 1), 180);
  };

  return (
    <div className="ch-shell ds-scope">
      <aside
        className="ch-sidebar"
        aria-label={pick('Character conversations', '角色对话列表')}
      >
        <div className="ch-sidebar-head">
          <div
            className="ch-filter-group"
            role="tablist"
            aria-label={pick('Filter characters', '筛选角色')}
          >
            <button
              type="button"
              role="tab"
              aria-selected={filterMode === 'with_history'}
              className={`ch-filter-btn ${filterMode === 'with_history' ? 'is-active' : ''}`}
              onClick={() => setFilterMode('with_history')}
            >
              {pick(`With history (${withHistoryCount})`, `有记录 (${withHistoryCount})`)}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filterMode === 'all'}
              className={`ch-filter-btn ${filterMode === 'all' ? 'is-active' : ''}`}
              onClick={() => setFilterMode('all')}
            >
              {pick(`All (${allConversations.length})`, `全部 (${allConversations.length})`)}
            </button>
          </div>
        </div>

        <div className="ch-sidebar-list">
          {visibleConversations.map((conv) => {
            const isCurrentCard = conv.cardId === activeCardId;
            const convShortName = getLocalizedConvShortName(conv, lang);
            return (
              <section key={conv.cardId} className="ch-card-group">
                <div className="ch-card-group-head">
                  <button
                    type="button"
                    className={`ch-card-title-btn ${selectedCardId === conv.cardId ? 'is-selected' : ''}`}
                    onClick={() =>
                      handleSelectConversation(
                        conv.cardId,
                        conv.cardId === selectedCardId
                          ? selectedSlotId
                          : isCurrentCard
                            ? activeSlotId
                            : 'default',
                      )
                    }
                  >
                    <span className="ch-card-name">{convShortName}</span>
                    {isCurrentCard && (
                      <span className="ch-pill ch-pill--active">{pick('Active', '当前')}</span>
                    )}
                    {!conv.hasVoiceSample && (
                      <span
                        className="ch-pill"
                        title={pick('No local voice sample bundled', '未内置本地语音样本')}
                      >
                        {pick('no voice sample', '无语音样本')}
                      </span>
                    )}
                    <span className="ch-card-count ds-tabular">{conv.totalTurns}</span>
                  </button>
                  {onCreateSlot && (
                    <button
                      type="button"
                      className="ch-slot-add-btn"
                      title={pick(
                        `New archive slot for ${convShortName}`,
                        `为 ${convShortName} 新建存档槽位`,
                      )}
                      aria-label={pick(
                        `New archive slot for ${convShortName}`,
                        `为 ${convShortName} 新建存档槽位`,
                      )}
                      onClick={() => handleCreateSlot(conv.cardId)}
                    >
                      <PlusIcon size={12} />
                    </button>
                  )}
                </div>

                <div className="ch-slot-list">
                  {conv.slots.map((slot, slotIdx) => {
                    const slotSelected =
                      conv.cardId === selectedCardId && slot.slotId === selectedSlotId;
                    const slotIsLive =
                      conv.cardId === activeCardId && slot.slotId === activeSlotId;
                    const deleteKey = `${conv.cardId}:${slot.slotId}`;
                    const rel = formatRelativeTime(slot.updatedAt || null, undefined, lang);
                    const slotTitle = slotBaseTitle(slot.slotId, slotIdx, lang);
                    return (
                      <div
                        key={deleteKey}
                        className={`ch-slot-item ${slotSelected ? 'is-selected' : ''}`}
                      >
                        <button
                          type="button"
                          className="ch-slot-select-btn"
                          onClick={() => handleSelectConversation(conv.cardId, slot.slotId)}
                        >
                          <div className="ch-slot-meta">
                            <span className="ch-slot-name">
                              {slotTitle}
                              {slotIsLive && conv.slots.length > 1
                                ? pick(' · Live', ' · 当前')
                                : ''}
                            </span>
                            <span className="ch-slot-count ds-tabular">
                              {pick(
                                `${slot.turnCount} ${slot.turnCount === 1 ? 'turn' : 'turns'}`,
                                `${slot.turnCount} 轮`,
                              )}
                              {rel ? ` · ${rel}` : ''}
                            </span>
                          </div>
                          {slot.preview && <p className="ch-slot-preview">{slot.preview}</p>}
                        </button>
                        {slot.slotId !== 'default' && onDeleteSlot && (
                          confirmDeleteSlotKey === deleteKey ? (
                            <div className="ch-slot-confirm">
                              <button
                                type="button"
                                className="ds-btn ds-btn--sm ds-btn--danger"
                                onClick={() => handleDeleteSlot(conv.cardId, slot.slotId)}
                              >
                                {t('common.delete')}
                              </button>
                              <button
                                type="button"
                                className="ds-btn ds-btn--sm"
                                onClick={() => setConfirmDeleteSlotKey(null)}
                              >
                                {t('common.cancel')}
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="ch-slot-del-btn"
                              aria-label={pick(
                                `Delete ${slotTitle} for ${convShortName}`,
                                `删除 ${convShortName} 的${slotTitle}`,
                              )}
                              title={pick('Delete slot', '删除槽位')}
                              onClick={() => setConfirmDeleteSlotKey(deleteKey)}
                            >
                              <TrashIcon size={12} />
                            </button>
                          )
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      </aside>

      <div className="ch-main">
        <div className="ch-main-head">
          <div className="ch-main-title-wrap">
            <h3 className="ch-main-title">{selectedCardName}</h3>
            <span className="ch-pill">
              {selectedSlot
                ? slotBaseTitle(selectedSlot.slotId, selectedSlotIdx, lang)
                : slotBaseTitle('default', 0, lang)}
            </span>
            <span className="ch-main-count ds-tabular">
              {debouncedQuery
                ? pick(
                    `${effectiveMatchedTurns} matching of ${effectiveTotalTurns} ${effectiveTotalTurns === 1 ? 'turn' : 'turns'}`,
                    `共 ${effectiveTotalTurns} 轮中匹配 ${effectiveMatchedTurns} 轮`,
                  )
                : pick(
                    `${effectiveTotalTurns} ${effectiveTotalTurns === 1 ? 'turn' : 'turns'}`,
                    `${effectiveTotalTurns} 轮`,
                  )}
            </span>
            {!isViewingActive && (
              <span className="ch-pill">{pick('Read-only preview', '只读预览')}</span>
            )}
          </div>

          <div className="ch-main-actions">
            <div className="ch-search-wrap">
              <SearchIcon size={14} className="ch-search-icon" />
              <input
                type="search"
                className="ds-input ch-search-input"
                aria-label={pick('Search conversation history', '搜索对话记录')}
                placeholder={pick('Search messages or summaries...', '搜索消息或记忆摘要...')}
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
              />
              {searchInput && (
                <button
                  type="button"
                  className="ch-search-clear"
                  aria-label={pick('Clear search', '清除搜索')}
                  onClick={() => setSearchInput('')}
                >
                  <XIcon size={12} />
                </button>
              )}
            </div>

            {!isViewingActive && onContinueInChat && (
              <button
                type="button"
                className="ds-btn ds-btn--sm ds-btn--primary"
                onClick={() => onContinueInChat(selectedCardId, selectedSlotId)}
              >
                {pick('Continue in chat', '在对话中继续')}
              </button>
            )}
          </div>
        </div>

        <div ref={scrollRef} className="ch-transcript-scroll">
          {hasMore && (
            <div className="ch-load-older-wrap">
              <button
                type="button"
                className="ds-btn ds-btn--sm"
                disabled={loadingMore}
                onClick={() => void handleLoadOlder()}
              >
                {loadingMore
                  ? pick('Loading older turns...', '正在加载更早记录...')
                  : pick('Load older turns', '加载更早记录')}
              </button>
            </div>
          )}

          {loading && displayedTurns.length === 0 ? (
            <div className="cm-empty">
              {pick('Loading conversation history...', '正在加载对话记录...')}
            </div>
          ) : displayedTurns.length === 0 ? (
            <div className="cm-empty">
              {debouncedQuery
                ? pick(
                    `No turns matched "${debouncedQuery}" in ${selectedCardName}'s archive.`,
                    `在 ${selectedCardName} 的归档中没有找到包含“${debouncedQuery}”的对话。`,
                  )
                : pick(
                    `No saved turns yet for ${selectedCardName}. Type a message in the bottom bar to start chatting.`,
                    `${selectedCardName} 还没有已保存的对话。请在底部输入框发送消息开始聊天。`,
                  )}
            </div>
          ) : (
            <div className="ch-list">
              {displayedTurns.map((turn, idx) => {
                const spoken = stripIrodoriTags(stripMemorySummaryForUi(turn.spokenText));
                const subtitle = stripMemorySummaryForUi(turn.displayText);
                const isLastOverall =
                  !debouncedQuery &&
                  idx === displayedTurns.length - 1 &&
                  turn.index === effectiveTotalTurns;
                const isEditing = editingTurnId === turn.turnId;
                const draft = drafts[turn.turnId] ?? turn.memorySummary ?? '';
                const dirty = draft.trim() !== (turn.memorySummary ?? '').trim();
                const timestamp = formatLocalizedTurnTimestamp(turn.createdAt, lang, locale);
                const modelShort = turn.model ? formatShortModelName(models, turn.model) : '';
                const modelFull = turn.model ? formatModelName(models, turn.model) : '';

                return (
                  <article
                    key={turn.turnId}
                    className="ch-turn"
                    data-testid={`turn-${turn.turnId}`}
                  >
                    <div className="ch-turn-head">
                      <div className="ch-turn-meta ds-tabular">
                        <strong>{pick(`Turn ${turn.index}`, `第 ${turn.index} 轮`)}</strong>
                        {timestamp && <span>· {timestamp}</span>}
                        <span className="ch-meta-chip">
                          {lang === 'zh' ? getLocalizedMoodLabel(turn.mood, 'zh') : turn.mood}
                        </span>
                        {modelShort && (
                          <span className="ch-meta-chip" title={modelFull}>
                            {modelShort}
                          </span>
                        )}
                        {savedTurnId === turn.turnId && (
                          <span className="ch-pill ch-pill--active">{pick('Saved', '已保存')}</span>
                        )}
                      </div>

                      <div className="ch-turn-controls">
                        {onReplayVoice && (turn.spokenText || turn.displayText) && (
                          selectedHasVoice ? (
                            <button
                              type="button"
                              className="ds-btn ds-btn--sm"
                              aria-label={pick(
                                `Replay turn ${turn.index}`,
                                `重播第 ${turn.index} 轮语音`,
                              )}
                              title={pick('Replay voice line', '重播该句语音')}
                              onClick={() =>
                                onReplayVoice(turn.spokenText || turn.displayText, {
                                  cardId: selectedCardId,
                                  mood: turn.mood,
                                })
                              }
                            >
                              <RefreshIcon size={12} />
                              <span>{pick('Replay', '重播')}</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="ds-btn ds-btn--sm"
                              disabled
                              title={pick('No voice sample for this character', '该角色暂无语音样本')}
                              aria-label={pick('No voice sample', '无语音样本')}
                            >
                              <span>{pick('no voice sample', '无语音样本')}</span>
                            </button>
                          )
                        )}

                        <button
                          type="button"
                          className="ds-btn ds-btn--sm"
                          onClick={() => {
                            if (isEditing) {
                              setEditingTurnId(null);
                            } else {
                              setDrafts((prev) => ({
                                ...prev,
                                [turn.turnId]: prev[turn.turnId] ?? turn.memorySummary ?? '',
                              }));
                              setEditingTurnId(turn.turnId);
                            }
                          }}
                        >
                          {isEditing
                            ? pick('Hide summary', '收起摘要')
                            : turn.memorySummary
                              ? pick('Edit summary', '编辑摘要')
                              : pick('Add summary', '添加摘要')}
                        </button>

                        {confirmTurnId === turn.turnId ? (
                          <div className="ch-summary-controls">
                            <button
                              type="button"
                              className="ds-btn ds-btn--sm"
                              onClick={() => setConfirmTurnId(null)}
                            >
                              {t('common.cancel')}
                            </button>
                            <button
                              type="button"
                              className="ds-btn ds-btn--sm ds-btn--danger"
                              onClick={() => handleRollback(turn, !isLastOverall)}
                            >
                              {isLastOverall
                                ? pick('Confirm delete turn', '确认删除本轮')
                                : pick('Confirm roll back', '确认回滚到此轮')}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="ds-btn ds-btn--sm ch-btn-delete"
                            onClick={() => setConfirmTurnId(turn.turnId)}
                            title={
                              isLastOverall
                                ? pick(
                                    'Delete this latest turn and refresh the session',
                                    '删除最新一轮对话并刷新会话',
                                  )
                                : pick(
                                    'Keep up to this turn and discard newer turns',
                                    '保留至本轮对话并丢弃之后的记录',
                                  )
                            }
                          >
                            <TrashIcon size={12} />
                            <span>
                              {isLastOverall
                                ? pick('Delete turn', '删除本轮')
                                : pick('Roll back here', '回滚到此')}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="ch-bubbles">
                      <div className="ch-bubble ch-bubble--user">
                        <span className="ch-msg-label">{turn.userName || pick('You', '你')}</span>
                        {turn.images && turn.images.length > 0 && (
                          <ChatImageThumbnails images={turn.images} compact />
                        )}
                        {turn.userMessage && <p className="ch-msg-body">{turn.userMessage}</p>}
                      </div>

                      <div className="ch-bubble ch-bubble--char">
                        <span className="ch-msg-label">{selectedCardName}</span>
                        <p className="ch-msg-body">{spoken || subtitle}</p>
                        {spoken && subtitle && subtitle !== spoken && (
                          <p className="ch-subtitle">{subtitle}</p>
                        )}
                      </div>
                    </div>

                    {isEditing ? (
                      <div className="ch-summary-row">
                        <label className="cm-label" htmlFor={`summary-${turn.turnId}`}>
                          {pick('Memory summary', '记忆摘要')}
                        </label>
                        <div className="ch-summary-controls">
                          <input
                            id={`summary-${turn.turnId}`}
                            type="text"
                            className="ds-input"
                            value={draft}
                            placeholder={pick(
                              'One-line summary remembered after session rotation...',
                              '会话轮换后仍会记住的一句话摘要...',
                            )}
                            onChange={(e) =>
                              setDrafts((prev) => ({ ...prev, [turn.turnId]: e.target.value }))
                            }
                          />
                          <button
                            type="button"
                            className="ds-btn ds-btn--sm ds-btn--primary"
                            disabled={!dirty}
                            onClick={() => handleSaveSummary(turn)}
                          >
                            {pick('Save summary', '保存摘要')}
                          </button>
                          <button
                            type="button"
                            className="ds-btn ds-btn--sm"
                            onClick={() => setEditingTurnId(null)}
                          >
                            {t('common.cancel')}
                          </button>
                        </div>
                      </div>
                    ) : (
                      turn.memorySummary && (
                        <button
                          type="button"
                          className="ch-summary-line"
                          onClick={() => {
                            setDrafts((prev) => ({
                              ...prev,
                              [turn.turnId]: prev[turn.turnId] ?? turn.memorySummary ?? '',
                            }));
                            setEditingTurnId(turn.turnId);
                          }}
                          title={pick('Click to edit memory summary', '点击编辑记忆摘要')}
                        >
                          <span className="ch-summary-tag">{pick('Memory', '记忆')}</span>
                          <span className="ch-summary-text">{turn.memorySummary}</span>
                        </button>
                      )
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
