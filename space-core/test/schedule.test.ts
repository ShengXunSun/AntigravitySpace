import { describe, expect, it } from 'vitest';
import {
  SpaceDomainError,
  applyMutation,
  carryOverUnfinishedGoals,
  createDefaultState,
  detectConflicts,
  formatLocalDate,
  formatLocalHHmm,
  getLocalWeekday,
  getOrCreateDayPlan,
  parseTimeToMinutes,
  resolveActiveProfileId,
  resolveNowAndNext,
  sortBlocks,
  type CalendarEventItem,
  type DailyGoal,
  type TimeBlock,
} from '@daily-space/core/browser';

function makeBlock(overrides: Partial<TimeBlock> & Pick<TimeBlock, 'id' | 'startTime' | 'endTime' | 'title'>): TimeBlock {
  return {
    instruction: '',
    status: 'planned',
    goalId: null,
    remindLeadMinutes: 5,
    triggerAgentCheckIn: false,
    ...overrides,
  };
}

function makeGoal(overrides: Partial<DailyGoal> & Pick<DailyGoal, 'id' | 'title'>): DailyGoal {
  const status = overrides.status ?? (overrides.done ? 'done' : 'active');
  return {
    priority: 'medium',
    done: status === 'done',
    status,
    targetDate: null,
    notes: '',
    createdAt: '2026-12-17T00:00:00.000Z',
    completedAt: status === 'done' ? '2026-12-17T00:00:00.000Z' : null,
    updatedAt: '2026-12-17T00:00:00.000Z',
    ...overrides,
  };
}

function makeSequenceIds(): (prefix: string) => string {
  let counter = 0;
  return (prefix) => {
    counter += 1;
    return `${prefix}_${counter}`;
  };
}

describe('time parsing and timezone formatting', () => {
  it('parses valid HH:mm boundaries and rejects invalid values', () => {
    expect(parseTimeToMinutes('00:00')).toBe(0);
    expect(parseTimeToMinutes('09:30')).toBe(570);
    expect(parseTimeToMinutes('23:59')).toBe(1439);

    for (const invalid of ['24:00', '23:60', '9:00', '-01:00', 'abc', '']) {
      expect(() => parseTimeToMinutes(invalid)).toThrow(SpaceDomainError);
    }
  });

  it('formats local date, midnight HH:mm, and weekday in target timezone', () => {
    // 2026-12-17T00:00:00 in Asia/Tokyo (UTC+9) is 2026-12-16T15:00:00Z (Thursday).
    const tokyoMidnight = new Date('2026-12-16T15:00:00.000Z');
    expect(formatLocalDate(tokyoMidnight, 'Asia/Tokyo')).toBe('2026-12-17');
    expect(formatLocalHHmm(tokyoMidnight, 'Asia/Tokyo')).toBe('00:00');
    expect(getLocalWeekday(tokyoMidnight, 'Asia/Tokyo')).toBe(4);
    expect(getLocalWeekday('2026-12-19', 'Asia/Tokyo')).toBe(6);
    expect(getLocalWeekday('2026-12-20', 'Asia/Tokyo')).toBe(0);
  });
});

describe('sortBlocks and detectConflicts', () => {
  it('sorts by startTime, endTime, title, then id without mutating input', () => {
    const input = [
      makeBlock({ id: 'b3', startTime: '11:00', endTime: '12:00', title: 'Lunch prep' }),
      makeBlock({ id: 'b2', startTime: '09:00', endTime: '10:30', title: 'Alpha' }),
      makeBlock({ id: 'b1', startTime: '09:00', endTime: '10:00', title: 'Beta' }),
      makeBlock({ id: 'b0', startTime: '09:00', endTime: '10:00', title: 'Alpha' }),
    ];
    const sorted = sortBlocks(input);
    expect(sorted.map((block) => block.id)).toEqual(['b0', 'b1', 'b2', 'b3']);
    expect(input.map((block) => block.id)).toEqual(['b3', 'b2', 'b1', 'b0']);
  });

  it('detects block-vs-block and block-vs-calendar overlaps while ignoring touching edges and all-day events', () => {
    const blocks: TimeBlock[] = [
      makeBlock({ id: 'b1', startTime: '09:00', endTime: '10:00', title: 'Deep work' }),
      makeBlock({ id: 'b2', startTime: '09:45', endTime: '11:00', title: 'Review' }),
      makeBlock({ id: 'b3', startTime: '11:00', endTime: '12:00', title: 'Touching' }),
      makeBlock({ id: 'b4', startTime: '09:15', endTime: '09:45', title: 'Skipped', status: 'skipped' }),
      makeBlock({ id: 'b5', startTime: '09:15', endTime: '09:45', title: 'Done', status: 'done' }),
    ];
    const events: CalendarEventItem[] = [
      {
        id: 'e-allday',
        summary: 'Holiday',
        startIso: '2026-12-17',
        endIso: '2026-12-18',
        allDay: true,
        location: '',
        htmlLink: '',
      },
      {
        id: 'e-standup',
        summary: 'Standup',
        startIso: '2026-12-17T09:30:00Z',
        endIso: '2026-12-17T10:00:00Z',
        allDay: false,
        location: 'Room A',
        htmlLink: 'https://calendar.google.com/event?eid=1',
      },
      {
        id: 'e-touching',
        summary: 'After touch',
        startIso: '2026-12-17T12:00:00Z',
        endIso: '2026-12-17T12:30:00Z',
        allDay: false,
        location: '',
        htmlLink: '',
      },
    ];

    const conflicts = detectConflicts(blocks, events, '2026-12-17', 'UTC');
    expect(conflicts).toEqual([
      {
        kind: 'calendar',
        blockId: 'b1',
        calendarEventId: 'e-standup',
        calendarSummary: 'Standup',
        overlapStart: '09:30',
        overlapEnd: '10:00',
        overlapMinutes: 30,
      },
      {
        kind: 'calendar',
        blockId: 'b2',
        calendarEventId: 'e-standup',
        calendarSummary: 'Standup',
        overlapStart: '09:45',
        overlapEnd: '10:00',
        overlapMinutes: 15,
      },
      {
        kind: 'block',
        blockId: 'b1',
        otherBlockId: 'b2',
        otherBlockTitle: 'Review',
        overlapStart: '09:45',
        overlapEnd: '10:00',
        overlapMinutes: 15,
      },
    ]);
  });

  it('clips calendar events that cross midnight in the target timezone', () => {
    const blocks: TimeBlock[] = [
      makeBlock({ id: 'early', startTime: '00:00', endTime: '01:00', title: 'Early' }),
      makeBlock({ id: 'late', startTime: '23:00', endTime: '23:59', title: 'Late' }),
    ];
    const events: CalendarEventItem[] = [
      {
        id: 'ends-at-midnight',
        summary: 'Prior day ends at 00:00',
        startIso: '2026-12-16T23:00:00+09:00',
        endIso: '2026-12-17T00:00:00+09:00',
        allDay: false,
        location: '',
        htmlLink: '',
      },
      {
        id: 'crosses-in',
        summary: 'Overnight into today',
        startIso: '2026-12-16T23:30:00+09:00',
        endIso: '2026-12-17T00:30:00+09:00',
        allDay: false,
        location: '',
        htmlLink: '',
      },
      {
        id: 'crosses-out',
        summary: 'Overnight into tomorrow',
        startIso: '2026-12-17T23:30:00+09:00',
        endIso: '2026-12-18T00:30:00+09:00',
        allDay: false,
        location: '',
        htmlLink: '',
      },
    ];

    const conflicts = detectConflicts(blocks, events, '2026-12-17', 'Asia/Tokyo');
    expect(conflicts).toEqual([
      {
        kind: 'calendar',
        blockId: 'early',
        calendarEventId: 'crosses-in',
        calendarSummary: 'Overnight into today',
        overlapStart: '00:00',
        overlapEnd: '00:30',
        overlapMinutes: 30,
      },
      {
        kind: 'calendar',
        blockId: 'late',
        calendarEventId: 'crosses-out',
        calendarSummary: 'Overnight into tomorrow',
        overlapStart: '23:30',
        overlapEnd: '23:59',
        overlapMinutes: 29,
      },
    ]);
  });
});

describe('resolveNowAndNext', () => {
  const blocks: TimeBlock[] = [
    makeBlock({ id: 'done', startTime: '08:00', endTime: '09:00', title: 'Done', status: 'done' }),
    makeBlock({ id: 'morning', startTime: '09:00', endTime: '10:00', title: 'Morning' }),
    makeBlock({ id: 'skipped', startTime: '10:00', endTime: '10:30', title: 'Skipped', status: 'skipped' }),
    makeBlock({ id: 'midday', startTime: '10:30', endTime: '11:30', title: 'Midday' }),
  ];

  it('finds next block before schedule starts', () => {
    const result = resolveNowAndNext(blocks, '08:40');
    expect(result.activeBlock).toBeNull();
    expect(result.nextBlock?.id).toBe('morning');
    expect(result.nextStartsInMinutes).toBe(20);
    expect(result.progressRatio).toBeNull();
  });

  it('treats start inclusive, end exclusive, and computes progressRatio', () => {
    const atStart = resolveNowAndNext(blocks, '09:00');
    expect(atStart.activeBlock?.id).toBe('morning');
    expect(atStart.progressRatio).toBe(0);
    expect(atStart.activeRemainingMinutes).toBe(60);
    expect(atStart.nextBlock?.id).toBe('midday');
    expect(atStart.nextStartsInMinutes).toBe(90);

    const midway = resolveNowAndNext(blocks, '09:15');
    expect(midway.activeBlock?.id).toBe('morning');
    expect(midway.progressRatio).toBe(0.25);
    expect(midway.activeRemainingMinutes).toBe(45);

    const atEnd = resolveNowAndNext(blocks, '10:00');
    expect(atEnd.activeBlock).toBeNull();
    expect(atEnd.nextBlock?.id).toBe('midday');
    expect(atEnd.nextStartsInMinutes).toBe(30);
  });

  it('prefers explicitly active blocks and clamps progressRatio outside scheduled bounds', () => {
    const withActive = [
      makeBlock({ id: 'early', startTime: '09:00', endTime: '10:00', title: 'Early', status: 'active' }),
      makeBlock({ id: 'later', startTime: '11:00', endTime: '12:00', title: 'Later' }),
    ];
    const before = resolveNowAndNext(withActive, '08:50');
    expect(before.activeBlock?.id).toBe('early');
    expect(before.progressRatio).toBe(0);
    expect(before.activeRemainingMinutes).toBe(70);

    const after = resolveNowAndNext(withActive, '10:15');
    expect(after.activeBlock?.id).toBe('early');
    expect(after.progressRatio).toBe(1);
    expect(after.activeRemainingMinutes).toBe(0);
    expect(after.nextBlock?.id).toBe('later');
  });

  it('returns null active and next after all blocks finish', () => {
    const result = resolveNowAndNext(blocks, '23:59');
    expect(result.activeBlock).toBeNull();
    expect(result.nextBlock).toBeNull();
    expect(result.activeRemainingMinutes).toBeNull();
    expect(result.nextStartsInMinutes).toBeNull();
    expect(result.progressRatio).toBeNull();
  });
});

describe('carryOverUnfinishedGoals', () => {
  it('carries only unfinished goals and skips completed or duplicate ids and titles', () => {
    const yesterday = [
      makeGoal({ id: 'g1', title: 'Finished', done: true }),
      makeGoal({ id: 'g2', title: 'Ship   PR-1', priority: 'high', notes: 'keep notes' }),
      makeGoal({ id: 'g3', title: 'Review docs' }),
      makeGoal({ id: 'g4', title: 'Already by id' }),
      makeGoal({ id: 'g5', title: 'Write tests' }),
    ];
    const today = [
      makeGoal({ id: 't1', title: 'ship pr-1' }),
      makeGoal({ id: 'g4', title: 'Renamed today' }),
    ];

    const first = carryOverUnfinishedGoals(yesterday, today, '2026-12-17T01:00:00.000Z');
    expect(first.map((goal) => goal.id)).toEqual(['t1', 'g4', 'g3', 'g5']);
    expect(first[2]?.createdAt).toBe('2026-12-17T01:00:00.000Z');

    const second = carryOverUnfinishedGoals(yesterday, first, '2026-12-17T02:00:00.000Z');
    expect(second).toEqual(first);
  });
});

describe('profile auto-switching and applyMutation', () => {
  const nowIso = '2026-12-17T02:00:00.000Z';

  it('switches profiles by day of week only when autoSwitchProfileByDay is enabled', () => {
    let state = applyMutation(
      createDefaultState(),
      { kind: 'update_settings', settings: { timezone: 'UTC' } },
      nowIso,
    );
    expect(resolveActiveProfileId(state, '2026-12-17')).toBe('workday');
    expect(resolveActiveProfileId(state, '2026-12-19')).toBe('weekend');
    expect(resolveActiveProfileId(state, '2026-12-20')).toBe('weekend');

    state = applyMutation(
      state,
      { kind: 'set_active_profile', profileId: 'workday', disableAutoSwitch: true },
      nowIso,
    );
    expect(state.autoSwitchProfileByDay).toBe(false);
    expect(resolveActiveProfileId(state, '2026-12-19')).toBe('workday');
  });

  it('manages persistent goals across days, status/priority updates, append mode, and dangling block goalId cleanup', () => {
    const makeId = makeSequenceIds();
    let state = createDefaultState();
    state = applyMutation(
      state,
      {
        kind: 'upsert_goal',
        goal: { title: 'Long-term ship', priority: 'high', targetDate: '2027-01-15' },
      },
      nowIso,
      makeId,
    );
    const goalId = state.goals[0]?.id;
    expect(goalId).toBe('goal_1');
    expect(state.goals[0]?.status).toBe('active');
    expect(state.goals[0]?.targetDate).toBe('2027-01-15');

    // Append smaller goals via set_goals replace: false without losing existing goal_1.
    state = applyMutation(
      state,
      {
        kind: 'set_goals',
        replace: false,
        goals: [
          { title: 'Sub-goal A', priority: 'medium' },
          { title: 'Sub-goal B', priority: 'low', status: 'future' },
        ],
      },
      nowIso,
      makeId,
    );
    expect(state.goals.map((g) => g.title)).toEqual(['Long-term ship', 'Sub-goal A', 'Sub-goal B']);
    expect(state.goals[2]?.status).toBe('future');

    // Push goal_1 to future, change priority, then mark done.
    state = applyMutation(
      state,
      { kind: 'set_goal_status', goalId: 'goal_1', status: 'future' },
      nowIso,
    );
    expect(state.goals[0]?.status).toBe('future');
    expect(state.goals[0]?.done).toBe(false);

    state = applyMutation(
      state,
      { kind: 'set_goal_priority', goalId: 'goal_1', priority: 'low' },
      nowIso,
    );
    expect(state.goals[0]?.priority).toBe('low');

    state = applyMutation(
      state,
      { kind: 'toggle_goal', goalId: 'goal_1' },
      nowIso,
    );
    expect(state.goals[0]?.done).toBe(true);
    expect(state.goals[0]?.status).toBe('done');
    expect(state.goals[0]?.completedAt).toBe(nowIso);

    // Link blocks across two dates, then delete goal_1 and confirm both days clear dangling goalId.
    state = applyMutation(
      state,
      {
        kind: 'upsert_block',
        date: '2026-12-16',
        block: { startTime: '09:00', endTime: '10:00', title: 'Linked Day 1', goalId: 'goal_1' },
      },
      nowIso,
      makeId,
    );
    state = applyMutation(
      state,
      {
        kind: 'upsert_block',
        date: '2026-12-17',
        block: { startTime: '11:00', endTime: '12:00', title: 'Linked Day 2', goalId: 'goal_1' },
      },
      nowIso,
      makeId,
    );
    expect(getOrCreateDayPlan(state, '2026-12-16').blocks[0]?.remindLeadMinutes).toBe(5);

    state = applyMutation(
      state,
      { kind: 'delete_goal', goalId: 'goal_1' },
      nowIso,
    );
    expect(state.goals.some((g) => g.id === 'goal_1')).toBe(false);
    expect(getOrCreateDayPlan(state, '2026-12-16').blocks[0]?.goalId).toBeNull();
    expect(getOrCreateDayPlan(state, '2026-12-17').blocks[0]?.goalId).toBeNull();
  });

  it('rejects invalid time ranges and missing IDs with typed SpaceDomainError codes', () => {
    const state = createDefaultState();

    const captureCode = (fn: () => unknown): string | undefined => {
      try {
        fn();
        return undefined;
      } catch (error) {
        expect(error).toBeInstanceOf(SpaceDomainError);
        return error instanceof SpaceDomainError ? error.code : undefined;
      }
    };

    expect(
      captureCode(() =>
        applyMutation(
          state,
          {
            kind: 'upsert_block',
            date: '2026-12-17',
            block: { startTime: '14:00', endTime: '14:00', title: 'Zero length' },
          },
          nowIso,
        ),
      ),
    ).toBe('INVALID_TIME_RANGE');

    expect(
      captureCode(() =>
        applyMutation(
          state,
          {
            kind: 'upsert_block',
            date: '2026-12-17',
            block: { startTime: '15:00', endTime: '14:00', title: 'Reversed' },
          },
          nowIso,
        ),
      ),
    ).toBe('INVALID_TIME_RANGE');

    expect(
      captureCode(() =>
        applyMutation(state, { kind: 'toggle_goal', date: '2026-12-17', goalId: 'missing' }, nowIso),
      ),
    ).toBe('NOT_FOUND');

    expect(
      captureCode(() =>
        applyMutation(
          state,
          { kind: 'set_block_status', date: '2026-12-17', blockId: 'missing', status: 'done' },
          nowIso,
        ),
      ),
    ).toBe('NOT_FOUND');

    expect(
      captureCode(() =>
        applyMutation(state, { kind: 'set_active_profile', profileId: 'missing' }, nowIso),
      ),
    ).toBe('NOT_FOUND');
  });

  it('updates and reorders widgets, deduplicates news links by URL, and updates settings', () => {
    const makeId = makeSequenceIds();
    let state = createDefaultState();

    state = applyMutation(
      state,
      { kind: 'update_widget', widgetId: 'news', enabled: false, span: 'half' },
      nowIso,
    );
    state = applyMutation(
      state,
      { kind: 'reorder_widgets', orderedIds: ['schedule', 'goals'] },
      nowIso,
    );
    const workday = state.profiles.find((profile) => profile.id === 'workday');
    expect(workday?.widgets.map((widget) => widget.id)).toEqual([
      'schedule',
      'goals',
      'clock_now',
      'weather',
      'calendar',
      'reminders',
      'news',
    ]);
    expect(workday?.widgets.map((widget) => widget.order)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(workday?.widgets.find((widget) => widget.id === 'news')).toEqual({
      id: 'news',
      enabled: false,
      order: 6,
      span: 'half',
    });

    const initialNewsCount = state.newsLinks.length;
    state = applyMutation(
      state,
      {
        kind: 'add_news_link',
        link: { name: 'BBC Updated', url: 'https://www.bbc.com/news' },
      },
      nowIso,
      makeId,
    );
    expect(state.newsLinks).toHaveLength(initialNewsCount);
    expect(state.newsLinks.find((link) => link.id === 'bbc-news')?.rssUrl).toBe(
      'https://feeds.bbci.co.uk/news/rss.xml',
    );

    state = applyMutation(
      state,
      { kind: 'update_settings', settings: { tempUnit: 'F', reminderLeadMinutes: 10 } },
      nowIso,
    );
    expect(state.settings.tempUnit).toBe('F');
    expect(state.settings.reminderLeadMinutes).toBe(10);
    expect(state.settings.locationName).toBe('London');
  });

  it('supports plan_day replace vs merge and idempotent delete', () => {
    const makeId = makeSequenceIds();
    let state = createDefaultState();
    state = applyMutation(
      state,
      {
        kind: 'plan_day',
        date: '2026-12-17',
        blocks: [
          { id: 'b2', startTime: '14:00', endTime: '15:00', title: 'Afternoon' },
          { id: 'b1', startTime: '09:00', endTime: '10:00', title: 'Morning' },
        ],
      },
      nowIso,
      makeId,
    );
    expect(getOrCreateDayPlan(state, '2026-12-17').blocks.map((block) => block.id)).toEqual([
      'b1',
      'b2',
    ]);

    state = applyMutation(
      state,
      {
        kind: 'plan_day',
        date: '2026-12-17',
        replace: false,
        blocks: [{ id: 'b3', startTime: '11:00', endTime: '12:00', title: 'Noon' }],
      },
      nowIso,
      makeId,
    );
    expect(getOrCreateDayPlan(state, '2026-12-17').blocks.map((block) => block.id)).toEqual([
      'b1',
      'b3',
      'b2',
    ]);

    const afterFirstDelete = applyMutation(
      state,
      { kind: 'delete_block', date: '2026-12-17', blockId: 'b3' },
      nowIso,
    );
    const afterSecondDelete = applyMutation(
      afterFirstDelete,
      { kind: 'delete_block', date: '2026-12-17', blockId: 'b3' },
      nowIso,
    );
    expect(afterSecondDelete).toBe(afterFirstDelete);
  });
});
