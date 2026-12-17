import { useEffect, useState } from 'react';
import {
  formatTemperature,
  type TempUnit,
  type WeatherSnapshot,
} from '@daily-space/core/browser';
import { WeatherIcon } from '../space/Icons.js';

export interface FloatingClockPillProps {
  readonly timezone?: string;
  readonly showSeconds: boolean;
  readonly weather: WeatherSnapshot | null;
  readonly tempUnit: TempUnit;
  readonly onOpenWeather: () => void;
}

interface FormattedClock {
  readonly hm: string;
  readonly sec: string;
  readonly dateLine: string;
}

function formatNow(date: Date, timezone?: string): FormattedClock {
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
    const dateLine = new Intl.DateTimeFormat('en-US', {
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
  onOpenWeather,
}: FloatingClockPillProps) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const intervalMs = showSeconds ? 1000 : 15_000;
    const timer = window.setInterval(() => setNow(new Date()), intervalMs);
    return () => window.clearInterval(timer);
  }, [showSeconds]);

  const formatted = formatNow(now, timezone);

  return (
    <section className="floating-clock-pill" aria-label="Local clock and weather">
      <div className="floating-clock-time ds-tabular">
        <span className="floating-clock-hm">{formatted.hm}</span>
        {showSeconds && <span className="floating-clock-sec">{formatted.sec}</span>}
      </div>
      <div className="floating-clock-date">{formatted.dateLine}</div>
      <button
        type="button"
        className="floating-weather-chip"
        onClick={onOpenWeather}
        aria-label="Open weather details"
      >
        {weather ? (
          <>
            <WeatherIcon icon={weather.icon} size={15} />
            <span className="ds-tabular">{formatTemperature(weather.temperatureC, tempUnit)}</span>
            <span className="floating-weather-sep">·</span>
            <span className="floating-weather-cond">{weather.conditionLabel}</span>
          </>
        ) : (
          <span className="floating-weather-cond">Set weather city</span>
        )}
      </button>
    </section>
  );
}
