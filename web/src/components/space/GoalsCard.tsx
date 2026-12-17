import type { DailyGoal, GoalPriority, SpaceMutation, TimeBlock } from '@daily-space/core/browser';
import { memo, useMemo, useState, type FormEvent, type ReactElement } from 'react';
import { parseGoalPriority, shiftLocalDate } from '../../utils/format';
import { CheckIcon, PlusIcon, TargetIcon, TrashIcon } from './Icons';

export interface GoalsCardProps {
  readonly date: string;
  readonly goals: readonly DailyGoal[];
  readonly blocks: readonly TimeBlock[];
  readonly onMutate: (mutation: SpaceMutation) => Promise<boolean>;
  readonly onCarryOver: (fromDate: string, toDate: string) => Promise<void>;
}

const PRIORITY_RANK: Readonly<Record<GoalPriority, number>> = {
  high: 0,
  medium: 1,
  low: 2,
};

const PRIORITY_LABEL: Readonly<Record<GoalPriority, string>> = {
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

interface GoalFormFieldsProps {
  readonly idPrefix: string;
  readonly title: string;
  readonly priority: GoalPriority;
  readonly notes: string;
  readonly submitLabel: string;
  readonly error: string | null;
  readonly busy: boolean;
  readonly onTitleChange: (value: string) => void;
  readonly onPriorityChange: (value: GoalPriority) => void;
  readonly onNotesChange: (value: string) => void;
  readonly onCancel: () => void;
  readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

function GoalFormFields({
  idPrefix,
  title,
  priority,
  notes,
  submitLabel,
  error,
  busy,
  onTitleChange,
  onPriorityChange,
  onNotesChange,
  onCancel,
  onSubmit,
}: GoalFormFieldsProps): ReactElement {
  return (
    <form className="ds-inline-form" noValidate onSubmit={onSubmit}>
      <div className="ds-form-row">
        <div className="ds-field ds-field--grow">
          <label htmlFor={`${idPrefix}-title`} className="ds-label">
            Goal title
          </label>
          <input
            id={`${idPrefix}-title`}
            type="text"
            className="ds-input"
            value={title}
            onChange={(e) => onTitleChange(e.target.value)}
            placeholder="Ship release checklist"
            maxLength={200}
            disabled={busy}
            autoFocus
          />
        </div>
        <div className="ds-field ds-field--narrow">
          <label htmlFor={`${idPrefix}-priority`} className="ds-label">
            Priority
          </label>
          <select
            id={`${idPrefix}-priority`}
            className="ds-input"
            value={priority}
            onChange={(e) => onPriorityChange(parseGoalPriority(e.target.value))}
            disabled={busy}
          >
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </div>
      </div>
      <div className="ds-field">
        <label htmlFor={`${idPrefix}-notes`} className="ds-label">
          Notes (optional)
        </label>
        <input
          id={`${idPrefix}-notes`}
          type="text"
          className="ds-input"
          value={notes}
          onChange={(e) => onNotesChange(e.target.value)}
          placeholder="Context or success criteria"
          maxLength={2000}
          disabled={busy}
        />
      </div>
      {error && (
        <p className="ds-inline-error" role="alert">
          {error}
        </p>
      )}
      <div className="ds-form-foot">
        <button type="button" className="ds-btn ds-btn--ghost ds-btn--sm" onClick={onCancel} disabled={busy}>
          Cancel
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

export const GoalsCard = memo(function GoalsCard({
  date,
  goals,
  blocks,
  onMutate,
  onCarryOver,
}: GoalsCardProps): ReactElement {
  const [mode, setMode] = useState<GoalFormMode>({ kind: 'closed' });
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<GoalPriority>('medium');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [carrying, setCarrying] = useState(false);

  const sortedGoals = useMemo<readonly DailyGoal[]>(() => {
    return [...goals].sort((left, right) => {
      if (left.done !== right.done) {
        return left.done ? 1 : -1;
      }
      const prioDiff = PRIORITY_RANK[left.priority] - PRIORITY_RANK[right.priority];
      if (prioDiff !== 0) {
        return prioDiff;
      }
      return left.createdAt.localeCompare(right.createdAt);
    });
  }, [goals]);

  const blockCountByGoal = useMemo<ReadonlyMap<string, number>>(() => {
    const counts = new Map<string, number>();
    for (const block of blocks) {
      if (block.goalId !== null) {
        counts.set(block.goalId, (counts.get(block.goalId) ?? 0) + 1);
      }
    }
    return counts;
  }, [blocks]);

  const doneCount = useMemo(
    () => goals.reduce((total, goal) => total + (goal.done ? 1 : 0), 0),
    [goals],
  );

  const closeForm = (): void => {
    setMode({ kind: 'closed' });
    setFormError(null);
  };

  const openAdd = (): void => {
    setMode({ kind: 'add' });
    setTitle('');
    setPriority('medium');
    setNotes('');
    setFormError(null);
  };

  const openEdit = (goal: DailyGoal): void => {
    setMode({ kind: 'edit', goalId: goal.id });
    setTitle(goal.title);
    setPriority(goal.priority);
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
      setFormError('Enter a goal title.');
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      const ok = await onMutate({
        kind: 'upsert_goal',
        date,
        goal:
          mode.kind === 'edit'
            ? { id: mode.goalId, title: trimmedTitle, priority, notes: notes.trim() }
            : { title: trimmedTitle, priority, notes: notes.trim() },
      });
      if (ok) {
        setMode({ kind: 'closed' });
        setTitle('');
        setNotes('');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCarryOver = async (): Promise<void> => {
    if (carrying) {
      return;
    }
    setCarrying(true);
    try {
      await onCarryOver(shiftLocalDate(date, -1), date);
    } finally {
      setCarrying(false);
    }
  };

  const badgeText = goals.length === 0 ? '0 goals' : `${doneCount} / ${goals.length} done`;

  return (
    <section className="ds-card ds-card--goals" aria-label="Goals">
      <div className="ds-card-head">
        <div className="ds-card-title-group">
          <TargetIcon size={16} className="ds-card-icon" />
          <h2 className="ds-card-title">Goals</h2>
          <span className="ds-pill ds-pill--subtle ds-tabular">{badgeText}</span>
        </div>
        <div className="ds-card-actions">
          <button
            type="button"
            className="ds-btn ds-btn--ghost ds-btn--sm"
            onClick={() => void handleCarryOver()}
            disabled={carrying}
            title="Carry over unfinished goals from yesterday"
          >
            Carry over yesterday
          </button>
          <button
            type="button"
            className={mode.kind === 'add' ? 'ds-btn ds-btn--secondary ds-btn--sm is-active' : 'ds-btn ds-btn--secondary ds-btn--sm'}
            aria-expanded={mode.kind === 'add'}
            onClick={() => (mode.kind === 'add' ? closeForm() : openAdd())}
          >
            <PlusIcon size={13} />
            <span>Add goal</span>
          </button>
        </div>
      </div>

      {mode.kind === 'add' && (
        <GoalFormFields
          idPrefix="ds-goal-add"
          title={title}
          priority={priority}
          notes={notes}
          submitLabel="Save"
          error={formError}
          busy={submitting}
          onTitleChange={setTitle}
          onPriorityChange={setPriority}
          onNotesChange={setNotes}
          onCancel={closeForm}
          onSubmit={(e) => void handleSubmit(e)}
        />
      )}

      {sortedGoals.length > 0 ? (
        <ul className="ds-goal-list" aria-label="Daily goals list">
          {sortedGoals.map((goal) => {
            if (mode.kind === 'edit' && mode.goalId === goal.id) {
              return (
                <li key={goal.id} className="ds-goal-item ds-goal-item--editing" data-goal-id={goal.id}>
                  <GoalFormFields
                    idPrefix={`ds-goal-edit-${goal.id}`}
                    title={title}
                    priority={priority}
                    notes={notes}
                    submitLabel="Save"
                    error={formError}
                    busy={submitting}
                    onTitleChange={setTitle}
                    onPriorityChange={setPriority}
                    onNotesChange={setNotes}
                    onCancel={closeForm}
                    onSubmit={(e) => void handleSubmit(e)}
                  />
                </li>
              );
            }

            const linkedBlocks = blockCountByGoal.get(goal.id) ?? 0;
            return (
              <li
                key={goal.id}
                className={goal.done ? 'ds-goal-item is-done' : 'ds-goal-item'}
                data-goal-id={goal.id}
              >
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={goal.done}
                  aria-label={goal.done ? `Mark "${goal.title}" incomplete` : `Mark "${goal.title}" done`}
                  className={goal.done ? 'ds-check is-done' : 'ds-check'}
                  onClick={() =>
                    void onMutate({
                      kind: 'toggle_goal',
                      date,
                      goalId: goal.id,
                      done: !goal.done,
                    })
                  }
                >
                  {goal.done && <CheckIcon size={12} />}
                </button>
                <div className="ds-goal-body">
                  <div className="ds-goal-top">
                    <span className="ds-goal-title">{goal.title}</span>
                    <div className="ds-goal-meta">
                      <span className={`ds-pill ds-pill--prio-${goal.priority}`}>
                        {PRIORITY_LABEL[goal.priority]}
                      </span>
                      {linkedBlocks > 0 && (
                        <span className="ds-pill ds-pill--muted ds-tabular">
                          {linkedBlocks === 1 ? '1 block' : `${linkedBlocks} blocks`}
                        </span>
                      )}
                    </div>
                  </div>
                  {goal.notes.trim().length > 0 && <p className="ds-goal-notes">{goal.notes}</p>}
                </div>
                <div className="ds-goal-actions">
                  <button
                    type="button"
                    className="ds-btn ds-btn--ghost ds-btn--xs"
                    onClick={() => openEdit(goal)}
                    aria-label={`Edit goal ${goal.title}`}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="ds-icon-btn ds-icon-btn--danger ds-icon-btn--sm"
                    onClick={() => void onMutate({ kind: 'delete_goal', date, goalId: goal.id })}
                    aria-label={`Delete goal ${goal.title}`}
                    title={`Delete ${goal.title}`}
                  >
                    <TrashIcon size={14} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="ds-card-empty">
          <p className="ds-muted-copy">No goals yet for this day.</p>
          <p className="ds-card-empty-sub">Add a priority or carry over unfinished goals from yesterday.</p>
        </div>
      )}
    </section>
  );
});
