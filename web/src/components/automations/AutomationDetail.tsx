import { useEffect, useState } from 'react';
import type {
  AutomationJob,
  AutomationRun,
  AutomationUpdateInput,
  ModelOption,
} from '@antigravity-space/shared';
import { useI18n, type UiLanguage } from '../../i18n/index.js';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckIcon,
  RefreshIcon,
  TrashIcon,
} from '../space/Icons.js';
import { formatAutomationNotificationSummary } from '../space/NotificationTimingPicker.js';
import { AutomationEditor, type AutomationFormValues } from './AutomationEditor.js';
import {
  copyTextToClipboard,
  formatDateTime,
  formatDuration,
  formatLastStatusLabel,
  formatRelativeTime,
  formatScheduleSummary,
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

function runStatusBadge(
  status: AutomationRun['status'],
  lang: UiLanguage,
): { readonly tone: string; readonly label: string } {
  const isZh = lang === 'zh';
  switch (status) {
    case 'ok':
      return { tone: 'active', label: isZh ? '已完成' : 'Completed' };
    case 'error':
      return { tone: 'error', label: isZh ? '失败' : 'Failed' };
    case 'running':
      return { tone: 'running', label: isZh ? '运行中' : 'Running' };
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
  const { lang, t, pick } = useI18n();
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

  const status = getJobVisualStatus(job, lang);
  const isRunning = job.lastStatus === 'running';
  const promptTrimmed = promptDraft.trim();
  const promptDirty = promptTrimmed !== job.prompt.trim();

  const resolvedModelName = job.model
    ? (models.find((m) => m.value === job.model)?.name ?? job.model)
    : pick('Default', '默认');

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
      notification: values.notification,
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
    const text = run.error ? pick(`Error: ${run.error}`, `错误：${run.error}`) : run.output;
    if (await copyTextToClipboard(text)) {
      setCopiedRunId(run.id);
      window.setTimeout(() => setCopiedRunId((prev) => (prev === run.id ? null : prev)), 1600);
    }
  };

  const tabs: readonly { readonly id: AutomationDetailTab; readonly label: string; readonly count?: number }[] = [
    { id: 'overview', label: pick('Overview', '概览') },
    { id: 'runs', label: pick('Runs', '运行记录'), count: runs.length > 0 ? runs.length : undefined },
    { id: 'settings', label: pick('Settings', '设置') },
  ];

  const lastDuration = formatDuration(job.lastDurationMs, lang);
  const toggleLabel = job.enabled
    ? pick('Pause automation', '暂停自动化')
    : pick('Enable automation', '启用自动化');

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
            aria-label={toggleLabel}
            title={toggleLabel}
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
            {isRunning ? pick('Running...', '运行中...') : pick('Run now', '立即运行')}
          </button>

          {confirmDelete ? (
            <div className="auto-confirm-group">
              <button
                type="button"
                className="ds-btn ds-btn--sm auto-btn-danger"
                onClick={() => onDelete(job.id)}
              >
                {pick('Confirm delete', '确认删除')}
              </button>
              <button
                type="button"
                className="ds-btn ds-btn--ghost ds-btn--sm"
                onClick={() => setConfirmDelete(false)}
              >
                {t('common.cancel')}
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="ds-icon-btn ds-icon-btn--danger"
              aria-label={pick('Delete automation', '删除自动化')}
              title={pick('Delete automation', '删除自动化')}
              onClick={() => setConfirmDelete(true)}
            >
              <TrashIcon size={15} />
            </button>
          )}
        </div>
      </header>

      <div
        className="auto-tabs"
        role="tablist"
        aria-label={pick('Automation sections', '自动化分区')}
      >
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
              <span className="auto-metric-label">{pick('Schedule', '计划')}</span>
              <span className="auto-metric-value">
                {formatScheduleSummary(job.cron, undefined, lang)}
              </span>
              <span className="auto-metric-sub">{job.timezone}</span>
            </div>

            <div className="auto-metric-card">
              <span className="auto-metric-label">{pick('Next run', '下次运行')}</span>
              <span className="auto-metric-value ds-tabular">
                {job.enabled && job.nextRunAt
                  ? formatDateTime(job.nextRunAt, job.timezone, { lang })
                  : pick('Paused', '已暂停')}
              </span>
              <span className="auto-metric-sub ds-tabular">
                {job.enabled && job.nextRunAt
                  ? formatRelativeTime(job.nextRunAt, undefined, lang)
                  : pick('Enable switch to arm timer', '打开开关以启用定时计划')}
              </span>
            </div>

            <div className="auto-metric-card">
              <span className="auto-metric-label">{pick('Last run', '上次运行')}</span>
              <span className="auto-metric-value ds-tabular">
                {job.lastRunAt ? formatRelativeTime(job.lastRunAt, undefined, lang) : pick('Never', '从未')}
              </span>
              <span className="auto-metric-sub ds-tabular">
                {job.lastRunAt
                  ? [formatLastStatusLabel(job.lastStatus, lang), lastDuration].filter(Boolean).join(' · ')
                  : pick('Not run yet', '尚未运行')}
              </span>
            </div>
          </div>

          <div className="auto-meta-pills">
            <span className="ds-pill ds-pill--subtle">
              {job.runner === 'character' ? pick('Character', '角色') : 'Gemini'}
            </span>
            <span className="ds-pill ds-pill--muted">
              {job.runner === 'character'
                ? pick('Isolated character slot', '独立角色槽位')
                : job.reuseConversation
                  ? pick('Same conversation each run', '每次复用同一对话')
                  : pick('New conversation each run', '每次新建对话')}
            </span>
            <span className="ds-pill ds-pill--muted">
              {pick(`Model: ${resolvedModelName}`, `模型：${resolvedModelName}`)}
            </span>
            <span className="ds-pill ds-pill--muted">
              {pick('Notify: ', '通知：')}
              {formatAutomationNotificationSummary(job, lang)}
            </span>
            <span className="ds-pill ds-pill--muted">
              {job.notification?.speakInCharacter === false ||
              (job.notification?.speakInCharacter === undefined && !job.announceAudio)
                ? pick('Silent completion', '静默完成')
                : job.runner === 'character'
                  ? pick('Speaks full reply (TTS)', '语音朗读完整回复 (TTS)')
                  : pick('Short character TTS notice', '简短角色语音提醒')}
            </span>
            <code className="auto-cron-code">{job.cron}</code>
          </div>

          <div className="auto-block-card">
            <div className="auto-block-head">
              <label htmlFor="auto-instructions-input" className="auto-block-title">
                {pick('Instructions', '执行指令')}
              </label>
              <div className="auto-block-actions">
                {promptSaved && <span className="auto-saved-note">{pick('Saved', '已保存')}</span>}
                <button
                  type="button"
                  className="ds-btn ds-btn--secondary ds-btn--xs"
                  disabled={!promptDirty || promptTrimmed.length === 0}
                  onClick={handleSaveInstructions}
                >
                  {pick('Save instructions', '保存指令')}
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
              <span className="auto-block-title">{pick('Latest output', '最新输出')}</span>
              {runs.length > 0 && (
                <button
                  type="button"
                  className="ds-btn ds-btn--ghost ds-btn--xs"
                  onClick={() => onTabChange('runs')}
                >
                  {pick('View all runs', '查看全部记录')}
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
                {pick(
                  'No output yet. Click Run now to test this automation.',
                  '暂无输出。点击“立即运行”测试此自动化。',
                )}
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
              {pick(
                runs.length === 1 ? '1 recorded run' : `${runs.length} recorded runs`,
                `共 ${runs.length} 条运行记录`,
              )}
            </span>
            <button
              type="button"
              className="ds-btn ds-btn--secondary ds-btn--xs"
              disabled={runsLoading}
              onClick={() => onRefreshRuns(job.id)}
            >
              <RefreshIcon size={13} className={runsLoading ? 'ds-spin' : undefined} />
              {t('common.refresh')}
            </button>
          </div>

          <div className="auto-local-note">
            {lang === 'zh' ? (
              <>
                任务在 AntigravitySpace 运行期间于本地执行，结果保存至{' '}
                <code>data/antigravity-space/automation-runs/</code>。
              </>
            ) : (
              <>
                Runs execute locally while AntigravitySpace is open and are saved to{' '}
                <code>data/antigravity-space/automation-runs/</code>.
              </>
            )}
          </div>

          {runs.length === 0 ? (
            <div className="auto-runs-empty">
              {runsLoading
                ? pick('Loading run history...', '正在加载运行记录...')
                : pick('No runs recorded yet.', '暂无运行记录。')}
            </div>
          ) : (
            <div className="auto-runs-list">
              {runs.map((run) => {
                const badge = runStatusBadge(run.status, lang);
                const expanded = expandedRunIds.has(run.id);
                const dur = formatDuration(run.durationMs, lang);
                const bodyText = run.error
                  ? run.error
                  : run.output || pick('Completed with no output.', '已完成，无输出内容。');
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
                        {run.trigger === 'manual'
                          ? pick('Manual', '手动')
                          : pick('Scheduled', '定时')}
                      </span>
                      <span className="auto-run-time ds-tabular">
                        {formatDateTime(run.startedAt, job.timezone, { includeSeconds: true, lang })}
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
                            {run.error ? pick('Error details', '错误详情') : pick('Output', '输出内容')}
                          </span>
                          <button
                            type="button"
                            className="ds-btn ds-btn--ghost ds-btn--xs"
                            onClick={() => void handleCopyRun(run)}
                          >
                            {copiedRunId === run.id ? (
                              <>
                                <CheckIcon size={12} /> {pick('Copied', '已复制')}
                              </>
                            ) : (
                              pick('Copy', '复制')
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
