import { useEffect, useMemo, useState } from 'react';
import {
  AUTOMATION_TEMPLATES,
  buildSidecarJson,
  cadenceToCron,
  cronToCadence,
  describeCron,
  type AutomationCadence,
  type AutomationJob,
  type AutomationRunner,
  type AutomationTemplate,
  type CadenceKind,
  type ModelOption,
} from '@antigravity-space/shared';
import { CheckIcon, ClockIcon } from '../space/Icons.js';
import {
  COMMON_TIMEZONES,
  copyTextToClipboard,
  formatDateTime,
  getHostTimezone,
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

const CADENCE_OPTIONS: readonly { readonly id: CadenceKind; readonly label: string }[] = [
  { id: 'hourly', label: 'Hourly' },
  { id: 'daily', label: 'Daily' },
  { id: 'weekdays', label: 'Weekdays' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'custom', label: 'Custom' },
];

const WEEKDAYS: readonly { readonly day: number; readonly short: string; readonly full: string }[] = [
  { day: 0, short: 'Sun', full: 'Sunday' },
  { day: 1, short: 'Mon', full: 'Monday' },
  { day: 2, short: 'Tue', full: 'Tuesday' },
  { day: 3, short: 'Wed', full: 'Wednesday' },
  { day: 4, short: 'Thu', full: 'Thursday' },
  { day: 5, short: 'Fri', full: 'Friday' },
  { day: 6, short: 'Sat', full: 'Saturday' },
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
    return {
      name: job.name,
      description: job.description,
      runner: job.runner,
      prompt: job.prompt,
      cron: job.cron,
      timezone: job.timezone,
      reuseConversation: job.reuseConversation,
      model: job.model,
      announceAudio: job.announceAudio,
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
  const [announceAudio, setAnnounceAudio] = useState(seed.announceAudio);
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
    return [{ value: model, name: `${model} (saved)` }, ...models];
  }, [model, models]);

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
    setAnnounceAudio(seed.announceAudio);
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
    seed.announceAudio,
  ]);

  const cron = useMemo(() => cadenceToCron(cadence), [cadence]);
  const summaryText = useMemo(() => describeCron(cron, timezone.trim() || undefined), [cron, timezone]);

  useEffect(() => {
    if (typeof fetch !== 'function') return;
    const cleanCron = cron.trim();
    const cleanTz = timezone.trim();
    if (!cleanCron || !cleanTz) {
      setPreview({ loading: false, runs: [], error: 'Enter a schedule and timezone.' });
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
  }, [cron, timezone]);

  const applyTemplate = (tpl: AutomationTemplate) => {
    setSelectedTemplateId(tpl.id);
    setName(tpl.name);
    setDescription(tpl.description);
    setRunner(tpl.runner ?? 'gemini');
    setPrompt(tpl.prompt);
    setCadence(cronToCadence(tpl.cron));
    setReuseConversation(tpl.reuseConversation);
    setAnnounceAudio(true);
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

  const currentValues: AutomationFormValues = {
    name: name.trim(),
    description: description.trim(),
    runner,
    prompt: prompt.trim(),
    cron: cron.trim(),
    timezone: timezone.trim(),
    reuseConversation: runner === 'gemini' ? reuseConversation : false,
    model: model.trim(),
    announceAudio,
  };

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
        currentValues.announceAudio !== job.announceAudio));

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
    setAnnounceAudio(job.announceAudio);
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
            <h3 className="auto-editor-title">New automation</h3>
            <p className="auto-editor-sub">
              New automations start paused unless you choose Create and enable.
            </p>
          </div>
          {onCancel && (
            <button type="button" className="ds-btn ds-btn--ghost ds-btn--sm" onClick={onCancel}>
              Cancel
            </button>
          )}
        </div>
      )}

      <div className="auto-editor-scroll">
        {mode === 'create' && (
          <section className="auto-section">
            <div className="auto-section-label">Starter templates</div>
            <div className="auto-template-chips">
              {AUTOMATION_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  className={`auto-template-chip ${selectedTemplateId === tpl.id ? 'is-active' : ''}`}
                  onClick={() => applyTemplate(tpl)}
                >
                  <span className="auto-template-chip-name">{tpl.name}</span>
                  <span className="auto-template-chip-desc">{describeCron(tpl.cron)}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        <section className="auto-section">
          <div className="auto-field">
            <span className="auto-field-label">Run as</span>
            <div className="auto-scope-grid" role="group" aria-label="Automation runner">
              <button
                type="button"
                className={`auto-scope-card ${runner === 'gemini' ? 'is-active' : ''}`}
                aria-pressed={runner === 'gemini'}
                onClick={() => setRunner('gemini')}
              >
                <span className="auto-scope-title">Gemini</span>
                <span className="auto-scope-sub">
                  Runs tasks in Gemini; character speaks only a short check-it-out notice.
                </span>
              </button>
              <button
                type="button"
                className={`auto-scope-card ${runner === 'character' ? 'is-active' : ''}`}
                aria-pressed={runner === 'character'}
                onClick={() => setRunner('character')}
              >
                <span className="auto-scope-title">Character</span>
                <span className="auto-scope-sub">
                  Runs as the active character in an isolated slot; speaks the full reply.
                </span>
              </button>
            </div>
          </div>

          <div className="auto-field-grid">
            <label className="auto-field">
              <span className="auto-field-label">Name</span>
              <input
                type="text"
                className="ds-input"
                value={name}
                maxLength={80}
                placeholder={runner === 'character' ? 'Two-Hour Check-In' : 'Morning Calendar Brief'}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </label>
            <label className="auto-field">
              <span className="auto-field-label">Description (optional)</span>
              <input
                type="text"
                className="ds-input"
                value={description}
                maxLength={400}
                placeholder="Short note about what this automation checks"
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>
          </div>

          {mode === 'create' && (
            <label className="auto-field">
              <span className="auto-field-label">Instructions</span>
              <textarea
                className="auto-textarea auto-textarea--compact"
                rows={3}
                maxLength={4000}
                value={prompt}
                placeholder={
                  runner === 'character'
                    ? 'Describe what the active character should say or do on each run...'
                    : 'Describe what Gemini should inspect and summarize on each run...'
                }
                onChange={(e) => setPrompt(e.target.value)}
                required
              />
            </label>
          )}
        </section>

        <section className="auto-section">
          <div className="auto-section-label">Schedule</div>
          <div className="auto-cadence-bar" role="group" aria-label="Schedule cadence">
            {CADENCE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`auto-cadence-pill ${cadence.kind === opt.id ? 'is-active' : ''}`}
                aria-pressed={cadence.kind === opt.id}
                onClick={() => setKind(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="auto-schedule-controls">
            {cadence.kind === 'hourly' && (
              <>
                <label className="auto-field">
                  <span className="auto-field-label">Repeat every</span>
                  <select
                    className="ds-input"
                    value={cadence.intervalHours}
                    onChange={(e) =>
                      setCadence((prev) => ({ ...prev, intervalHours: Number(e.target.value) || 1 }))
                    }
                  >
                    {intervalChoices.map((h) => (
                      <option key={h} value={h}>
                        {h === 1 ? '1 hour' : `${h} hours`}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="auto-field">
                  <span className="auto-field-label">At minute</span>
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
                <span className="auto-field-label">Time</span>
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
                <span className="auto-field-label">Cron expression (5 fields)</span>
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
              <span className="auto-field-label">Timezone</span>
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
                    {tz === fallbackTz ? `${tz} (Local)` : tz}
                  </option>
                ))}
                <option value={CUSTOM_TZ_SENTINEL}>Custom IANA timezone...</option>
              </select>
            </label>
          </div>

          {(customTzMode || !tzOptions.includes(timezone)) && (
            <label className="auto-field">
              <span className="auto-field-label">IANA timezone name</span>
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
              <span className="auto-field-label">Days of week</span>
              <div className="auto-weekday-row" role="group" aria-label="Days of week">
                {WEEKDAYS.map((d) => {
                  const active = cadence.daysOfWeek.includes(d.day);
                  return (
                    <button
                      key={d.day}
                      type="button"
                      className={`auto-weekday-pill ${active ? 'is-active' : ''}`}
                      aria-pressed={active}
                      aria-label={d.full}
                      onClick={() => toggleWeekday(d.day)}
                    >
                      {d.short}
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
              <code className="auto-cron-code">{cron || 'empty'}</code>
            </div>
            {preview.error ? (
              <p className="auto-preview-error" role="alert">
                {preview.error}
              </p>
            ) : preview.runs.length > 0 ? (
              <ul className="auto-preview-runs ds-tabular" aria-label="Next scheduled runs">
                {preview.runs.map((iso) => (
                  <li key={iso}>{formatDateTime(iso, timezone)}</li>
                ))}
              </ul>
            ) : preview.loading ? (
              <p className="auto-preview-muted">Checking upcoming runs...</p>
            ) : null}
          </div>
        </section>

        <section className="auto-section">
          <div className="auto-section-label">Execution</div>
          {runner === 'gemini' ? (
            <div className="auto-field">
              <span className="auto-field-label">Conversation scope</span>
              <div className="auto-scope-grid" role="group" aria-label="Conversation scope">
                <button
                  type="button"
                  className={`auto-scope-card ${!reuseConversation ? 'is-active' : ''}`}
                  aria-pressed={!reuseConversation}
                  onClick={() => setReuseConversation(false)}
                >
                  <span className="auto-scope-title">New conversation each run</span>
                  <span className="auto-scope-sub">Starts with a clean context every time.</span>
                </button>
                <button
                  type="button"
                  className={`auto-scope-card ${reuseConversation ? 'is-active' : ''}`}
                  aria-pressed={reuseConversation}
                  onClick={() => setReuseConversation(true)}
                >
                  <span className="auto-scope-title">Same conversation each run</span>
                  <span className="auto-scope-sub">Carries prior run context forward.</span>
                </button>
              </div>
            </div>
          ) : (
            <p className="auto-slot-note">
              Uses its own independent character slot (reads the active character card, persona,
              pinned memories, today&apos;s summary, and only prior runs of this automation). Uses
              the same MCP tools and Turbo permission setting as Character chat.
            </p>
          )}

          <label className="auto-field">
            <span className="auto-field-label">Model</span>
            <select
              className="ds-input"
              value={model}
              onChange={(e) => setModel(e.target.value)}
            >
              <option value="">
                {runner === 'character'
                  ? 'Default (active character model)'
                  : 'Default (active Gemini model)'}
              </option>
              {modelOptions.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>

          <div className="auto-switch-row">
            <div className="auto-switch-copy">
              <span className="auto-switch-title">
                {runner === 'character'
                  ? 'Speak full reply in Japanese via TTS'
                  : 'Speak short character notice via TTS'}
              </span>
              <span className="auto-switch-sub">
                {runner === 'character'
                  ? 'Reads the entire character dialogue output aloud when each run finishes.'
                  : 'Plays a brief in-character reminder to check the result instead of reading the full output.'}
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={announceAudio}
              aria-label={
                runner === 'character'
                  ? 'Speak full reply in Japanese via TTS'
                  : 'Speak short character notice via TTS'
              }
              className={`auto-switch ${announceAudio ? 'is-on' : ''}`}
              onClick={() => setAnnounceAudio((prev) => !prev)}
            >
              <span className="auto-switch-thumb" />
            </button>
          </div>
        </section>

        {mode === 'settings' && runner === 'gemini' && (
          <section className="auto-section">
            <div className="auto-section-label">Export</div>
            <div className="auto-export-row">
              <p className="auto-export-copy">
                Copy an Antigravity Desktop <code>sidecar.json</code> schedule definition for this
                automation.
              </p>
              <button
                type="button"
                className="ds-btn ds-btn--secondary ds-btn--sm"
                onClick={() => void handleCopySidecar()}
              >
                {copiedSidecar ? <CheckIcon size={14} /> : <CopyIcon />}
                {copiedSidecar ? 'Copied' : 'Copy sidecar.json'}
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
              Create (Paused)
            </button>
            <button
              type="button"
              className="ds-btn ds-btn--primary"
              disabled={!isValid}
              onClick={() => submitWith(true)}
            >
              Create and enable
            </button>
          </>
        ) : (
          <>
            {savedNotice && <span className="auto-saved-note">Saved</span>}
            {isDirty && (
              <button type="button" className="ds-btn ds-btn--ghost ds-btn--sm" onClick={handleReset}>
                Discard
              </button>
            )}
            <button
              type="submit"
              className="ds-btn ds-btn--primary ds-btn--sm"
              disabled={!isDirty || !isValid}
            >
              Save changes
            </button>
          </>
        )}
      </div>
    </form>
  );
}
