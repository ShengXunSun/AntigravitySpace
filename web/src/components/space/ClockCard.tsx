import {
  MAX_CLOCK_SECONDS,
  TIME_UP_CHECKPOINT_ID,
  computeCountdownRemainingMs,
  computeStopwatchElapsedMs,
  formatClockCheckpointLabel,
  formatClockDigits,
  formatClockDurationShort,
  splitClockSeconds,
  type ClockMode,
  type ClockSnapshot,
  type CountdownControlAction,
  type StopwatchControlAction,
} from '@antigravity-space/shared';
import { memo, useEffect, useState, type FormEvent, type ReactElement } from 'react';
import { useI18n } from '../../i18n/index.js';
import { CheckIcon, ClockIcon, PlusIcon, TrashIcon } from './Icons.js';

export interface ClockCardProps {
  readonly clock: ClockSnapshot;
  readonly clockOffsetMs?: number;
  readonly initialTab?: ClockMode;
  readonly onConfigureCountdown: (patch: {
    readonly label?: string;
    readonly durationSec?: number;
    readonly windowsPopup?: boolean | null;
    readonly speakInCharacter?: boolean | null;
  }) => void;
  readonly onControlCountdown: (action: CountdownControlAction) => void;
  readonly onAddCountdownReminder: (atSec: number, note?: string) => void;
  readonly onToggleCountdownReminder: (id: string, enabled: boolean) => void;
  readonly onRemoveCountdownReminder: (id: string) => void;
  readonly onConfigureStopwatch: (patch: {
    readonly label?: string;
    readonly windowsPopup?: boolean | null;
    readonly speakInCharacter?: boolean | null;
  }) => void;
  readonly onControlStopwatch: (action: StopwatchControlAction) => void;
  readonly onAddStopwatchReminder: (atSec: number, note?: string) => void;
  readonly onToggleStopwatchReminder: (id: string, enabled: boolean) => void;
  readonly onRemoveStopwatchReminder: (id: string) => void;
}

type TriState = 'default' | 'on' | 'off';

function boolToTriState(v: boolean | undefined): TriState {
  if (v === undefined) return 'default';
  return v ? 'on' : 'off';
}

function triStateToNullable(v: TriState): boolean | null {
  if (v === 'default') return null;
  return v === 'on';
}

const DURATION_PRESETS = [
  { sec: 60, en: '1m', zh: '1分钟' },
  { sec: 300, en: '5m', zh: '5分钟' },
  { sec: 600, en: '10m', zh: '10分钟' },
  { sec: 900, en: '15m', zh: '15分钟' },
  { sec: 1500, en: '25m', zh: '25分钟' },
  { sec: 2700, en: '45m', zh: '45分钟' },
  { sec: 3600, en: '1h', zh: '1小时' },
] as const;

function parseBoundedInt(raw: string, max: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(max, Math.trunc(n));
}

export const ClockCard = memo(function ClockCard({
  clock,
  clockOffsetMs = 0,
  initialTab,
  onConfigureCountdown,
  onControlCountdown,
  onAddCountdownReminder,
  onToggleCountdownReminder,
  onRemoveCountdownReminder,
  onConfigureStopwatch,
  onControlStopwatch,
  onAddStopwatchReminder,
  onToggleStopwatchReminder,
  onRemoveStopwatchReminder,
}: ClockCardProps): ReactElement {
  const { lang, pick } = useI18n();
  const [activeTab, setActiveTab] = useState<ClockMode>(initialTab ?? 'countdown');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    setNowMs(Date.now());
  }, [clock.serverNowMs]);

  useEffect(() => {
    if (initialTab) setActiveTab(initialTab);
  }, [initialTab]);

  const anyRunning = clock.countdown.status === 'running' || clock.stopwatch.status === 'running';
  useEffect(() => {
    if (!anyRunning) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 100);
    return () => window.clearInterval(id);
  }, [anyRunning]);

  // Countdown duration & label local drafts
  const [cdLabel, setCdLabel] = useState(clock.countdown.label);
  const initSplit = splitClockSeconds(clock.countdown.durationSec);
  const [cdHours, setCdHours] = useState(String(initSplit.hours));
  const [cdMins, setCdMins] = useState(String(initSplit.minutes));
  const [cdSecs, setCdSecs] = useState(String(initSplit.seconds));

  useEffect(() => {
    setCdLabel(clock.countdown.label);
  }, [clock.countdown.label]);

  useEffect(() => {
    const s = splitClockSeconds(clock.countdown.durationSec);
    setCdHours(String(s.hours));
    setCdMins(String(s.minutes));
    setCdSecs(String(s.seconds));
  }, [clock.countdown.durationSec]);

  // Countdown reminder input
  const [cdRemH, setCdRemH] = useState('');
  const [cdRemM, setCdRemM] = useState('');
  const [cdRemS, setCdRemS] = useState('');
  const [cdRemNote, setCdRemNote] = useState('');
  const [cdRemError, setCdRemError] = useState<string | null>(null);
  const [cdShowOpts, setCdShowOpts] = useState(
    clock.countdown.windowsPopup !== undefined || clock.countdown.speakInCharacter !== undefined,
  );

  // Stopwatch label & reminder input
  const [swLabel, setSwLabel] = useState(clock.stopwatch.label);
  const [swRemH, setSwRemH] = useState('');
  const [swRemM, setSwRemM] = useState('');
  const [swRemS, setSwRemS] = useState('');
  const [swRemNote, setSwRemNote] = useState('');
  const [swRemError, setSwRemError] = useState<string | null>(null);
  const [swShowOpts, setSwShowOpts] = useState(
    clock.stopwatch.windowsPopup !== undefined || clock.stopwatch.speakInCharacter !== undefined,
  );

  useEffect(() => {
    setSwLabel(clock.stopwatch.label);
  }, [clock.stopwatch.label]);

  const syncedNowMs = nowMs + clockOffsetMs;
  const cdRemainingMs = computeCountdownRemainingMs(clock.countdown, syncedNowMs);
  const swElapsedMs = computeStopwatchElapsedMs(clock.stopwatch, syncedNowMs);
  const cdTotalMs = Math.max(1000, clock.countdown.durationSec * 1000);
  const cdProgress = Math.max(0, Math.min(1, cdRemainingMs / cdTotalMs));

  const commitCountdownDuration = (hStr: string, mStr: string, sStr: string) => {
    const h = parseBoundedInt(hStr, 23);
    const m = parseBoundedInt(mStr, 59);
    const s = parseBoundedInt(sStr, 59);
    const total = Math.max(1, Math.min(MAX_CLOCK_SECONDS, h * 3600 + m * 60 + s));
    if (total !== clock.countdown.durationSec) {
      onConfigureCountdown({ durationSec: total });
    }
  };

  const handleAddCountdownReminder = (e: FormEvent) => {
    e.preventDefault();
    const h = parseBoundedInt(cdRemH, 23);
    const m = parseBoundedInt(cdRemM, 59);
    const s = parseBoundedInt(cdRemS, 59);
    const totalSec = h * 3600 + m * 60 + s;
    const rawEmpty =
      cdRemH.trim() === '' && cdRemM.trim() === '' && cdRemS.trim() === '';
    if (rawEmpty) {
      setCdRemError(
        pick(
          'Enter hours, minutes, or seconds for the reminder.',
          '请输入提醒的小时、分钟或秒数。',
        ),
      );
      return;
    }
    if (totalSec >= clock.countdown.durationSec && totalSec > 0) {
      setCdRemError(
        pick(
          `Reminder must be less than the timer duration (${formatClockDurationShort(clock.countdown.durationSec, 'en')}).`,
          `提醒时间必须短于倒计时总时长（${formatClockDurationShort(clock.countdown.durationSec, 'zh')}）。`,
        ),
      );
      return;
    }
    setCdRemError(null);
    onAddCountdownReminder(totalSec, cdRemNote.trim() || undefined);
    setCdRemH('');
    setCdRemM('');
    setCdRemS('');
    setCdRemNote('');
  };

  const handleAddStopwatchReminder = (e: FormEvent) => {
    e.preventDefault();
    const h = parseBoundedInt(swRemH, 23);
    const m = parseBoundedInt(swRemM, 59);
    const s = parseBoundedInt(swRemS, 59);
    const totalSec = h * 3600 + m * 60 + s;
    if (totalSec < 1) {
      setSwRemError(
        pick('Enter a target time of at least 1 second.', '请输入至少 1 秒的目标提醒时间。'),
      );
      return;
    }
    setSwRemError(null);
    onAddStopwatchReminder(totalSec, swRemNote.trim() || undefined);
    setSwRemH('');
    setSwRemM('');
    setSwRemS('');
    setSwRemNote('');
  };

  const cdEditable = clock.countdown.status === 'idle' || clock.countdown.status === 'finished';

  return (
    <section className="ds-card ds-card--clock" aria-label={pick('Clock', '时钟')}>
      <div className="ds-card-head">
        <div className="ds-card-title-group">
          <ClockIcon size={16} className="ds-card-icon" />
          <h2 className="ds-card-title">{pick('Clock', '时钟')}</h2>
        </div>
        <div className="ds-rem-seg" role="tablist" aria-label={pick('Clock mode', '时钟模式')}>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'countdown'}
            className={activeTab === 'countdown' ? 'ds-rem-seg-btn is-active' : 'ds-rem-seg-btn'}
            onClick={() => setActiveTab('countdown')}
          >
            <span>{pick('Timer', '倒计时')}</span>
            {clock.countdown.status === 'running' && (
              <span className="ds-clock-tab-dot" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'stopwatch'}
            className={activeTab === 'stopwatch' ? 'ds-rem-seg-btn is-active' : 'ds-rem-seg-btn'}
            onClick={() => setActiveTab('stopwatch')}
          >
            <span>{pick('Stopwatch', '正计时')}</span>
            {clock.stopwatch.status === 'running' && (
              <span className="ds-clock-tab-dot" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {activeTab === 'countdown' ? (
        <div className="ds-clock-panel" role="tabpanel" aria-label={pick('Countdown timer', '倒计时')}>
          <div className={`ds-clock-face is-${clock.countdown.status}`}>
            {clock.countdown.label && (
              <span className="ds-clock-face-label">{clock.countdown.label}</span>
            )}
            <div className="ds-clock-digits ds-tabular" data-testid="countdown-digits">
              {formatClockDigits(cdRemainingMs, {
                showHours: clock.countdown.durationSec >= 3600,
                ceilSeconds: clock.countdown.status === 'running',
              })}
            </div>
            <div className="ds-clock-progress" aria-hidden="true">
              <div
                className="ds-clock-progress-fill"
                style={{ width: `${Math.round(cdProgress * 100)}%` }}
              />
            </div>
            <div className="ds-clock-controls">
              {clock.countdown.status === 'running' ? (
                <button
                  type="button"
                  className="ds-btn ds-btn--secondary"
                  onClick={() => onControlCountdown('pause')}
                >
                  {pick('Pause', '暂停')}
                </button>
              ) : clock.countdown.status === 'paused' ? (
                <button
                  type="button"
                  className="ds-btn ds-btn--primary"
                  onClick={() => onControlCountdown('resume')}
                >
                  {pick('Resume', '继续')}
                </button>
              ) : (
                <button
                  type="button"
                  className="ds-btn ds-btn--primary"
                  onClick={() => {
                    if (cdLabel.trim() !== clock.countdown.label) {
                      onConfigureCountdown({ label: cdLabel.trim() });
                    }
                    onControlCountdown('start');
                  }}
                >
                  {clock.countdown.status === 'finished'
                    ? pick('Restart', '重新开始')
                    : pick('Start', '开始')}
                </button>
              )}
              <button
                type="button"
                className="ds-btn ds-btn--ghost"
                disabled={clock.countdown.status === 'idle'}
                onClick={() => onControlCountdown('reset')}
              >
                {pick('Reset', '重置')}
              </button>
              {clock.countdown.status !== 'idle' && (
                <button
                  type="button"
                  className="ds-btn ds-btn--ghost"
                  onClick={() => onControlCountdown('add_minute')}
                >
                  {pick('+1 min', '+1 分钟')}
                </button>
              )}
            </div>
          </div>

          <div className="ds-clock-setup">
            <div className="ds-field">
              <label htmlFor="ds-cd-label" className="ds-label">
                {pick('Label (optional)', '名称（可选）')}
              </label>
              <input
                id="ds-cd-label"
                type="text"
                className="ds-input"
                value={cdLabel}
                maxLength={80}
                placeholder={pick('Laundry, Oven, Study sprint...', '洗衣机、烤箱、专注冲刺...')}
                onChange={(e) => setCdLabel(e.target.value)}
                onBlur={() => {
                  if (cdLabel.trim() !== clock.countdown.label) {
                    onConfigureCountdown({ label: cdLabel.trim() });
                  }
                }}
              />
            </div>

            {cdEditable && (
              <>
                <div className="ds-clock-hms-row">
                  <div className="ds-field ds-clock-hms-field">
                    <label htmlFor="ds-cd-h" className="ds-label">
                      {pick('Hours', '小时')}
                    </label>
                    <input
                      id="ds-cd-h"
                      type="number"
                      min={0}
                      max={23}
                      className="ds-input ds-tabular"
                      value={cdHours}
                      onChange={(e) => {
                        setCdHours(e.target.value);
                        commitCountdownDuration(e.target.value, cdMins, cdSecs);
                      }}
                    />
                  </div>
                  <div className="ds-field ds-clock-hms-field">
                    <label htmlFor="ds-cd-m" className="ds-label">
                      {pick('Minutes', '分钟')}
                    </label>
                    <input
                      id="ds-cd-m"
                      type="number"
                      min={0}
                      max={59}
                      className="ds-input ds-tabular"
                      value={cdMins}
                      onChange={(e) => {
                        setCdMins(e.target.value);
                        commitCountdownDuration(cdHours, e.target.value, cdSecs);
                      }}
                    />
                  </div>
                  <div className="ds-field ds-clock-hms-field">
                    <label htmlFor="ds-cd-s" className="ds-label">
                      {pick('Seconds', '秒')}
                    </label>
                    <input
                      id="ds-cd-s"
                      type="number"
                      min={0}
                      max={59}
                      className="ds-input ds-tabular"
                      value={cdSecs}
                      onChange={(e) => {
                        setCdSecs(e.target.value);
                        commitCountdownDuration(cdHours, cdMins, e.target.value);
                      }}
                    />
                  </div>
                </div>

                <div className="ds-clock-presets" role="group" aria-label={pick('Quick presets', '快捷时长')}>
                  {DURATION_PRESETS.map((p) => (
                    <button
                      key={p.sec}
                      type="button"
                      className={
                        clock.countdown.durationSec === p.sec
                          ? 'ds-rem-pill is-active'
                          : 'ds-rem-pill'
                      }
                      onClick={() => onConfigureCountdown({ durationSec: p.sec })}
                    >
                      {lang === 'zh' ? p.zh : p.en}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          <div className="ds-clock-reminders">
            <div className="ds-clock-rem-head">
              <div>
                <span className="ds-rem-label">{pick('Character reminders', '角色提醒')}</span>
                <p className="ds-rem-note">
                  {pick(
                    'Defaults to Time up only. Enter exact remaining times to plan multiple reminders.',
                    '默认仅在时间到时提醒。可输入精确剩余时间以添加多个提醒。',
                  )}
                </p>
              </div>
              <button
                type="button"
                className="ds-btn ds-btn--ghost ds-btn--xs"
                aria-expanded={cdShowOpts}
                onClick={() => setCdShowOpts((v) => !v)}
              >
                {cdShowOpts
                  ? pick('Hide alert options', '收起提醒选项')
                  : pick('Alert options', '提醒选项')}
              </button>
            </div>

            {cdShowOpts && (
              <div className="ds-ntf-advanced">
                <label className="ds-ntf-adv-field">
                  <span>{pick('Windows pop-up', 'Windows 弹窗')}</span>
                  <select
                    className="ds-input ds-input--xs"
                    value={boolToTriState(clock.countdown.windowsPopup)}
                    onChange={(e) =>
                      onConfigureCountdown({
                        windowsPopup: triStateToNullable(e.target.value as TriState),
                      })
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
                    value={boolToTriState(clock.countdown.speakInCharacter)}
                    onChange={(e) =>
                      onConfigureCountdown({
                        speakInCharacter: triStateToNullable(e.target.value as TriState),
                      })
                    }
                  >
                    <option value="default">{pick('Default', '跟随全局')}</option>
                    <option value="on">{pick('On', '开启')}</option>
                    <option value="off">{pick('Off', '关闭')}</option>
                  </select>
                </label>
              </div>
            )}

            <form className="ds-clock-rem-form" onSubmit={handleAddCountdownReminder}>
              <input
                type="number"
                min={0}
                max={23}
                className="ds-input ds-input--xs ds-tabular ds-clock-rem-num"
                placeholder={pick('H', '时')}
                aria-label={pick('Countdown reminder hours', '倒计时提醒小时')}
                value={cdRemH}
                onChange={(e) => setCdRemH(e.target.value)}
              />
              <input
                type="number"
                min={0}
                max={59}
                className="ds-input ds-input--xs ds-tabular ds-clock-rem-num"
                placeholder={pick('Min', '分')}
                aria-label={pick('Countdown reminder minutes', '倒计时提醒分钟')}
                value={cdRemM}
                onChange={(e) => setCdRemM(e.target.value)}
              />
              <input
                type="number"
                min={0}
                max={59}
                className="ds-input ds-input--xs ds-tabular ds-clock-rem-num"
                placeholder={pick('Sec', '秒')}
                aria-label={pick('Countdown reminder seconds', '倒计时提醒秒数')}
                value={cdRemS}
                onChange={(e) => setCdRemS(e.target.value)}
              />
              <input
                type="text"
                maxLength={120}
                className="ds-input ds-input--xs ds-clock-rem-note-input"
                placeholder={pick('Note (optional)', '备注（可选）')}
                aria-label={pick('Countdown reminder note', '倒计时提醒备注')}
                value={cdRemNote}
                onChange={(e) => setCdRemNote(e.target.value)}
              />
              <button type="submit" className="ds-btn ds-btn--secondary ds-btn--xs">
                <PlusIcon size={12} />
                <span>{pick('Add reminder', '添加提醒')}</span>
              </button>
            </form>

            {cdRemError && (
              <p className="ds-inline-error" role="alert">
                {cdRemError}
              </p>
            )}

            <ul className="ds-clock-rem-list" aria-label={pick('Countdown reminders', '倒计时提醒列表')}>
              {clock.countdown.reminders.map((r) => {
                const outOfRange = r.atSec > 0 && r.atSec >= clock.countdown.durationSec;
                const label = formatClockCheckpointLabel('countdown', r.atSec, lang);
                const isTimeUp = r.id === TIME_UP_CHECKPOINT_ID || r.atSec === 0;
                return (
                  <li
                    key={r.id}
                    className={[
                      'ds-clock-rem-item',
                      !r.enabled || outOfRange ? 'is-dim' : '',
                      r.fired ? 'is-fired' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                  >
                    <label className="ds-rem-check ds-clock-rem-check">
                      <input
                        type="checkbox"
                        checked={r.enabled}
                        onChange={(e) => onToggleCountdownReminder(r.id, e.target.checked)}
                      />
                      <span className="ds-tabular ds-clock-rem-title">{label}</span>
                    </label>
                    {r.note && <span className="ds-clock-rem-sub">{r.note}</span>}
                    {outOfRange && (
                      <span className="ds-pill ds-pill--subtle">
                        {pick('Exceeds timer', '超出时长')}
                      </span>
                    )}
                    {r.fired && (
                      <span className="ds-pill ds-pill--subtle ds-clock-fired-pill">
                        <CheckIcon size={11} />
                        <span>{pick('Reminded', '已提醒')}</span>
                      </span>
                    )}
                    {!isTimeUp && (
                      <button
                        type="button"
                        className="ds-icon-btn ds-icon-btn--danger ds-icon-btn--sm"
                        aria-label={pick(`Remove ${label} reminder`, `移除「${label}」提醒`)}
                        onClick={() => onRemoveCountdownReminder(r.id)}
                      >
                        <TrashIcon size={13} />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      ) : (
        <div className="ds-clock-panel" role="tabpanel" aria-label={pick('Stopwatch', '正计时')}>
          <div className={`ds-clock-face is-${clock.stopwatch.status}`}>
            {clock.stopwatch.label && (
              <span className="ds-clock-face-label">{clock.stopwatch.label}</span>
            )}
            <div className="ds-clock-digits ds-tabular" data-testid="stopwatch-digits">
              {formatClockDigits(swElapsedMs, { showTenths: true })}
            </div>
            <div className="ds-clock-controls">
              {clock.stopwatch.status === 'running' ? (
                <button
                  type="button"
                  className="ds-btn ds-btn--secondary"
                  onClick={() => onControlStopwatch('pause')}
                >
                  {pick('Pause', '暂停')}
                </button>
              ) : clock.stopwatch.status === 'paused' ? (
                <button
                  type="button"
                  className="ds-btn ds-btn--primary"
                  onClick={() => onControlStopwatch('resume')}
                >
                  {pick('Resume', '继续')}
                </button>
              ) : (
                <button
                  type="button"
                  className="ds-btn ds-btn--primary"
                  onClick={() => {
                    if (swLabel.trim() !== clock.stopwatch.label) {
                      onConfigureStopwatch({ label: swLabel.trim() });
                    }
                    onControlStopwatch('start');
                  }}
                >
                  {pick('Start', '开始')}
                </button>
              )}
              <button
                type="button"
                className="ds-btn ds-btn--secondary"
                disabled={clock.stopwatch.status === 'idle'}
                onClick={() => onControlStopwatch('lap')}
              >
                {pick('Lap', '计次')}
              </button>
              <button
                type="button"
                className="ds-btn ds-btn--ghost"
                disabled={clock.stopwatch.status === 'idle' && clock.stopwatch.laps.length === 0}
                onClick={() => onControlStopwatch('reset')}
              >
                {pick('Reset', '重置')}
              </button>
            </div>
          </div>

          <div className="ds-clock-setup">
            <div className="ds-field">
              <label htmlFor="ds-sw-label" className="ds-label">
                {pick('Label (optional)', '名称（可选）')}
              </label>
              <input
                id="ds-sw-label"
                type="text"
                className="ds-input"
                value={swLabel}
                maxLength={80}
                placeholder={pick('Workout, Cooking, Focus session...', '锻炼、烹饪、专注计时...')}
                onChange={(e) => setSwLabel(e.target.value)}
                onBlur={() => {
                  if (swLabel.trim() !== clock.stopwatch.label) {
                    onConfigureStopwatch({ label: swLabel.trim() });
                  }
                }}
              />
            </div>
          </div>

          <div className="ds-clock-reminders">
            <div className="ds-clock-rem-head">
              <div>
                <span className="ds-rem-label">{pick('Preset time reminders', '到达时长提醒')}</span>
                <p className="ds-rem-note">
                  {pick(
                    'Enter exact elapsed times for your character to remind you when reached.',
                    '输入预设的经过时长，正计时到达该时间时角色会自动提醒。',
                  )}
                </p>
              </div>
              <button
                type="button"
                className="ds-btn ds-btn--ghost ds-btn--xs"
                aria-expanded={swShowOpts}
                onClick={() => setSwShowOpts((v) => !v)}
              >
                {swShowOpts
                  ? pick('Hide alert options', '收起提醒选项')
                  : pick('Alert options', '提醒选项')}
              </button>
            </div>

            {swShowOpts && (
              <div className="ds-ntf-advanced">
                <label className="ds-ntf-adv-field">
                  <span>{pick('Windows pop-up', 'Windows 弹窗')}</span>
                  <select
                    className="ds-input ds-input--xs"
                    value={boolToTriState(clock.stopwatch.windowsPopup)}
                    onChange={(e) =>
                      onConfigureStopwatch({
                        windowsPopup: triStateToNullable(e.target.value as TriState),
                      })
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
                    value={boolToTriState(clock.stopwatch.speakInCharacter)}
                    onChange={(e) =>
                      onConfigureStopwatch({
                        speakInCharacter: triStateToNullable(e.target.value as TriState),
                      })
                    }
                  >
                    <option value="default">{pick('Default', '跟随全局')}</option>
                    <option value="on">{pick('On', '开启')}</option>
                    <option value="off">{pick('Off', '关闭')}</option>
                  </select>
                </label>
              </div>
            )}

            <form className="ds-clock-rem-form" onSubmit={handleAddStopwatchReminder}>
              <input
                type="number"
                min={0}
                max={23}
                className="ds-input ds-input--xs ds-tabular ds-clock-rem-num"
                placeholder={pick('H', '时')}
                aria-label={pick('Stopwatch reminder hours', '正计时提醒小时')}
                value={swRemH}
                onChange={(e) => setSwRemH(e.target.value)}
              />
              <input
                type="number"
                min={0}
                max={59}
                className="ds-input ds-input--xs ds-tabular ds-clock-rem-num"
                placeholder={pick('Min', '分')}
                aria-label={pick('Stopwatch reminder minutes', '正计时提醒分钟')}
                value={swRemM}
                onChange={(e) => setSwRemM(e.target.value)}
              />
              <input
                type="number"
                min={0}
                max={59}
                className="ds-input ds-input--xs ds-tabular ds-clock-rem-num"
                placeholder={pick('Sec', '秒')}
                aria-label={pick('Stopwatch reminder seconds', '正计时提醒秒数')}
                value={swRemS}
                onChange={(e) => setSwRemS(e.target.value)}
              />
              <input
                type="text"
                maxLength={120}
                className="ds-input ds-input--xs ds-clock-rem-note-input"
                placeholder={pick('Note (optional)', '备注（可选）')}
                aria-label={pick('Stopwatch reminder note', '正计时提醒备注')}
                value={swRemNote}
                onChange={(e) => setSwRemNote(e.target.value)}
              />
              <button type="submit" className="ds-btn ds-btn--secondary ds-btn--xs">
                <PlusIcon size={12} />
                <span>{pick('Add reminder', '添加提醒')}</span>
              </button>
            </form>

            {swRemError && (
              <p className="ds-inline-error" role="alert">
                {swRemError}
              </p>
            )}

            {clock.stopwatch.reminders.length > 0 ? (
              <ul className="ds-clock-rem-list" aria-label={pick('Stopwatch reminders', '正计时提醒列表')}>
                {clock.stopwatch.reminders.map((r) => {
                  const label = formatClockCheckpointLabel('stopwatch', r.atSec, lang);
                  return (
                    <li
                      key={r.id}
                      className={[
                        'ds-clock-rem-item',
                        !r.enabled ? 'is-dim' : '',
                        r.fired ? 'is-fired' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                    >
                      <label className="ds-rem-check ds-clock-rem-check">
                        <input
                          type="checkbox"
                          checked={r.enabled}
                          onChange={(e) => onToggleStopwatchReminder(r.id, e.target.checked)}
                        />
                        <span className="ds-tabular ds-clock-rem-title">{label}</span>
                      </label>
                      {r.note && <span className="ds-clock-rem-sub">{r.note}</span>}
                      {r.fired && (
                        <span className="ds-pill ds-pill--subtle ds-clock-fired-pill">
                          <CheckIcon size={11} />
                          <span>{pick('Reached', '已到达')}</span>
                        </span>
                      )}
                      <button
                        type="button"
                        className="ds-icon-btn ds-icon-btn--danger ds-icon-btn--sm"
                        aria-label={pick(`Remove ${label} reminder`, `移除「${label}」提醒`)}
                        onClick={() => onRemoveStopwatchReminder(r.id)}
                      >
                        <TrashIcon size={13} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="ds-muted-copy ds-clock-empty-rem">
                {pick('No stopwatch reminders set yet.', '暂未设置正计时提醒。')}
              </p>
            )}
          </div>

          {clock.stopwatch.laps.length > 0 && (
            <div className="ds-clock-laps">
              <span className="ds-rem-label">{pick('Laps', '计次记录')}</span>
              <ol className="ds-clock-lap-list">
                {clock.stopwatch.laps.map((lap) => (
                  <li key={lap.id} className="ds-clock-lap-row ds-tabular">
                    <span className="ds-clock-lap-idx">#{lap.index}</span>
                    <span className="ds-clock-lap-split">
                      +{formatClockDigits(lap.splitMs, { showTenths: true })}
                    </span>
                    <span className="ds-clock-lap-total">
                      {formatClockDigits(lap.elapsedMs, { showTenths: true })}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}
    </section>
  );
});
