import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SpaceStore } from '@daily-space/core';
import { ReminderRunner } from '../src/scheduler/reminderRunner.js';

describe('ReminderRunner', () => {
  it('fires lead and start reminders once and deduplicates across restart', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agyspace-rem-'));
    const store = new SpaceStore(dir);
    const logDir = join(dir, 'reminders');
    const fired: string[] = [];

    try {
      await store.mutate({ kind: 'update_settings', settings: { timezone: 'UTC' } });
      await store.mutate({
        kind: 'upsert_block',
        date: '2026-12-17',
        block: {
          id: 'blk1',
          startTime: '15:00',
          endTime: '15:30',
          title: 'Stretch',
          remindLeadMinutes: 5,
        },
      });

      const runner1 = new ReminderRunner({
        store,
        logDir,
        onNotify: ({ reminder }) => fired.push(reminder.key),
      });
      await runner1.tick(new Date('2026-12-17T14:55:00Z'));
      await runner1.tick(new Date('2026-12-17T14:56:00Z'));
      expect(fired).toEqual(['2026-12-17:blk1:lead']);

      // Simulate restart with a fresh runner reading persisted reminder-log.json.
      const runner2 = new ReminderRunner({
        store,
        logDir,
        onNotify: ({ reminder }) => fired.push(reminder.key),
      });
      await runner2.tick(new Date('2026-12-17T14:56:00Z'));
      expect(fired).toEqual(['2026-12-17:blk1:lead']);

      await runner2.tick(new Date('2026-12-17T15:00:00Z'));
      expect(fired).toEqual(['2026-12-17:blk1:lead', '2026-12-17:blk1:start']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
