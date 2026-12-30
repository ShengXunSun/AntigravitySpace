import { useEffect, useMemo, useState } from 'react';
import {
  AUTOMATION_TEMPLATES,
  buildSidecarJson,
  cadenceToCron,
  cronToCadence,
  normalizeAutomationNotification,
  type AutomationCadence,
  type AutomationJob,
  type AutomationNotification,
  type AutomationRunner,
  type AutomationTemplate,
  type CadenceKind,
  type ModelOption,
} from '@antigravity-space/shared';
import { useI18n } from '../../i18n/index.js';
import { CheckIcon, ClockIcon } from '../space/Icons.js';
import { AutomationNotificationPicker } from '../space/NotificationTimingPicker.js';
import {
  COMMON_TIMEZONES,
  copyTextToClipboard,
  formatDateTime,
  formatScheduleSummary,
  getHostTimezone,
  localizeAutomationTemplate,
  pad2,
} from './formatters.js';

export interface AutomationFormValues {
  readonly name: string;
  readonly description: string;
  readonly runner: AutomationRunner;
  readonly prompt: string;
  readonly cron: string;
  readonly timezone: string;
  readonly reuseConversation: boolean;
  readonly model: string;
  readonly announceAudio: boolean;
  readonly notification: AutomationNotification;
}

export interface AutomationEditorProps {
  readonly mode: 'create' | 'settings';
  readonly job?: AutomationJob;
  readonly initialTemplate?: AutomationTemplate | null;
  readonly defaultTimezone?: string;
  readonly models: readonly ModelOption[];
  readonly onSubmit: (values: AutomationFormValues, enabled?: boolean) => void;
  readonly onCancel?: () => void;
}

const CADENCE_OPTIONS: readonly {
  readonly id: CadenceKind;
  readonly labelEn: string;
  readonly labelZh: string;
}[] = [
  { id: 'hourly', labelEn: 'Hourly', labelZh: '每小时' },
  { id: 'daily', labelEn: 'Daily', labelZh: '每天' },
  { id: 'weekdays', labelEn: 'Weekdays', labelZh: '工作日' },
  { id: 'weekly', labelEn: 'Weekly', labelZh: '每周' },
  { id: 'custom', labelEn: 'Custom', labelZh: '自定义' },
];

const WEEKDAYS: readonly {
  readonly day: number;
  readonly shortEn: string;
  readonly fullEn: string;
  readonly shortZh: string;
  readonly fullZh: string;
}[] = [
  { day: 0, shortEn: 'Sun', fullEn: 'Sunday', shortZh: '日', fullZh: '星期日' },
  { day: 1, shortEn: 'Mon', fullEn: 'Monday', shortZh: '一', fullZh: '星期一' },
  { day: 2, shortEn: 'Tue', fullEn: 'Tuesday', shortZh: '二', fullZh: '星期二' },
  { day: 3, shortEn: 'Wed', fullEn: 'Wednesday', shortZh: '三', fullZh: '星期三' },
  { day: 4, shortEn: 'Thu', fullEn: 'Thursday', shortZh: '四', fullZh: '星期四' },
  { day: 5, shortEn: 'Fri', fullEn: 'Friday', shortZh: '五', fullZh: '星期五' },
  { day: 6, shortEn: 'Sat', fullEn: 'Saturday', shortZh: '六', fullZh: '星期六' },
];

const HOURLY_INTERVALS: readonly number[] = [1, 2, 3, 4, 6, 8, 12];
const CUSTOM_TZ_SENTINEL = '__custom__';

function CopyIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="9" width="13" height="13" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

interface PreviewState {
  readonly loading: boolean;
  readonly runs: readonly string[];
  readonly error: string | null;
}

function buildInitial(
  mode: 'create' | 'settings',
  job: AutomationJob | undefined,
  template: AutomationTemplate | null | undefined,
  fallbackTz: string,
): AutomationFormValues {
  if (mode === 'settings' && job) {
    const notification = normalizeAutomationNotification(job.notification, job.announceAudio);
    return {
      name: job.name,
      description: job.description,
      runner: job.runner,
      prompt: job.prompt,
      cron: job.cron,
      timezone: job.timezone,
      reuseConversation: job.reuseConversation,
      model: job.model,
      announceAudio: notification.speakInCharacter ?? job.announceAudio,
      notification,
    };
  }
  if (template) {
    return {
      name: template.name,
      description: template.description,
      runner: template.runner ?? 'gemini',
      prompt: template.prompt,
      cron: template.cron,
      timezone: fallbackTz,
      reuseConversation: template.reuseConversation,
      model: '',
      announceAudio: true,
      notification: { notifyOnFinish: true, preRunLeadMinutes: [] },
    };
  }
  return {
    name: '',
    description: '',
    runner: 'gemini',
    prompt: '',
    cron: '0 9 * * 1-5',
    timezone: fallbackTz,
    reuseConversation: false,
    model: '',
    announceAudio: true,
    notification: { notifyOnFinish: true, preRunLeadMinutes: [] },
  };
}

export function AutomationEditor({
  mode,
  job,
  initialTemplate,
  defaultTimezone,
  models,
  onSubmit,
  onCancel,
}: AutomationEditorProps) {
  const { lang, t, pick } = useI18n();
  const fallbackTz = useMemo(() => defaultTimezone?.trim() || getHostTimezone(), [defaultTimezone]);
  const seed = useMemo(
    () => buildInitial(mode, job, initialTemplate, fallbackTz),
    [mode, job, initialTemplate, fallbackTz],
  );

  const [name, setName] = useState(seed.name);
  const [description, setDescription] = useState(seed.description);
  const [runner, setRunner] = useState<AutomationRunner>(seed.runner);
  const [prompt, setPrompt] = useState(seed.prompt);
  const [cadence, setCadence] = useState<AutomationCadence>(() => cronToCadence(seed.cron));
  const [timezone, setTimezone] = useState(seed.timezone);
  const [customTzMode, setCustomTzMode] = useState(false);
  const [reuseConversation, setReuseConversation] = useState(seed.reuseConversation);
  const [model, setModel] = useState(seed.model);
  const [notification, setNotification] = useState<AutomationNotification>(seed.notification);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(
    initialTemplate?.id ?? null,
  );
  const [copiedSidecar, setCopiedSidecar] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [preview, setPreview] = useState<PreviewState>({ loading: false, runs: [], error: null });

  const tzOptions = useMemo(() => {
    const set = new Set<string>(COMMON_TIMEZONES);
    if (fallbackTz) set.add(fallbackTz);
    if (job?.timezone) set.add(job.timezone);
    return [...set];
  }, [fallbackTz, job?.timezone]);

  const modelOptions = useMemo(() => {
    if (!model || models.some((m) => m.value === model)) return models;
    return [
      { value: model, name: lang === 'zh' ? `${model}（已保存）` : `${model} (saved)` },
      ...models,
    ];
  }, [model, models, lang]);

  useEffect(() => {
    setName(seed.name);
    setDescription(seed.description);
    setRunner(seed.runner);
    setPrompt(seed.prompt);
    setCadence(cronToCadence(seed.cron));
    setTimezone(seed.timezone);
    setCustomTzMode(false);
    setReuseConversation(seed.reuseConversation);
    setModel(seed.model);
    setNotification(seed.notification);
    setSelectedTemplateId(initialTemplate?.id ?? null);
    setSavedNotice(false);
  }, [
    mode,
    job?.id,
    job?.updatedAt,
    initialTemplate?.id,
    seed.name,
    seed.description,
    seed.runner,
    seed.prompt,
    seed.cron,
    seed.timezone,
    seed.reuseConversation,
    seed.model,
    seed.notification,
  ]);

  const cron = useMemo(() => cadenceToCron(cadence), [cadence]);
  const summaryText = useMemo(
    () => formatScheduleSummary(cron, timezone.trim() || undefined, lang),
    [cron, timezone, lang],
  );

  useEffect(() => {
    if (typeof fetch !== 'function') return;
    const cleanCron = cron.trim();
    const cleanTz = timezone.trim();
    if (!cleanCron || !cleanTz) {
      setPreview({
        loading: false,
        runs: [],
        error: lang === 'zh' ? '请输入计划和时区。' : 'Enter a schedule and timezone.',
      });
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setPreview((prev) => ({ ...prev, loading: true }));
      void fetch('/api/automations/preview-cron', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cron: cleanCron, timezone: cleanTz }),
        signal: controller.signal,
      })
        .then(async (res) => {
          const data = (await res.json().catch(() => null)) as {
            ok?: unknown;
            runs?: unknown;
            error?: unknown;
          } | null;
          if (controller.signal.aborted) return;
          if (res.ok && data?.ok === true && Array.isArray(data.runs)) {
            setPreview({
              loading: false,
              runs: data.runs.filter((item): item is string => typeof item === 'string'),
              error: null,
            });
            return;
          }
          if (res.status === 400 && data && typeof data.error === 'string') {
            setPreview({ loading: false, runs: [], error: data.error });
            return;
          }
          setPreview({ loading: false, runs: [], error: null });
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setPreview({ loading: false, runs: [], error: null });
          }
        });
    }, 180);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [cron, timezone, lang]);

  const applyTemplate = (rawTpl: AutomationTemplate) => {
    const tpl = localizeAutomationTemplate(rawTpl, lang);
    setSelectedTemplateId(tpl.id);
    setName(tpl.name);
    setDescription(tpl.description);
    setRunner(tpl.runner ?? 'gemini');
    setPrompt(tpl.prompt);
    setCadence(cronToCadence(tpl.cron));
    setReuseConversation(tpl.reuseConversation);
    setNotification({ notifyOnFinish: true, preRunLeadMinutes: [] });
  };

  const setKind = (kind: CadenceKind) => {
    setCadence((prev) => {
      if (kind === 'custom') {
        return { ...prev, kind, customCron: cadenceToCron(prev) };
      }
      if (kind === 'weekly' && prev.daysOfWeek.length === 0) {
        return { ...prev, kind, daysOfWeek: [1] };
      }
      return { ...prev, kind };
    });
  };

  const toggleWeekday = (day: number) => {
    setCadence((prev) => {
      const exists = prev.daysOfWeek.includes(day);
      if (exists && prev.daysOfWeek.length === 1) return prev;
      const next = exists
        ? prev.daysOfWeek.filter((d) => d !== day)
        : [...prev.daysOfWeek, day].sort((a, b) => a - b);
      return { ...prev, daysOfWeek: next };
    });
  };

  const handleTimeChange = (raw: string) => {
    const [hStr, mStr] = raw.split(':');
    const hour = Number(hStr);
    const minute = Number(mStr);
    if (!Number.isInteger(hour) || !Number.isInteger(minute)) return;
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return;
    setCadence((prev) => ({ ...prev, hour, minute }));
  };

  const normalizedNotif = normalizeAutomationNotification(notification);
  const currentValues: AutomationFormValues = {
    name: name.trim(),
    description: description.trim(),
    runner,
    prompt: prompt.trim(),
    cron: cron.trim(),
    timezone: timezone.trim(),
    reuseConversation: runner === 'gemini' ? reuseConversation : false,
    model: model.trim(),
    announceAudio: normalizedNotif.speakInCharacter ?? true,
    notification: normalizedNotif,
  };

  const savedNotif = job
    ? normalizeAutomationNotification(job.notification, job.announceAudio)
    : null;
  const notifChanged =
    savedNotif !== null &&
    (normalizedNotif.notifyOnFinish !== savedNotif.notifyOnFinish ||
      normalizedNotif.windowsPopup !== savedNotif.windowsPopup ||
      normalizedNotif.speakInCharacter !== savedNotif.speakInCharacter ||
      normalizedNotif.preRunLeadMinutes.join(',') !== savedNotif.preRunLeadMinutes.join(','));

  const isDirty =
    mode === 'create' ||
    (job !== undefined &&
      (currentValues.name !== job.name ||
        currentValues.description !== job.description ||
        currentValues.runner !== job.runner ||
        currentValues.cron !== job.cron ||
        currentValues.timezone !== job.timezone ||
        (runner === 'gemini' && currentValues.reuseConversation !== job.reuseConversation) ||
        currentValues.model !== job.model ||
        notifChanged));

  const isValid =
    currentValues.name.length > 0 &&
    (mode === 'settings' || currentValues.prompt.length > 0) &&
    currentValues.cron.length >= 5 &&
    currentValues.timezone.length > 0 &&
    preview.error === null;

  const submitWith = (enabled?: boolean) => {
    if (!isValid) return;
    onSubmit(currentValues, enabled);
    if (mode === 'settings') {
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 1800);
    }
  };

  const handleReset = () => {
    if (!job) return;
    setName(job.name);
    setDescription(job.description);
    setRunner(job.runner);
    setCadence(cronToCadence(job.cron));
    setTimezone(job.timezone);
    setCustomTzMode(false);
    setReuseConversation(job.reuseConversation);
    setModel(job.model);
    setNotification(normalizeAutomationNotification(job.notification, job.announceAudio));
  };

  const handleCopySidecar = async () => {
    const payload = buildSidecarJson({
      name: currentValues.name || job?.name || 'Automation',
      description: currentValues.description,
      cron: currentValues.cron,
      timezone: currentValues.timezone || 'UTC',
      prompt: currentValues.prompt || job?.prompt || '',
      reuseConversation: currentValues.reuseConversation,
      model: currentValues.model,
    });
    const ok = await copyTextToClipboard(JSON.stringify(payload, null, 2));
    if (ok) {
      setCopiedSidecar(true);
      window.setTimeout(() => setCopiedSidecar(false), 1800);
    }
  };

  const tzSelectValue =
    customTzMode || !tzOptions.includes(timezone) ? CUSTOM_TZ_SENTINEL : timezone;

  const intervalChoices = HOURLY_INTERVALS.includes(cadence.intervalHours)
    ? HOURLY_INTERVALS
    : [...HOURLY_INTERVALS, cadence.intervalHours].sort((a, b) => a - b);

  return (
    <form
      className={`auto-editor auto-editor--${mode}`}
      onSubmit={(e) => {
        e.preventDefault();
        submitWith(mode === 'create' ? false : undefined);
      }}
    >
      {mode === 'create' && (
        <div className="auto-editor-head">
          <div>
            <h3 className="auto-editor-title">{pick('New automation', '新建自动化')}</h3>
            <p className="auto-editor-sub">
              {pick(
                'New automations start paused unless you choose Create and enable.',
                '新建的自动化默认处于暂停状态，除非选择“创建并启用”。',
              )}
            </p>
          </div>
          {onCancel && (
            <button type="button" className="ds-btn ds-btn--ghost ds-btn--sm" onClick={onCancel}>
              {t('common.cancel')}
            </button>
          )}
        </div>
      )}

      <div className="auto-editor-scroll">
        {mode === 'create' && (
          <section className="auto-section">
            <div className="auto-section-label">{pick('Starter templates', '快速模板')}</div>
            <div className="auto-template-chips">
              {AUTOMATION_TEMPLATES.map((rawTpl) => {
                const tpl = localizeAutomationTemplate(rawTpl, lang);
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    className={`auto-template-chip ${selectedTemplateId === tpl.id ? 'is-active' : ''}`}
                    onClick={() => applyTemplate(rawTpl)}
                  >
                    <span className="auto-template-chip-name">{tpl.name}</span>
                    <span className="auto-template-chip-desc">
                      {formatScheduleSummary(tpl.cron, undefined, lang)}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        <section className="auto-section">
          <div className="auto-field">
            <span className="auto-field-label">{pick('Run as', '执行方式')}</span>
            <div
              className="auto-scope-grid"
              role="group"
              aria-label={pick('Automation runner', '自动化执行方式')}
            >
              <button
                type="button"
                className={`auto-scope-card ${runner === 'gemini' ? 'is-active' : ''}`}
                aria-pressed={runner === 'gemini'}
                onClick={() => setRunner('gemini')}
              >
                <span className="auto-scope-title">Gemini</span>
                <span className="auto-scope-sub">
                  {pick(
                    'Runs tasks in Gemini; character speaks only a short check-it-out notice.',
                    '由 Gemini 执行任务；角色仅用语音播报简短的查看提醒。',
                  )}
                </span>
              </button>
              <button
                type="button"
                className={`auto-scope-card ${runner === 'character' ? 'is-active' : ''}`}
                aria-pressed={runner === 'character'}
                onClick={() => setRunner('character')}
              >
                <span className="auto-scope-title">{pick('Character', '角色')}</span>
                <span className="auto-scope-sub">
                  {pick(
                    'Runs as the active character in an isolated slot; speaks the full reply.',
                    '由当前角色在独立槽位中执行，并完整朗读回复内容。',
                  )}
                </span>
              </button>
            </div>
          </div>

          <div className="auto-field-grid">
            <label className="auto-field">
              <span className="auto-field-label">{pick('Name', '名称')}</span>
              <input
                type="text"
                className="ds-input"
                value={name}
                maxLength={80}
                placeholder={
                  runner === 'character'
                    ? pick('Two-Hour Check-In', '两小时角色问候')
                    : pick('Morning Calendar Brief', '每日晨间日程简报')
                }
                onChange={(e) => setName(e.target.value)}
                required
              />
            </label>
            <label className="auto-field">
              <span className="auto-field-label">{pick('Description (optional)', '描述（可选）')}</span>
              <input
                type="text"
                className="ds-input"
                value={description}
                maxLength={400}
                placeholder={pick(
                  'Short note about what this automation checks',
                  '简短说明此自动化要检查或执行的内容',
                )}
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>
          </div>

          {mode === 'create' && (
            <label className="auto-field">
              <span className="auto-field-label">{pick('Instructions', '执行指令')}</span>
              <textarea
                className="auto-textarea auto-textarea--compact"
                rows={3}
                maxLength={4000}
                value={prompt}
                placeholder={
                  runner === 'character'
                    ? pick(
                        'Describe what the active character should say or do on each run...',
                        '描述当前角色在每次运行时要说的话或要做的事...',
                      )
                    : pick(
                        'Describe what Gemini should inspect and summarize on each run...',
                        '描述 Gemini 在每次运行时需要检查和汇总的内容...',
                      )
                }
                onChange={(e) => setPrompt(e.target.value)}
                required
              />
            </label>
          )}
        </section>

        <section className="auto-section">
          <div className="auto-section-label">{pick('Schedule', '执行计划')}</div>
          <div
            className="auto-cadence-bar"
            role="group"
            aria-label={pick('Schedule cadence', '执行频率')}
          >
            {CADENCE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`auto-cadence-pill ${cadence.kind === opt.id ? 'is-active' : ''}`}
                aria-pressed={cadence.kind === opt.id}
                onClick={() => setKind(opt.id)}
              >
                {pick(opt.labelEn, opt.labelZh)}
              </button>
            ))}
          </div>

          <div className="auto-schedule-controls">
            {cadence.kind === 'hourly' && (
              <>
                <label className="auto-field">
                  <span className="auto-field-label">{pick('Repeat every', '重复间隔')}</span>
                  <select
                    className="ds-input"
                    value={cadence.intervalHours}
                    onChange={(e) =>
                      setCadence((prev) => ({ ...prev, intervalHours: Number(e.target.value) || 1 }))
                    }
                  >
                    {intervalChoices.map((h) => (
                      <option key={h} value={h}>
                        {h === 1
                          ? pick('1 hour', '每 1 小时')
                          : pick(`${h} hours`, `每 ${h} 小时`)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="auto-field">
                  <span className="auto-field-label">{pick('At minute', '运行分钟')}</span>
                  <input
                    type="number"
                    className="ds-input ds-tabular"
                    min={0}
                    max={59}
                    value={cadence.minute}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isFinite(val)) {
                        setCadence((prev) => ({
                          ...prev,
                          minute: Math.max(0, Math.min(59, Math.round(val))),
                        }));
                      }
                    }}
                  />
                </label>
              </>
            )}

            {(cadence.kind === 'daily' || cadence.kind === 'weekdays' || cadence.kind === 'weekly') && (
              <label className="auto-field">
                <span className="auto-field-label">{pick('Time', '时间')}</span>
                <input
                  type="time"
                  className="ds-input ds-tabular"
                  value={`${pad2(cadence.hour)}:${pad2(cadence.minute)}`}
                  onChange={(e) => handleTimeChange(e.target.value)}
                />
              </label>
            )}

            {cadence.kind === 'custom' && (
              <label className="auto-field auto-field--wide">
                <span className="auto-field-label">
                  {pick('Cron expression (5 fields)', 'Cron 表达式（5 段）')}
                </span>
                <input
                  type="text"
                  className="ds-input auto-mono"
                  value={cadence.customCron}
                  placeholder="0 9 * * 1-5"
                  onChange={(e) =>
                    setCadence((prev) => ({ ...prev, customCron: e.target.value }))
                  }
                />
              </label>
            )}

            <label className="auto-field">
              <span className="auto-field-label">{pick('Timezone', '时区')}</span>
              <select
                className="ds-input"
                value={tzSelectValue}
                onChange={(e) => {
                  const next = e.target.value;
                  if (next === CUSTOM_TZ_SENTINEL) {
                    setCustomTzMode(true);
                  } else {
                    setCustomTzMode(false);
                    setTimezone(next);
                  }
                }}
              >
                {tzOptions.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz === fallbackTz ? pick(`${tz} (Local)`, `${tz}（本地）`) : tz}
                  </option>
                ))}
                <option value={CUSTOM_TZ_SENTINEL}>
                  {pick('Custom IANA timezone...', '自定义 IANA 时区...')}
                </option>
              </select>
            </label>
          </div>

          {(customTzMode || !tzOptions.includes(timezone)) && (
            <label className="auto-field">
              <span className="auto-field-label">{pick('IANA timezone name', 'IANA 时区名称')}</span>
              <input
                type="text"
                className="ds-input auto-mono"
                value={timezone}
                placeholder="America/New_York"
                onChange={(e) => setTimezone(e.target.value)}
              />
            </label>
          )}

          {cadence.kind === 'weekly' && (
            <div className="auto-field">
              <span className="auto-field-label">{pick('Days of week', '重复日期')}</span>
              <div
                className="auto-weekday-row"
                role="group"
                aria-label={pick('Days of week', '重复日期')}
              >
                {WEEKDAYS.map((d) => {
                  const active = cadence.daysOfWeek.includes(d.day);
                  return (
                    <button
                      key={d.day}
                      type="button"
                      className={`auto-weekday-pill ${active ? 'is-active' : ''}`}
                      aria-pressed={active}
                      aria-label={pick(d.fullEn, d.fullZh)}
                      onClick={() => toggleWeekday(d.day)}
                    >
                      {pick(d.shortEn, d.shortZh)}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className={`auto-preview-box ${preview.error ? 'is-error' : ''}`}>
            <div className="auto-preview-head">
              <span className="auto-preview-summary">
                <ClockIcon size={14} />
                {summaryText}
              </span>
              <code className="auto-cron-code">{cron || pick('empty', '空')}</code>
            </div>
            {preview.error ? (
              <p className="auto-preview-error" role="alert">
                {preview.error}
              </p>
            ) : preview.runs.length > 0 ? (
              <ul
                className="auto-preview-runs ds-tabular"
                aria-label={pick('Next scheduled runs', '后续计划运行时间')}
              >
                {preview.runs.map((iso) => (
                  <li key={iso}>{formatDateTime(iso, timezone, { lang })}</li>
                ))}
              </ul>
            ) : preview.loading ? (
              <p className="auto-preview-muted">
                {pick('Checking upcoming runs...', '正在计算下次运行时间...')}
              </p>
            ) : null}
          </div>
        </section>

        <section className="auto-section">
          <div className="auto-section-label">{pick('Execution', '运行配置')}</div>
          {runner === 'gemini' ? (
            <div className="auto-field">
              <span className="auto-field-label">{pick('Conversation scope', '对话上下文范围')}</span>
              <div
                className="auto-scope-grid"
                role="group"
                aria-label={pick('Conversation scope', '对话上下文范围')}
              >
                <button
                  type="button"
                  className={`auto-scope-card ${!reuseConversation ? 'is-active' : ''}`}
                  aria-pressed={!reuseConversation}
                  onClick={() => setReuseConversation(false)}
                >
                  <span className="auto-scope-title">
                    {pick('New conversation each run', '每次新建对话')}
                  </span>
                  <span className="auto-scope-sub">
                    {pick('Starts with a clean context every time.', '每次都从空白上下文开始。')}
                  </span>
                </button>
                <button
                  type="button"
                  className={`auto-scope-card ${reuseConversation ? 'is-active' : ''}`}
                  aria-pressed={reuseConversation}
                  onClick={() => setReuseConversation(true)}
                >
                  <span className="auto-scope-title">
                    {pick('Same conversation each run', '每次复用同一对话')}
                  </span>
                  <span className="auto-scope-sub">
                    {pick('Carries prior run context forward.', '保留并延续上次运行的上下文。')}
                  </span>
                </button>
              </div>
            </div>
          ) : (
            <p className="auto-slot-note">
              {pick(
                "Uses its own independent character slot (reads the active character card, persona, pinned memories, today's summary, and only prior runs of this automation). Uses the same MCP tools and Turbo permission setting as Character chat.",
                '使用独立的角色槽位（读取当前角色卡、用户设定、置顶记忆、今日摘要以及本自动化的历史运行记录），并与角色聊天共用相同的 MCP 工具与极速权限设置。',
              )}
            </p>
          )}

          <label className="auto-field">
            <span className="auto-field-label">{pick('Model', '模型')}</span>
            <select
              className="ds-input"
              value={model}
              onChange={(e) => setModel(e.target.value)}
            >
              <option value="">
                {runner === 'character'
                  ? pick('Default (active character model)', '默认（当前角色模型）')
                  : pick('Default (active Gemini model)', '默认（当前 Gemini 模型）')}
              </option>
              {modelOptions.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>

          <div className="auto-field">
            <span className="auto-field-label">{t('notif.title')}</span>
            <AutomationNotificationPicker
              runner={runner}
              value={normalizedNotif}
              onChange={setNotification}
              ariaLabel={pick('Automation notifications', '自动化通知设置')}
            />
          </div>
        </section>

        {mode === 'settings' && runner === 'gemini' && (
          <section className="auto-section">
            <div className="auto-section-label">{pick('Export', '导出')}</div>
            <div className="auto-export-row">
              <p className="auto-export-copy">
                {lang === 'zh' ? (
                  <>
                    复制此自动化的 Antigravity Desktop <code>sidecar.json</code> 定时配置。
                  </>
                ) : (
                  <>
                    Copy an Antigravity Desktop <code>sidecar.json</code> schedule definition for
                    this automation.
                  </>
                )}
              </p>
              <button
                type="button"
                className="ds-btn ds-btn--secondary ds-btn--sm"
                onClick={() => void handleCopySidecar()}
              >
                {copiedSidecar ? <CheckIcon size={14} /> : <CopyIcon />}
                {copiedSidecar ? pick('Copied', '已复制') : pick('Copy sidecar.json', '复制 sidecar.json')}
              </button>
            </div>
          </section>
        )}
      </div>

      <div className="auto-editor-footer">
        {mode === 'create' ? (
          <>
            <button
              type="button"
              className="ds-btn ds-btn--secondary"
              disabled={!isValid}
              onClick={() => submitWith(false)}
            >
              {pick('Create (Paused)', '创建（暂不启用）')}
            </button>
            <button
              type="button"
              className="ds-btn ds-btn--primary"
              disabled={!isValid}
              onClick={() => submitWith(true)}
            >
              {pick('Create and enable', '创建并启用')}
            </button>
          </>
        ) : (
          <>
            {savedNotice && <span className="auto-saved-note">{pick('Saved', '已保存')}</span>}
            {isDirty && (
              <button type="button" className="ds-btn ds-btn--ghost ds-btn--sm" onClick={handleReset}>
                {pick('Discard', '放弃更改')}
              </button>
            )}
            <button
              type="submit"
              className="ds-btn ds-btn--primary ds-btn--sm"
              disabled={!isDirty || !isValid}
            >
              {pick('Save changes', '保存更改')}
            </button>
          </>
        )}
      </div>
    </form>
  );
}
