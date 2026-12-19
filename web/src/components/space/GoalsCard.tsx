import type {
  DailyGoal,
  GoalPriority,
  GoalStatus,
  SpaceMutation,
  TimeBlock,
} from '@daily-space/core/browser';
import { memo, useEffect, useMemo, useState, type FormEvent, type ReactElement } from 'react';
import { useI18n } from '../../i18n/index.js';
import { parseGoalPriority } from '../../utils/format.js';
import {
  CalendarIcon,
  CheckIcon,
  PlusIcon,
  SparklesIcon,
  TargetIcon,
  TrashIcon,
  XIcon,
} from './Icons';

export interface GoalsCardProps {
  readonly date: string;
  readonly goals: readonly DailyGoal[];
  readonly blocks: readonly TimeBlock[];
  readonly onMutate: (mutation: SpaceMutation) => Promise<boolean>;
  readonly onCarryOver?: (fromDate: string, toDate: string) => Promise<void>;
}

const PRIORITY_RANK: Readonly<Record<GoalPriority, number>> = {
  high: 0,
  medium: 1,
  low: 2,
};

interface GoalFormFieldsProps {
  readonly idPrefix: string;
  readonly title: string;
  readonly priority: GoalPriority;
  readonly status: 'active' | 'future';
  readonly showStatusPicker: boolean;
  readonly targetDate: string;
  readonly notes: string;
  readonly submitLabel: string;
  readonly error: string | null;
  readonly busy: boolean;
  readonly onTitleChange: (value: string) => void;
  readonly onPriorityChange: (value: GoalPriority) => void;
  readonly onStatusChange: (value: 'active' | 'future') => void;
  readonly onTargetDateChange: (value: string) => void;
  readonly onNotesChange: (value: string) => void;
  readonly onCancel: () => void;
  readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

function GoalFormFields({
  idPrefix,
  title,
  priority,
  status,
  showStatusPicker,
  targetDate,
  notes,
  submitLabel,
  error,
  busy,
  onTitleChange,
  onPriorityChange,
  onStatusChange,
  onTargetDateChange,
  onNotesChange,
  onCancel,
  onSubmit,
}: GoalFormFieldsProps): ReactElement {
  const { t, pick } = useI18n();
  return (
    <form className="ds-inline-form" noValidate onSubmit={onSubmit}>
      <div className="ds-form-row">
        <div className="ds-field ds-field--grow">
          <label htmlFor={`${idPrefix}-title`} className="ds-label">
            {pick('Goal title', '目标标题')}
          </label>
          <input
            id={`${idPrefix}-title`}
            type="text"
            className="ds-input"
            value={title}
            onChange={(e) => onTitleChange(e.target.value)}
            placeholder={pick('Finish AntigravitySpace milestone', '完成 AntigravitySpace 阶段目标')}
            maxLength={200}
            disabled={busy}
            autoFocus
          />
        </div>
        <div className="ds-field ds-field--narrow">
          <label htmlFor={`${idPrefix}-priority`} className="ds-label">
            {pick('Priority', '优先级')}
          </label>
          <select
            id={`${idPrefix}-priority`}
            className="ds-input"
            value={priority}
            onChange={(e) => onPriorityChange(parseGoalPriority(e.target.value))}
            disabled={busy}
          >
            <option value="high">{t('goals.priority.high')}</option>
            <option value="medium">{t('goals.priority.medium')}</option>
            <option value="low">{t('goals.priority.low')}</option>
          </select>
        </div>
      </div>
      <div className="ds-form-row">
        {showStatusPicker && (
          <div className="ds-field ds-field--narrow">
            <label htmlFor={`${idPrefix}-status`} className="ds-label">
              {pick('Horizon', '阶段')}
            </label>
            <select
              id={`${idPrefix}-status`}
              className="ds-input"
              value={status}
              onChange={(e) =>
                onStatusChange(e.target.value === 'future' ? 'future' : 'active')
              }
              disabled={busy}
            >
              <option value="active">{pick('Active now', '当前进行')}</option>
              <option value="future">{t('goals.tab.future')}</option>
            </select>
          </div>
        )}
        <div className="ds-field ds-field--narrow">
          <label htmlFor={`${idPrefix}-target`} className="ds-label">
            {pick('Target date (optional)', '目标日期（可选）')}
          </label>
          <input
            id={`${idPrefix}-target`}
            type="date"
            className="ds-input ds-tabular"
            value={targetDate}
            onChange={(e) => onTargetDateChange(e.target.value)}
            disabled={busy}
          />
        </div>
        <div className="ds-field ds-field--grow">
          <label htmlFor={`${idPrefix}-notes`} className="ds-label">
            {pick('Notes (optional)', '备注（可选）')}
          </label>
          <input
            id={`${idPrefix}-notes`}
            type="text"
            className="ds-input"
            value={notes}
            onChange={(e) => onNotesChange(e.target.value)}
            placeholder={pick('Context or success criteria', '背景说明或完成标准')}
            maxLength={2000}
            disabled={busy}
          />
        </div>
      </div>
      {error && (
        <p className="ds-inline-error" role="alert">
          {error}
        </p>
      )}
      <div className="ds-form-foot">
        <button
          type="button"
          className="ds-btn ds-btn--ghost ds-btn--sm"
          onClick={onCancel}
          disabled={busy}
        >
          {t('common.cancel')}
        </button>
        <button type="submit" className="ds-btn ds-btn--primary ds-btn--sm" disabled={busy}>
          {submitLabel}
        </button>
      </div>
    </form>
  );
}

type GoalFormMode =
  | { readonly kind: 'closed' }
  | { readonly kind: 'add' }
  | { readonly kind: 'edit'; readonly goalId: string };

function formatShortCompletedDate(iso: string | null): string {
  if (!iso) return '';
  return iso.slice(0, 10);
}

export const GoalsCard = memo(function GoalsCard({
  date,
  goals,
  blocks,
  onMutate,
}: GoalsCardProps): ReactElement {
  const { isZh, t, pick } = useI18n();
  const [activeTab, setActiveTab] = useState<GoalStatus>('active');
  const [mode, setMode] = useState<GoalFormMode>({ kind: 'closed' });
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<GoalPriority>('medium');
  const [statusDraft, setStatusDraft] = useState<'active' | 'future'>('active');
  const [targetDate, setTargetDate] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [recentCompleted, setRecentCompleted] = useState<{
    readonly id: string;
    readonly title: string;
  } | null>(null);

  useEffect(() => {
    if (!recentCompleted) return;
    const timer = window.setTimeout(() => {
      setRecentCompleted((curr) => (curr?.id === recentCompleted.id ? null : curr));
    }, 6500);
    return () => window.clearTimeout(timer);
  }, [recentCompleted]);

  const grouped = useMemo(() => {
    const active: DailyGoal[] = [];
    const future: DailyGoal[] = [];
    const done: DailyGoal[] = [];
    for (const g of goals) {
      const s = g.status ?? (g.done ? 'done' : 'active');
      if (s === 'done') done.push(g);
      else if (s === 'future') future.push(g);
      else active.push(g);
    }
    const sortOpen = (left: DailyGoal, right: DailyGoal) => {
      const prioDiff = PRIORITY_RANK[left.priority] - PRIORITY_RANK[right.priority];
      if (prioDiff !== 0) return prioDiff;
      return left.createdAt.localeCompare(right.createdAt);
    };
    active.sort(sortOpen);
    future.sort(sortOpen);
    done.sort((left, right) =>
      (right.completedAt ?? right.updatedAt ?? right.createdAt).localeCompare(
        left.completedAt ?? left.updatedAt ?? left.createdAt,
      ),
    );
    return { active, future, done };
  }, [goals]);

  const visibleGoals = grouped[activeTab];

  const blockCountByGoal = useMemo<ReadonlyMap<string, number>>(() => {
    const counts = new Map<string, number>();
    for (const block of blocks) {
      if (block.goalId !== null) {
        counts.set(block.goalId, (counts.get(block.goalId) ?? 0) + 1);
      }
    }
    return counts;
  }, [blocks]);

  const closeForm = (): void => {
    setMode({ kind: 'closed' });
    setFormError(null);
  };

  const openAdd = (): void => {
    setMode({ kind: 'add' });
    setTitle('');
    setPriority('medium');
    setStatusDraft(activeTab === 'future' ? 'future' : 'active');
    setTargetDate('');
    setNotes('');
    setFormError(null);
  };

  const openEdit = (goal: DailyGoal): void => {
    setMode({ kind: 'edit', goalId: goal.id });
    setTitle(goal.title);
    setPriority(goal.priority);
    setStatusDraft(goal.status === 'future' ? 'future' : 'active');
    setTargetDate(goal.targetDate ?? '');
    setNotes(goal.notes);
    setFormError(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (submitting || mode.kind === 'closed') {
      return;
    }
    const trimmedTitle = title.trim();
    if (trimmedTitle.length === 0) {
      setFormError(pick('Enter a goal title.', '请输入目标标题。'));
      return;
    }
    setSubmitting(true);
    setFormError(null);
    const cleanTarget = targetDate.trim() || null;
    try {
      const ok = await onMutate({
        kind: 'upsert_goal',
        date,
        goal:
          mode.kind === 'edit'
            ? {
                id: mode.goalId,
                title: trimmedTitle,
                priority,
                ...(goals.find((g) => g.id === mode.goalId)?.status !== 'done'
                  ? { status: statusDraft }
                  : {}),
                targetDate: cleanTarget,
                notes: notes.trim(),
              }
            : {
                title: trimmedTitle,
                priority,
                status: statusDraft,
                targetDate: cleanTarget,
                notes: notes.trim(),
              },
      });
      if (ok) {
        if (mode.kind === 'add' && statusDraft !== activeTab) {
          setActiveTab(statusDraft);
        }
        setMode({ kind: 'closed' });
        setTitle('');
        setTargetDate('');
        setNotes('');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleMarkDone = async (goal: DailyGoal): Promise<void> => {
    const ok = await onMutate({
      kind: 'set_goal_status',
      goalId: goal.id,
      status: 'done',
    });
    if (ok) {
      setRecentCompleted({ id: goal.id, title: goal.title });
    }
  };

  const handleSetStatus = async (goalId: string, status: GoalStatus): Promise<void> => {
    await onMutate({ kind: 'set_goal_status', goalId, status });
  };

  const handlePriorityChange = async (goalId: string, nextPriority: GoalPriority): Promise<void> => {
    await onMutate({ kind: 'set_goal_priority', goalId, priority: nextPriority });
  };

  const badgeText =
    goals.length === 0
      ? pick('0 goals', '0 个目标')
      : pick(
          `${grouped.active.length} active · ${grouped.future.length} future · ${grouped.done.length} done`,
          `${grouped.active.length} 进行中 · ${grouped.future.length} 未来 · ${grouped.done.length} 已完成`,
        );

  const activeTabLabel =
    activeTab === 'active'
      ? t('goals.tab.active')
      : activeTab === 'future'
        ? t('goals.tab.future')
        : t('goals.tab.done');

  return (
    <section className="ds-card ds-card--goals" aria-label={t('goals.title')}>
      <div className="ds-card-head">
        <div className="ds-card-title-group">
          <TargetIcon size={16} className="ds-card-icon" />
          <h2 className="ds-card-title">{t('goals.title')}</h2>
          <span className="ds-pill ds-pill--subtle ds-tabular">{badgeText}</span>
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
            onClick={() => (mode.kind === 'add' ? closeForm() : openAdd())}
          >
            <PlusIcon size={13} />
            <span>{t('goals.add')}</span>
          </button>
        </div>
      </div>

      <div className="ds-goal-tabs" role="tablist" aria-label={pick('Goal status filter', '目标状态筛选')}>
        {(
          [
            { id: 'active', label: t('goals.tab.active'), count: grouped.active.length },
            { id: 'future', label: t('goals.tab.future'), count: grouped.future.length },
            { id: 'done', label: t('goals.tab.done'), count: grouped.done.length },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            className={activeTab === tab.id ? 'ds-goal-tab is-active' : 'ds-goal-tab'}
            onClick={() => setActiveTab(tab.id)}
          >
            <span>{tab.label}</span>
            <span className="ds-goal-tab-count ds-tabular">{tab.count}</span>
          </button>
        ))}
      </div>

      {recentCompleted && (
        <div className="ds-goal-celebrate-banner" role="status" aria-live="polite">
          <div className="ds-goal-celebrate-banner-copy">
            <SparklesIcon size={15} className="ds-goal-celebrate-icon" />
            <span>
              {isZh ? (
                <>
                  已完成 <strong>{recentCompleted.title}</strong>！
                </>
              ) : (
                <>
                  Completed <strong>{recentCompleted.title}</strong>!
                </>
              )}
            </span>
          </div>
          <div className="ds-goal-celebrate-banner-actions">
            {activeTab !== 'done' && (
              <button
                type="button"
                className="ds-goal-celebrate-link"
                onClick={() => setActiveTab('done')}
              >
                {t('goals.viewDone')}
              </button>
            )}
            <button
              type="button"
              className="ds-icon-btn ds-icon-btn--sm"
              aria-label={pick('Dismiss completion highlight', '关闭完成提示')}
              onClick={() => setRecentCompleted(null)}
            >
              <XIcon size={12} />
            </button>
          </div>
        </div>
      )}

      {mode.kind === 'add' && (
        <GoalFormFields
          idPrefix="ds-goal-add"
          title={title}
          priority={priority}
          status={statusDraft}
          showStatusPicker
          targetDate={targetDate}
          notes={notes}
          submitLabel={t('common.save')}
          error={formError}
          busy={submitting}
          onTitleChange={setTitle}
          onPriorityChange={setPriority}
          onStatusChange={setStatusDraft}
          onTargetDateChange={setTargetDate}
          onNotesChange={setNotes}
          onCancel={closeForm}
          onSubmit={(e) => void handleSubmit(e)}
        />
      )}

      {visibleGoals.length > 0 ? (
        <ul
          className="ds-goal-list"
          aria-label={isZh ? `${activeTabLabel}目标列表` : `${activeTab} goals list`}
        >
          {visibleGoals.map((goal) => {
            if (mode.kind === 'edit' && mode.goalId === goal.id) {
              return (
                <li
                  key={goal.id}
                  className="ds-goal-item ds-goal-item--editing"
                  data-goal-id={goal.id}
                >
                  <GoalFormFields
                    idPrefix={`ds-goal-edit-${goal.id}`}
                    title={title}
                    priority={priority}
                    status={statusDraft}
                    showStatusPicker={goal.status !== 'done'}
                    targetDate={targetDate}
                    notes={notes}
                    submitLabel={t('common.save')}
                    error={formError}
                    busy={submitting}
                    onTitleChange={setTitle}
                    onPriorityChange={setPriority}
                    onStatusChange={setStatusDraft}
                    onTargetDateChange={setTargetDate}
                    onNotesChange={setNotes}
                    onCancel={closeForm}
                    onSubmit={(e) => void handleSubmit(e)}
                  />
                </li>
              );
            }

            const linkedBlocks = blockCountByGoal.get(goal.id) ?? 0;
            const status = goal.status ?? (goal.done ? 'done' : 'active');
            const isJustCompleted = recentCompleted?.id === goal.id;
            const itemClasses = [
              'ds-goal-item',
              `ds-goal-item--${status}`,
              `ds-goal-item--prio-${goal.priority}`,
              status === 'done' ? 'is-done' : '',
              isJustCompleted ? 'is-just-done' : '',
            ]
              .filter(Boolean)
              .join(' ');

            return (
              <li key={goal.id} className={itemClasses} data-goal-id={goal.id}>
                <div className="ds-goal-head">
                  <span className="ds-goal-title">{goal.title}</span>
                  <div className="ds-goal-meta">
                    <select
                      aria-label={pick(`Priority for ${goal.title}`, `${goal.title} 的优先级`)}
                      className={`ds-goal-prio-select ds-goal-prio-select--${goal.priority}`}
                      value={goal.priority}
                      onChange={(e) =>
                        void handlePriorityChange(goal.id, parseGoalPriority(e.target.value))
                      }
                    >
                      <option value="high">{t('goals.priority.high')}</option>
                      <option value="medium">{t('goals.priority.medium')}</option>
                      <option value="low">{t('goals.priority.low')}</option>
                    </select>
                    {goal.targetDate && (
                      <span className="ds-pill ds-pill--muted ds-tabular ds-goal-target-pill">
                        <CalendarIcon size={11} />
                        <span>{goal.targetDate}</span>
                      </span>
                    )}
                    {linkedBlocks > 0 && (
                      <span className="ds-pill ds-pill--muted ds-tabular">
                        {linkedBlocks === 1
                          ? pick('1 block', '1 个日程')
                          : pick(`${linkedBlocks} blocks`, `${linkedBlocks} 个日程`)}
                      </span>
                    )}
                    {status === 'done' && goal.completedAt && (
                      <span className="ds-pill ds-pill--subtle ds-tabular">
                        {pick(
                          `Done ${formatShortCompletedDate(goal.completedAt)}`,
                          `完成于 ${formatShortCompletedDate(goal.completedAt)}`,
                        )}
                      </span>
                    )}
                  </div>
                </div>

                {goal.notes.trim().length > 0 && <p className="ds-goal-notes">{goal.notes}</p>}

                <div className="ds-goal-footer">
                  <div className="ds-goal-status-btns">
                    {status !== 'done' && (
                      <button
                        type="button"
                        className="ds-goal-done-btn"
                        onClick={() => void handleMarkDone(goal)}
                        aria-label={pick(`Mark "${goal.title}" done`, `将“${goal.title}”标为已完成`)}
                      >
                        <CheckIcon size={14} />
                        <span>{t('goals.doneBtn')}</span>
                      </button>
                    )}
                    {status === 'active' && (
                      <button
                        type="button"
                        className="ds-btn ds-btn--ghost ds-btn--xs"
                        onClick={() => void handleSetStatus(goal.id, 'future')}
                      >
                        {t('goals.pushFuture')}
                      </button>
                    )}
                    {status === 'future' && (
                      <button
                        type="button"
                        className="ds-btn ds-btn--secondary ds-btn--xs"
                        onClick={() => void handleSetStatus(goal.id, 'active')}
                      >
                        {t('goals.activate')}
                      </button>
                    )}
                    {status === 'done' && (
                      <button
                        type="button"
                        className="ds-btn ds-btn--ghost ds-btn--xs"
                        onClick={() => void handleSetStatus(goal.id, 'active')}
                      >
                        {t('goals.reopen')}
                      </button>
                    )}
                  </div>
                  <div className="ds-goal-actions">
                    <button
                      type="button"
                      className="ds-btn ds-btn--ghost ds-btn--xs"
                      onClick={() => openEdit(goal)}
                      aria-label={pick(`Edit goal ${goal.title}`, `编辑目标 ${goal.title}`)}
                    >
                      {t('common.edit')}
                    </button>
                    <button
                      type="button"
                      className="ds-icon-btn ds-icon-btn--danger ds-icon-btn--sm"
                      onClick={() => void onMutate({ kind: 'delete_goal', date, goalId: goal.id })}
                      aria-label={pick(`Delete goal ${goal.title}`, `删除目标 ${goal.title}`)}
                      title={pick(`Delete ${goal.title}`, `删除 ${goal.title}`)}
                    >
                      <TrashIcon size={14} />
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="ds-card-empty">
          <p className="ds-muted-copy">
            {activeTab === 'active'
              ? t('goals.emptyActive')
              : activeTab === 'future'
                ? t('goals.emptyFuture')
                : t('goals.emptyDone')}
          </p>
          <p className="ds-card-empty-sub">
            {activeTab === 'active'
              ? pick(
                  'Add a long-term goal or ask Character or Gemini in chat to break a big goal into smaller goals.',
                  '添加一个长期目标，或在聊天中让角色或 Gemini 帮你把大目标拆解成小目标。',
                )
              : activeTab === 'future'
                ? pick(
                    'Goals pushed to future stay here across days until you activate or complete them.',
                    '推迟到未来的目标会一直保留在这里，直到你启用或完成它们。',
                  )
                : pick(
                    'Click the green Done button on any goal to celebrate and record your win.',
                    '点击任意目标上的绿色“完成”按钮即可庆祝并记录你的成果。',
                  )}
          </p>
        </div>
      )}
    </section>
  );
});
