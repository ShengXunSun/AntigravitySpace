import {
  DEFAULT_ITEM_LEAD_MINUTES,
  makeBlockOccurrenceKey,
  normalizeTimedItemNotification,
  type TimedItemNotification,
} from '@antigravity-space/shared';
import {
  formatMinutesToHHmm,
  isValidLocalTime,
  parseTimeToMinutes,
  sortBlocks,
  type BlockConflict,
  type BlockStatus,
  type DailyGoal,
  type RemindLeadMinutes,
  type SpaceMutation,
  type SpaceRangeDay,
  type TimeBlock,
} from '@daily-space/core/browser';
import { memo, useEffect, useMemo, useRef, useState, type FormEvent, type ReactElement } from 'react';
import { useI18n } from '../../i18n/index.js';
import {
  MONDAY_WEEKDAY_HEADERS_EN,
  MONDAY_WEEKDAY_HEADERS_ZH,
  formatDayHeaderLabel,
  getMonthGridDatesMonday,
  getWeekDatesMonday,
} from '../../utils/format.js';
import { DateNavBar, type SpaceViewMode } from './DateNavBar.js';
import {
  InlineLeadPills,
  TimedNotificationPicker,
} from './NotificationTimingPicker.js';
import {
  AlertTriangleIcon,
  BellIcon,
  BellOffIcon,
  CheckIcon,
  ListBlocksIcon,
  PlusIcon,
  TargetIcon,
  TrashIcon,
} from './Icons';

export interface ScheduleCardProps {
  readonly date: string;
  readonly todayDate?: string;
  readonly blocks: readonly TimeBlock[];
  readonly goals: readonly DailyGoal[];
  readonly conflicts: readonly BlockConflict[];
  readonly daysByDate?: Readonly<Record<string, SpaceRangeDay>>;
  readonly defaultLeadMinutes: RemindLeadMinutes;
  readonly reminderSummary?: string;
  readonly mutedReminderKeys?: readonly string[];
  readonly onSelectDate?: (date: string) => void;
  readonly onLoadRange?: (startDate: string, endDate: string) => void;
  readonly onSetReminderMuted?: (occurrenceKey: string, muted: boolean) => void;
  readonly onMutate: (mutation: SpaceMutation, snapshotDate?: string) => Promise<boolean>;
}

type BlockFormMode =
  | { readonly kind: 'closed' }
  | { readonly kind: 'add'; readonly initialDate: string }
  | { readonly kind: 'edit'; readonly blockId: string; readonly originalDate: string };

interface BlockDraft {
  readonly date: string;
  readonly startTime: string;
  readonly endTime: string;
  readonly title: string;
  readonly instruction: string;
  readonly goalId: string;
  readonly remindLeadMinutes: RemindLeadMinutes;
  readonly notification: TimedItemNotification;
  readonly triggerAgentCheckIn: boolean;
}

function createNextDraft(
  targetDate: string,
  sorted: readonly TimeBlock[],
  defaultLeadMinutes: RemindLeadMinutes,
): BlockDraft {
  let startMin = 9 * 60;
  const last = sorted.at(-1);
  if (last && isValidLocalTime(last.endTime)) {
    const candidate = parseTimeToMinutes(last.endTime);
    if (candidate <= 23 * 60 + 20) {
      startMin = candidate;
    }
  }
  const endMin = Math.min(startMin + 60, 23 * 60 + 59);
  return {
    date: targetDate,
    startTime: formatMinutesToHHmm(startMin),
    endTime: formatMinutesToHHmm(endMin > startMin ? endMin : 10 * 60),
    title: '',
    instruction: '',
    goalId: '',
    remindLeadMinutes: defaultLeadMinutes,
    notification: { leadMinutes: [...DEFAULT_ITEM_LEAD_MINUTES] },
    triggerAgentCheckIn: false,
  };
}

function pushWarning(map: Map<string, string[]>, id: string, message: string): void {
  const list = map.get(id);
  if (list) {
    list.push(message);
  } else {
    map.set(id, [message]);
  }
}

function buildConflictsByBlock(
  dayBlocks: readonly TimeBlock[],
  dayConflicts: readonly BlockConflict[],
  pick: (en: string, zh: string) => string,
): ReadonlyMap<string, readonly string[]> {
  const map = new Map<string, string[]>();
  if (dayConflicts.length === 0) {
    return map;
  }
  const titleById = new Map<string, string>(dayBlocks.map((block) => [block.id, block.title]));
  for (const conflict of dayConflicts) {
    const range = `${conflict.overlapStart}–${conflict.overlapEnd}`;
    switch (conflict.kind) {
      case 'calendar': {
        const name = conflict.calendarSummary.trim() || pick('(No title)', '（无标题）');
        pushWarning(
          map,
          conflict.blockId,
          pick(`Overlaps ${name} ${range}`, `与「${name}」时间冲突 ${range}`),
        );
        break;
      }
      case 'block': {
        const rightName = conflict.otherBlockTitle.trim() || pick('another block', '另一个日程');
        const leftName =
          titleById.get(conflict.blockId)?.trim() || pick('another block', '另一个日程');
        pushWarning(
          map,
          conflict.blockId,
          pick(`Overlaps ${rightName} ${range}`, `与「${rightName}」时间冲突 ${range}`),
        );
        pushWarning(
          map,
          conflict.otherBlockId,
          pick(`Overlaps ${leftName} ${range}`, `与「${leftName}」时间冲突 ${range}`),
        );
        break;
      }
      default: {
        const _exhaustive: never = conflict;
        throw new Error(`Unhandled conflict kind: ${String(_exhaustive)}`);
      }
    }
  }
  return map;
}

export const ScheduleCard = memo(function ScheduleCard({
  date,
  todayDate,
  blocks,
  goals,
  conflicts,
  daysByDate,
  defaultLeadMinutes,
  reminderSummary,
  mutedReminderKeys,
  onSelectDate,
  onLoadRange,
  onSetReminderMuted,
  onMutate,
}: ScheduleCardProps): ReactElement {
  const { lang, t, pick } = useI18n();
  const effectiveToday = todayDate ?? date;
  const [viewMode, setViewMode] = useState<SpaceViewMode>('day');
  const lastRequestedRangeRef = useRef<string | null>(null);

  const statusLabels = useMemo<Readonly<Record<BlockStatus, string>>>(
    () => ({
      planned: t('schedule.status.planned'),
      active: t('schedule.status.active'),
      done: t('schedule.status.done'),
      skipped: t('schedule.status.skipped'),
    }),
    [t],
  );
  const mutedSet = useMemo<ReadonlySet<string>>(
    () => new Set(mutedReminderKeys ?? []),
    [mutedReminderKeys],
  );
  const [mode, setMode] = useState<BlockFormMode>({ kind: 'closed' });
  const [draft, setDraft] = useState<BlockDraft>(() =>
    createNextDraft(date, [], defaultLeadMinutes),
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [optimisticNotifs, setOptimisticNotifs] = useState<
    Readonly<Record<string, TimedItemNotification>>
  >({});
  const formRef = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    setOptimisticNotifs({});
  }, [blocks, daysByDate]);

  const weekDates = useMemo(() => getWeekDatesMonday(date), [date]);
  const monthGrid = useMemo(() => getMonthGridDatesMonday(date), [date]);

  useEffect(() => {
    if (!onLoadRange || !date) return;
    const startDate = viewMode === 'month' ? monthGrid.startDate : (weekDates[0] ?? date);
    const endDate = viewMode === 'month' ? monthGrid.endDate : (weekDates[6] ?? date);
    const key = `${startDate}..${endDate}`;
    if (lastRequestedRangeRef.current === key) return;
    lastRequestedRangeRef.current = key;
    onLoadRange(startDate, endDate);
  }, [date, viewMode, monthGrid.startDate, monthGrid.endDate, weekDates, onLoadRange]);

  const getDayData = (
    targetDate: string,
  ): { readonly blocks: readonly TimeBlock[]; readonly conflicts: readonly BlockConflict[] } => {
    const cached = daysByDate?.[targetDate];
    if (cached) {
      return { blocks: cached.plan.blocks, conflicts: cached.conflicts };
    }
    if (targetDate === date) {
      return { blocks, conflicts };
    }
    return { blocks: [], conflicts: [] };
  };

  const activeDayData = getDayData(date);
  const sortedBlocks = useMemo<readonly TimeBlock[]>(
    () => sortBlocks(activeDayData.blocks),
    [activeDayData.blocks],
  );

  const goalById = useMemo<ReadonlyMap<string, DailyGoal>>(
    () => new Map(goals.map((goal) => [goal.id, goal])),
    [goals],
  );

  const closeForm = (): void => {
    setMode({ kind: 'closed' });
    setFormError(null);
  };

  const openAdd = (targetDate: string = date): void => {
    const dayBlocks = sortBlocks(getDayData(targetDate).blocks);
    setDraft(createNextDraft(targetDate, dayBlocks, defaultLeadMinutes));
    setMode({ kind: 'add', initialDate: targetDate });
    setFormError(null);
    formRef.current?.scrollIntoView?.({ block: 'nearest' });
  };

  const openEdit = (block: TimeBlock, blockDate: string): void => {
    setDraft({
      date: blockDate,
      startTime: block.startTime,
      endTime: block.endTime,
      title: block.title,
      instruction: block.instruction,
      goalId: block.goalId ?? '',
      remindLeadMinutes: block.remindLeadMinutes,
      notification: normalizeTimedItemNotification(block.notification),
      triggerAgentCheckIn: block.triggerAgentCheckIn,
    });
    setMode({ kind: 'edit', blockId: block.id, originalDate: blockDate });
    setFormError(null);
    formRef.current?.scrollIntoView?.({ block: 'nearest' });
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (submitting || mode.kind === 'closed') {
      return;
    }
    const targetDate = draft.date.trim();
    const startTime = draft.startTime.trim();
    const endTime = draft.endTime.trim();
    const title = draft.title.trim();

    if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
      setFormError(pick('Choose a valid date (YYYY-MM-DD).', '请选择有效的日期（YYYY-MM-DD）。'));
      return;
    }
    if (!isValidLocalTime(startTime) || !isValidLocalTime(endTime)) {
      setFormError(
        pick('Enter valid start and end times (HH:mm).', '请输入有效的开始和结束时间（HH:mm）。'),
      );
      return;
    }
    if (startTime >= endTime) {
      setFormError(pick('End time must be after start time.', '结束时间必须晚于开始时间。'));
      return;
    }
    if (title.length === 0) {
      setFormError(pick('Enter a block title.', '请输入日程标题。'));
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      const isEdit = mode.kind === 'edit';
      const sourceDate = isEdit ? mode.originalDate : targetDate;
      const isMove = isEdit && targetDate !== sourceDate;
      const ok = await onMutate(
        {
          kind: 'upsert_block',
          date: sourceDate,
          ...(isMove ? { targetDate } : {}),
          block: {
            ...(isEdit ? { id: mode.blockId } : {}),
            startTime,
            endTime,
            title,
            instruction: draft.instruction.trim(),
            goalId: draft.goalId.length > 0 ? draft.goalId : null,
            remindLeadMinutes: draft.remindLeadMinutes,
            notification: normalizeTimedItemNotification(draft.notification),
            triggerAgentCheckIn: draft.triggerAgentCheckIn,
          },
        },
        targetDate,
      );
      if (ok) {
        setMode({ kind: 'closed' });
        if (targetDate !== date && viewMode === 'day' && onSelectDate) {
          onSelectDate(targetDate);
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  const setStatus = (blockDate: string, blockId: string, status: BlockStatus): void => {
    void onMutate({ kind: 'set_block_status', date: blockDate, blockId, status }, blockDate);
  };

  const handleInlineNotificationChange = (
    blockDate: string,
    block: TimeBlock,
    next: TimedItemNotification,
  ): void => {
    const normalized = normalizeTimedItemNotification(next);
    const optimisticKey = `${blockDate}:${block.id}`;
    setOptimisticNotifs((prev) => ({ ...prev, [optimisticKey]: normalized }));
    if (mode.kind === 'edit' && mode.blockId === block.id) {
      setDraft((prev) => ({ ...prev, notification: normalized }));
    }
    void onMutate(
      {
        kind: 'upsert_block',
        date: blockDate,
        block: {
          id: block.id,
          startTime: block.startTime,
          endTime: block.endTime,
          title: block.title,
          instruction: block.instruction,
          goalId: block.goalId,
          remindLeadMinutes: block.remindLeadMinutes,
          notification: normalized,
          triggerAgentCheckIn: block.triggerAgentCheckIn,
        },
      },
      blockDate,
    );
  };

  const visibleCount = useMemo(() => {
    if (viewMode === 'week') {
      return weekDates.reduce((sum, d) => sum + getDayData(d).blocks.length, 0);
    }
    if (viewMode === 'month') {
      const monthPrefix = date.slice(0, 7);
      return monthGrid.dates.reduce(
        (sum, d) => (d.startsWith(monthPrefix) ? sum + getDayData(d).blocks.length : sum),
        0,
      );
    }
    return sortedBlocks.length;
  }, [viewMode, weekDates, monthGrid.dates, date, sortedBlocks.length, daysByDate, blocks]);

  const countLabel =
    visibleCount === 1
      ? pick('1 block', '1 个日程')
      : pick(`${visibleCount} blocks`, `${visibleCount} 个日程`);

  const renderBlockList = (
    blockDate: string,
    dayBlocks: readonly TimeBlock[],
    dayConflicts: readonly BlockConflict[],
  ): ReactElement => {
    const ordered = sortBlocks(dayBlocks);
    const conflictsByBlock = buildConflictsByBlock(dayBlocks, dayConflicts, pick);
    return (
      <ol className="ds-schedule-list" aria-label={pick('Time blocks', '日程时间块')}>
        {ordered.map((block) => {
          const linkedGoal = block.goalId !== null ? goalById.get(block.goalId) : undefined;
          const warnings = conflictsByBlock.get(block.id) ?? [];
          const itemClass = [
            'ds-block-item',
            `is-${block.status}`,
            warnings.length > 0 ? 'is-conflict' : '',
          ]
            .filter(Boolean)
            .join(' ');
          const occKey = makeBlockOccurrenceKey(blockDate, block.id, block.startTime);
          const isMuted = mutedSet.has(occKey);
          const leadsDimmed =
            isMuted ||
            block.status === 'done' ||
            block.status === 'skipped' ||
            reminderSummary === 'Off' ||
            reminderSummary === '关闭';

          return (
            <li
              key={`${blockDate}:${block.id}`}
              className={itemClass}
              data-block-id={block.id}
              data-block-date={blockDate}
              data-status={block.status}
            >
              <div className="ds-block-top">
                <span className="ds-tabular ds-block-time">
                  {block.startTime}–{block.endTime}
                </span>
                <span className={`ds-block-status ds-block-status--${block.status}`}>
                  {block.status === 'active' && <span className="ds-status-dot" aria-hidden="true" />}
                  {block.status === 'done' && <CheckIcon size={11} />}
                  {statusLabels[block.status]}
                </span>
                <div className="ds-block-remind-group">
                  <InlineLeadPills
                    value={optimisticNotifs[`${blockDate}:${block.id}`] ?? block.notification}
                    onChange={(next) => handleInlineNotificationChange(blockDate, block, next)}
                    dimmed={leadsDimmed}
                    ariaLabel={pick(
                      `Notification timings for ${block.title}`,
                      `「${block.title}」的提醒时机`,
                    )}
                  />
                  {block.triggerAgentCheckIn && (
                    <span
                      className="ds-checkin-dot"
                      title={pick('Also opens Antigravity check-in', '同时打开 Antigravity 签到提示')}
                      aria-label={pick('Also opens Antigravity check-in', '同时打开 Antigravity 签到提示')}
                    />
                  )}
                </div>
              </div>

              <div className="ds-block-head">
                <span className="ds-block-title">{block.title}</span>
                {linkedGoal && (
                  <span className="ds-pill ds-pill--muted ds-block-goal">
                    <TargetIcon size={11} />
                    <span>{linkedGoal.title}</span>
                  </span>
                )}
              </div>

              {block.instruction.trim().length > 0 && (
                <p className="ds-block-instruction">{block.instruction}</p>
              )}

              {warnings.map((warning, index) => (
                <div key={`${index}-${warning}`} className="ds-conflict-badge" role="status">
                  <AlertTriangleIcon size={12} />
                  <span>{warning}</span>
                </div>
              ))}

              <div className="ds-block-actions">
                <div className="ds-block-status-btns">
                  {block.status === 'planned' && (
                    <button
                      type="button"
                      className="ds-btn ds-btn--secondary ds-btn--xs"
                      onClick={() => setStatus(blockDate, block.id, 'active')}
                    >
                      {t('schedule.start')}
                    </button>
                  )}
                  {(block.status === 'planned' || block.status === 'active') && (
                    <>
                      <button
                        type="button"
                        className="ds-btn ds-btn--ghost ds-btn--xs"
                        onClick={() => setStatus(blockDate, block.id, 'done')}
                      >
                        {t('schedule.done')}
                      </button>
                      <button
                        type="button"
                        className="ds-btn ds-btn--ghost ds-btn--xs"
                        onClick={() => setStatus(blockDate, block.id, 'skipped')}
                      >
                        {t('schedule.skip')}
                      </button>
                    </>
                  )}
                  {(block.status === 'done' || block.status === 'skipped') && (
                    <button
                      type="button"
                      className="ds-btn ds-btn--ghost ds-btn--xs"
                      onClick={() => setStatus(blockDate, block.id, 'planned')}
                    >
                      {t('schedule.reopen')}
                    </button>
                  )}
                </div>
                <div className="ds-block-edit-btns">
                  {block.status === 'planned' &&
                    onSetReminderMuted &&
                    (() => {
                      const occKey = makeBlockOccurrenceKey(blockDate, block.id, block.startTime);
                      const isMuted = mutedSet.has(occKey);
                      return (
                        <button
                          type="button"
                          className={isMuted ? 'ds-rem-row-btn is-muted' : 'ds-rem-row-btn'}
                          onClick={() => onSetReminderMuted(occKey, !isMuted)}
                          aria-label={
                            isMuted
                              ? pick(`Resume reminders for ${block.title}`, `恢复「${block.title}」的提醒`)
                              : pick(`Stop reminders for ${block.title}`, `停止「${block.title}」的提醒`)
                          }
                          title={
                            isMuted
                              ? pick('Resume reminders', '恢复提醒')
                              : pick('Stop reminders for this block', '停止此日程的提醒')
                          }
                        >
                          {isMuted ? (
                            <>
                              <BellOffIcon size={12} />
                              <span>{t('notif.resume')}</span>
                            </>
                          ) : (
                            <>
                              <BellIcon size={12} />
                              <span>{t('notif.mute')}</span>
                            </>
                          )}
                        </button>
                      );
                    })()}
                  <button
                    type="button"
                    className="ds-btn ds-btn--ghost ds-btn--xs"
                    onClick={() => openEdit(block, blockDate)}
                    aria-label={pick(`Edit ${block.title}`, `编辑 ${block.title}`)}
                  >
                    {t('common.edit')}
                  </button>
                  <button
                    type="button"
                    className="ds-icon-btn ds-icon-btn--danger ds-icon-btn--sm"
                    onClick={() =>
                      void onMutate({ kind: 'delete_block', date: blockDate, blockId: block.id }, blockDate)
                    }
                    aria-label={pick(`Delete ${block.title}`, `删除 ${block.title}`)}
                    title={pick(`Delete ${block.title}`, `删除 ${block.title}`)}
                  >
                    <TrashIcon size={14} />
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    );
  };

  const weekdayHeaders = lang === 'zh' ? MONDAY_WEEKDAY_HEADERS_ZH : MONDAY_WEEKDAY_HEADERS_EN;

  return (
    <section className="ds-card ds-card--schedule" aria-label={t('schedule.title')}>
      <div className="ds-card-head">
        <div className="ds-card-title-group">
          <ListBlocksIcon size={16} className="ds-card-icon" />
          <h2 className="ds-card-title">{t('schedule.title')}</h2>
          <span className="ds-pill ds-pill--subtle ds-tabular">{countLabel}</span>
        </div>
        <div className="ds-card-actions">
          <button
            type="button"
            className={
              mode.kind === 'add'
                ? 'ds-btn ds-btn--secondary ds-btn--sm is-active'
                : 'ds-btn ds-btn--secondary ds-btn--sm'
            }
            aria-expanded={mode.kind === 'add'}
            onClick={() => (mode.kind === 'add' ? closeForm() : openAdd(date))}
          >
            <PlusIcon size={13} />
            <span>{t('schedule.add')}</span>
          </button>
        </div>
      </div>

      {onSelectDate && (
        <DateNavBar
          selectedDate={date}
          todayDate={effectiveToday}
          viewMode={viewMode}
          onSelectDate={onSelectDate}
          onChangeViewMode={setViewMode}
          ariaPrefix={pick('Schedule', '日程')}
        />
      )}

      {mode.kind !== 'closed' && (
        <form ref={formRef} className="ds-inline-form" noValidate onSubmit={(e) => void handleSubmit(e)}>
          <div className="ds-form-row">
            <div className="ds-field ds-field--grow">
              <label htmlFor="ds-block-date" className="ds-label">
                {pick('Date', '日期')}
              </label>
              <input
                id="ds-block-date"
                type="date"
                className="ds-input ds-tabular"
                value={draft.date}
                onChange={(e) => setDraft((prev) => ({ ...prev, date: e.target.value }))}
                disabled={submitting}
              />
            </div>
            <div className="ds-field ds-field--grow">
              <label htmlFor="ds-block-start" className="ds-label">
                {pick('Start time', '开始时间')}
              </label>
              <input
                id="ds-block-start"
                type="time"
                className="ds-input ds-tabular"
                value={draft.startTime}
                onChange={(e) => setDraft((prev) => ({ ...prev, startTime: e.target.value }))}
                disabled={submitting}
              />
            </div>
            <div className="ds-field ds-field--grow">
              <label htmlFor="ds-block-end" className="ds-label">
                {pick('End time', '结束时间')}
              </label>
              <input
                id="ds-block-end"
                type="time"
                className="ds-input ds-tabular"
                value={draft.endTime}
                onChange={(e) => setDraft((prev) => ({ ...prev, endTime: e.target.value }))}
                disabled={submitting}
              />
            </div>
          </div>

          <div className="ds-field">
            <label htmlFor="ds-block-title" className="ds-label">
              {pick('Block title', '日程标题')}
            </label>
            <input
              id="ds-block-title"
              type="text"
              className="ds-input"
              value={draft.title}
              onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))}
              placeholder={pick('Deep focus block', '深度专注时段')}
              maxLength={200}
              disabled={submitting}
              autoFocus
            />
          </div>

          <div className="ds-field">
            <label htmlFor="ds-block-instruction" className="ds-label">
              {pick('Instruction', '行动指引')}
            </label>
            <textarea
              id="ds-block-instruction"
              className="ds-input ds-textarea"
              rows={2}
              value={draft.instruction}
              onChange={(e) => setDraft((prev) => ({ ...prev, instruction: e.target.value }))}
              placeholder={pick(
                'Exact first step to take when this block starts',
                '该时段开始时要执行的第一步',
              )}
              maxLength={4000}
              disabled={submitting}
            />
          </div>

          <div className="ds-form-row">
            <div className="ds-field ds-field--grow">
              <label htmlFor="ds-block-goal" className="ds-label">
                {pick('Linked goal', '关联目标')}
              </label>
              <select
                id="ds-block-goal"
                className="ds-input"
                value={draft.goalId}
                onChange={(e) => setDraft((prev) => ({ ...prev, goalId: e.target.value }))}
                disabled={submitting}
              >
                <option value="">{t('common.none')}</option>
                {goals
                  .filter((goal) => goal.status !== 'done' || goal.id === draft.goalId)
                  .map((goal) => (
                    <option key={goal.id} value={goal.id}>
                      {goal.status === 'future'
                        ? pick(`${goal.title} (Future)`, `${goal.title}（未来）`)
                        : goal.title}
                    </option>
                  ))}
              </select>
            </div>
            <div className="ds-field ds-field--grow">
              <span className="ds-label">{t('notif.title')}</span>
              <TimedNotificationPicker
                value={draft.notification}
                onChange={(notification) => setDraft((prev) => ({ ...prev, notification }))}
                disabled={submitting}
                ariaLabel={pick('Schedule block notifications', '日程提醒时机')}
              />
            </div>
          </div>

          <label className="ds-checkbox-row">
            <input
              type="checkbox"
              checked={draft.triggerAgentCheckIn}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, triggerAgentCheckIn: e.target.checked }))
              }
              disabled={submitting}
            />
            <span>{pick('Also open Antigravity check-in', '同时打开 Antigravity 签到提示')}</span>
          </label>

          {formError && (
            <p className="ds-inline-error" role="alert">
              {formError}
            </p>
          )}

          <div className="ds-form-foot">
            <button
              type="button"
              className="ds-btn ds-btn--ghost ds-btn--sm"
              onClick={closeForm}
              disabled={submitting}
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              className="ds-btn ds-btn--primary ds-btn--sm"
              disabled={submitting}
            >
              {t('common.save')}
            </button>
          </div>
        </form>
      )}

      {viewMode === 'day' &&
        (sortedBlocks.length > 0 ? (
          renderBlockList(date, activeDayData.blocks, activeDayData.conflicts)
        ) : (
          <div className="ds-card-empty">
            <p className="ds-muted-copy">
              {date === effectiveToday
                ? pick('No time blocks scheduled yet.', '还没有安排日程时间块。')
                : pick('No time blocks scheduled for this day.', '这一天还没有安排日程时间块。')}
            </p>
            <p className="ds-card-empty-sub">
              {pick(
                'Add a time block or ask Antigravity to plan your day.',
                '添加一个时间块，或让 Antigravity 帮你规划日程。',
              )}
            </p>
          </div>
        ))}

      {viewMode === 'week' && (
        <div className="ds-week-list" aria-label={pick('Weekly schedule', '每周日程')}>
          {weekDates.map((dayDate) => {
            const dayData = getDayData(dayDate);
            const isToday = dayDate === effectiveToday;
            const isSelected = dayDate === date;
            return (
              <div
                key={dayDate}
                className={[
                  'ds-week-day',
                  isToday ? 'is-today' : '',
                  isSelected ? 'is-selected' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                data-week-date={dayDate}
              >
                <div className="ds-week-day-head">
                  <button
                    type="button"
                    className="ds-week-day-title-btn"
                    onClick={() => {
                      onSelectDate?.(dayDate);
                      setViewMode('day');
                    }}
                  >
                    <span>{formatDayHeaderLabel(dayDate, effectiveToday, lang)}</span>
                  </button>
                  <div className="ds-week-day-actions">
                    <span className="ds-pill ds-pill--subtle ds-tabular">
                      {dayData.blocks.length === 1
                        ? pick('1 block', '1 项')
                        : pick(`${dayData.blocks.length} blocks`, `${dayData.blocks.length} 项`)}
                    </span>
                    <button
                      type="button"
                      className="ds-btn ds-btn--ghost ds-btn--xs"
                      onClick={() => openAdd(dayDate)}
                      aria-label={pick(`Add block for ${dayDate}`, `在 ${dayDate} 添加日程`)}
                    >
                      <PlusIcon size={11} />
                      <span>{t('schedule.add')}</span>
                    </button>
                  </div>
                </div>
                {dayData.blocks.length > 0 ? (
                  renderBlockList(dayDate, dayData.blocks, dayData.conflicts)
                ) : (
                  <p className="ds-week-empty-note">{pick('No blocks scheduled.', '暂无日程。')}</p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {viewMode === 'month' && (
        <div className="ds-month-wrap">
          <div className="ds-month-weekdays" aria-hidden="true">
            {weekdayHeaders.map((hdr) => (
              <div key={hdr} className="ds-month-weekday">
                {hdr}
              </div>
            ))}
          </div>
          <div
            className="ds-month-grid"
            role="grid"
            aria-label={pick('Monthly schedule grid', '月视图日程网格')}
          >
            {monthGrid.dates.map((cellDate) => {
              const cellMonth = Number(cellDate.slice(5, 7));
              const dayNum = Number(cellDate.slice(8, 10));
              const cellData = getDayData(cellDate);
              const ordered = sortBlocks(cellData.blocks);
              const isOutside = cellMonth !== monthGrid.month;
              const isToday = cellDate === effectiveToday;
              const isSelected = cellDate === date;
              const cellClass = [
                'ds-month-cell',
                isOutside ? 'is-outside' : '',
                isToday ? 'is-today' : '',
                isSelected ? 'is-selected' : '',
                ordered.length > 0 ? 'has-items' : '',
                cellData.conflicts.length > 0 ? 'has-conflict' : '',
              ]
                .filter(Boolean)
                .join(' ');
              return (
                <button
                  key={cellDate}
                  type="button"
                  role="gridcell"
                  aria-selected={isSelected}
                  data-grid-date={cellDate}
                  className={cellClass}
                  onClick={() => onSelectDate?.(cellDate)}
                >
                  <div className="ds-month-cell-top">
                    <span className="ds-month-daynum ds-tabular">{dayNum}</span>
                    {ordered.length > 0 && (
                      <span className="ds-month-badge ds-tabular">{ordered.length}</span>
                    )}
                  </div>
                  {ordered.length > 0 && (
                    <div className="ds-month-chips">
                      {ordered.slice(0, 2).map((b) => (
                        <span
                          key={b.id}
                          className={`ds-month-chip ds-month-chip--${b.status}`}
                        >
                          {b.startTime} {b.title}
                        </span>
                      ))}
                      {ordered.length > 2 && (
                        <span className="ds-month-more ds-tabular">+{ordered.length - 2}</span>
                      )}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          <div className="ds-month-detail">
            <div className="ds-month-detail-head">
              <div className="ds-month-detail-title-group">
                <h3 className="ds-month-detail-title">
                  {formatDayHeaderLabel(date, effectiveToday, lang)}
                </h3>
                <span className="ds-pill ds-pill--subtle ds-tabular">
                  {sortedBlocks.length === 1
                    ? pick('1 block', '1 个日程')
                    : pick(`${sortedBlocks.length} blocks`, `${sortedBlocks.length} 个日程`)}
                </span>
              </div>
              <div className="ds-month-detail-actions">
                <button
                  type="button"
                  className="ds-btn ds-btn--ghost ds-btn--xs"
                  onClick={() => setViewMode('day')}
                >
                  {pick('Open day view', '进入日视图')}
                </button>
                <button
                  type="button"
                  className="ds-btn ds-btn--secondary ds-btn--xs"
                  onClick={() => openAdd(date)}
                >
                  <PlusIcon size={11} />
                  <span>{t('schedule.add')}</span>
                </button>
              </div>
            </div>
            {sortedBlocks.length > 0 ? (
              renderBlockList(date, activeDayData.blocks, activeDayData.conflicts)
            ) : (
              <p className="ds-week-empty-note">
                {pick('No time blocks scheduled for this day.', '这一天还没有安排日程时间块。')}
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
});
