import { useEffect, useState } from 'react';
import {
  describeCron,
  type AutomationJob,
  type AutomationRun,
  type AutomationUpdateInput,
  type ModelOption,
} from '@antigravity-space/shared';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckIcon,
  RefreshIcon,
  TrashIcon,
} from '../space/Icons.js';
import { AutomationEditor, type AutomationFormValues } from './AutomationEditor.js';
import {
  copyTextToClipboard,
  formatDateTime,
  formatDuration,
  formatLastStatusLabel,
  formatRelativeTime,
  getJobVisualStatus,
} from './formatters.js';

export type AutomationDetailTab = 'overview' | 'runs' | 'settings';

export interface AutomationDetailProps {
  readonly job: AutomationJob;
  readonly runs: readonly AutomationRun[];
  readonly runsLoading: boolean;
  readonly models: readonly ModelOption[];
  readonly activeTab: AutomationDetailTab;
  readonly onTabChange: (tab: AutomationDetailTab) => void;
  readonly onToggle: (id: string, enabled: boolean) => void;
  readonly onRunNow: (id: string) => void;
  readonly onUpdate: (id: string, patch: AutomationUpdateInput) => void;
  readonly onDelete: (id: string) => void;
  readonly onRefreshRuns: (id: string) => void;
}

function PlayIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M7 5.25v13.5a.75.75 0 0 0 1.14.64l10.8-6.75a.75.75 0 0 0 0-1.28L8.14 4.61A.75.75 0 0 0 7 5.25Z" />
    </svg>
  );
}

function runStatusBadge(status: AutomationRun['status']): { readonly tone: string; readonly label: string } {
  switch (status) {
    case 'ok':
      return { tone: 'active', label: 'Completed' };
    case 'error':
      return { tone: 'error', label: 'Failed' };
    case 'running':
      return { tone: 'running', label: 'Running' };
    default: {
      const _exhaustive: never = status;
      return { tone: 'paused', label: String(_exhaustive) };
    }
  }
}

export function AutomationDetail({
  job,
  runs,
  runsLoading,
  models,
  activeTab,
  onTabChange,
  onToggle,
  onRunNow,
  onUpdate,
  onDelete,
  onRefreshRuns,
}: AutomationDetailProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [promptDraft, setPromptDraft] = useState(job.prompt);
  const [promptSaved, setPromptSaved] = useState(false);
  const [expandedRunIds, setExpandedRunIds] = useState<ReadonlySet<string>>(() => new Set());
  const [copiedRunId, setCopiedRunId] = useState<string | null>(null);

  useEffect(() => {
    setConfirmDelete(false);
    setPromptDraft(job.prompt);
    setPromptSaved(false);
    setExpandedRunIds(new Set());
  }, [job.id]);

  useEffect(() => {
    setPromptDraft(job.prompt);
  }, [job.prompt]);

  const status = getJobVisualStatus(job);
  const isRunning = job.lastStatus === 'running';
  const promptTrimmed = promptDraft.trim();
  const promptDirty = promptTrimmed !== job.prompt.trim();

  const resolvedModelName = job.model
    ? (models.find((m) => m.value === job.model)?.name ?? job.model)
    : 'Default';

  const handleSaveInstructions = () => {
    if (!promptDirty || promptTrimmed.length === 0) return;
    onUpdate(job.id, { prompt: promptTrimmed });
    setPromptSaved(true);
    window.setTimeout(() => setPromptSaved(false), 1600);
  };

  const handleSaveSettings = (values: AutomationFormValues) => {
    onUpdate(job.id, {
      name: values.name,
      description: values.description,
      runner: values.runner,
      cron: values.cron,
      timezone: values.timezone,
      reuseConversation: values.runner === 'gemini' ? values.reuseConversation : false,
      model: values.model,
      announceAudio: values.announceAudio,
    });
  };

  const toggleRunExpanded = (runId: string) => {
    setExpandedRunIds((prev) => {
      const next = new Set(prev);
      if (next.has(runId)) next.delete(runId);
      else next.add(runId);
      return next;
    });
  };

  const handleCopyRun = async (run: AutomationRun) => {
    const text = run.error ? `Error: ${run.error}` : run.output;
    if (await copyTextToClipboard(text)) {
      setCopiedRunId(run.id);
      window.setTimeout(() => setCopiedRunId((prev) => (prev === run.id ? null : prev)), 1600);
    }
  };

  const tabs: readonly { readonly id: AutomationDetailTab; readonly label: string; readonly count?: number }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'runs', label: 'Runs', count: runs.length > 0 ? runs.length : undefined },
    { id: 'settings', label: 'Settings' },
  ];

  const lastDuration = formatDuration(job.lastDurationMs);

  return (
    <section className="auto-detail" aria-label={job.name}>
      <header className="auto-detail-header">
        <div className="auto-detail-heading">
          <div className="auto-detail-title-row">
            <h3 className="auto-detail-title">{job.name}</h3>
            <span className={`auto-status-pill auto-status-pill--${status.tone}`}>
              <span className={`auto-dot auto-dot--${status.tone}`} aria-hidden="true" />
              {status.label}
            </span>
          </div>
          {job.description && <p className="auto-detail-desc">{job.description}</p>}
        </div>

        <div className="auto-detail-actions">
          <button
            type="button"
            role="switch"
            aria-checked={job.enabled}
            aria-label={job.enabled ? 'Pause automation' : 'Enable automation'}
            title={job.enabled ? 'Pause automation' : 'Enable automation'}
            className={`auto-switch ${job.enabled ? 'is-on' : ''}`}
            onClick={() => onToggle(job.id, !job.enabled)}
          >
            <span className="auto-switch-thumb" />
          </button>

          <button
            type="button"
            className="ds-btn ds-btn--secondary ds-btn--sm"
            disabled={isRunning}
            onClick={() => onRunNow(job.id)}
          >
            <PlayIcon />
            {isRunning ? 'Running...' : 'Run now'}
          </button>

          {confirmDelete ? (
            <div className="auto-confirm-group">
              <button
                type="button"
                className="ds-btn ds-btn--sm auto-btn-danger"
                onClick={() => onDelete(job.id)}
              >
                Confirm delete
              </button>
              <button
                type="button"
                className="ds-btn ds-btn--ghost ds-btn--sm"
                onClick={() => setConfirmDelete(false)}
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="ds-icon-btn ds-icon-btn--danger"
              aria-label="Delete automation"
              title="Delete automation"
              onClick={() => setConfirmDelete(true)}
            >
              <TrashIcon size={15} />
            </button>
          )}
        </div>
      </header>

      <div className="auto-tabs" role="tablist" aria-label="Automation sections">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`auto-tab-${tab.id}`}
            aria-selected={activeTab === tab.id}
            aria-controls={`auto-panel-${tab.id}`}
            className={`auto-tab ${activeTab === tab.id ? 'is-active' : ''}`}
            onClick={() => onTabChange(tab.id)}
          >
            <span>{tab.label}</span>
            {tab.count !== undefined && (
              <span className="auto-tab-badge ds-tabular">{tab.count}</span>
            )}
          </button>
        ))}
      </div>

      {activeTab === 'overview' && (
        <div
          id="auto-panel-overview"
          role="tabpanel"
          aria-labelledby="auto-tab-overview"
          className="auto-panel-scroll"
        >
          <div className="auto-metrics-grid">
            <div className="auto-metric-card">
              <span className="auto-metric-label">Schedule</span>
              <span className="auto-metric-value">{describeCron(job.cron)}</span>
              <span className="auto-metric-sub">{job.timezone}</span>
            </div>

            <div className="auto-metric-card">
              <span className="auto-metric-label">Next run</span>
              <span className="auto-metric-value ds-tabular">
                {job.enabled && job.nextRunAt
                  ? formatDateTime(job.nextRunAt, job.timezone)
                  : 'Paused'}
              </span>
              <span className="auto-metric-sub ds-tabular">
                {job.enabled && job.nextRunAt
                  ? formatRelativeTime(job.nextRunAt)
                  : 'Enable switch to arm timer'}
              </span>
            </div>

            <div className="auto-metric-card">
              <span className="auto-metric-label">Last run</span>
              <span className="auto-metric-value ds-tabular">
                {job.lastRunAt ? formatRelativeTime(job.lastRunAt) : 'Never'}
              </span>
              <span className="auto-metric-sub ds-tabular">
                {job.lastRunAt
                  ? [formatLastStatusLabel(job.lastStatus), lastDuration].filter(Boolean).join(' · ')
                  : 'Not run yet'}
              </span>
            </div>
          </div>

          <div className="auto-meta-pills">
            <span className="ds-pill ds-pill--subtle">
              {job.runner === 'character' ? 'Character' : 'Gemini'}
            </span>
            <span className="ds-pill ds-pill--muted">
              {job.runner === 'character'
                ? 'Isolated character slot'
                : job.reuseConversation
                  ? 'Same conversation each run'
                  : 'New conversation each run'}
            </span>
            <span className="ds-pill ds-pill--muted">Model: {resolvedModelName}</span>
            <span className="ds-pill ds-pill--muted">
              {!job.announceAudio
                ? 'Silent completion'
                : job.runner === 'character'
                  ? 'Speaks full reply (TTS)'
                  : 'Short character TTS notice'}
            </span>
            <code className="auto-cron-code">{job.cron}</code>
          </div>

          <div className="auto-block-card">
            <div className="auto-block-head">
              <label htmlFor="auto-instructions-input" className="auto-block-title">
                Instructions
              </label>
              <div className="auto-block-actions">
                {promptSaved && <span className="auto-saved-note">Saved</span>}
                <button
                  type="button"
                  className="ds-btn ds-btn--secondary ds-btn--xs"
                  disabled={!promptDirty || promptTrimmed.length === 0}
                  onClick={handleSaveInstructions}
                >
                  Save instructions
                </button>
              </div>
            </div>
            <textarea
              id="auto-instructions-input"
              className="auto-textarea"
              rows={5}
              maxLength={4000}
              value={promptDraft}
              onChange={(e) => setPromptDraft(e.target.value)}
            />
          </div>

          <div className="auto-block-card">
            <div className="auto-block-head">
              <span className="auto-block-title">Latest output</span>
              {runs.length > 0 && (
                <button
                  type="button"
                  className="ds-btn ds-btn--ghost ds-btn--xs"
                  onClick={() => onTabChange('runs')}
                >
                  View all runs
                </button>
              )}
            </div>
            {job.lastSummary ? (
              <pre
                className={`auto-output-pre ${job.lastStatus === 'error' ? 'is-error' : ''}`}
              >
                {job.lastSummary}
              </pre>
            ) : (
              <p className="auto-empty-note">
                No output yet. Click Run now to test this automation.
              </p>
            )}
          </div>
        </div>
      )}

      {activeTab === 'runs' && (
        <div
          id="auto-panel-runs"
          role="tabpanel"
          aria-labelledby="auto-tab-runs"
          className="auto-panel-scroll"
        >
          <div className="auto-runs-toolbar">
            <span className="auto-runs-count ds-tabular">
              {runs.length === 1 ? '1 recorded run' : `${runs.length} recorded runs`}
            </span>
            <button
              type="button"
              className="ds-btn ds-btn--secondary ds-btn--xs"
              disabled={runsLoading}
              onClick={() => onRefreshRuns(job.id)}
            >
              <RefreshIcon size={13} className={runsLoading ? 'ds-spin' : undefined} />
              Refresh
            </button>
          </div>

          <div className="auto-local-note">
            Runs execute locally while AntigravitySpace is open and are saved to{' '}
            <code>data/antigravity-space/automation-runs/</code>.
          </div>

          {runs.length === 0 ? (
            <div className="auto-runs-empty">
              {runsLoading ? 'Loading run history...' : 'No runs recorded yet.'}
            </div>
          ) : (
            <div className="auto-runs-list">
              {runs.map((run) => {
                const badge = runStatusBadge(run.status);
                const expanded = expandedRunIds.has(run.id);
                const dur = formatDuration(run.durationMs);
                const bodyText = run.error ? run.error : run.output || 'Completed with no output.';
                return (
                  <article key={run.id} className={`auto-run-row ${expanded ? 'is-expanded' : ''}`}>
                    <button
                      type="button"
                      className="auto-run-summary"
                      aria-expanded={expanded}
                      onClick={() => toggleRunExpanded(run.id)}
                    >
                      <span className={`auto-status-pill auto-status-pill--${badge.tone}`}>
                        {badge.label}
                      </span>
                      <span className="ds-pill ds-pill--subtle">
                        {run.trigger === 'manual' ? 'Manual' : 'Scheduled'}
                      </span>
                      <span className="auto-run-time ds-tabular">
                        {formatDateTime(run.startedAt, job.timezone, { includeSeconds: true })}
                      </span>
                      <span className="auto-run-meta ds-tabular">
                        {dur && <span>{dur}</span>}
                        {run.model && <span className="auto-run-model">{run.model}</span>}
                      </span>
                      <span className="auto-run-chevron">
                        {expanded ? <ArrowUpIcon size={14} /> : <ArrowDownIcon size={14} />}
                      </span>
                    </button>
                    {expanded && (
                      <div className="auto-run-body">
                        <div className="auto-run-body-bar">
                          <span className="auto-run-body-label">
                            {run.error ? 'Error details' : 'Output'}
                          </span>
                          <button
                            type="button"
                            className="ds-btn ds-btn--ghost ds-btn--xs"
                            onClick={() => void handleCopyRun(run)}
                          >
                            {copiedRunId === run.id ? (
                              <>
                                <CheckIcon size={12} /> Copied
                              </>
                            ) : (
                              'Copy'
                            )}
                          </button>
                        </div>
                        <pre className={`auto-output-pre ${run.error ? 'is-error' : ''}`}>
                          {bodyText}
                        </pre>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === 'settings' && (
        <div
          id="auto-panel-settings"
          role="tabpanel"
          aria-labelledby="auto-tab-settings"
          className="auto-panel-fill"
        >
          <AutomationEditor
            mode="settings"
            job={job}
            models={models}
            onSubmit={handleSaveSettings}
          />
        </div>
      )}
    </section>
  );
}
