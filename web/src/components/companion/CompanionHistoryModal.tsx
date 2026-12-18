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
} from '@antigravity-space/shared';
import { stripMemorySummaryForUi } from '../../hooks/useCompanion.js';
import { formatRelativeTime } from '../../utils/format.js';
import {
  formatModelName,
  formatShortModelName,
  formatTurnTimestamp,
} from '../../utils/modelLabels.js';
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

function slotBaseTitle(slotId: string, slotIndex: number): string {
  return slotId === 'default' ? 'Slot 1' : `Slot ${slotIndex + 1}`;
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
                    label: `Slot 1 (${activeTotalTurns} ${activeTotalTurns === 1 ? 'turn' : 'turns'})`,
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
              label: 'Slot 1 (0 turns)',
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
  }, [activeCardId, activeCardName, activeSlotId, activeSlots, activeTotalTurns, cards]);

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
      [t.userMessage, stripIrodoriTags(t.spokenText), t.displayText, t.memorySummary ?? '']
        .join('\n')
        .toLowerCase()
        .includes(needle),
    );
  }, [pageTurns, isViewingActive, debouncedQuery, activeTurns]);

  const effectiveTotalTurns = pageTurns !== null ? totalTurns : isViewingActive ? activeTotalTurns : 0;
  const effectiveMatchedTurns = pageTurns !== null ? matchedTurns : displayedTurns.length;
  const selectedCardName = selectedConv?.cardName ?? activeCardName;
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
      <aside className="ch-sidebar" aria-label="Character conversations">
        <div className="ch-sidebar-head">
          <div className="ch-filter-group" role="tablist" aria-label="Filter characters">
            <button
              type="button"
              role="tab"
              aria-selected={filterMode === 'with_history'}
              className={`ch-filter-btn ${filterMode === 'with_history' ? 'is-active' : ''}`}
              onClick={() => setFilterMode('with_history')}
            >
              With history ({withHistoryCount})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filterMode === 'all'}
              className={`ch-filter-btn ${filterMode === 'all' ? 'is-active' : ''}`}
              onClick={() => setFilterMode('all')}
            >
              All ({allConversations.length})
            </button>
          </div>
        </div>

        <div className="ch-sidebar-list">
          {visibleConversations.map((conv) => {
            const isCurrentCard = conv.cardId === activeCardId;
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
                    <span className="ch-card-name">{conv.shortName}</span>
                    {isCurrentCard && <span className="ch-pill ch-pill--active">Active</span>}
                    {!conv.hasVoiceSample && (
                      <span className="ch-pill" title="No local voice sample bundled">
                        no voice sample
                      </span>
                    )}
                    <span className="ch-card-count ds-tabular">{conv.totalTurns}</span>
                  </button>
                  {onCreateSlot && (
                    <button
                      type="button"
                      className="ch-slot-add-btn"
                      title={`New archive slot for ${conv.shortName}`}
                      aria-label={`New archive slot for ${conv.shortName}`}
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
                    const rel = formatRelativeTime(slot.updatedAt || null);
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
                              {slotBaseTitle(slot.slotId, slotIdx)}
                              {slotIsLive && conv.slots.length > 1 ? ' · Live' : ''}
                            </span>
                            <span className="ch-slot-count ds-tabular">
                              {slot.turnCount} {slot.turnCount === 1 ? 'turn' : 'turns'}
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
                                Delete
                              </button>
                              <button
                                type="button"
                                className="ds-btn ds-btn--sm"
                                onClick={() => setConfirmDeleteSlotKey(null)}
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="ch-slot-del-btn"
                              aria-label={`Delete ${slotBaseTitle(slot.slotId, slotIdx)} for ${conv.shortName}`}
                              title="Delete slot"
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
              {selectedSlot ? slotBaseTitle(selectedSlot.slotId, selectedSlotIdx) : 'Slot 1'}
            </span>
            <span className="ch-main-count ds-tabular">
              {debouncedQuery
                ? `${effectiveMatchedTurns} matching of ${effectiveTotalTurns} ${effectiveTotalTurns === 1 ? 'turn' : 'turns'}`
                : `${effectiveTotalTurns} ${effectiveTotalTurns === 1 ? 'turn' : 'turns'}`}
            </span>
            {!isViewingActive && <span className="ch-pill">Read-only preview</span>}
          </div>

          <div className="ch-main-actions">
            <div className="ch-search-wrap">
              <SearchIcon size={14} className="ch-search-icon" />
              <input
                type="search"
                className="ds-input ch-search-input"
                aria-label="Search conversation history"
                placeholder="Search messages or summaries..."
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
              />
              {searchInput && (
                <button
                  type="button"
                  className="ch-search-clear"
                  aria-label="Clear search"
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
                Continue in chat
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
                {loadingMore ? 'Loading older turns...' : 'Load older turns'}
              </button>
            </div>
          )}

          {loading && displayedTurns.length === 0 ? (
            <div className="cm-empty">Loading conversation history...</div>
          ) : displayedTurns.length === 0 ? (
            <div className="cm-empty">
              {debouncedQuery
                ? `No turns matched "${debouncedQuery}" in ${selectedCardName}'s archive.`
                : `No saved turns yet for ${selectedCardName}. Type a message in the bottom bar to start chatting.`}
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
                const timestamp = formatTurnTimestamp(turn.createdAt);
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
                        <strong>Turn {turn.index}</strong>
                        {timestamp && <span>· {timestamp}</span>}
                        <span className="ch-meta-chip">{turn.mood}</span>
                        {modelShort && (
                          <span className="ch-meta-chip" title={modelFull}>
                            {modelShort}
                          </span>
                        )}
                        {savedTurnId === turn.turnId && (
                          <span className="ch-pill ch-pill--active">Saved</span>
                        )}
                      </div>

                      <div className="ch-turn-controls">
                        {onReplayVoice && (turn.spokenText || turn.displayText) && (
                          selectedHasVoice ? (
                            <button
                              type="button"
                              className="ds-btn ds-btn--sm"
                              aria-label={`Replay turn ${turn.index}`}
                              title="Replay voice line"
                              onClick={() =>
                                onReplayVoice(turn.spokenText || turn.displayText, {
                                  cardId: selectedCardId,
                                  mood: turn.mood,
                                })
                              }
                            >
                              <RefreshIcon size={12} />
                              <span>Replay</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="ds-btn ds-btn--sm"
                              disabled
                              title="No voice sample for this character"
                              aria-label="No voice sample"
                            >
                              <span>no voice sample</span>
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
                          {isEditing ? 'Hide summary' : turn.memorySummary ? 'Edit summary' : 'Add summary'}
                        </button>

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
                              onClick={() => handleRollback(turn, !isLastOverall)}
                            >
                              {isLastOverall ? 'Confirm delete turn' : 'Confirm roll back'}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="ds-btn ds-btn--sm"
                            onClick={() => setConfirmTurnId(turn.turnId)}
                            title={
                              isLastOverall
                                ? 'Delete this latest turn and refresh the session'
                                : 'Keep up to this turn and discard newer turns'
                            }
                          >
                            <TrashIcon size={12} />
                            <span>{isLastOverall ? 'Delete turn' : 'Roll back here'}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="ch-bubbles">
                      <div className="ch-bubble ch-bubble--user">
                        <span className="ch-msg-label">{turn.userName || 'You'}</span>
                        <p className="ch-msg-body">{turn.userMessage}</p>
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
                            onClick={() => handleSaveSummary(turn)}
                          >
                            Save summary
                          </button>
                          <button
                            type="button"
                            className="ds-btn ds-btn--sm"
                            onClick={() => setEditingTurnId(null)}
                          >
                            Cancel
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
                          title="Click to edit memory summary"
                        >
                          <span className="ch-summary-tag">Memory</span>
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
