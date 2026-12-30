import { useEffect, useState } from 'react';
import {
  computeCountdownRemainingMs,
  computeStopwatchElapsedMs,
  formatClockDigits,
  type ClockMode,
  type ClockSnapshot,
} from '@antigravity-space/shared';
import {
  formatTemperature,
  type TempUnit,
  type WeatherSnapshot,
} from '@daily-space/core/browser';
import { useI18n } from '../../i18n/index.js';
import { ClockIcon, WeatherIcon } from '../space/Icons.js';

export interface FloatingClockPillProps {
  readonly timezone?: string;
  readonly showSeconds: boolean;
  readonly weather: WeatherSnapshot | null;
  readonly tempUnit: TempUnit;
  readonly clock?: ClockSnapshot;
  readonly clockOffsetMs?: number;
  readonly onOpenWeather: () => void;
  readonly onOpenClock?: (mode?: ClockMode) => void;
}

interface FormattedClock {
  readonly hm: string;
  readonly sec: string;
  readonly dateLine: string;
}

const WEATHER_CONDITIONS_ZH: Readonly<Record<string, string>> = {
  'Clear sky': '晴朗',
  'Mainly clear': '大部晴朗',
  'Partly cloudy': '多云',
  Overcast: '阴天',
  Fog: '有雾',
  'Depositing rime fog': '冻雾',
  'Light drizzle': '小毛毛雨',
  'Moderate drizzle': '中毛毛雨',
  'Dense drizzle': '浓毛毛雨',
  'Light freezing drizzle': '轻冻毛毛雨',
  'Dense freezing drizzle': '强冻毛毛雨',
  'Slight rain': '小雨',
  'Moderate rain': '中雨',
  'Heavy rain': '大雨',
  'Light freezing rain': '轻冻雨',
  'Heavy freezing rain': '强冻雨',
  'Slight snowfall': '小雪',
  'Moderate snowfall': '中雪',
  'Heavy snowfall': '大雪',
  'Snow grains': '米雪',
  'Slight rain showers': '小阵雨',
  'Moderate rain showers': '中阵雨',
  'Violent rain showers': '强阵雨',
  'Slight snow showers': '小阵雪',
  'Heavy snow showers': '强阵雪',
  Thunderstorm: '雷暴',
  'Thunderstorm with slight hail': '雷暴伴小冰雹',
  'Thunderstorm with heavy hail': '雷暴伴大冰雹',
  Unknown: '未知',
};

function formatNow(date: Date, locale: 'en-US' | 'zh-CN', timezone?: string): FormattedClock {
  const safeTz = timezone || undefined;
  try {
    const timeParts = new Intl.DateTimeFormat('en-GB', {
      timeZone: safeTz,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date);
    const rawHour = timeParts.find((p) => p.type === 'hour')?.value ?? '00';
    const hour = rawHour === '24' ? '00' : rawHour;
    const minute = timeParts.find((p) => p.type === 'minute')?.value ?? '00';
    const sec = timeParts.find((p) => p.type === 'second')?.value ?? '00';
    const dateLine = new Intl.DateTimeFormat(locale, {
      timeZone: safeTz,
      month: 'short',
      day: 'numeric',
      weekday: 'short',
    }).format(date);
    return { hm: `${hour}:${minute}`, sec, dateLine };
  } catch {
    const hour = String(date.getHours()).padStart(2, '0');
    const minute = String(date.getMinutes()).padStart(2, '0');
    const sec = String(date.getSeconds()).padStart(2, '0');
    return { hm: `${hour}:${minute}`, sec, dateLine: date.toDateString() };
  }
}

export function FloatingClockPill({
  timezone,
  showSeconds,
  weather,
  tempUnit,
  clock,
  clockOffsetMs = 0,
  onOpenWeather,
  onOpenClock,
}: FloatingClockPillProps) {
  const { locale, isZh, pick } = useI18n();
  const [now, setNow] = useState(() => new Date());

  const anyTimerRunning = Boolean(
    clock && (clock.countdown.status === 'running' || clock.stopwatch.status === 'running'),
  );

  useEffect(() => {
    const intervalMs = anyTimerRunning ? 250 : showSeconds ? 1000 : 15_000;
    const timer = window.setInterval(() => setNow(new Date()), intervalMs);
    return () => window.clearInterval(timer);
  }, [showSeconds, anyTimerRunning]);

  const formatted = formatNow(now, locale, timezone);
  const conditionText = weather
    ? isZh
      ? (WEATHER_CONDITIONS_ZH[weather.conditionLabel] ?? weather.conditionLabel)
      : weather.conditionLabel
    : '';

  const syncedNowMs = now.getTime() + clockOffsetMs;
  const showCountdownChip = Boolean(clock && clock.countdown.status !== 'idle');
  const showStopwatchChip = Boolean(clock && clock.stopwatch.status !== 'idle');
  const cdRemainingMs = clock ? computeCountdownRemainingMs(clock.countdown, syncedNowMs) : 0;
  const swElapsedMs = clock ? computeStopwatchElapsedMs(clock.stopwatch, syncedNowMs) : 0;

  return (
    <>
      <section className="floating-clock-pill" aria-label={pick('Local clock and weather', '本地时钟与天气')}>
        {onOpenClock ? (
          <button
            type="button"
            className="floating-clock-trigger"
            onClick={() => onOpenClock()}
            aria-label={pick('Open Clock timer and stopwatch', '打开时钟（倒计时与正计时）')}
            title={pick('Open Clock', '打开时钟')}
          >
            <div className="floating-clock-time ds-tabular">
              <span className="floating-clock-hm">{formatted.hm}</span>
              {showSeconds && <span className="floating-clock-sec">{formatted.sec}</span>}
            </div>
            <div className="floating-clock-date">{formatted.dateLine}</div>
          </button>
        ) : (
          <>
            <div className="floating-clock-time ds-tabular">
              <span className="floating-clock-hm">{formatted.hm}</span>
              {showSeconds && <span className="floating-clock-sec">{formatted.sec}</span>}
            </div>
            <div className="floating-clock-date">{formatted.dateLine}</div>
          </>
        )}
        <button
          type="button"
          className="floating-weather-chip"
          onClick={onOpenWeather}
          aria-label={pick('Open weather details', '打开天气详情')}
        >
          {weather ? (
            <>
              <WeatherIcon icon={weather.icon} size={15} />
              <span className="ds-tabular">{formatTemperature(weather.temperatureC, tempUnit)}</span>
              <span className="floating-weather-sep">·</span>
              <span className="floating-weather-cond">{conditionText}</span>
            </>
          ) : (
            <span className="floating-weather-cond">{pick('Set weather city', '设置天气城市')}</span>
          )}
        </button>
      </section>
      {clock && onOpenClock && (showCountdownChip || showStopwatchChip) && (
        <div className="floating-timer-dock" aria-label={pick('Active timers', '运行中的计时器')}>
          {showCountdownChip && (
            <button
              type="button"
              className={[
                'floating-timer-chip',
                clock.countdown.status === 'running' ? 'is-running' : '',
                clock.countdown.status === 'finished' ? 'is-finished' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              onClick={() => onOpenClock('countdown')}
              aria-label={pick('Open running countdown timer', '打开倒计时')}
            >
              <ClockIcon size={14} />
              <span className="floating-timer-chip-name">
                {clock.countdown.label || pick('Timer', '倒计时')}
              </span>
              <span className="ds-tabular floating-timer-chip-val">
                {clock.countdown.status === 'finished'
                  ? pick('Time up', '时间到')
                  : formatClockDigits(cdRemainingMs, { ceilSeconds: clock.countdown.status === 'running' })}
              </span>
            </button>
          )}
          {showStopwatchChip && (
            <button
              type="button"
              className={
                clock.stopwatch.status === 'running'
                  ? 'floating-timer-chip is-running'
                  : 'floating-timer-chip'
              }
              onClick={() => onOpenClock('stopwatch')}
              aria-label={pick('Open running stopwatch', '打开正计时')}
            >
              <ClockIcon size={14} />
              <span className="floating-timer-chip-name">
                {clock.stopwatch.label || pick('Stopwatch', '正计时')}
              </span>
              <span className="ds-tabular floating-timer-chip-val">
                +{formatClockDigits(swElapsedMs)}
              </span>
            </button>
          )}
        </div>
      )}
    </>
  );
}
