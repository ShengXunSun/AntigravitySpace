import { makeBlockOccurrenceKey } from '@antigravity-space/shared';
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
  type TimeBlock,
} from '@daily-space/core/browser';
import { memo, useMemo, useRef, useState, type FormEvent, type ReactElement } from 'react';
import { useI18n } from '../../i18n/index.js';
import {
  AlertTriangleIcon,
  BellIcon,
  BellOffIcon,
  CheckIcon,
  ClockIcon,
  ListBlocksIcon,
  PlusIcon,
  TargetIcon,
  TrashIcon,
} from './Icons';

export interface ScheduleCardProps {
  readonly date: string;
  readonly blocks: readonly TimeBlock[];
  readonly goals: readonly DailyGoal[];
  readonly conflicts: readonly BlockConflict[];
  readonly defaultLeadMinutes: RemindLeadMinutes;
  readonly reminderSummary?: string;
  readonly mutedReminderKeys?: readonly string[];
  readonly onSetReminderMuted?: (occurrenceKey: string, muted: boolean) => void;
  readonly onMutate: (mutation: SpaceMutation) => Promise<boolean>;
}

type BlockFormMode =
  | { readonly kind: 'closed' }
  | { readonly kind: 'add' }
  | { readonly kind: 'edit'; readonly blockId: string };

interface BlockDraft {
  readonly startTime: string;
  readonly endTime: string;
  readonly title: string;
  readonly instruction: string;
  readonly goalId: string;
  readonly remindLeadMinutes: RemindLeadMinutes;
  readonly triggerAgentCheckIn: boolean;
}

function createNextDraft(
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
    startTime: formatMinutesToHHmm(startMin),
    endTime: formatMinutesToHHmm(endMin > startMin ? endMin : 10 * 60),
    title: '',
    instruction: '',
    goalId: '',
    remindLeadMinutes: defaultLeadMinutes,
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

export const ScheduleCard = memo(function ScheduleCard({
  date,
  blocks,
  goals,
  conflicts,
  defaultLeadMinutes,
  reminderSummary,
  mutedReminderKeys,
  onSetReminderMuted,
  onMutate,
}: ScheduleCardProps): ReactElement {
  const { t, pick } = useI18n();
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
  const [draft, setDraft] = useState<BlockDraft>(() => createNextDraft([], defaultLeadMinutes));
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const formRef = useRef<HTMLFormElement | null>(null);

  const sortedBlocks = useMemo<readonly TimeBlock[]>(() => sortBlocks(blocks), [blocks]);

  const goalById = useMemo<ReadonlyMap<string, DailyGoal>>(
    () => new Map(goals.map((goal) => [goal.id, goal])),
    [goals],
  );

  const conflictsByBlock = useMemo<ReadonlyMap<string, readonly string[]>>(() => {
    const map = new Map<string, string[]>();
    if (conflicts.length === 0) {
      return map;
    }
    const titleById = new Map<string, string>(blocks.map((block) => [block.id, block.title]));
    for (const conflict of conflicts) {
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
  }, [blocks, conflicts, pick]);

  const closeForm = (): void => {
    setMode({ kind: 'closed' });
    setFormError(null);
  };

  const openAdd = (): void => {
    setDraft(createNextDraft(sortedBlocks, defaultLeadMinutes));
    setMode({ kind: 'add' });
    setFormError(null);
  };

  const openEdit = (block: TimeBlock): void => {
    setDraft({
      startTime: block.startTime,
      endTime: block.endTime,
      title: block.title,
      instruction: block.instruction,
      goalId: block.goalId ?? '',
      remindLeadMinutes: block.remindLeadMinutes,
      triggerAgentCheckIn: block.triggerAgentCheckIn,
    });
    setMode({ kind: 'edit', blockId: block.id });
    setFormError(null);
    formRef.current?.scrollIntoView?.({ block: 'nearest' });
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (submitting || mode.kind === 'closed') {
      return;
    }
    const startTime = draft.startTime.trim();
    const endTime = draft.endTime.trim();
    const title = draft.title.trim();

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
      const ok = await onMutate({
        kind: 'upsert_block',
        date,
        block: {
          ...(mode.kind === 'edit' ? { id: mode.blockId } : {}),
          startTime,
          endTime,
          title,
          instruction: draft.instruction.trim(),
          goalId: draft.goalId.length > 0 ? draft.goalId : null,
          remindLeadMinutes: draft.remindLeadMinutes,
          triggerAgentCheckIn: draft.triggerAgentCheckIn,
        },
      });
      if (ok) {
        setMode({ kind: 'closed' });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const setStatus = (blockId: string, status: BlockStatus): void => {
    void onMutate({ kind: 'set_block_status', date, blockId, status });
  };

  const countLabel =
    sortedBlocks.length === 1
      ? pick('1 block', '1 个日程')
      : pick(`${sortedBlocks.length} blocks`, `${sortedBlocks.length} 个日程`);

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
            className={mode.kind === 'add' ? 'ds-btn ds-btn--secondary ds-btn--sm is-active' : 'ds-btn ds-btn--secondary ds-btn--sm'}
            aria-expanded={mode.kind === 'add'}
            onClick={() => (mode.kind === 'add' ? closeForm() : openAdd())}
          >
            <PlusIcon size={13} />
            <span>{t('schedule.add')}</span>
          </button>
        </div>
      </div>

      {mode.kind !== 'closed' && (
        <form ref={formRef} className="ds-inline-form" noValidate onSubmit={(e) => void handleSubmit(e)}>
          <div className="ds-form-row">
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
              <p className="ds-rem-hint">
                {pick(
                  `Uses shared timings from the Notifications cell${reminderSummary ? ` (${reminderSummary})` : ''}.`,
                  `使用「通知」中的统一提醒时机${reminderSummary ? `（${reminderSummary}）` : ''}。`,
                )}
              </p>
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
            <button type="button" className="ds-btn ds-btn--ghost ds-btn--sm" onClick={closeForm} disabled={submitting}>
              {t('common.cancel')}
            </button>
            <button type="submit" className="ds-btn ds-btn--primary ds-btn--sm" disabled={submitting}>
              {t('common.save')}
            </button>
          </div>
        </form>
      )}

      {sortedBlocks.length > 0 ? (
        <ol className="ds-schedule-list" aria-label={pick('Time blocks', '日程时间块')}>
          {sortedBlocks.map((block) => {
            const linkedGoal = block.goalId !== null ? goalById.get(block.goalId) : undefined;
            const warnings = conflictsByBlock.get(block.id) ?? [];
            const itemClass = [
              'ds-block-item',
              `is-${block.status}`,
              warnings.length > 0 ? 'is-conflict' : '',
            ]
              .filter(Boolean)
              .join(' ');
            const remindLabel =
              reminderSummary ??
              (block.remindLeadMinutes === 0
                ? pick('At start', '开始时')
                : pick(`${block.remindLeadMinutes}m`, `${block.remindLeadMinutes}分钟`));

            return (
              <li key={block.id} className={itemClass} data-block-id={block.id} data-status={block.status}>
                <div className="ds-block-top">
                  <span className="ds-tabular ds-block-time">
                    {block.startTime}–{block.endTime}
                  </span>
                  <span className={`ds-block-status ds-block-status--${block.status}`}>
                    {block.status === 'active' && <span className="ds-status-dot" aria-hidden="true" />}
                    {block.status === 'done' && <CheckIcon size={11} />}
                    {statusLabels[block.status]}
                  </span>
                  <span
                    className="ds-pill ds-pill--subtle ds-block-remind"
                    title={pick(`Remind ${remindLabel}`, `提醒：${remindLabel}`)}
                  >
                    <ClockIcon size={11} />
                    <span>{remindLabel}</span>
                    {block.triggerAgentCheckIn && (
                      <span
                        className="ds-checkin-dot"
                        title={pick('Also opens Antigravity check-in', '同时打开 Antigravity 签到提示')}
                        aria-label={pick('Also opens Antigravity check-in', '同时打开 Antigravity 签到提示')}
                      />
                    )}
                  </span>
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
                        onClick={() => setStatus(block.id, 'active')}
                      >
                        {t('schedule.start')}
                      </button>
                    )}
                    {(block.status === 'planned' || block.status === 'active') && (
                      <>
                        <button
                          type="button"
                          className="ds-btn ds-btn--ghost ds-btn--xs"
                          onClick={() => setStatus(block.id, 'done')}
                        >
                          {t('schedule.done')}
                        </button>
                        <button
                          type="button"
                          className="ds-btn ds-btn--ghost ds-btn--xs"
                          onClick={() => setStatus(block.id, 'skipped')}
                        >
                          {t('schedule.skip')}
                        </button>
                      </>
                    )}
                    {(block.status === 'done' || block.status === 'skipped') && (
                      <button
                        type="button"
                        className="ds-btn ds-btn--ghost ds-btn--xs"
                        onClick={() => setStatus(block.id, 'planned')}
                      >
                        {t('schedule.reopen')}
                      </button>
                    )}
                  </div>
                  <div className="ds-block-edit-btns">
                    {block.status === 'planned' && onSetReminderMuted && (() => {
                      const occKey = makeBlockOccurrenceKey(date, block.id, block.startTime);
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
                      onClick={() => openEdit(block)}
                      aria-label={pick(`Edit ${block.title}`, `编辑 ${block.title}`)}
                    >
                      {t('common.edit')}
                    </button>
                    <button
                      type="button"
                      className="ds-icon-btn ds-icon-btn--danger ds-icon-btn--sm"
                      onClick={() => void onMutate({ kind: 'delete_block', date, blockId: block.id })}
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
      ) : (
        <div className="ds-card-empty">
          <p className="ds-muted-copy">{pick('No time blocks scheduled yet.', '还没有安排日程时间块。')}</p>
          <p className="ds-card-empty-sub">
            {pick(
              'Add a time block or ask Antigravity to plan your day.',
              '添加一个时间块，或让 Antigravity 帮你规划今日日程。',
            )}
          </p>
        </div>
      )}
    </section>
  );
});
