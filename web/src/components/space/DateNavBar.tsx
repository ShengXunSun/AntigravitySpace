import { memo, useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { useI18n } from '../../i18n/index.js';
import {
  formatDayHeaderLabel,
  formatMonthYearLabel,
  formatWeekRangeLabel,
  getWeekDatesMonday,
  setLocalYearMonth,
  shiftLocalDate,
  shiftLocalMonth,
} from '../../utils/format.js';
import { ChevronLeftIcon, ChevronRightIcon } from './Icons.js';

export type SpaceViewMode = 'day' | 'week' | 'month';

export interface DateNavBarProps {
  readonly selectedDate: string;
  readonly todayDate: string;
  readonly viewMode: SpaceViewMode;
  readonly onSelectDate: (date: string) => void;
  readonly onChangeViewMode: (mode: SpaceViewMode) => void;
  readonly rightExtra?: ReactNode;
  readonly ariaPrefix?: string;
}

const MONTH_OPTIONS_EN = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export const DateNavBar = memo(function DateNavBar({
  selectedDate,
  todayDate,
  viewMode,
  onSelectDate,
  onChangeViewMode,
  rightExtra,
  ariaPrefix = 'Date',
}: DateNavBarProps): ReactElement {
  const { lang, pick } = useI18n();
  const [pickerOpen, setPickerOpen] = useState(false);

  const selectedYear = Number(selectedDate.slice(0, 4));
  const selectedMonth = Number(selectedDate.slice(5, 7));
  const todayYear = Number(todayDate.slice(0, 4));
  const tomorrowDate = useMemo(() => shiftLocalDate(todayDate, 1), [todayDate]);

  const weekDates = useMemo(() => getWeekDatesMonday(selectedDate), [selectedDate]);
  const weekStart = weekDates[0] ?? selectedDate;
  const weekEnd = weekDates[6] ?? selectedDate;

  const yearOptions = useMemo(() => {
    const minY = Math.min(todayYear, selectedYear) - 2;
    const maxY = Math.max(todayYear, selectedYear) + 4;
    const out: number[] = [];
    for (let y = minY; y <= maxY; y += 1) out.push(y);
    return out;
  }, [todayYear, selectedYear]);

  const primaryLabel =
    viewMode === 'month'
      ? formatMonthYearLabel(selectedYear, selectedMonth, lang)
      : viewMode === 'week'
        ? formatWeekRangeLabel(weekStart, weekEnd, lang)
        : formatDayHeaderLabel(selectedDate, todayDate, lang);

  const stepPrev = (): void => {
    if (viewMode === 'month') {
      onSelectDate(shiftLocalMonth(selectedDate, -1));
    } else if (viewMode === 'week') {
      onSelectDate(shiftLocalDate(selectedDate, -7));
    } else {
      onSelectDate(shiftLocalDate(selectedDate, -1));
    }
  };

  const stepNext = (): void => {
    if (viewMode === 'month') {
      onSelectDate(shiftLocalMonth(selectedDate, 1));
    } else if (viewMode === 'week') {
      onSelectDate(shiftLocalDate(selectedDate, 7));
    } else {
      onSelectDate(shiftLocalDate(selectedDate, 1));
    }
  };

  const prevLabel =
    viewMode === 'month'
      ? pick(`${ariaPrefix} previous month`, `${ariaPrefix}上一月`)
      : viewMode === 'week'
        ? pick(`${ariaPrefix} previous week`, `${ariaPrefix}上一周`)
        : pick(`${ariaPrefix} previous day`, `${ariaPrefix}前一天`);

  const nextLabel =
    viewMode === 'month'
      ? pick(`${ariaPrefix} next month`, `${ariaPrefix}下一月`)
      : viewMode === 'week'
        ? pick(`${ariaPrefix} next week`, `${ariaPrefix}下一周`)
        : pick(`${ariaPrefix} next day`, `${ariaPrefix}后一天`);

  const isOnToday =
    viewMode === 'day'
      ? selectedDate === todayDate
      : viewMode === 'week'
        ? todayDate >= weekStart && todayDate <= weekEnd
        : selectedDate.slice(0, 7) === todayDate.slice(0, 7);

  return (
    <div className="ds-dnav">
      <div className="ds-dnav-row">
        <div className="ds-dnav-step-group">
          <button
            type="button"
            className="ds-icon-btn ds-icon-btn--sm"
            onClick={stepPrev}
            aria-label={prevLabel}
            title={prevLabel}
          >
            <ChevronLeftIcon size={14} />
          </button>
          <button
            type="button"
            className={pickerOpen ? 'ds-dnav-label-btn is-open' : 'ds-dnav-label-btn'}
            onClick={() => setPickerOpen((prev) => !prev)}
            aria-expanded={pickerOpen}
            title={pick('Jump to another day, month, or year', '跳转到其他日期、月份或年份')}
          >
            <span>{primaryLabel}</span>
          </button>
          <button
            type="button"
            className="ds-icon-btn ds-icon-btn--sm"
            onClick={stepNext}
            aria-label={nextLabel}
            title={nextLabel}
          >
            <ChevronRightIcon size={14} />
          </button>

          {!isOnToday && (
            <button
              type="button"
              className="ds-btn ds-btn--ghost ds-btn--xs ds-dnav-jump"
              onClick={() => {
                onSelectDate(todayDate);
                setPickerOpen(false);
              }}
            >
              {pick('Today', '今天')}
            </button>
          )}
          {viewMode === 'day' && selectedDate !== tomorrowDate && (
            <button
              type="button"
              className="ds-btn ds-btn--ghost ds-btn--xs ds-dnav-jump"
              onClick={() => {
                onSelectDate(tomorrowDate);
                setPickerOpen(false);
              }}
            >
              {pick('Tomorrow', '明天')}
            </button>
          )}
        </div>

        <div className="ds-dnav-right">
          {rightExtra}
          <div
            className="ds-dnav-views"
            role="tablist"
            aria-label={pick(`${ariaPrefix} view mode`, `${ariaPrefix}视图模式`)}
          >
            {(['day', 'week', 'month'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                role="tab"
                aria-selected={viewMode === mode}
                className={viewMode === mode ? 'ds-dnav-view-btn is-active' : 'ds-dnav-view-btn'}
                onClick={() => onChangeViewMode(mode)}
              >
                {mode === 'day'
                  ? pick('Day', '日')
                  : mode === 'week'
                    ? pick('Week', '周')
                    : pick('Month', '月')}
              </button>
            ))}
          </div>
        </div>
      </div>

      {pickerOpen && (
        <div className="ds-dnav-picker">
          <label className="ds-dnav-picker-field">
            <span className="ds-label">{pick('Month', '月份')}</span>
            <select
              className="ds-input ds-input--compact"
              aria-label={pick('Select month', '选择月份')}
              value={selectedMonth}
              onChange={(e) => {
                const nextMonth = Number(e.target.value);
                if (Number.isFinite(nextMonth) && nextMonth >= 1 && nextMonth <= 12) {
                  onSelectDate(setLocalYearMonth(selectedDate, selectedYear, nextMonth));
                }
              }}
            >
              {MONTH_OPTIONS_EN.map((name, idx) => (
                <option key={name} value={idx + 1}>
                  {lang === 'zh' ? `${idx + 1}月` : name}
                </option>
              ))}
            </select>
          </label>
          <label className="ds-dnav-picker-field">
            <span className="ds-label">{pick('Year', '年份')}</span>
            <select
              className="ds-input ds-input--compact"
              aria-label={pick('Select year', '选择年份')}
              value={selectedYear}
              onChange={(e) => {
                const nextYear = Number(e.target.value);
                if (Number.isFinite(nextYear)) {
                  onSelectDate(setLocalYearMonth(selectedDate, nextYear, selectedMonth));
                }
              }}
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {lang === 'zh' ? `${y}年` : String(y)}
                </option>
              ))}
            </select>
          </label>
          <label className="ds-dnav-picker-field ds-dnav-picker-field--date">
            <span className="ds-label">{pick('Exact date', '指定日期')}</span>
            <input
              type="date"
              className="ds-input ds-input--compact ds-tabular"
              aria-label={pick('Jump to date', '跳转到指定日期')}
              value={selectedDate}
              onChange={(e) => {
                if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) {
                  onSelectDate(e.target.value);
                  setPickerOpen(false);
                }
              }}
            />
          </label>
          <button
            type="button"
            className="ds-btn ds-btn--ghost ds-btn--xs"
            onClick={() => setPickerOpen(false)}
          >
            {pick('Done', '完成')}
          </button>
        </div>
      )}
    </div>
  );
});
