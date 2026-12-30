import { useEffect, useRef, useState } from 'react';
import {
  AUTOMATION_TEMPLATES,
  type AutomationCreateInput,
  type AutomationJob,
  type AutomationRun,
  type AutomationTemplate,
  type AutomationUpdateInput,
  type ModelOption,
} from '@antigravity-space/shared';
import { useI18n } from '../../i18n/index.js';
import { ClockIcon, PlusIcon } from '../space/Icons.js';
import { AutomationDetail, type AutomationDetailTab } from './AutomationDetail.js';
import { AutomationEditor, type AutomationFormValues } from './AutomationEditor.js';
import { AutomationList, type AutomationFilter } from './AutomationList.js';
import { formatScheduleSummary, localizeAutomationTemplate } from './formatters.js';

export interface AutomationsDashboardProps {
  readonly automations: readonly AutomationJob[];
  readonly models: readonly ModelOption[];
  readonly defaultTimezone?: string;
  readonly runsById: Readonly<Record<string, readonly AutomationRun[]>>;
  readonly runsLoading: boolean;
  readonly onCreate: (input: AutomationCreateInput) => void;
  readonly onUpdate: (id: string, patch: AutomationUpdateInput) => void;
  readonly onToggle: (id: string, enabled: boolean) => void;
  readonly onRunNow: (id: string) => void;
  readonly onDelete: (id: string) => void;
  readonly onFetchRuns: (id: string) => void | Promise<void>;
}

export function AutomationsDashboard({
  automations,
  models,
  defaultTimezone,
  runsById,
  runsLoading,
  onCreate,
  onUpdate,
  onToggle,
  onRunNow,
  onDelete,
  onFetchRuns,
}: AutomationsDashboardProps) {
  const { lang, pick } = useI18n();
  const [selectedId, setSelectedId] = useState<string | null>(() => automations[0]?.id ?? null);
  const [creating, setCreating] = useState(false);
  const [draftTemplate, setDraftTemplate] = useState<AutomationTemplate | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<AutomationFilter>('all');
  const [activeTab, setActiveTab] = useState<AutomationDetailTab>('overview');

  const pendingCreateRef = useRef<{ readonly name: string; readonly priorIds: ReadonlySet<string> } | null>(null);

  useEffect(() => {
    const pending = pendingCreateRef.current;
    if (pending) {
      const created =
        automations.find((j) => !pending.priorIds.has(j.id) && j.name === pending.name) ??
        automations.find((j) => !pending.priorIds.has(j.id));
      if (created) {
        pendingCreateRef.current = null;
        setSelectedId(created.id);
        setCreating(false);
        setDraftTemplate(null);
        setActiveTab('overview');
        return;
      }
    }

    if (automations.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !automations.some((j) => j.id === selectedId)) {
      setSelectedId(automations[0]?.id ?? null);
    }
  }, [automations, selectedId]);

  const selectedJob =
    !creating && selectedId ? (automations.find((j) => j.id === selectedId) ?? null) : null;

  useEffect(() => {
    if (selectedJob) {
      onFetchRuns(selectedJob.id);
    }
  }, [selectedJob?.id, onFetchRuns]);

  const handleStartCreate = (template: AutomationTemplate | null = null) => {
    setDraftTemplate(template);
    setCreating(true);
  };

  const handleCreateSubmit = (values: AutomationFormValues, enabled = false) => {
    pendingCreateRef.current = {
      name: values.name,
      priorIds: new Set(automations.map((j) => j.id)),
    };
    onCreate({
      name: values.name,
      description: values.description,
      runner: values.runner,
      cron: values.cron,
      timezone: values.timezone,
      prompt: values.prompt,
      enabled,
      reuseConversation: values.runner === 'gemini' ? values.reuseConversation : false,
      model: values.model,
      announceAudio: values.announceAudio,
      notification: values.notification,
    });
  };

  if (automations.length === 0 && !creating) {
    return (
      <div className="auto-empty-shell">
        <div className="auto-empty-inner">
          <div className="auto-empty-icon">
            <ClockIcon size={24} />
          </div>
          <h3 className="auto-empty-title">{pick('No automations yet', '暂无自动化任务')}</h3>
          <p className="auto-empty-sub">
            {pick(
              'Schedule recurring prompts that run locally while AntigravitySpace is open. New automations start paused until you turn them on.',
              '设置在 AntigravitySpace 运行期间本地自动执行的定时任务。新建的自动化默认处于暂停状态，需手动开启。',
            )}
          </p>
          <button
            type="button"
            className="ds-btn ds-btn--primary"
            onClick={() => handleStartCreate(null)}
          >
            <PlusIcon size={15} />
            {pick('New automation', '新建自动化')}
          </button>

          <div className="auto-empty-templates">
            <div className="auto-section-label">{pick('Start from a template', '从模板快速开始')}</div>
            <div className="auto-template-grid">
              {AUTOMATION_TEMPLATES.map((rawTpl) => {
                const tpl = localizeAutomationTemplate(rawTpl, lang);
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    className="auto-template-card"
                    onClick={() => handleStartCreate(tpl)}
                  >
                    <span className="auto-template-card-name">{tpl.name}</span>
                    <span className="auto-template-card-desc">{tpl.description}</span>
                    <span className="auto-template-card-cron">
                      {formatScheduleSummary(tpl.cron, undefined, lang)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (automations.length === 0 && creating) {
    return (
      <div className="auto-solo-shell">
        <div className="auto-solo-inner">
          <AutomationEditor
            mode="create"
            initialTemplate={draftTemplate}
            defaultTimezone={defaultTimezone}
            models={models}
            onSubmit={handleCreateSubmit}
            onCancel={() => {
              setCreating(false);
              setDraftTemplate(null);
            }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="auto-split">
      <AutomationList
        jobs={automations}
        selectedId={selectedId}
        creating={creating}
        search={search}
        filter={filter}
        onSearchChange={setSearch}
        onFilterChange={setFilter}
        onSelect={(id) => {
          setCreating(false);
          setDraftTemplate(null);
          setSelectedId(id);
        }}
        onStartCreate={() => handleStartCreate(null)}
      />

      <div className="auto-main">
        {creating ? (
          <AutomationEditor
            mode="create"
            initialTemplate={draftTemplate}
            defaultTimezone={defaultTimezone}
            models={models}
            onSubmit={handleCreateSubmit}
            onCancel={() => {
              setCreating(false);
              setDraftTemplate(null);
            }}
          />
        ) : selectedJob ? (
          <AutomationDetail
            job={selectedJob}
            runs={runsById[selectedJob.id] ?? []}
            runsLoading={runsLoading}
            models={models}
            activeTab={activeTab}
            onTabChange={setActiveTab}
            onToggle={onToggle}
            onRunNow={onRunNow}
            onUpdate={onUpdate}
            onDelete={onDelete}
            onRefreshRuns={onFetchRuns}
          />
        ) : (
          <div className="auto-empty-note auto-empty-note--center">
            {pick(
              'Select an automation to inspect its schedule and run history.',
              '选择一个自动化任务以查看其计划和运行记录。',
            )}
          </div>
        )}
      </div>
    </div>
  );
}
