import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_WEATHER_TTL_MS,
  WeatherFetchError,
  celsiusToFahrenheit,
  describeWeatherCode,
  fetchWeather,
  formatTemperature,
  geocodeCity,
  type WeatherSnapshot,
} from '@daily-space/core/browser';

const LONDON = {
  locationName: 'London',
  latitude: 51.5072,
  longitude: -0.1276,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const SAMPLE_FORECAST = {
  current: {
    temperature_2m: 14.6,
    apparent_temperature: 13.1,
    relative_humidity_2m: 62,
    is_day: 1,
    weather_code: 2,
    wind_speed_10m: 11.4,
  },
  daily: {
    temperature_2m_max: [18.2],
    temperature_2m_min: [9.4],
  },
};

describe('weather formatting and WMO codes', () => {
  it('converts and formats Celsius and Fahrenheit', () => {
    expect(celsiusToFahrenheit(0)).toBe(32);
    expect(celsiusToFahrenheit(100)).toBe(212);
    expect(formatTemperature(14.6, 'C')).toBe('15°C');
    expect(formatTemperature(0, 'F')).toBe('32°F');
    expect(formatTemperature(20, 'F')).toBe('68°F');
  });

  it('maps known WMO codes and falls back to unknown', () => {
    expect(describeWeatherCode(0)).toEqual({ label: 'Clear sky', icon: 'sun' });
    expect(describeWeatherCode(95)).toEqual({ label: 'Thunderstorm', icon: 'thunderstorm' });
    expect(describeWeatherCode(999)).toEqual({ label: 'Unknown', icon: 'unknown' });
  });
});

describe('fetchWeather', () => {
  it('fetches and parses Open-Meteo forecast through Zod', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(jsonResponse(SAMPLE_FORECAST));
    const now = new Date('2026-12-17T02:00:00.000Z');

    const snapshot = await fetchWeather(LONDON, { fetchImpl, now });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(snapshot).toEqual({
      locationName: 'London',
      latitude: 51.5072,
      longitude: -0.1276,
      temperatureC: 14.6,
      apparentTemperatureC: 13.1,
      highC: 18.2,
      lowC: 9.4,
      weatherCode: 2,
      conditionLabel: 'Partly cloudy',
      icon: 'partly-cloudy',
      windSpeedKmh: 11.4,
      humidityPercent: 62,
      isDay: true,
      fetchedAt: '2026-12-17T02:00:00.000Z',
      stale: false,
    });
  });

  it('returns cached snapshot within TTL and refetches after TTL expires or city changes', async () => {
    const cached: WeatherSnapshot = {
      locationName: 'London',
      latitude: 51.5072,
      longitude: -0.1276,
      temperatureC: 12,
      apparentTemperatureC: 11,
      highC: 16,
      lowC: 8,
      weatherCode: 0,
      conditionLabel: 'Clear sky',
      icon: 'sun',
      windSpeedKmh: 5,
      humidityPercent: 50,
      isDay: true,
      fetchedAt: '2026-12-17T02:00:00.000Z',
      stale: false,
    };
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => jsonResponse(SAMPLE_FORECAST));

    const fresh = await fetchWeather(LONDON, {
      fetchImpl,
      cached,
      now: new Date(Date.parse(cached.fetchedAt) + DEFAULT_WEATHER_TTL_MS - 1000),
    });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(fresh.temperatureC).toBe(12);
    expect(fresh.stale).toBe(false);

    const refreshed = await fetchWeather(LONDON, {
      fetchImpl,
      cached,
      now: new Date(Date.parse(cached.fetchedAt) + DEFAULT_WEATHER_TTL_MS),
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(refreshed.temperatureC).toBe(14.6);

    const tokyo = await fetchWeather(
      { locationName: 'Tokyo', latitude: 35.6762, longitude: 139.6503 },
      { fetchImpl, cached, now: new Date(cached.fetchedAt) },
    );
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(tokyo.locationName).toBe('Tokyo');
  });

  it('returns stale cache on network failure for matching coordinates, else throws WeatherFetchError', async () => {
    const cached: WeatherSnapshot = {
      locationName: 'London',
      latitude: 51.5072,
      longitude: -0.1276,
      temperatureC: 12,
      apparentTemperatureC: 11,
      highC: 16,
      lowC: 8,
      weatherCode: 0,
      conditionLabel: 'Clear sky',
      icon: 'sun',
      windSpeedKmh: 5,
      humidityPercent: 50,
      isDay: true,
      fetchedAt: '2026-12-17T00:00:00.000Z',
      stale: false,
    };
    const failingFetch = vi.fn<typeof fetch>().mockRejectedValue(new Error('offline'));

    const fallback = await fetchWeather(LONDON, {
      fetchImpl: failingFetch,
      cached,
      now: new Date('2026-12-17T02:00:00.000Z'),
    });
    expect(fallback.stale).toBe(true);
    expect(fallback.temperatureC).toBe(12);

    await expect(
      fetchWeather(LONDON, { fetchImpl: failingFetch, cached: null }),
    ).rejects.toMatchObject({ name: 'WeatherFetchError', code: 'NETWORK' });

    const badPayloadFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(jsonResponse({ oops: true }));
    await expect(fetchWeather(LONDON, { fetchImpl: badPayloadFetch })).rejects.toSatisfy(
      (error: unknown) => error instanceof WeatherFetchError && error.code === 'PARSE',
    );
  });
});

describe('geocodeCity', () => {
  it('returns empty list for blank query and parses matching results', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(
      jsonResponse({
        results: [
          {
            id: 2643743,
            name: 'London',
            admin1: 'England',
            country: 'United Kingdom',
            latitude: 51.50853,
            longitude: -0.12574,
            timezone: 'Europe/London',
          },
        ],
      }),
    );

    expect(await geocodeCity('   ', { fetchImpl })).toEqual([]);
    expect(fetchImpl).not.toHaveBeenCalled();

    const cities = await geocodeCity('London', { fetchImpl });
    expect(cities).toHaveLength(1);
    expect(cities[0]?.label).toBe('London, England, United Kingdom');
    expect(cities[0]?.timezone).toBe('Europe/London');
  });

  it('returns empty list when Open-Meteo omits results field', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(jsonResponse({ generationtime_ms: 0.4 }));
    expect(await geocodeCity('NoSuchCityXyz', { fetchImpl })).toEqual([]);
  });
});
