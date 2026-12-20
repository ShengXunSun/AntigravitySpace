import { access, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  SpaceDomainError,
  SpaceStore,
  createDefaultCache,
  createDefaultState,
  resolveDefaultDataDir,
} from '@daily-space/core';

async function exists(targetPath: string): Promise<boolean> {
  try {
    await access(targetPath);
    return true;
  } catch {
    return false;
  }
}

describe('SpaceStore', () => {
  let tempRoot: string;

  beforeEach(async () => {
    tempRoot = await mkdtemp(join(tmpdir(), 'daily-space-store-'));
  });

  afterEach(async () => {
    await rm(tempRoot, { recursive: true, force: true });
  });

  it('resolves data dir from DAILY_SPACE_DATA_DIR when set', () => {
    expect(resolveDefaultDataDir({ DAILY_SPACE_DATA_DIR: '  C:\\custom\\space  ' })).toBe(
      'C:\\custom\\space',
    );
    expect(resolveDefaultDataDir({})).toContain('daily-space');
  });

  it('round-trips mutations atomically without leaving temp files', async () => {
    const store = new SpaceStore(tempRoot);
    await store.mutate(
      { kind: 'update_settings', settings: { timezone: 'UTC' } },
      '2026-12-17T00:00:00.000Z',
    );
    await store.mutate(
      {
        kind: 'upsert_goal',
        date: '2026-12-17',
        goal: { id: 'g1', title: 'Finish PR-1', priority: 'high' },
      },
      '2026-12-17T01:00:00.000Z',
    );
    await store.mutate(
      {
        kind: 'upsert_block',
        date: '2026-12-17',
        block: {
          id: 'b1',
          startTime: '09:00',
          endTime: '10:30',
          title: 'Build space-core',
          instruction: 'Write schemas and tests',
          goalId: 'g1',
        },
      },
      '2026-12-17T01:05:00.000Z',
    );

    const files = await readdir(tempRoot);
    expect(files).toEqual(['spaces.json']);

    const reopened = new SpaceStore(tempRoot);
    const snapshot = await reopened.getSnapshot({
      date: '2026-12-17',
      now: new Date('2026-12-17T09:30:00.000Z'), // 09:30 UTC
    });
    expect(snapshot.todayDate).toBe('2026-12-17');
    expect(snapshot.activeProfile.id).toBe('workday');
    expect(snapshot.plan.goals).toHaveLength(1);
    expect(snapshot.nowAndNext.activeBlock?.id).toBe('b1');
    expect(snapshot.nowAndNext.activeRemainingMinutes).toBe(60);
  });

  it('backs up corrupt spaces.json and recovers defaults on loadState', async () => {
    const store = new SpaceStore(tempRoot);
    await writeFile(store.statePath, '{not valid json', 'utf8');

    const recovered = await store.loadState();
    expect(recovered.schemaVersion).toBe(1);
    expect(recovered.settings.locationName).toBe('London');

    const files = await readdir(tempRoot);
    const backups = files.filter((name) => /^spaces\.corrupt\..+\.json$/.test(name));
    expect(backups).toHaveLength(1);
    const backupName = backups[0];
    expect(backupName).toBeDefined();
    if (backupName) {
      expect(await readFile(join(tempRoot, backupName), 'utf8')).toBe('{not valid json');
    }
    expect(JSON.parse(await readFile(store.statePath, 'utf8')).schemaVersion).toBe(1);
  });

  it('also recovers when spaces.json fails schema validation', async () => {
    const store = new SpaceStore(tempRoot);
    await writeFile(store.statePath, JSON.stringify({ schemaVersion: 999 }), 'utf8');

    const recovered = await store.loadState();
    expect(recovered.schemaVersion).toBe(1);
    const files = await readdir(tempRoot);
    expect(files.some((name) => name.startsWith('spaces.corrupt.'))).toBe(true);
  });

  it('serializes 20 concurrent mutate calls without losing updates or poisoning queue on error', async () => {
    const store = new SpaceStore(tempRoot);
    const operations = Array.from({ length: 20 }, (_, index) =>
      store.mutate(
        {
          kind: 'upsert_goal',
          date: '2026-12-17',
          goal: { id: `g_${index}`, title: `Goal ${index}` },
        },
        '2026-12-17T01:00:00.000Z',
      ),
    );
    const failing = store.mutate(
      { kind: 'toggle_goal', date: '2026-12-17', goalId: 'does_not_exist' },
      '2026-12-17T01:00:00.000Z',
    );
    const afterFailure = store.mutate(
      {
        kind: 'upsert_goal',
        date: '2026-12-17',
        goal: { id: 'g_after', title: 'After failure' },
      },
      '2026-12-17T01:00:00.000Z',
    );

    await Promise.all(operations);
    await expect(failing).rejects.toBeInstanceOf(SpaceDomainError);
    await afterFailure;

    const finalState = await new SpaceStore(tempRoot).readStateReadOnly();
    expect(finalState.goals).toHaveLength(21);
  });

  it('readStateReadOnly never creates directories, writes files, or renames corrupt data', async () => {
    const missingDir = join(tempRoot, 'never-created');
    const missingStore = new SpaceStore(missingDir);
    const defaults = await missingStore.readStateReadOnly();
    expect(defaults.schemaVersion).toBe(1);
    expect(await exists(missingDir)).toBe(false);

    const corruptStore = new SpaceStore(tempRoot);
    await writeFile(corruptStore.statePath, '{corrupt', 'utf8');
    const fallback = await corruptStore.readStateReadOnly();
    expect(fallback.schemaVersion).toBe(1);
    expect(await readdir(tempRoot)).toEqual(['spaces.json']);
    expect(await readFile(corruptStore.statePath, 'utf8')).toBe('{corrupt');
  });

  it('round-trips cache and tolerates corrupt cache.json without backup files', async () => {
    const store = new SpaceStore(tempRoot);
    expect(await store.loadCache()).toEqual(createDefaultCache());

    const cache = createDefaultCache();
    const updated = {
      ...cache,
      news: {
        fetchedAt: '2026-12-17T01:00:00.000Z',
        headlines: [],
        errors: [],
      },
    };
    await store.saveCache(updated);
    expect(await store.loadCache()).toEqual(updated);

    await writeFile(store.cachePath, 'not-json', 'utf8');
    expect(await store.loadCache()).toEqual(createDefaultCache());
    expect((await readdir(tempRoot)).some((name) => name.includes('corrupt'))).toBe(false);
  });

  it('appends the reminders widget when loading an older 6-widget spaces.json without resetting it', async () => {
    const store = new SpaceStore(tempRoot);
    const legacy = createDefaultState();
    const withoutReminders = {
      ...legacy,
      profiles: legacy.profiles.map((p) => ({
        ...p,
        widgets: p.widgets.filter((w) => w.id !== 'reminders'),
      })),
    };
    await writeFile(store.statePath, JSON.stringify(withoutReminders, null, 2), 'utf8');

    const loaded = await store.loadState();
    expect((await readdir(tempRoot)).some((name) => name.includes('corrupt'))).toBe(false);
    for (const profile of loaded.profiles) {
      expect(profile.widgets.some((w) => w.id === 'reminders' && w.enabled)).toBe(true);
    }
  });

  it('migrates legacy per-day goals into persistent top-level goals across days without losing data or resurrecting deleted goals', async () => {
    const store = new SpaceStore(tempRoot);
    const legacy = createDefaultState();
    const { goals: _omitTopLevel, ...withoutTopLevelGoals } = legacy;
    const legacyDisk = {
      ...withoutTopLevelGoals,
      days: {
        '2026-12-17': {
          date: '2026-12-17',
          goals: [
            {
              id: 'legacy-open',
              title: 'Finish TTS setup',
              priority: 'high',
              done: false,
              notes: 'All 16 idols',
              createdAt: '2026-12-17T08:00:00.000Z',
            },
            {
              id: 'legacy-done',
              title: 'Ship v2.3',
              priority: 'medium',
              done: true,
              notes: '',
              createdAt: '2026-12-17T09:00:00.000Z',
            },
          ],
          blocks: [],
          calendarEvents: [],
          calendarSyncedAt: null,
        },
      },
    };
    await writeFile(store.statePath, JSON.stringify(legacyDisk, null, 2), 'utf8');

    // Viewing a totally different future day still shows all migrated persistent goals.
    const snap = await store.getSnapshot({
      date: '2026-12-25',
      now: new Date('2026-12-25T10:00:00.000Z'),
    });
    expect(snap.goals).toHaveLength(2);
    expect(snap.goals.find((g) => g.id === 'legacy-open')?.status).toBe('active');
    expect(snap.goals.find((g) => g.id === 'legacy-done')?.status).toBe('done');
    expect(snap.plan.goals).toHaveLength(2);

    // Deleting all goals persists top-level goals: [] so reopening never resurrects legacy day goals.
    await store.mutate({ kind: 'delete_goal', goalId: 'legacy-open' });
    await store.mutate({ kind: 'delete_goal', goalId: 'legacy-done' });
    const reopened = await new SpaceStore(tempRoot).getSnapshot({
      date: '2026-12-26',
      now: new Date('2026-12-26T10:00:00.000Z'),
    });
    expect(reopened.goals).toEqual([]);
  });

  it('reads multi-day range snapshots up to 42 days and rejects inverted or oversized ranges', async () => {
    const store = new SpaceStore(tempRoot);
    await store.mutate({ kind: 'update_settings', settings: { timezone: 'UTC' } });
    await store.mutate({
      kind: 'upsert_block',
      date: '2026-12-21',
      block: { id: 'b-mon', startTime: '09:00', endTime: '10:00', title: 'Monday kickoff' },
    });
    await store.mutate({
      kind: 'upsert_block',
      date: '2026-12-23',
      block: { id: 'b-wed', startTime: '14:00', endTime: '15:00', title: 'Midweek sync' },
    });

    const week = await store.getRangeSnapshot({
      startDate: '2026-12-21',
      endDate: '2026-12-27',
      now: new Date('2026-12-21T08:00:00.000Z'),
    });
    expect(week.startDate).toBe('2026-12-21');
    expect(week.endDate).toBe('2026-12-27');
    expect(week.days).toHaveLength(7);
    expect(week.days[0]?.plan.blocks.map((b) => b.title)).toEqual(['Monday kickoff']);
    expect(week.days[2]?.plan.blocks.map((b) => b.title)).toEqual(['Midweek sync']);
    expect(week.days[6]?.plan.blocks).toEqual([]);

    await expect(
      store.getRangeSnapshot({ startDate: '2026-12-27', endDate: '2026-12-21' }),
    ).rejects.toBeInstanceOf(SpaceDomainError);
    await expect(
      store.getRangeSnapshot({ startDate: '2026-11-01', endDate: '2026-12-31' }),
    ).rejects.toBeInstanceOf(SpaceDomainError);
  });

  it('moves an existing time block atomically across dates via upsert_block targetDate while keeping id, status, and goalId', async () => {
    const store = new SpaceStore(tempRoot);
    await store.mutate({
      kind: 'upsert_goal',
      goal: { id: 'g-move', title: 'Ship multi-day planner', priority: 'high' },
    });
    await store.mutate({
      kind: 'upsert_block',
      date: '2026-12-21',
      block: {
        id: 'b-move',
        startTime: '10:00',
        endTime: '11:30',
        title: 'Write release notes',
        instruction: 'Draft changelog',
        status: 'active',
        goalId: 'g-move',
      },
    });

    await store.mutate({
      kind: 'upsert_block',
      date: '2026-12-21',
      targetDate: '2026-12-24',
      block: {
        id: 'b-move',
        startTime: '15:00',
        endTime: '16:30',
        title: 'Write release notes',
        instruction: 'Draft changelog',
        goalId: 'g-move',
      },
    });

    const range = await store.getRangeSnapshot({
      startDate: '2026-12-21',
      endDate: '2026-12-24',
      now: new Date('2026-12-21T09:00:00.000Z'),
    });
    expect(range.days[0]?.plan.blocks).toEqual([]);
    const moved = range.days[3]?.plan.blocks[0];
    expect(moved).toBeDefined();
    expect(moved?.id).toBe('b-move');
    expect(moved?.status).toBe('active');
    expect(moved?.goalId).toBe('g-move');
    expect(moved?.startTime).toBe('15:00');
  });
});
