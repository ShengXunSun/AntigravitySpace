import { z } from 'zod';
import {
  GeocodedCitySchema,
  WeatherSnapshotSchema,
  type GeocodedCity,
  type TempUnit,
  type WeatherIconKey,
  type WeatherSnapshot,
} from './schema.js';

export const DEFAULT_WEATHER_TTL_MS = 15 * 60 * 1000;
const DEFAULT_TIMEOUT_MS = 8000;
const COORDINATE_EPSILON = 0.01;

export interface WeatherCodeInfo {
  readonly label: string;
  readonly icon: WeatherIconKey;
}

export const WMO_WEATHER_CODES: Readonly<Record<number, WeatherCodeInfo>> = {
  0: { label: 'Clear sky', icon: 'sun' },
  1: { label: 'Mainly clear', icon: 'partly-cloudy' },
  2: { label: 'Partly cloudy', icon: 'partly-cloudy' },
  3: { label: 'Overcast', icon: 'cloud' },
  45: { label: 'Fog', icon: 'fog' },
  48: { label: 'Depositing rime fog', icon: 'fog' },
  51: { label: 'Light drizzle', icon: 'drizzle' },
  53: { label: 'Moderate drizzle', icon: 'drizzle' },
  55: { label: 'Dense drizzle', icon: 'drizzle' },
  56: { label: 'Light freezing drizzle', icon: 'drizzle' },
  57: { label: 'Dense freezing drizzle', icon: 'drizzle' },
  61: { label: 'Slight rain', icon: 'rain' },
  63: { label: 'Moderate rain', icon: 'rain' },
  65: { label: 'Heavy rain', icon: 'rain' },
  66: { label: 'Light freezing rain', icon: 'rain' },
  67: { label: 'Heavy freezing rain', icon: 'rain' },
  71: { label: 'Slight snowfall', icon: 'snow' },
  73: { label: 'Moderate snowfall', icon: 'snow' },
  75: { label: 'Heavy snowfall', icon: 'snow' },
  77: { label: 'Snow grains', icon: 'snow' },
  80: { label: 'Slight rain showers', icon: 'showers' },
  81: { label: 'Moderate rain showers', icon: 'showers' },
  82: { label: 'Violent rain showers', icon: 'showers' },
  85: { label: 'Slight snow showers', icon: 'snow' },
  86: { label: 'Heavy snow showers', icon: 'snow' },
  95: { label: 'Thunderstorm', icon: 'thunderstorm' },
  96: { label: 'Thunderstorm with slight hail', icon: 'thunderstorm' },
  99: { label: 'Thunderstorm with heavy hail', icon: 'thunderstorm' },
};

export function describeWeatherCode(code: number): WeatherCodeInfo {
  return WMO_WEATHER_CODES[code] ?? { label: 'Unknown', icon: 'unknown' };
}

export function celsiusToFahrenheit(tempC: number): number {
  return (tempC * 9) / 5 + 32;
}

export function formatTemperature(tempC: number, unit: TempUnit): string {
  const value = unit === 'F' ? celsiusToFahrenheit(tempC) : tempC;
  return `${Math.round(value)}°${unit}`;
}

export type WeatherErrorCode = 'NETWORK' | 'HTTP' | 'PARSE' | 'TIMEOUT';

export class WeatherFetchError extends Error {
  readonly code: WeatherErrorCode;
  readonly status?: number;

  constructor(code: WeatherErrorCode, message: string, options?: { status?: number; cause?: unknown }) {
    super(message, { cause: options?.cause });
    this.name = 'WeatherFetchError';
    this.code = code;
    this.status = options?.status;
  }
}

const OpenMeteoForecastSchema = z.object({
  current: z.object({
    temperature_2m: z.number().finite(),
    apparent_temperature: z.number().finite().optional(),
    relative_humidity_2m: z.number().finite().min(0).max(100).optional(),
    is_day: z.number().int().optional(),
    weather_code: z.number().int(),
    wind_speed_10m: z.number().finite().min(0).optional(),
  }),
  daily: z.object({
    temperature_2m_max: z.array(z.number().finite()).min(1),
    temperature_2m_min: z.array(z.number().finite()).min(1),
  }),
});

const OpenMeteoGeocodingSchema = z.object({
  results: z
    .array(
      z.object({
        id: z.number().int(),
        name: z.string().min(1),
        country: z.string().optional(),
        admin1: z.string().optional(),
        latitude: z.number().finite().min(-90).max(90),
        longitude: z.number().finite().min(-180).max(180),
        timezone: z.string().optional(),
      }),
    )
    .optional(),
});

function coordinatesMatch(
  left: { readonly latitude: number; readonly longitude: number },
  right: { readonly latitude: number; readonly longitude: number },
): boolean {
  return (
    Math.abs(left.latitude - right.latitude) < COORDINATE_EPSILON &&
    Math.abs(left.longitude - right.longitude) < COORDINATE_EPSILON
  );
}

function classifyFetchError(error: unknown, context: string): WeatherFetchError {
  if (error instanceof WeatherFetchError) {
    return error;
  }
  if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
    return new WeatherFetchError('TIMEOUT', `${context} timed out`, { cause: error });
  }
  const detail = error instanceof Error ? error.message : String(error);
  return new WeatherFetchError('NETWORK', `${context} failed: ${detail}`, { cause: error });
}

export interface WeatherLocation {
  readonly locationName: string;
  readonly latitude: number;
  readonly longitude: number;
}

export interface FetchWeatherOptions {
  readonly fetchImpl?: typeof fetch;
  readonly now?: Date;
  readonly cached?: WeatherSnapshot | null;
  readonly ttlMs?: number;
  readonly force?: boolean;
  readonly timeoutMs?: number;
}

export async function fetchWeather(
  location: WeatherLocation,
  options: FetchWeatherOptions = {},
): Promise<WeatherSnapshot> {
  const now = options.now ?? new Date();
  const ttlMs = options.ttlMs ?? DEFAULT_WEATHER_TTL_MS;
  const cached = options.cached ?? null;
  const cacheMatches = cached !== null && coordinatesMatch(cached, location);

  if (!options.force && cacheMatches) {
    const ageMs = now.getTime() - Date.parse(cached.fetchedAt);
    if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs < ttlMs) {
      return { ...cached, locationName: location.locationName, stale: false };
    }
  }

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.searchParams.set('latitude', String(location.latitude));
  url.searchParams.set('longitude', String(location.longitude));
  url.searchParams.set(
    'current',
    'temperature_2m,apparent_temperature,relative_humidity_2m,is_day,weather_code,wind_speed_10m',
  );
  url.searchParams.set('daily', 'temperature_2m_max,temperature_2m_min');
  url.searchParams.set('forecast_days', '1');
  url.searchParams.set('timezone', 'auto');
  url.searchParams.set('temperature_unit', 'celsius');
  url.searchParams.set('wind_speed_unit', 'kmh');

  try {
    const response = await fetchImpl(url.toString(), {
      signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new WeatherFetchError(
        'HTTP',
        `Open-Meteo forecast responded with HTTP ${response.status}`,
        { status: response.status },
      );
    }
    const raw: unknown = await response.json();
    const parsed = OpenMeteoForecastSchema.safeParse(raw);
    if (!parsed.success) {
      throw new WeatherFetchError('PARSE', `Invalid Open-Meteo forecast payload: ${parsed.error.message}`, {
        cause: parsed.error,
      });
    }

    const { current, daily } = parsed.data;
    const highC = daily.temperature_2m_max[0];
    const lowC = daily.temperature_2m_min[0];
    if (highC === undefined || lowC === undefined) {
      throw new WeatherFetchError('PARSE', 'Open-Meteo daily forecast missing high/low temperatures');
    }
    const condition = describeWeatherCode(current.weather_code);

    return WeatherSnapshotSchema.parse({
      locationName: location.locationName,
      latitude: location.latitude,
      longitude: location.longitude,
      temperatureC: current.temperature_2m,
      apparentTemperatureC: current.apparent_temperature ?? current.temperature_2m,
      highC,
      lowC,
      weatherCode: current.weather_code,
      conditionLabel: condition.label,
      icon: condition.icon,
      windSpeedKmh: current.wind_speed_10m ?? 0,
      humidityPercent: current.relative_humidity_2m ?? null,
      isDay: (current.is_day ?? 1) === 1,
      fetchedAt: now.toISOString(),
      stale: false,
    });
  } catch (error) {
    if (cacheMatches) {
      return { ...cached, locationName: location.locationName, stale: true };
    }
    throw classifyFetchError(error, 'Open-Meteo forecast request');
  }
}

export interface GeocodeCityOptions {
  readonly fetchImpl?: typeof fetch;
  readonly count?: number;
  readonly timeoutMs?: number;
}

export async function geocodeCity(
  query: string,
  options: GeocodeCityOptions = {},
): Promise<GeocodedCity[]> {
  const trimmed = query.trim();
  if (trimmed.length === 0) {
    return [];
  }

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const count = Math.max(1, Math.min(20, Math.trunc(options.count ?? 8)));
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
  url.searchParams.set('name', trimmed);
  url.searchParams.set('count', String(count));
  url.searchParams.set('language', 'en');
  url.searchParams.set('format', 'json');

  try {
    const response = await fetchImpl(url.toString(), {
      signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new WeatherFetchError(
        'HTTP',
        `Open-Meteo geocoding responded with HTTP ${response.status}`,
        { status: response.status },
      );
    }
    const raw: unknown = await response.json();
    const parsed = OpenMeteoGeocodingSchema.safeParse(raw);
    if (!parsed.success) {
      throw new WeatherFetchError(
        'PARSE',
        `Invalid Open-Meteo geocoding payload: ${parsed.error.message}`,
        { cause: parsed.error },
      );
    }

    return (parsed.data.results ?? []).map((item) => {
      const country = item.country ?? '';
      const admin1 = item.admin1 ?? null;
      const label = [item.name, admin1, country].filter((part) => part && part.length > 0).join(', ');
      return GeocodedCitySchema.parse({
        id: item.id,
        name: item.name,
        country,
        admin1,
        latitude: item.latitude,
        longitude: item.longitude,
        timezone: item.timezone ?? null,
        label,
      });
    });
  } catch (error) {
    throw classifyFetchError(error, 'Open-Meteo geocoding request');
  }
}
