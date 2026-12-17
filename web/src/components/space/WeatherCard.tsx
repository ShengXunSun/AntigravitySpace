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
import { toErrorMessage } from '../../utils/format';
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

export function WeatherCard({
  weather,
  settings,
  loading,
  error,
  onMutate,
  onRefresh,
  onGeocodeCity,
}: WeatherCardProps): ReactElement {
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
      setSearchError(toErrorMessage(err, 'City search failed.'));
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
    <section className="ds-card ds-card--weather" aria-label="Weather">
      <div className="ds-card-head">
        <button
          type="button"
          className="ds-location-btn"
          onClick={handleToggleSearch}
          aria-expanded={searchOpen}
          aria-label={`Change weather location, currently ${settings.locationName}`}
        >
          <MapPinIcon size={15} className="ds-card-icon" />
          <span className="ds-location-name">{settings.locationName}</span>
        </button>

        <div className="ds-weather-controls">
          <div className="ds-segmented" role="group" aria-label="Temperature unit">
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
            aria-label="Refresh weather"
            title="Refresh weather"
          >
            <RefreshIcon size={15} className={loading ? 'ds-spin' : undefined} />
          </button>
        </div>
      </div>

      {searchOpen && (
        <div className="ds-city-popover" role="dialog" aria-label="Search city">
          <form className="ds-city-form" noValidate onSubmit={(e) => void handleSearchSubmit(e)}>
            <input
              ref={inputRef}
              type="text"
              className="ds-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search city..."
              aria-label="City name"
              disabled={savingCity}
            />
            <button
              type="submit"
              className="ds-btn ds-btn--primary ds-btn--sm"
              disabled={searching || savingCity || query.trim().length === 0}
            >
              {searching ? 'Searching…' : 'Search'}
            </button>
            <button
              type="button"
              className="ds-icon-btn ds-icon-btn--sm"
              onClick={() => setSearchOpen(false)}
              aria-label="Close city search"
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
            <p className="ds-city-empty">No matching cities found.</p>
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
                  <span className="ds-weather-condition">{weather.conditionLabel}</span>
                  {weather.stale && (
                    <span className="ds-pill ds-pill--warning" title="Showing cached weather">
                      Stale
                    </span>
                  )}
                </div>
                <span className="ds-weather-range ds-tabular">
                  H: {formatTemperature(weather.highC, unit)} · L: {formatTemperature(weather.lowC, unit)}
                </span>
              </div>
            </div>
            <WeatherIcon icon={weather.icon} size={42} className="ds-weather-glyph" />
          </div>

          <dl className="ds-weather-stats">
            <div className="ds-weather-stat">
              <dt>Feels like</dt>
              <dd className="ds-tabular">{formatTemperature(weather.apparentTemperatureC, unit)}</dd>
            </div>
            {weather.humidityPercent !== null && (
              <div className="ds-weather-stat">
                <dt>Humidity</dt>
                <dd className="ds-tabular">{Math.round(weather.humidityPercent)}%</dd>
              </div>
            )}
            <div className="ds-weather-stat">
              <dt>Wind</dt>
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
            <p className="ds-muted-copy">Loading forecast…</p>
          ) : (
            <>
              <p className="ds-muted-copy">{error ?? 'Weather data unavailable.'}</p>
              <button
                type="button"
                className="ds-btn ds-btn--secondary ds-btn--sm"
                onClick={() => void onRefresh(true)}
              >
                Try again
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
