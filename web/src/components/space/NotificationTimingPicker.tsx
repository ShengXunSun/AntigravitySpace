import {
  AUTOMATION_PRERUN_LEAD_OPTIONS,
  DEFAULT_ITEM_LEAD_MINUTES,
  normalizeAutomationNotification,
  normalizeReminderLeadMinutes,
  normalizeTimedItemNotification,
  type AutomationJob,
  type AutomationNotification,
  type AutomationRunner,
  type ReminderSpeechMode,
  type TimedItemNotification,
} from '@antigravity-space/shared';
import { useState, type ReactElement } from 'react';
import { useI18n, type UiLanguage } from '../../i18n/index.js';
import { ClockIcon } from './Icons';

export const INLINE_TIMING_PILL_OPTIONS = [0, 5, 10, 15, 30] as const;

export function formatReminderLeadLabel(minutes: number, lang: UiLanguage = 'en'): string {
  if (lang === 'zh') {
    return minutes === 0 ? '开始时' : `${minutes}分钟`;
  }
  return minutes === 0 ? 'Now' : `${minutes}m`;
}

export function formatTimedNotificationSummary(
  notification: TimedItemNotification | null | undefined,
  lang: UiLanguage = 'en',
  opts?: { readonly muted?: boolean; readonly inactive?: boolean },
): string {
  if (opts?.muted) {
    return lang === 'zh' ? '已静音' : 'Muted';
  }
  const leads =
    notification !== undefined && notification !== null
      ? normalizeReminderLeadMinutes(notification.leadMinutes)
      : [...DEFAULT_ITEM_LEAD_MINUTES];
  if (leads.length === 0) {
    return lang === 'zh' ? '关闭' : 'Off';
  }
  return leads.map((m) => formatReminderLeadLabel(m, lang)).join(lang === 'zh' ? '、' : ', ');
}

export function formatAutomationNotificationSummary(
  job: Pick<AutomationJob, 'notification' | 'announceAudio'>,
  lang: UiLanguage = 'en',
  opts?: { readonly muted?: boolean },
): string {
  if (opts?.muted) {
    return lang === 'zh' ? '已静音' : 'Muted';
  }
  const norm = normalizeAutomationNotification(job.notification, job.announceAudio);
  const parts: string[] = [];
  if (norm.preRunLeadMinutes.length > 0) {
    const pre = norm.preRunLeadMinutes
      .map((m) => formatReminderLeadLabel(m, lang))
      .join(lang === 'zh' ? '、' : ', ');
    parts.push(lang === 'zh' ? `提前 ${pre}` : `${pre} before`);
  }
  if (norm.notifyOnFinish) {
    parts.push(lang === 'zh' ? '完成时' : 'On finish');
  }
  if (parts.length === 0) {
    return lang === 'zh' ? '关闭' : 'Off';
  }
  return parts.join(lang === 'zh' ? ' · ' : ' · ');
}

type TriState = 'default' | 'on' | 'off';

function boolToTriState(value: boolean | undefined): TriState {
  if (value === undefined) return 'default';
  return value ? 'on' : 'off';
}

function triStateToBool(value: TriState): boolean | undefined {
  if (value === 'default') return undefined;
  return value === 'on';
}

export interface TimedNotificationPickerProps {
  readonly value: TimedItemNotification;
  readonly onChange: (next: TimedItemNotification) => void;
  readonly disabled?: boolean;
  readonly compact?: boolean;
  readonly ariaLabel?: string;
}

export function TimedNotificationPicker({
  value,
  onChange,
  disabled = false,
  compact = false,
  ariaLabel,
}: TimedNotificationPickerProps): ReactElement {
  const { lang, pick } = useI18n();
  const [customMinInput, setCustomMinInput] = useState('');
  const hasCustomDelivery =
    value.windowsPopup !== undefined ||
    value.speakInCharacter !== undefined ||
    value.speechMode !== undefined;
  const [showAdvanced, setShowAdvanced] = useState(hasCustomDelivery);

  const leads = normalizeReminderLeadMinutes(value.leadMinutes);
  const presetSet = new Set<number>(INLINE_TIMING_PILL_OPTIONS);
  const customLeads = leads.filter((m) => !presetSet.has(m)).sort((a, b) => a - b);

  const updateLeads = (nextLeads: readonly number[]) => {
    onChange({
      ...value,
      leadMinutes: normalizeReminderLeadMinutes(nextLeads),
    });
  };

  const toggleLead = (minutes: number) => {
    if (leads.includes(minutes)) {
      updateLeads(leads.filter((m) => m !== minutes));
    } else {
      updateLeads([...leads, minutes]);
    }
  };

  const addCustomMinute = () => {
    const raw = customMinInput.trim();
    if (!raw) return;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.max(0, Math.min(120, Math.trunc(parsed)));
    updateLeads([...leads, clamped]);
    setCustomMinInput('');
  };

  const updateDelivery = (patch: Partial<TimedItemNotification>) => {
    const merged: TimedItemNotification = {
      leadMinutes: leads,
      ...(value.windowsPopup !== undefined ? { windowsPopup: value.windowsPopup } : {}),
      ...(value.speakInCharacter !== undefined ? { speakInCharacter: value.speakInCharacter } : {}),
      ...(value.speechMode !== undefined ? { speechMode: value.speechMode } : {}),
      ...patch,
    };
    if (merged.windowsPopup === undefined) delete (merged as { windowsPopup?: boolean }).windowsPopup;
    if (merged.speakInCharacter === undefined)
      delete (merged as { speakInCharacter?: boolean }).speakInCharacter;
    if (merged.speechMode === undefined)
      delete (merged as { speechMode?: ReminderSpeechMode }).speechMode;
    onChange(merged);
  };

  return (
    <div
      className={compact ? 'ds-ntf-picker is-compact' : 'ds-ntf-picker'}
      role="group"
      aria-label={ariaLabel ?? pick('Notification timings', '提醒时机')}
    >
      <div className="ds-rem-pills">
        {INLINE_TIMING_PILL_OPTIONS.map((mins) => {
          const active = leads.includes(mins);
          return (
            <button
              key={mins}
              type="button"
              className={active ? 'ds-rem-pill is-active' : 'ds-rem-pill'}
              aria-pressed={active}
              disabled={disabled}
              onClick={() => toggleLead(mins)}
            >
              {formatReminderLeadLabel(mins, lang)}
            </button>
          );
        })}
        {customLeads.map((mins) => (
          <button
            key={`custom-${mins}`}
            type="button"
            className="ds-rem-pill is-active ds-rem-pill--custom"
            aria-pressed={true}
            disabled={disabled}
            onClick={() => toggleLead(mins)}
            title={pick(`Remove ${mins}m reminder`, `移除提前 ${mins} 分钟提醒`)}
          >
            {formatReminderLeadLabel(mins, lang)} ×
          </button>
        ))}
        <button
          type="button"
          className={leads.length === 0 ? 'ds-rem-pill is-active is-off' : 'ds-rem-pill is-off'}
          aria-pressed={leads.length === 0}
          disabled={disabled}
          onClick={() => updateLeads(leads.length === 0 ? [0] : [])}
        >
          {pick('Off', '关闭')}
        </button>
      </div>

      <div className="ds-ntf-tools">
        <div className="ds-ntf-custom-add">
          <input
            type="number"
            min={0}
            max={120}
            step={1}
            className="ds-input ds-input--xs ds-tabular ds-ntf-min-input"
            value={customMinInput}
            placeholder={pick('+ min', '+ 分钟')}
            aria-label={pick('Custom minutes before', '自定义提前分钟数')}
            disabled={disabled}
            onChange={(e) => setCustomMinInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addCustomMinute();
              }
            }}
          />
          <button
            type="button"
            className="ds-btn ds-btn--ghost ds-btn--xs"
            disabled={disabled || customMinInput.trim().length === 0}
            onClick={addCustomMinute}
          >
            {pick('Add', '添加')}
          </button>
        </div>

        <button
          type="button"
          className="ds-btn ds-btn--ghost ds-btn--xs ds-ntf-adv-toggle"
          aria-expanded={showAdvanced}
          disabled={disabled}
          onClick={() => setShowAdvanced((prev) => !prev)}
        >
          {showAdvanced
            ? pick('Hide alert options', '收起提醒选项')
            : hasCustomDelivery
              ? pick('Alert options (custom)', '提醒选项（已自定义）')
              : pick('Alert options', '提醒选项')}
        </button>
      </div>

      {showAdvanced && (
        <div className="ds-ntf-advanced">
          <label className="ds-ntf-adv-field">
            <span>{pick('Windows pop-up', 'Windows 弹窗')}</span>
            <select
              className="ds-input ds-input--xs"
              value={boolToTriState(value.windowsPopup)}
              disabled={disabled}
              onChange={(e) =>
                updateDelivery({ windowsPopup: triStateToBool(e.target.value as TriState) })
              }
            >
              <option value="default">{pick('Default', '跟随全局')}</option>
              <option value="on">{pick('On', '开启')}</option>
              <option value="off">{pick('Off', '关闭')}</option>
            </select>
          </label>
          <label className="ds-ntf-adv-field">
            <span>{pick('Character voice', '角色语音')}</span>
            <select
              className="ds-input ds-input--xs"
              value={boolToTriState(value.speakInCharacter)}
              disabled={disabled}
              onChange={(e) =>
                updateDelivery({ speakInCharacter: triStateToBool(e.target.value as TriState) })
              }
            >
              <option value="default">{pick('Default', '跟随全局')}</option>
              <option value="on">{pick('On', '开启')}</option>
              <option value="off">{pick('Off', '关闭')}</option>
            </select>
          </label>
          <label className="ds-ntf-adv-field">
            <span>{pick('Wording', '播报文案')}</span>
            <select
              className="ds-input ds-input--xs"
              value={value.speechMode ?? 'default'}
              disabled={disabled}
              onChange={(e) => {
                const next = e.target.value;
                updateDelivery({
                  speechMode:
                    next === 'llm' || next === 'template' ? next : undefined,
                });
              }}
            >
              <option value="default">{pick('Default', '跟随全局')}</option>
              <option value="llm">{pick('AI in character', 'AI 角色生成')}</option>
              <option value="template">{pick('Quick template', '快速模板')}</option>
            </select>
          </label>
        </div>
      )}
    </div>
  );
}

export interface InlineLeadPillsProps {
  readonly value: TimedItemNotification | null | undefined;
  readonly onChange: (next: TimedItemNotification) => void;
  readonly disabled?: boolean;
  readonly dimmed?: boolean;
  readonly ariaLabel: string;
}

export function InlineLeadPills({
  value,
  onChange,
  disabled = false,
  dimmed = false,
  ariaLabel,
}: InlineLeadPillsProps): ReactElement {
  const { lang, pick } = useI18n();
  const normalized = normalizeTimedItemNotification(value);
  const leads = normalized.leadMinutes;
  const presetSet = new Set<number>(INLINE_TIMING_PILL_OPTIONS);
  const customLeads = leads.filter((m) => !presetSet.has(m)).sort((a, b) => a - b);

  const toggleLead = (minutes: number) => {
    const nextLeads = leads.includes(minutes)
      ? leads.filter((m) => m !== minutes)
      : [...leads, minutes];
    onChange({
      ...normalized,
      leadMinutes: normalizeReminderLeadMinutes(nextLeads),
    });
  };

  return (
    <div
      className={dimmed ? 'ds-inline-leads is-dim' : 'ds-inline-leads'}
      role="group"
      aria-label={ariaLabel}
    >
      <ClockIcon size={11} className="ds-inline-leads-icon" />
      {INLINE_TIMING_PILL_OPTIONS.map((mins) => {
        const active = leads.includes(mins);
        const label = formatReminderLeadLabel(mins, lang);
        return (
          <button
            key={mins}
            type="button"
            className={active ? 'ds-inline-lead-pill is-active' : 'ds-inline-lead-pill'}
            aria-pressed={active}
            disabled={disabled}
            onClick={() => toggleLead(mins)}
            title={
              active
                ? pick(`Turn off ${label} notification`, `关闭「${label}」提醒`)
                : pick(`Turn on ${label} notification`, `开启「${label}」提醒`)
            }
          >
            {label}
          </button>
        );
      })}
      {customLeads.map((mins) => {
        const label = formatReminderLeadLabel(mins, lang);
        return (
          <button
            key={`custom-${mins}`}
            type="button"
            className="ds-inline-lead-pill is-active ds-inline-lead-pill--custom"
            aria-pressed={true}
            disabled={disabled}
            onClick={() => toggleLead(mins)}
            title={pick(`Remove ${label} notification`, `移除「${label}」提醒`)}
          >
            {label} ×
          </button>
        );
      })}
    </div>
  );
}

export interface AutomationNotificationPickerProps {
  readonly value: AutomationNotification;
  readonly runner: AutomationRunner;
  readonly onChange: (next: AutomationNotification) => void;
  readonly disabled?: boolean;
  readonly compact?: boolean;
  readonly ariaLabel?: string;
}

export function AutomationNotificationPicker({
  value,
  runner,
  onChange,
  disabled = false,
  compact = false,
  ariaLabel,
}: AutomationNotificationPickerProps): ReactElement {
  const { lang, pick } = useI18n();
  const [customMinInput, setCustomMinInput] = useState('');
  const norm = normalizeAutomationNotification(value);
  const hasCustomDelivery =
    norm.windowsPopup !== undefined || norm.speakInCharacter !== undefined;
  const [showAdvanced, setShowAdvanced] = useState(!compact || hasCustomDelivery);

  const preLeads = norm.preRunLeadMinutes;
  const presetSet = new Set<number>(AUTOMATION_PRERUN_LEAD_OPTIONS);
  const customPreLeads = preLeads.filter((m) => !presetSet.has(m));

  const emit = (patch: Partial<AutomationNotification>) => {
    const merged: AutomationNotification = {
      notifyOnFinish: norm.notifyOnFinish,
      preRunLeadMinutes: preLeads,
      ...(norm.windowsPopup !== undefined ? { windowsPopup: norm.windowsPopup } : {}),
      ...(norm.speakInCharacter !== undefined ? { speakInCharacter: norm.speakInCharacter } : {}),
      ...patch,
    };
    merged.preRunLeadMinutes = normalizeReminderLeadMinutes(merged.preRunLeadMinutes).filter(
      (m) => m > 0,
    );
    if (merged.windowsPopup === undefined) delete (merged as { windowsPopup?: boolean }).windowsPopup;
    if (merged.speakInCharacter === undefined)
      delete (merged as { speakInCharacter?: boolean }).speakInCharacter;
    onChange(merged);
  };

  const togglePreLead = (minutes: number) => {
    if (preLeads.includes(minutes)) {
      emit({ preRunLeadMinutes: preLeads.filter((m) => m !== minutes) });
    } else {
      emit({ preRunLeadMinutes: [...preLeads, minutes] });
    }
  };

  const addCustomMinute = () => {
    const raw = customMinInput.trim();
    if (!raw) return;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.max(1, Math.min(120, Math.trunc(parsed)));
    emit({ preRunLeadMinutes: [...preLeads, clamped] });
    setCustomMinInput('');
  };

  const isOff = !norm.notifyOnFinish && preLeads.length === 0;

  return (
    <div
      className={compact ? 'ds-ntf-picker is-compact' : 'ds-ntf-picker'}
      role="group"
      aria-label={ariaLabel ?? pick('Automation notifications', '自动化通知时机')}
    >
      <div className="ds-rem-pills">
        <button
          type="button"
          className={norm.notifyOnFinish ? 'ds-rem-pill is-active' : 'ds-rem-pill'}
          aria-pressed={norm.notifyOnFinish}
          disabled={disabled}
          onClick={() => emit({ notifyOnFinish: !norm.notifyOnFinish })}
        >
          {pick('On finish', '完成时')}
        </button>
        {AUTOMATION_PRERUN_LEAD_OPTIONS.map((mins) => {
          const active = preLeads.includes(mins);
          return (
            <button
              key={mins}
              type="button"
              className={active ? 'ds-rem-pill is-active' : 'ds-rem-pill'}
              aria-pressed={active}
              disabled={disabled}
              onClick={() => togglePreLead(mins)}
            >
              {lang === 'zh' ? `提前${mins}分` : `${mins}m before`}
            </button>
          );
        })}
        {customPreLeads.map((mins) => (
          <button
            key={`custom-pre-${mins}`}
            type="button"
            className="ds-rem-pill is-active ds-rem-pill--custom"
            aria-pressed={true}
            disabled={disabled}
            onClick={() => togglePreLead(mins)}
          >
            {lang === 'zh' ? `提前${mins}分` : `${mins}m before`} ×
          </button>
        ))}
        <button
          type="button"
          className={isOff ? 'ds-rem-pill is-active is-off' : 'ds-rem-pill is-off'}
          aria-pressed={isOff}
          disabled={disabled}
          onClick={() =>
            emit(isOff ? { notifyOnFinish: true } : { notifyOnFinish: false, preRunLeadMinutes: [] })
          }
        >
          {pick('Off', '关闭')}
        </button>
      </div>

      <div className="ds-ntf-tools">
        <div className="ds-ntf-custom-add">
          <input
            type="number"
            min={1}
            max={120}
            step={1}
            className="ds-input ds-input--xs ds-tabular ds-ntf-min-input"
            value={customMinInput}
            placeholder={pick('+ min', '+ 分钟')}
            aria-label={pick('Custom minutes before run', '自定义运行前提前分钟数')}
            disabled={disabled}
            onChange={(e) => setCustomMinInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addCustomMinute();
              }
            }}
          />
          <button
            type="button"
            className="ds-btn ds-btn--ghost ds-btn--xs"
            disabled={disabled || customMinInput.trim().length === 0}
            onClick={addCustomMinute}
          >
            {pick('Add', '添加')}
          </button>
        </div>

        <button
          type="button"
          className="ds-btn ds-btn--ghost ds-btn--xs ds-ntf-adv-toggle"
          aria-expanded={showAdvanced}
          disabled={disabled}
          onClick={() => setShowAdvanced((prev) => !prev)}
        >
          {showAdvanced
            ? pick('Hide alert options', '收起提醒选项')
            : hasCustomDelivery
              ? pick('Alert options (custom)', '提醒选项（已自定义）')
              : pick('Alert options', '提醒选项')}
        </button>
      </div>

      {showAdvanced && (
        <div className="ds-ntf-advanced">
          <label className="ds-ntf-adv-field">
            <span>{pick('Windows pop-up', 'Windows 弹窗')}</span>
            <select
              className="ds-input ds-input--xs"
              value={boolToTriState(norm.windowsPopup)}
              disabled={disabled}
              onChange={(e) =>
                emit({ windowsPopup: triStateToBool(e.target.value as TriState) })
              }
            >
              <option value="default">{pick('Default', '跟随全局')}</option>
              <option value="on">{pick('On', '开启')}</option>
              <option value="off">{pick('Off', '关闭')}</option>
            </select>
          </label>
          <label className="ds-ntf-adv-field">
            <span>
              {runner === 'character'
                ? pick('Character voice (full reply)', '角色语音（完整回复）')
                : pick('Character voice (short notice)', '角色语音（简短提醒）')}
            </span>
            <select
              className="ds-input ds-input--xs"
              value={boolToTriState(norm.speakInCharacter)}
              disabled={disabled}
              onChange={(e) =>
                emit({ speakInCharacter: triStateToBool(e.target.value as TriState) })
              }
            >
              <option value="default">{pick('Default', '跟随全局')}</option>
              <option value="on">{pick('On', '开启')}</option>
              <option value="off">{pick('Off', '关闭')}</option>
            </select>
          </label>
        </div>
      )}
    </div>
  );
}
