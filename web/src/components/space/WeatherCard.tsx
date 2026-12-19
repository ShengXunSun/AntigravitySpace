import {
  formatTemperature,
  isValidTimezone,
  type GeocodedCity,
  type SpaceMutation,
  type SpaceSettings,
  type TempUnit,
  type WeatherSnapshot,
} from '@daily-space/core/browser';
import { useEffect, useRef, useState, type FormEvent, type ReactElement } from 'react';
import { useI18n, type UiLanguage } from '../../i18n/index.js';
import { toErrorMessage } from '../../utils/format.js';
import { AlertTriangleIcon, MapPinIcon, RefreshIcon, WeatherIcon, XIcon } from './Icons';

export interface WeatherCardProps {
  readonly weather: WeatherSnapshot | null;
  readonly settings: SpaceSettings;
  readonly loading: boolean;
  readonly error: string | null;
  readonly onMutate: (mutation: SpaceMutation) => Promise<boolean>;
  readonly onRefresh: (force: boolean) => Promise<void>;
  readonly onGeocodeCity: (query: string) => Promise<readonly GeocodedCity[]>;
}

const WMO_WEATHER_LABELS_ZH: Readonly<Record<number, string>> = {
  0: '晴朗',
  1: '大致晴朗',
  2: '多云',
  3: '阴天',
  45: '有雾',
  48: '雾凇',
  51: '小毛毛雨',
  53: '中毛毛雨',
  55: '浓毛毛雨',
  56: '小冻毛毛雨',
  57: '浓冻毛毛雨',
  61: '小雨',
  63: '中雨',
  65: '大雨',
  66: '小冻雨',
  67: '大冻雨',
  71: '小雪',
  73: '中雪',
  75: '大雪',
  77: '雪粒',
  80: '小阵雨',
  81: '中阵雨',
  82: '强阵雨',
  85: '小阵雪',
  86: '大阵雪',
  95: '雷阵雨',
  96: '雷阵雨伴小冰雹',
  99: '雷阵雨伴大冰雹',
};

function getWeatherConditionLabel(weather: WeatherSnapshot, lang: UiLanguage): string {
  if (lang !== 'zh') {
    return weather.conditionLabel;
  }
  return WMO_WEATHER_LABELS_ZH[weather.weatherCode] ?? weather.conditionLabel;
}

export function WeatherCard({
  weather,
  settings,
  loading,
  error,
  onMutate,
  onRefresh,
  onGeocodeCity,
}: WeatherCardProps): ReactElement {
  const { lang, t, pick } = useI18n();
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [results, setResults] = useState<readonly GeocodedCity[] | null>(null);
  const [savingCity, setSavingCity] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!searchOpen) {
      return;
    }
    inputRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setSearchOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [searchOpen]);

  const handleToggleSearch = (): void => {
    setSearchOpen((prev) => {
      const next = !prev;
      if (next) {
        setQuery(settings.locationName);
        setSearchError(null);
        setResults(null);
      }
      return next;
    });
  };

  const handleUnitChange = (unit: TempUnit): void => {
    if (unit === settings.tempUnit) {
      return;
    }
    void onMutate({ kind: 'update_settings', settings: { tempUnit: unit } });
  };

  const handleSearchSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const trimmed = query.trim();
    if (trimmed.length === 0 || searching) {
      return;
    }
    setSearching(true);
    setSearchError(null);
    try {
      const matches = await onGeocodeCity(trimmed);
      setResults(matches);
    } catch (err: unknown) {
      setSearchError(toErrorMessage(err, pick('City search failed.', '城市搜索失败。')));
      setResults(null);
    } finally {
      setSearching(false);
    }
  };

  const handleSelectCity = async (city: GeocodedCity): Promise<void> => {
    if (savingCity) {
      return;
    }
    setSavingCity(true);
    setSearchError(null);
    try {
      const timezonePatch =
        city.timezone !== null && isValidTimezone(city.timezone)
          ? { timezone: city.timezone }
          : {};
      const ok = await onMutate({
        kind: 'update_settings',
        settings: {
          locationName: city.name,
          latitude: city.latitude,
          longitude: city.longitude,
          ...timezonePatch,
        },
      });
      if (ok) {
        setSearchOpen(false);
        setResults(null);
        await onRefresh(true);
      }
    } finally {
      setSavingCity(false);
    }
  };

  const unit = settings.tempUnit;

  return (
    <section className="ds-card ds-card--weather" aria-label={t('nav.weather')}>
      <div className="ds-card-head">
        <button
          type="button"
          className="ds-location-btn"
          onClick={handleToggleSearch}
          aria-expanded={searchOpen}
          aria-label={pick(
            `Change weather location, currently ${settings.locationName}`,
            `更改天气城市，当前为 ${settings.locationName}`,
          )}
        >
          <MapPinIcon size={15} className="ds-card-icon" />
          <span className="ds-location-name">{settings.locationName}</span>
        </button>

        <div className="ds-weather-controls">
          <div className="ds-segmented" role="group" aria-label={pick('Temperature unit', '温度单位')}>
            <button
              type="button"
              className={unit === 'C' ? 'ds-segmented-btn is-active' : 'ds-segmented-btn'}
              aria-pressed={unit === 'C'}
              onClick={() => handleUnitChange('C')}
            >
              °C
            </button>
            <button
              type="button"
              className={unit === 'F' ? 'ds-segmented-btn is-active' : 'ds-segmented-btn'}
              aria-pressed={unit === 'F'}
              onClick={() => handleUnitChange('F')}
            >
              °F
            </button>
          </div>
          <button
            type="button"
            className="ds-icon-btn"
            onClick={() => void onRefresh(true)}
            disabled={loading}
            aria-label={pick('Refresh weather', '刷新天气')}
            title={pick('Refresh weather', '刷新天气')}
          >
            <RefreshIcon size={15} className={loading ? 'ds-spin' : undefined} />
          </button>
        </div>
      </div>

      {searchOpen && (
        <div className="ds-city-popover" role="dialog" aria-label={pick('Search city', '搜索城市')}>
          <form className="ds-city-form" noValidate onSubmit={(e) => void handleSearchSubmit(e)}>
            <input
              ref={inputRef}
              type="text"
              className="ds-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={pick('Search city...', '搜索城市...')}
              aria-label={pick('City name', '城市名称')}
              disabled={savingCity}
            />
            <button
              type="submit"
              className="ds-btn ds-btn--primary ds-btn--sm"
              disabled={searching || savingCity || query.trim().length === 0}
            >
              {searching ? pick('Searching…', '搜索中…') : pick('Search', '搜索')}
            </button>
            <button
              type="button"
              className="ds-icon-btn ds-icon-btn--sm"
              onClick={() => setSearchOpen(false)}
              aria-label={pick('Close city search', '关闭城市搜索')}
            >
              <XIcon size={14} />
            </button>
          </form>

          {searchError && (
            <p className="ds-inline-error" role="alert">
              {searchError}
            </p>
          )}

          {results !== null && results.length === 0 && !searchError && (
            <p className="ds-city-empty">{pick('No matching cities found.', '未找到匹配的城市。')}</p>
          )}

          {results !== null && results.length > 0 && (
            <ul className="ds-city-list">
              {results.map((city) => (
                <li key={city.id}>
                  <button
                    type="button"
                    className="ds-city-option"
                    onClick={() => void handleSelectCity(city)}
                    disabled={savingCity}
                  >
                    <span className="ds-city-option-label">{city.label}</span>
                    {city.timezone && (
                      <span className="ds-city-option-tz">{city.timezone.replaceAll('_', ' ')}</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {weather ? (
        <div className="ds-weather-body">
          <div className="ds-weather-primary">
            <div className="ds-weather-temp-group">
              <span className="ds-weather-temp ds-tabular" data-testid="weather-temp">
                {formatTemperature(weather.temperatureC, unit)}
              </span>
              <div className="ds-weather-summary">
                <div className="ds-weather-cond-row">
                  <span className="ds-weather-condition">
                    {getWeatherConditionLabel(weather, lang)}
                  </span>
                  {weather.stale && (
                    <span
                      className="ds-pill ds-pill--warning"
                      title={pick('Showing cached weather', '正在显示缓存的天气数据')}
                    >
                      {pick('Stale', '缓存')}
                    </span>
                  )}
                </div>
                <span className="ds-weather-range ds-tabular">
                  {pick(
                    `H: ${formatTemperature(weather.highC, unit)} · L: ${formatTemperature(weather.lowC, unit)}`,
                    `最高 ${formatTemperature(weather.highC, unit)} · 最低 ${formatTemperature(weather.lowC, unit)}`,
                  )}
                </span>
              </div>
            </div>
            <WeatherIcon icon={weather.icon} size={42} className="ds-weather-glyph" />
          </div>

          <dl className="ds-weather-stats">
            <div className="ds-weather-stat">
              <dt>{pick('Feels like', '体感温度')}</dt>
              <dd className="ds-tabular">{formatTemperature(weather.apparentTemperatureC, unit)}</dd>
            </div>
            {weather.humidityPercent !== null && (
              <div className="ds-weather-stat">
                <dt>{pick('Humidity', '湿度')}</dt>
                <dd className="ds-tabular">{Math.round(weather.humidityPercent)}%</dd>
              </div>
            )}
            <div className="ds-weather-stat">
              <dt>{pick('Wind', '风速')}</dt>
              <dd className="ds-tabular">{Math.round(weather.windSpeedKmh)} km/h</dd>
            </div>
          </dl>

          {error && (
            <p className="ds-notice ds-notice--warning" role="status">
              <AlertTriangleIcon size={14} />
              <span>{error}</span>
            </p>
          )}
        </div>
      ) : (
        <div className="ds-weather-empty">
          {loading ? (
            <p className="ds-muted-copy">{pick('Loading forecast…', '正在加载天气预报…')}</p>
          ) : (
            <>
              <p className="ds-muted-copy">
                {error ?? pick('Weather data unavailable.', '暂无天气数据。')}
              </p>
              <button
                type="button"
                className="ds-btn ds-btn--secondary ds-btn--sm"
                onClick={() => void onRefresh(true)}
              >
                {pick('Try again', '重试')}
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
