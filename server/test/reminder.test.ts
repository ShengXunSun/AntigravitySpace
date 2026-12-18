import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { SpaceStore } from '@daily-space/core';
import {
  DEFAULT_REMINDER_SETTINGS,
  IDOL_ROSTER,
  getAllowedCuesForIdol,
  hasJapaneseText,
  makeBlockOccurrenceKey,
  makeCalendarOccurrenceKey,
  stripIrodoriTags,
} from '@antigravity-space/shared';
import {
  buildTemplateReminderSpeech,
  generateReminderSpeech,
} from '../src/companion/reminderSpeech.js';
import { createDefaultIdolCard } from '../src/companion/idolCards.js';
import {
  evaluateDueReminders,
  formatReminderMessage,
  type DueCalendarReminder,
} from '../src/scheduler/evaluator.js';
import { CompanionSessionStore } from '../src/acp/companionSessions.js';
import { ReminderLogStore } from '../src/scheduler/reminderLog.js';
import { ReminderRunner } from '../src/scheduler/reminderRunner.js';
import { ReminderSettingsStore } from '../src/scheduler/reminderSettingsStore.js';

function withTempDir(fn: (dir: string) => Promise<void> | void): () => Promise<void> {
  return async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agyspace-rem-'));
    try {
      await fn(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
}

function makeSampleCalendarReminder(overrides: Partial<DueCalendarReminder> = {}): DueCalendarReminder {
  const startIso = overrides.event?.startIso ?? '2026-12-18T20:00:00Z';
  const endIso = overrides.event?.endIso ?? '2026-12-18T22:00:00Z';
  const eventTitle = overrides.eventTitle ?? 'WoW raid';
  return {
    source: 'calendar',
    key: '2026-12-18:gcal:ev1:m30:2026-12-18T20:00:00Z',
    occurrenceKey: makeCalendarOccurrenceKey('2026-12-18', 'ev1', startIso),
    date: '2026-12-18',
    phase: 'lead',
    leadMinutes: 30,
    remainingLeadMinutes: [15, 0],
    triggerHHmm: '19:30',
    startHHmm: '20:00',
    endHHmm: '22:00',
    minutesUntilStart: 30,
    eventTitle,
    detail: '',
    event: {
      id: 'ev1',
      summary: eventTitle,
      startIso,
      endIso,
      allDay: false,
      location: '',
      htmlLink: '',
    },
    ...overrides,
  };
}

describe('ReminderRunner', () => {
  it(
    'fires lead and start reminders once and deduplicates across restart',
    withTempDir(async (dir) => {
      const store = new SpaceStore(dir);
      const logDir = join(dir, 'reminders');
      const fired: string[] = [];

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
        getSettings: () => ({ ...DEFAULT_REMINDER_SETTINGS, leadMinutes: [5, 0] }),
        onNotify: ({ reminder }) => fired.push(reminder.key),
      });
      await runner1.tick(new Date('2026-12-17T14:55:00Z'));
      await runner1.tick(new Date('2026-12-17T14:56:00Z'));
      expect(fired).toEqual(['2026-12-17:blk1:m5']);

      // Simulate restart with a fresh runner reading persisted reminder-log.json.
      const runner2 = new ReminderRunner({
        store,
        logDir,
        getSettings: () => ({ ...DEFAULT_REMINDER_SETTINGS, leadMinutes: [5, 0] }),
        onNotify: ({ reminder }) => fired.push(reminder.key),
      });
      await runner2.tick(new Date('2026-12-17T14:56:00Z'));
      expect(fired).toEqual(['2026-12-17:blk1:m5']);

      await runner2.tick(new Date('2026-12-17T15:00:00Z'));
      expect(fired).toEqual(['2026-12-17:blk1:m5', '2026-12-17:blk1:start']);

      // Legacy evaluator call without leadMinutesList keeps the :lead key contract.
      const state = await store.loadState();
      const legacy = evaluateDueReminders({
        plan: state.days['2026-12-17']!,
        nowHHmm: '14:55',
        sentKeys: new Set(),
      });
      expect(legacy.map((r) => r.key)).toEqual(['2026-12-17:blk1:lead']);
    }),
  );

  it(
    'applies shared timing pills to planned schedule blocks across midnight and respects mute',
    withTempDir(async (dir) => {
      const store = new SpaceStore(dir);
      const logDir = join(dir, 'reminders');
      const fired: Array<{ lead: number; remaining: readonly number[] }> = [];

      await store.mutate({ kind: 'update_settings', settings: { timezone: 'UTC' } });
      await store.mutate({
        kind: 'upsert_block',
        date: '2026-12-19',
        block: {
          id: 'blk-late',
          startTime: '00:10',
          endTime: '00:40',
          title: 'Late deploy',
          remindLeadMinutes: 10,
        },
      });

      const runner = new ReminderRunner({
        store,
        logDir,
        getSettings: () => ({ ...DEFAULT_REMINDER_SETTINGS, leadMinutes: [30, 15, 0] }),
        onNotify: ({ reminder }) =>
          fired.push({ lead: reminder.leadMinutes, remaining: reminder.remainingLeadMinutes }),
      });

      await runner.tick(new Date('2026-12-18T23:40:00Z'));
      expect(fired).toEqual([{ lead: 30, remaining: [15, 0] }]);

      await runner.setMuted(makeBlockOccurrenceKey('2026-12-19', 'blk-late', '00:10'), true);
      await runner.tick(new Date('2026-12-18T23:55:00Z'));
      await runner.tick(new Date('2026-12-19T00:10:00Z'));
      expect(fired).toHaveLength(1);
    }),
  );

  it(
    'arms a single next-due timer for prefetch and firing, catches up Now on resume, and skips stale >10m items',
    withTempDir(async (dir) => {
      const realSetTimeout = globalThis.setTimeout;
      const waitUntil = async (pred: () => boolean, label: string) => {
        for (let i = 0; i < 200; i += 1) {
          if (pred()) return;
          await new Promise<void>((r) => realSetTimeout(r, 5));
        }
        throw new Error(`Timed out waiting for: ${label}`);
      };
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
      try {
        vi.setSystemTime(new Date('2026-12-18T12:00:00Z'));
        const store = new SpaceStore(dir);
        const logDir = join(dir, 'reminders');
        const prefetched: string[] = [];
        const fired: Array<{ key: string; title: string }> = [];

        await store.mutate({ kind: 'update_settings', settings: { timezone: 'UTC' } });
        await store.mutate({
          kind: 'upsert_block',
          date: '2026-12-18',
          block: {
            id: 'blk-standup',
            startTime: '12:40',
            endTime: '13:00',
            title: 'Standup',
            remindLeadMinutes: 10,
          },
        });

        const runner = new ReminderRunner({
          store,
          logDir,
          prefetchLeadSeconds: 90,
          resumeStartGraceMinutes: 10,
          getSettings: () => ({ ...DEFAULT_REMINDER_SETTINGS, leadMinutes: [30, 0], speechMode: 'llm' }),
          onPrefetch: (rem) => prefetched.push(rem.key),
          onNotify: ({ reminder, title }) => fired.push({ key: reminder.key, title }),
        });

        runner.start();
        await waitUntil(() => runner.getNextScheduledWakeMs() !== null, 'initial wake timer');
        // 30m before 12:40 is 12:10; prefetch should be armed at 12:08:30.
        expect(runner.getNextScheduledWakeMs()).toBe(Date.parse('2026-12-18T12:08:30Z'));
        expect(runner.spaceReloadCount).toBe(1);

        // Advance past prefetch window: prefetch triggers once, timer re-arms for 12:10:00 without reloading spaces.json.
        vi.advanceTimersByTime(8 * 60_000 + 30_000);
        await waitUntil(() => prefetched.length === 1 && runner.getNextScheduledWakeMs() === Date.parse('2026-12-18T12:10:00Z'), 'prefetch wake');
        expect(prefetched).toEqual(['2026-12-18:blk-standup:m30']);
        expect(fired).toEqual([]);
        expect(runner.spaceReloadCount).toBe(1);

        // Advance 90s to 12:10:00: fires 30m checkpoint.
        vi.advanceTimersByTime(90_000);
        await waitUntil(() => fired.length === 1, '30m reminder fire');
        expect(fired).toEqual([{ key: '2026-12-18:blk-standup:m30', title: 'In 30 min: Standup' }]);

        // Simulate sleep across 12:40 -> wake at 12:45 (5 min late, within 10m resume window).
        await runner.onResume(new Date('2026-12-18T12:45:00Z'));
        expect(fired[1]).toEqual({
          key: '2026-12-18:blk-standup:start',
          title: 'Started 5 min ago: Standup',
        });

        // A block that started 20 min ago stays skipped on resume.
        await store.mutate({
          kind: 'upsert_block',
          date: '2026-12-18',
          block: {
            id: 'blk-old',
            startTime: '12:25',
            endTime: '12:35',
            title: 'Old block',
            remindLeadMinutes: 0,
          },
        });
        await runner.onResume(new Date('2026-12-18T12:46:00Z'));
        expect(fired).toHaveLength(2);

        runner.stop();
        expect(runner.getNextScheduledWakeMs()).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    }),
  );

  it(
    'fires immediately on reschedule when a newly added Schedule block is already due, and ReminderLogStore caches unchanged loads',
    withTempDir(async (dir) => {
      let current = new Date('2026-12-18T16:30:10Z');
      const store = new SpaceStore(dir);
      const logDir = join(dir, 'reminders');
      const fired: string[] = [];

      await store.mutate({ kind: 'update_settings', settings: { timezone: 'UTC' } });
      const runner = new ReminderRunner({
        store,
        logDir,
        now: () => current,
        getSettings: () => ({ ...DEFAULT_REMINDER_SETTINGS, leadMinutes: [30, 0], speechMode: 'template' }),
        onNotify: ({ reminder }) => fired.push(reminder.key),
      });
      await runner.reschedule();
      runner.start();
      await new Promise((r) => setTimeout(r, 15));
      expect(fired).toEqual([]);

      await store.mutate({
        kind: 'upsert_block',
        date: '2026-12-18',
        block: {
          id: 'blk-now',
          startTime: '17:00',
          endTime: '17:30',
          title: 'Immediate test',
          remindLeadMinutes: 10,
        },
      });
      current = new Date('2026-12-18T16:30:15Z');
      await runner.reschedule({ forceReload: true });
      expect(fired).toEqual(['2026-12-18:blk-now:m30']);
      runner.stop();

      const logStore = new ReminderLogStore(logDir);
      expect((await logStore.loadIfChanged()).kind).toBe('ok');
      expect((await logStore.loadIfChanged()).kind).toBe('cached');

      // CompanionSessionStore retains ID unless explicitly removed (guarded by deleteAgyConversation in gateway).
      const sessStore = new CompanionSessionStore(dir);
      await sessStore.add('rem-sid-1');
      expect(sessStore.has('rem-sid-1')).toBe(true);
      await sessStore.remove('rem-sid-1');
      expect(sessStore.has('rem-sid-1')).toBe(false);

      // Verify formatReminderMessage for late start.
      const late = formatReminderMessage({
        ...makeSampleCalendarReminder({ phase: 'start', minutesUntilStart: 0 }),
        minutesLate: 6,
      });
      expect(late.title).toBe('Started 6 min ago: WoW raid');
    }),
  );

  it(
    'fires 30m, 15m, and 0m calendar checkpoints, skips all-day events, and supports mute/resume/reschedule',
    withTempDir(async (dir) => {
      const store = new SpaceStore(dir);
      const logDir = join(dir, 'reminders');
      const fired: Array<{ lead: number; remaining: readonly number[]; id: string }> = [];

      await store.mutate({ kind: 'update_settings', settings: { timezone: 'UTC' } });
      const startIso = '2026-12-18T20:00:00Z';
      await store.mutate({
        kind: 'sync_calendar',
        date: '2026-12-18',
        syncedAt: '2026-12-18T10:00:00Z',
        events: [
          {
            id: 'raid',
            summary: 'WoW raid',
            startIso,
            endIso: '2026-12-18T22:00:00Z',
            allDay: false,
            location: '',
            htmlLink: '',
          },
          {
            id: 'holiday',
            summary: 'Winter festival',
            startIso: '2026-12-18T00:00:00Z',
            endIso: '2026-12-19T00:00:00Z',
            allDay: true,
            location: '',
            htmlLink: '',
          },
        ],
      });

      const runner = new ReminderRunner({
        store,
        logDir,
        getSettings: () => ({ ...DEFAULT_REMINDER_SETTINGS, leadMinutes: [30, 15, 0] }),
        onNotify: ({ reminder }) =>
          fired.push({
            lead: reminder.leadMinutes,
            remaining: reminder.remainingLeadMinutes,
            id: reminder.source === 'calendar' ? reminder.event.id : reminder.block.id,
          }),
      });

      await runner.tick(new Date('2026-12-18T19:30:00Z'));
      expect(fired).toEqual([{ lead: 30, remaining: [15, 0], id: 'raid' }]);

      // Mute after 30m: persists across restart and skips 15m.
      const occKey = makeCalendarOccurrenceKey('2026-12-18', 'raid', startIso);
      await runner.setMuted(occKey, true);

      const restarted = new ReminderRunner({
        store,
        logDir,
        getSettings: () => ({ ...DEFAULT_REMINDER_SETTINGS, leadMinutes: [30, 15, 0] }),
        onNotify: ({ reminder }) =>
          fired.push({
            lead: reminder.leadMinutes,
            remaining: reminder.remainingLeadMinutes,
            id: reminder.source === 'calendar' ? reminder.event.id : reminder.block.id,
          }),
      });
      await restarted.init();
      expect(restarted.getMutedKeys()).toContain(occKey);
      await restarted.tick(new Date('2026-12-18T19:45:00Z'));
      expect(fired).toHaveLength(1);

      // Unmute before 0m: resumes and fires 0m.
      await restarted.setMuted(occKey, false);
      await restarted.tick(new Date('2026-12-18T20:00:00Z'));
      expect(fired).toEqual([
        { lead: 30, remaining: [15, 0], id: 'raid' },
        { lead: 0, remaining: [], id: 'raid' },
      ]);

      // Mute again, then reschedule to 21:00 -> new occurrenceKey re-enables reminders.
      await restarted.setMuted(occKey, true);
      await store.mutate({
        kind: 'sync_calendar',
        date: '2026-12-18',
        syncedAt: '2026-12-18T20:05:00Z',
        events: [
          {
            id: 'raid',
            summary: 'WoW raid',
            startIso: '2026-12-18T21:00:00Z',
            endIso: '2026-12-18T23:00:00Z',
            allDay: false,
            location: '',
            htmlLink: '',
          },
        ],
      });
      await restarted.tick(new Date('2026-12-18T20:30:00Z'));
      expect(fired).toHaveLength(3);
      expect(fired[2]?.lead).toBe(30);
    }),
  );

  it(
    'looks ahead across midnight and prunes muted entries older than 7 days',
    withTempDir(async (dir) => {
      const store = new SpaceStore(dir);
      const logDir = join(dir, 'reminders');
      const fired: string[] = [];

      await store.mutate({ kind: 'update_settings', settings: { timezone: 'UTC' } });
      await store.mutate({
        kind: 'sync_calendar',
        date: '2026-12-19',
        syncedAt: '2026-12-18T23:00:00Z',
        events: [
          {
            id: 'late-call',
            summary: 'Midnight launch',
            startIso: '2026-12-19T00:10:00Z',
            endIso: '2026-12-19T00:40:00Z',
            allDay: false,
            location: '',
            htmlLink: '',
          },
        ],
      });

      const runner = new ReminderRunner({
        store,
        logDir,
        getSettings: () => ({ ...DEFAULT_REMINDER_SETTINGS, leadMinutes: [30, 15, 0] }),
        onNotify: ({ reminder }) => fired.push(`${reminder.date}:${reminder.leadMinutes}`),
      });

      const oldMute = makeCalendarOccurrenceKey('2026-12-01', 'old', '2026-12-01T10:00:00Z');
      await runner.setMuted(oldMute, true);

      await runner.tick(new Date('2026-12-18T23:40:00Z'));
      expect(fired).toEqual(['2026-12-19:30']);
      expect(runner.getMutedKeys()).not.toContain(oldMute);
    }),
  );

  it(
    'does not mute the next day instance of a recurring event',
    withTempDir(async (dir) => {
      const store = new SpaceStore(dir);
      const logDir = join(dir, 'reminders');
      const fired: string[] = [];

      await store.mutate({ kind: 'update_settings', settings: { timezone: 'UTC' } });
      await store.mutate({
        kind: 'sync_calendar',
        date: '2026-12-19',
        syncedAt: '2026-12-18T10:00:00Z',
        events: [
          {
            id: 'standup',
            summary: 'Daily standup',
            startIso: '2026-12-19T09:00:00Z',
            endIso: '2026-12-19T09:15:00Z',
            allDay: false,
            location: '',
            htmlLink: '',
          },
        ],
      });

      const runner = new ReminderRunner({
        store,
        logDir,
        getSettings: () => ({ ...DEFAULT_REMINDER_SETTINGS, leadMinutes: [30] }),
        onNotify: ({ reminder }) => fired.push(reminder.occurrenceKey),
      });

      await runner.setMuted(
        makeCalendarOccurrenceKey('2026-12-18', 'standup', '2026-12-18T09:00:00Z'),
        true,
      );
      await runner.tick(new Date('2026-12-19T08:30:00Z'));
      expect(fired).toEqual([
        makeCalendarOccurrenceKey('2026-12-19', 'standup', '2026-12-19T09:00:00Z'),
      ]);
    }),
  );
});

describe('ReminderSettingsStore', () => {
  it(
    'defaults to [30, 15, 0] and persists normalized updates',
    withTempDir((dir) => {
      const store1 = new ReminderSettingsStore(dir);
      expect(store1.get().leadMinutes).toEqual([30, 15, 0]);
      expect(store1.get().speechMode).toBe('llm');

      store1.update({ leadMinutes: [0, 30, 10, 30], speechMode: 'template', syncIntervalMinutes: 10 });
      const store2 = new ReminderSettingsStore(dir);
      expect(store2.get().leadMinutes).toEqual([30, 10, 0]);
      expect(store2.get().speechMode).toBe('template');
      expect(store2.get().syncIntervalMinutes).toBe(10);
    }),
  );
});

describe('reminderSpeech', () => {
  it('provides canon Japanese address, allowed cues, and no stray ASCII words for all 16 idols', () => {
    const leadReminder = makeSampleCalendarReminder();
    const nowReminder = makeSampleCalendarReminder({ phase: 'start', minutesUntilStart: 0, leadMinutes: 0 });

    for (const entry of IDOL_ROSTER) {
      const card = createDefaultIdolCard(entry.idolId)!;
      const allowed = new Set(getAllowedCuesForIdol(entry.idolId));

      for (const rem of [leadReminder, nowReminder]) {
        const res = buildTemplateReminderSpeech(rem, card, 'en');
        const plain = stripIrodoriTags(res.spokenText);
        expect(hasJapaneseText(res.spokenText)).toBe(true);
        expect(plain).toContain(entry.userAddress);
        expect(allowed.has(res.cue)).toBe(true);
        const withoutAddr = plain.replace(entry.userAddress, '');
        expect(/[A-Za-z]/.test(withoutAddr)).toBe(false);
        expect(res.subtitle).toContain('WoW raid');
      }
    }
  });

  it('uses isolated LLM output when valid and falls back to template on error or invalid address', async () => {
    const rem = makeSampleCalendarReminder();
    const kotone = createDefaultIdolCard('fktn')!;
    const tsubame = createDefaultIdolCard('atbm')!;

    const valid = await generateReminderSpeech({
      reminder: rem,
      card: tsubame,
      speechMode: 'llm',
      client: {
        runSerializedBackgroundPrompt: async () => ({
          sessionId: 'bg-1',
          model: 'gemini-4-hydrogen',
          output:
            '[mood:neutral][cue:piece][style:凛とした声色。][SPEAK][calm, thoughtful] 聞け、プロデューサー。あと30分でレイドだぞ。準備しておけ。[/SPEAK][SUBTITLE]Listen up, プロデューサー. WoW raid starts in 30 minutes.[/SUBTITLE]',
        }),
      },
    });
    expect(valid.via).toBe('llm');
    expect(valid.cue).not.toBe('piece');
    expect(getAllowedCuesForIdol('atbm')).toContain(valid.cue);
    expect(valid.subtitle).toContain('WoW raid');

    const badAddress = await generateReminderSpeech({
      reminder: rem,
      card: kotone,
      speechMode: 'llm',
      client: {
        runSerializedBackgroundPrompt: async () => ({
          sessionId: 'bg-2',
          model: 'gemini-4-hydrogen',
          output: '[SPEAK][cheerful] ねえ、あと30分でレイドだよ！[/SPEAK][SUBTITLE]Raid soon![/SUBTITLE]',
        }),
      },
    });
    expect(badAddress.via).toBe('template');
    expect(badAddress.spokenText).toContain('プロデューサー');

    const failed = await generateReminderSpeech({
      reminder: rem,
      card: kotone,
      speechMode: 'llm',
      client: {
        runSerializedBackgroundPrompt: async () => {
          throw new Error('timeout');
        },
      },
    });
    expect(failed.via).toBe('template');
  });
});
