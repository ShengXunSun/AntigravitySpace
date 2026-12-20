import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  SpaceMutationSchema,
  SpaceStore,
  SpaceStoreStateSchema,
  fetchNewsHeadlines,
  fetchWeather,
  formatLocalDate,
  formatTemperature,
  geocodeCity,
  resolveDefaultDataDir,
  type CalendarEventInput,
  type GeocodedCity,
  type SpaceMutation,
  type SpaceRangeSnapshot,
  type SpaceSnapshot,
} from '@daily-space/core';
import {
  fetchGoogleCalendarEventsForDate,
  fetchGoogleCalendarEventsForRange,
  type CalendarListClient,
} from './calendarSync.js';
import { createDnsSafeFetch, type DnsLookupFn } from './dnsGuard.js';

export interface SpaceServiceOptions {
  readonly dataDir: string;
  readonly calendarApis?: CalendarListClient;
  readonly isCalendarConnected?: () => boolean;
  readonly fetchImpl?: typeof fetch;
  readonly dnsLookupFn?: DnsLookupFn;
  readonly now?: () => Date;
  readonly onSnapshotChange?: (snapshot: SpaceSnapshot) => void;
  readonly onRangeChange?: (range: SpaceRangeSnapshot) => void;
  readonly onDataChanged?: () => void;
}

export class SpaceService {
  public readonly store: SpaceStore;
  private readonly calendarApis?: CalendarListClient;
  private readonly isCalendarConnected?: () => boolean;
  private readonly fetchImpl: typeof fetch;
  private readonly newsFetchImpl: typeof fetch;
  private readonly now: () => Date;
  private readonly onSnapshotChange?: (snapshot: SpaceSnapshot) => void;
  private readonly onRangeChange?: (range: SpaceRangeSnapshot) => void;
  private readonly onDataChanged?: () => void;
  private cachedTodaySummary = '';

  public constructor(options: SpaceServiceOptions) {
    this.store = new SpaceStore(options.dataDir);
    this.calendarApis = options.calendarApis;
    this.isCalendarConnected = options.isCalendarConnected;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.newsFetchImpl = createDnsSafeFetch(this.fetchImpl, options.dnsLookupFn);
    this.now = options.now ?? (() => new Date());
    this.onSnapshotChange = options.onSnapshotChange;
    this.onRangeChange = options.onRangeChange;
    this.onDataChanged = options.onDataChanged;
  }

  public async init(): Promise<SpaceSnapshot> {
    const snap = await this.store.getSnapshot({ now: this.now() });
    this.updateCachedSummary(snap);
    return snap;
  }

  public getCachedTodaySummary(): string {
    return this.cachedTodaySummary;
  }

  public hasLegacyPluginData(sourceDir: string = resolveDefaultDataDir()): boolean {
    const src = join(sourceDir, 'spaces.json');
    return src !== this.store.statePath && existsSync(src);
  }

  public async importLegacyPluginData(
    sourceDir: string = resolveDefaultDataDir(),
  ): Promise<{ readonly imported: boolean; readonly message: string; readonly snapshot: SpaceSnapshot }> {
    const src = join(sourceDir, 'spaces.json');
    if (src === this.store.statePath || !existsSync(src)) {
      const snapshot = await this.getSnapshot();
      return { imported: false, message: 'No legacy Daily Space data found.', snapshot };
    }
    const raw = await readFile(src, 'utf8');
    const parsed = SpaceStoreStateSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) {
      const snapshot = await this.getSnapshot();
      return { imported: false, message: 'Legacy spaces.json failed schema validation.', snapshot };
    }
    await mkdir(dirname(this.store.statePath), { recursive: true });
    await copyFile(src, this.store.statePath);
    const snapshot = await this.getSnapshot();
    this.onDataChanged?.();
    this.onSnapshotChange?.(snapshot);
    return { imported: true, message: 'Imported legacy Daily Space data.', snapshot };
  }

  public async getSnapshot(date?: string): Promise<SpaceSnapshot> {
    const snapshot = await this.store.getSnapshot({ date, now: this.now() });
    if (snapshot.date === snapshot.todayDate) {
      this.updateCachedSummary(snapshot);
    }
    return snapshot;
  }

  public async getRangeSnapshot(startDate: string, endDate: string): Promise<SpaceRangeSnapshot> {
    return this.store.getRangeSnapshot({ startDate, endDate, now: this.now() });
  }

  public async mutate(rawMutation: SpaceMutation, snapshotDate?: string): Promise<SpaceSnapshot> {
    const mutation = SpaceMutationSchema.parse(rawMutation);
    await this.store.mutate(mutation, this.now().toISOString());
    const movedTargetDate =
      mutation.kind === 'upsert_block' && mutation.targetDate && mutation.targetDate !== mutation.date
        ? mutation.targetDate
        : undefined;
    const targetDate =
      snapshotDate ??
      movedTargetDate ??
      ('date' in mutation ? mutation.date : 'toDate' in mutation ? mutation.toDate : undefined);
    const snapshot = await this.getSnapshot(targetDate);
    this.onDataChanged?.();
    this.onSnapshotChange?.(snapshot);
    if (mutation.kind === 'upsert_block' && movedTargetDate) {
      const startDate = mutation.date < movedTargetDate ? mutation.date : movedTargetDate;
      const endDate = mutation.date > movedTargetDate ? mutation.date : movedTargetDate;
      const movedSourceSnap = await this.store.getRangeSnapshot({
        startDate: mutation.date,
        endDate: mutation.date,
        now: this.now(),
      });
      const movedDestSnap = await this.store.getRangeSnapshot({
        startDate: movedTargetDate,
        endDate: movedTargetDate,
        now: this.now(),
      });
      this.onRangeChange?.({
        generatedAt: snapshot.generatedAt,
        startDate,
        endDate,
        todayDate: snapshot.todayDate,
        timezone: snapshot.settings.timezone,
        days: [...movedSourceSnap.days, ...movedDestSnap.days],
      });
    }
    return snapshot;
  }

  public async mutateMany(mutations: readonly SpaceMutation[], snapshotDate?: string): Promise<SpaceSnapshot> {
    const nowIso = this.now().toISOString();
    for (const m of mutations) {
      await this.store.mutate(SpaceMutationSchema.parse(m), nowIso);
    }
    const snapshot = await this.getSnapshot(snapshotDate);
    this.onDataChanged?.();
    this.onSnapshotChange?.(snapshot);
    return snapshot;
  }

  public async refreshWeather(force = false): Promise<SpaceSnapshot> {
    const [state, cache] = await Promise.all([this.store.loadState(), this.store.loadCache()]);
    const weather = await fetchWeather(
      {
        locationName: state.settings.locationName,
        latitude: state.settings.latitude,
        longitude: state.settings.longitude,
      },
      {
        fetchImpl: this.fetchImpl,
        now: this.now(),
        cached: cache.weather,
        force,
      },
    );
    await this.store.saveCache({ ...cache, weather });
    const snapshot = await this.getSnapshot();
    this.onSnapshotChange?.(snapshot);
    return snapshot;
  }

  public async refreshNews(force = false): Promise<SpaceSnapshot> {
    const [state, cache] = await Promise.all([this.store.loadState(), this.store.loadCache()]);
    const result = await fetchNewsHeadlines(state.newsLinks, {
      fetchImpl: this.newsFetchImpl,
      now: this.now(),
      cached: cache.news.headlines,
      cachedAt: cache.news.fetchedAt,
      force,
    });
    await this.store.saveCache({
      ...cache,
      news: {
        fetchedAt: result.fetchedAt,
        headlines: [...result.headlines],
        errors: [...result.errors],
      },
    });
    const snapshot = await this.getSnapshot();
    this.onSnapshotChange?.(snapshot);
    return snapshot;
  }

  public async searchCity(query: string): Promise<GeocodedCity[]> {
    const results = await geocodeCity(query, { fetchImpl: this.fetchImpl });
    return [...results];
  }

  public async syncCalendarFromGoogle(
    date?: string,
    opts?: { readonly emit?: boolean },
  ): Promise<SpaceSnapshot> {
    if (!this.calendarApis || (this.isCalendarConnected && !this.isCalendarConnected())) {
      throw new Error('Google Calendar is not connected. Open Plugins and connect Google Calendar first.');
    }
    const state = await this.store.loadState();
    const targetDate = date ?? formatLocalDate(this.now(), state.settings.timezone);
    const events = await fetchGoogleCalendarEventsForDate({
      apis: this.calendarApis,
      date: targetDate,
      timezone: state.settings.timezone,
    });
    return this.syncCalendarEvents(targetDate, events, opts);
  }

  public async syncCalendarRangeFromGoogle(
    startDate: string,
    endDate: string,
  ): Promise<SpaceRangeSnapshot> {
    if (!this.calendarApis || (this.isCalendarConnected && !this.isCalendarConnected())) {
      throw new Error('Google Calendar is not connected. Open Plugins and connect Google Calendar first.');
    }
    const state = await this.store.loadState();
    const byDate = await fetchGoogleCalendarEventsForRange({
      apis: this.calendarApis,
      startDate,
      endDate,
      timezone: state.settings.timezone,
    });
    const nowIso = this.now().toISOString();
    for (const [date, events] of Object.entries(byDate)) {
      const mutation = SpaceMutationSchema.parse({
        kind: 'sync_calendar',
        date,
        events,
        syncedAt: nowIso,
      });
      await this.store.mutate(mutation, nowIso);
    }
    const range = await this.getRangeSnapshot(startDate, endDate);
    this.onDataChanged?.();
    this.onRangeChange?.(range);
    const todayDate = range.todayDate;
    if (todayDate >= startDate && todayDate <= endDate) {
      const todaySnap = await this.getSnapshot(todayDate);
      this.onSnapshotChange?.(todaySnap);
    }
    return range;
  }

  public async syncCalendarEvents(
    date: string,
    events: readonly CalendarEventInput[],
    opts?: { readonly emit?: boolean },
  ): Promise<SpaceSnapshot> {
    const mutation = SpaceMutationSchema.parse({
      kind: 'sync_calendar',
      date,
      events: [...events],
      syncedAt: this.now().toISOString(),
    });
    if (opts?.emit === false) {
      await this.store.mutate(mutation, this.now().toISOString());
      this.onDataChanged?.();
      return this.getSnapshot(date);
    }
    return this.mutate(mutation, date);
  }

  private updateCachedSummary(snapshot: SpaceSnapshot): void {
    const parts: string[] = [
      `Date: ${snapshot.todayDate} (${snapshot.nowAndNext.currentTime} ${snapshot.settings.timezone})`,
    ];
    if (snapshot.weather) {
      parts.push(
        `Weather: ${snapshot.weather.locationName} ${formatTemperature(snapshot.weather.temperatureC, snapshot.settings.tempUnit)} ${snapshot.weather.conditionLabel}`,
      );
    }
    if (snapshot.nowAndNext.activeBlock) {
      const b = snapshot.nowAndNext.activeBlock;
      parts.push(`Now: ${b.startTime}-${b.endTime} ${b.title}`);
    } else if (snapshot.nowAndNext.nextBlock) {
      const b = snapshot.nowAndNext.nextBlock;
      parts.push(`Next: ${b.startTime}-${b.endTime} ${b.title}`);
    }
    const allGoals = snapshot.goals ?? snapshot.plan.goals;
    const activeGoals = allGoals.filter((g) => g.status === 'active');
    const futureGoals = allGoals.filter((g) => g.status === 'future');
    const doneGoals = allGoals.filter((g) => g.status === 'done');
    if (allGoals.length > 0) {
      const priorityRank = { high: 0, medium: 1, low: 2 } as const;
      const topActive = [...activeGoals]
        .sort((a, b) => priorityRank[a.priority] - priorityRank[b.priority])
        .slice(0, 4)
        .map((g) => `${g.title} (${g.priority}${g.targetDate ? `, target ${g.targetDate}` : ''})`)
        .join(', ');
      const futureNote = futureGoals.length > 0 ? `, ${futureGoals.length} in future` : '';
      parts.push(
        `Goals: ${activeGoals.length} active${futureNote}, ${doneGoals.length} done${topActive ? ` (active: ${topActive})` : ''}`,
      );
    }
    if (snapshot.plan.calendarEvents.length > 0) {
      parts.push(`Calendar events today: ${snapshot.plan.calendarEvents.length}`);
    }
    this.cachedTodaySummary = parts.join(' | ');
  }
}
