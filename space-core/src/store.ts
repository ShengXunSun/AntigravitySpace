import { randomBytes, randomUUID } from 'node:crypto';
import { copyFile, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  IsoTimestampSchema,
  LocalDateSchema,
  SpaceCacheStateSchema,
  SpaceMutationSchema,
  SpaceStoreStateSchema,
  createDefaultCache,
  createDefaultState,
  type SpaceCacheState,
  type SpaceMutation,
  type SpaceRangeDay,
  type SpaceRangeSnapshot,
  type SpaceSnapshot,
  type SpaceStoreState,
} from './schema.js';
import {
  applyMutation,
  detectConflicts,
  enumerateLocalDates,
  formatLocalDate,
  formatLocalHHmm,
  getOrCreateDayPlan,
  migrateLegacyDayGoals,
  resolveActiveProfileId,
  resolveNowAndNext,
} from './schedule.js';

const RENAME_RETRY_DELAYS_MS = [5, 15, 30] as const;

function getErrnoCode(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = error.code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

function isRetryableRenameError(error: unknown): boolean {
  const code = getErrnoCode(error);
  return code === 'EPERM' || code === 'EACCES' || code === 'EBUSY';
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function createNodeId(prefix: string): string {
  return `${prefix}_${randomUUID()}`;
}

export function resolveDefaultDataDir(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.DAILY_SPACE_DATA_DIR?.trim();
  if (configured && configured.length > 0) {
    return configured;
  }
  return join(homedir(), '.gemini', 'antigravity', 'daily-space');
}

type ReadStateResult =
  | { readonly kind: 'ok'; readonly state: SpaceStoreState }
  | { readonly kind: 'missing' }
  | { readonly kind: 'corrupt' };

async function readAndParseState(filePath: string): Promise<ReadStateResult> {
  let raw: string;
  try {
    raw = await readFile(filePath, 'utf8');
  } catch (error) {
    if (getErrnoCode(error) === 'ENOENT') {
      return { kind: 'missing' };
    }
    throw error;
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch {
    return { kind: 'corrupt' };
  }

  const validated = SpaceStoreStateSchema.safeParse(parsedJson);
  if (!validated.success) {
    return { kind: 'corrupt' };
  }

  const hadTopLevelGoals =
    typeof parsedJson === 'object' &&
    parsedJson !== null &&
    Array.isArray((parsedJson as Record<string, unknown>).goals);

  // Upgrade older 6-widget profiles and lift legacy per-day goals into persistent top-level state.goals.
  let state = validated.data;
  if (!hadTopLevelGoals) {
    state = migrateLegacyDayGoals(state);
  }
  const needsReminders = state.profiles.some(
    (profile) => !profile.widgets.some((widget) => widget.id === 'reminders'),
  );
  if (!needsReminders) {
    return { kind: 'ok', state };
  }
  return {
    kind: 'ok',
    state: {
      ...state,
      profiles: state.profiles.map((profile) => {
        if (profile.widgets.some((widget) => widget.id === 'reminders')) {
          return profile;
        }
        const nextOrder =
          profile.widgets.reduce((max, widget) => Math.max(max, widget.order), -1) + 1;
        return {
          ...profile,
          widgets: [
            ...profile.widgets,
            { id: 'reminders', enabled: true, order: nextOrder, span: 'half' },
          ],
        };
      }),
    },
  };
}

export interface GetSnapshotParams {
  readonly date?: string;
  readonly now?: Date;
  readonly readOnly?: boolean;
}

export interface GetRangeSnapshotParams {
  readonly startDate: string;
  readonly endDate: string;
  readonly now?: Date;
  readonly readOnly?: boolean;
}

export class SpaceStore {
  readonly dataDir: string;
  readonly statePath: string;
  readonly cachePath: string;

  private stateQueue: Promise<void> = Promise.resolve();
  private cacheQueue: Promise<void> = Promise.resolve();

  constructor(dataDir: string = resolveDefaultDataDir()) {
    this.dataDir = dataDir;
    this.statePath = join(dataDir, 'spaces.json');
    this.cachePath = join(dataDir, 'cache.json');
  }

  private async writeJsonAtomic(targetPath: string, value: unknown): Promise<void> {
    await mkdir(dirname(targetPath), { recursive: true, mode: 0o700 });
    const tempPath = `${targetPath}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
    const payload = `${JSON.stringify(value, null, 2)}\n`;

    await writeFile(tempPath, payload, { encoding: 'utf8', mode: 0o600 });
    try {
      for (let attempt = 0; attempt <= RENAME_RETRY_DELAYS_MS.length; attempt += 1) {
        try {
          await rename(tempPath, targetPath);
          return;
        } catch (error) {
          const delay = RENAME_RETRY_DELAYS_MS[attempt];
          if (delay === undefined || !isRetryableRenameError(error)) {
            throw error;
          }
          // Windows NTFS briefly returns EPERM/EBUSY when a concurrent reader inspects targetPath.
          await sleep(delay);
        }
      }
    } catch (error) {
      await unlink(tempPath).catch(() => undefined);
      throw error;
    }
  }

  private async backupCorruptState(): Promise<void> {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const baseBackupPath = join(this.dataDir, `spaces.corrupt.${timestamp}.json`);
    const fallbackBackupPath = join(
      this.dataDir,
      `spaces.corrupt.${timestamp}.${randomBytes(3).toString('hex')}.json`,
    );

    try {
      await rename(this.statePath, baseBackupPath);
    } catch {
      await copyFile(this.statePath, fallbackBackupPath).catch(() => undefined);
    }
  }

  private enqueueState<T>(task: () => Promise<T>): Promise<T> {
    const run = this.stateQueue.then(task, task);
    this.stateQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private enqueueCache<T>(task: () => Promise<T>): Promise<T> {
    const run = this.cacheQueue.then(task, task);
    this.cacheQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async readStateReadOnly(): Promise<SpaceStoreState> {
    const result = await readAndParseState(this.statePath);
    if (result.kind === 'ok') {
      return result.state;
    }
    return createDefaultState();
  }

  private async loadStateUnsafe(): Promise<SpaceStoreState> {
    const result = await readAndParseState(this.statePath);
    if (result.kind === 'ok') {
      return result.state;
    }
    if (result.kind === 'missing') {
      return createDefaultState();
    }
    await this.backupCorruptState();
    const fresh = createDefaultState();
    await this.writeJsonAtomic(this.statePath, fresh);
    return fresh;
  }

  async loadState(): Promise<SpaceStoreState> {
    return this.enqueueState(() => this.loadStateUnsafe());
  }

  async loadCache(): Promise<SpaceCacheState> {
    let raw: string;
    try {
      raw = await readFile(this.cachePath, 'utf8');
    } catch (error) {
      if (getErrnoCode(error) === 'ENOENT') {
        return createDefaultCache();
      }
      throw error;
    }

    try {
      const parsedJson: unknown = JSON.parse(raw);
      const validated = SpaceCacheStateSchema.safeParse(parsedJson);
      return validated.success ? validated.data : createDefaultCache();
    } catch {
      return createDefaultCache();
    }
  }

  async saveCache(cache: SpaceCacheState): Promise<SpaceCacheState> {
    const validated = SpaceCacheStateSchema.parse(cache);
    return this.enqueueCache(async () => {
      await this.writeJsonAtomic(this.cachePath, validated);
      return validated;
    });
  }

  async mutate(mutation: SpaceMutation, nowIso?: string): Promise<SpaceStoreState> {
    const validatedMutation = SpaceMutationSchema.parse(mutation);
    const timestamp = nowIso === undefined ? new Date().toISOString() : IsoTimestampSchema.parse(nowIso);

    return this.enqueueState(async () => {
      const current = await this.loadStateUnsafe();
      const next = applyMutation(current, validatedMutation, timestamp, createNodeId);
      if (next !== current) {
        await this.writeJsonAtomic(this.statePath, next);
      }
      return next;
    });
  }

  async getSnapshot(params: GetSnapshotParams = {}): Promise<SpaceSnapshot> {
    const now = params.now ?? new Date();
    const [state, cache] = await Promise.all([
      params.readOnly ? this.readStateReadOnly() : this.loadState(),
      this.loadCache(),
    ]);

    const todayDate = formatLocalDate(now, state.settings.timezone);
    const date = params.date === undefined ? todayDate : LocalDateSchema.parse(params.date);
    const activeProfileId = resolveActiveProfileId(state, date);
    const fallbackProfile = state.profiles[0];
    if (!fallbackProfile) {
      throw new Error('SpaceStoreState must contain at least one profile');
    }
    const activeProfile =
      state.profiles.find((profile) => profile.id === activeProfileId) ?? fallbackProfile;
    const dayPlan = getOrCreateDayPlan(state, date);
    const plan = {
      ...dayPlan,
      goals: state.goals,
    };
    const currentTime = formatLocalHHmm(now, state.settings.timezone);
    const nowAndNext = resolveNowAndNext(plan.blocks, currentTime);
    const conflicts = detectConflicts(
      plan.blocks,
      plan.calendarEvents,
      date,
      state.settings.timezone,
    );

    return {
      generatedAt: now.toISOString(),
      date,
      todayDate,
      activeProfile,
      profiles: state.profiles,
      autoSwitchProfileByDay: state.autoSwitchProfileByDay,
      settings: state.settings,
      goals: state.goals,
      plan,
      nowAndNext,
      conflicts,
      newsLinks: state.newsLinks,
      weather: cache.weather,
      headlines: cache.news.headlines,
      newsFetchedAt: cache.news.fetchedAt,
    };
  }

  async getRangeSnapshot(params: GetRangeSnapshotParams): Promise<SpaceRangeSnapshot> {
    const now = params.now ?? new Date();
    const startDate = LocalDateSchema.parse(params.startDate);
    const endDate = LocalDateSchema.parse(params.endDate);
    const dates = enumerateLocalDates(startDate, endDate, 42);
    const state = params.readOnly ? await this.readStateReadOnly() : await this.loadState();
    const todayDate = formatLocalDate(now, state.settings.timezone);

    const days: SpaceRangeDay[] = dates.map((date) => {
      const plan = getOrCreateDayPlan(state, date);
      const conflicts = detectConflicts(
        plan.blocks,
        plan.calendarEvents,
        date,
        state.settings.timezone,
      );
      return { date, plan, conflicts };
    });

    return {
      generatedAt: now.toISOString(),
      startDate,
      endDate,
      todayDate,
      timezone: state.settings.timezone,
      days,
    };
  }
}
