// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import {
  DEFAULT_REMINDER_SETTINGS,
  ServerEventSchema,
  type WorkspaceStatus,
} from '@antigravity-space/shared';
import { createDefaultState, type SpaceRangeDay, type SpaceSnapshot } from '@daily-space/core/browser';
import { App } from '../src/App.js';
import type { VoiceOutput } from '../src/audio/VoiceOutput.js';

class MockWebSocket {
  public static readonly OPEN = 1;
  public static readonly CLOSED = 3;
  public static instances: MockWebSocket[] = [];
  public readyState = MockWebSocket.OPEN;
  public onopen: (() => void) | null = null;
  public onclose: (() => void) | null = null;
  public onmessage: ((ev: { data: string }) => void) | null = null;
  public sent: string[] = [];

  public constructor(public readonly url: string) {
    MockWebSocket.instances.push(this);
  }

  public send(data: string): void {
    this.sent.push(data);
  }

  public close(): void {
    this.readyState = MockWebSocket.CLOSED;
  }

  public emit(payload: unknown): void {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }
}

function createNoopVoice(): VoiceOutput {
  return {
    enqueue: vi.fn(),
    updateSettings: vi.fn(),
    interrupt: vi.fn(),
    isBusy: () => false,
    onStart: () => () => {},
    onMouthFrame: () => () => {},
    onIdle: () => () => {},
    dispose: vi.fn(),
  };
}

function makeDay(date: string, overrides?: Partial<SpaceRangeDay['plan']>): SpaceRangeDay {
  return {
    date,
    plan: {
      date,
      goals: [],
      blocks: [],
      calendarEvents: [],
      calendarSyncedAt: null,
      ...overrides,
    },
    conflicts: [],
  };
}

function makeSnapshot(todayDate: string, todayDay: SpaceRangeDay): SpaceSnapshot {
  const defaults = createDefaultState();
  return {
    generatedAt: `${todayDate}T09:00:00.000Z`,
    date: todayDate,
    todayDate,
    activeProfile: defaults.profiles[0]!,
    profiles: defaults.profiles,
    autoSwitchProfileByDay: true,
    settings: { ...defaults.settings, timezone: 'UTC' },
    goals: [],
    plan: todayDay.plan,
    nowAndNext: {
      currentTime: '09:00',
      activeBlock: null,
      nextBlock: null,
      activeRemainingMinutes: null,
      nextStartsInMinutes: null,
      progressRatio: null,
    },
    conflicts: [],
    weather: null,
    newsLinks: [],
    headlines: [],
    newsFetchedAt: null,
  };
}

const CONNECTED_WORKSPACE: WorkspaceStatus = {
  hasOAuthClient: true,
  clientIdPreview: '1234',
  accountEmail: 'user@example.com',
  oauthInProgress: false,
  authUrl: '',
  lastError: '',
  services: [
    {
      id: 'gcalendar',
      name: 'Google Calendar',
      description: 'Read and create events',
      connected: true,
      email: 'user@example.com',
      scopes: [],
    },
  ],
};

describe('Independent Schedule and Calendar Day/Week/Month navigation', () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
    localStorage.clear();
    vi.stubGlobal('WebSocket', MockWebSocket);
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('{}', { status: 404 }))),
    );
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) =>
      window.setTimeout(() => cb(performance.now()), 0),
    );
    vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id));
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('keeps Schedule and Calendar dates independent, anchors Notifications to Today, supports Day/Week/Month views, syncs ranges, and moves blocks across dates', async () => {
    render(<App companionOptions={{ createVoiceOutput: () => createNoopVoice() }} />);
    const ws = MockWebSocket.instances[0]!;

    const today = '2026-12-21'; // Monday
    const tomorrow = '2026-12-22'; // Tuesday
    const wednesday = '2026-12-23'; // Wednesday
    const todayDay = makeDay(today, {
      blocks: [
        {
          id: 'blk-today',
          startTime: '10:00',
          endTime: '11:00',
          title: 'Monday Planning',
          instruction: 'Review priorities',
          status: 'planned',
          goalId: null,
          remindLeadMinutes: 5,
          triggerAgentCheckIn: false,
        },
      ],
      calendarEvents: [
        {
          id: 'ev-today',
          summary: 'Today Standup',
          startIso: '2026-12-21T14:00:00.000Z',
          endIso: '2026-12-21T14:30:00.000Z',
          allDay: false,
          location: 'Room A',
          htmlLink: '',
        },
      ],
      calendarSyncedAt: '2026-12-21T08:30:00.000Z',
    });
    const tomorrowDay = makeDay(tomorrow, {
      blocks: [
        {
          id: 'blk-tmrw',
          startTime: '13:00',
          endTime: '14:00',
          title: 'Tomorrow Deep Work',
          instruction: 'Build multi-day view',
          status: 'planned',
          goalId: null,
          remindLeadMinutes: 5,
          triggerAgentCheckIn: false,
        },
      ],
      calendarEvents: [
        {
          id: 'ev-tmrw',
          summary: 'Tomorrow Release Sync',
          startIso: '2026-12-22T15:00:00.000Z',
          endIso: '2026-12-22T16:00:00.000Z',
          allDay: false,
          location: '',
          htmlLink: '',
        },
      ],
      calendarSyncedAt: '2026-12-21T08:30:00.000Z',
    });
    const wednesdayDay = makeDay(wednesday, {
      blocks: [],
      calendarEvents: [],
      calendarSyncedAt: '2026-12-21T08:30:00.000Z',
    });

    act(() => {
      ws.emit(ServerEventSchema.parse({ kind: 'workspace_updated', workspace: CONNECTED_WORKSPACE }));
      ws.emit(
        ServerEventSchema.parse({
          kind: 'space_reminder_state',
          settings: DEFAULT_REMINDER_SETTINGS,
          mutedKeys: [],
        }),
      );
      ws.emit(ServerEventSchema.parse({ kind: 'space_updated', snapshot: makeSnapshot(today, todayDay) }));
      ws.emit(
        ServerEventSchema.parse({
          kind: 'space_range_updated',
          range: {
            generatedAt: '2026-12-21T09:00:00.000Z',
            startDate: today,
            endDate: '2026-12-27',
            todayDate: today,
            timezone: 'UTC',
            days: [
              todayDay,
              tomorrowDay,
              wednesdayDay,
              makeDay('2026-12-24'),
              makeDay('2026-12-25'),
              makeDay('2026-12-26'),
              makeDay('2026-12-27'),
            ],
          },
        }),
      );
    });

    // 1. Open Schedule -> defaults to Day view on Today, switch to Tomorrow.
    fireEvent.click(screen.getByRole('button', { name: 'Schedule' }));
    const schedDialog = screen.getByRole('dialog', { name: 'Schedule' });
    expect(within(schedDialog).getByRole('tab', { name: 'Day' }).getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(within(schedDialog).getByText('Monday Planning')).not.toBeNull();

    fireEvent.click(within(schedDialog).getByRole('button', { name: 'Tomorrow' }));
    expect(within(schedDialog).getByText('Tomorrow Deep Work')).not.toBeNull();
    expect(within(schedDialog).queryByText('Monday Planning')).toBeNull();

    // Switch Schedule to Week view (Monday-to-Sunday) -> shows both Monday & Tuesday blocks.
    fireEvent.click(within(schedDialog).getByRole('tab', { name: 'Week' }));
    expect(within(schedDialog).getByText('Monday Planning')).not.toBeNull();
    expect(within(schedDialog).getByText('Tomorrow Deep Work')).not.toBeNull();

    // Switch Schedule to Month grid view -> starts on Monday ('Mon' first) and requests full month range.
    ws.sent = [];
    fireEvent.click(within(schedDialog).getByRole('tab', { name: 'Month' }));
    expect(within(schedDialog).getByRole('grid', { name: 'Monthly schedule grid' })).not.toBeNull();
    const weekdayEls = schedDialog.querySelectorAll('.ds-month-weekday');
    expect(Array.from(weekdayEls).map((el) => el.textContent)).toEqual([
      'Mon',
      'Tue',
      'Wed',
      'Thu',
      'Fri',
      'Sat',
      'Sun',
    ]);
    const sentRangeCmd = ws.sent
      .map((s) => JSON.parse(s) as { kind: string; startDate?: string; endDate?: string })
      .find((c) => c.kind === 'space_get_range');
    expect(sentRangeCmd).toEqual({
      kind: 'space_get_range',
      startDate: '2026-11-30',
      endDate: '2027-01-03',
    });

    // Edit Tomorrow Deep Work and move its date to 2026-12-23 -> emits upsert_block with targetDate.
    ws.sent = [];
    fireEvent.click(within(schedDialog).getByRole('button', { name: 'Edit Tomorrow Deep Work' }));
    const dateInput = within(schedDialog).getByLabelText('Date') as HTMLInputElement;
    expect(dateInput.value).toBe(tomorrow);
    fireEvent.change(dateInput, { target: { value: wednesday } });
    fireEvent.click(within(schedDialog).getByRole('button', { name: 'Save' }));
    const moveCmd = ws.sent
      .map((s) => JSON.parse(s) as { kind: string; mutation?: Record<string, unknown> })
      .find((c) => c.kind === 'space_mutate');
    expect(moveCmd?.mutation).toMatchObject({
      kind: 'upsert_block',
      date: tomorrow,
      targetDate: wednesday,
      block: { id: 'blk-tmrw', title: 'Tomorrow Deep Work' },
    });

    // Close Schedule modal.
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    // 2. Open Calendar -> MUST STILL be on Today (independent from Schedule which is on Tomorrow!).
    fireEvent.click(screen.getByRole('button', { name: /Calendar/ }));
    const calDialog = screen.getByRole('dialog', { name: 'Calendar' });
    expect(within(calDialog).getByRole('tab', { name: 'Day' }).getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(within(calDialog).getByText('Today Standup')).not.toBeNull();
    expect(within(calDialog).queryByText('Tomorrow Release Sync')).toBeNull();

    // Switch Calendar to Week view and click Sync week -> emits space_sync_calendar_range.
    ws.sent = [];
    fireEvent.click(within(calDialog).getByRole('tab', { name: 'Week' }));
    expect(within(calDialog).getByText('Today Standup')).not.toBeNull();
    expect(within(calDialog).getByText('Tomorrow Release Sync')).not.toBeNull();
    fireEvent.click(within(calDialog).getByRole('button', { name: 'Sync week' }));
    expect(ws.sent.map((s) => JSON.parse(s))).toContainEqual({
      kind: 'space_sync_calendar_range',
      startDate: '2026-12-21',
      endDate: '2026-12-27',
    });

    // Switch Calendar to Month view -> click jump picker and pick January 2027.
    fireEvent.click(within(calDialog).getByRole('tab', { name: 'Month' }));
    fireEvent.click(within(calDialog).getByTitle('Jump to another day, month, or year'));
    fireEvent.change(within(calDialog).getByLabelText('Select year'), {
      target: { value: '2027' },
    });
    fireEvent.change(within(calDialog).getByLabelText('Select month'), {
      target: { value: '1' },
    });
    expect(within(calDialog).getByText('January 2027')).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    // 3. Open Notifications -> strictly anchored to Today (Monday Planning + Today Standup), never Tomorrow or Jan 2027.
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    const notifDialog = screen.getByRole('dialog', { name: 'Notifications' });
    expect(within(notifDialog).getByText('Monday Planning')).not.toBeNull();
    expect(within(notifDialog).getByText('Today Standup')).not.toBeNull();
    expect(within(notifDialog).queryByText('Tomorrow Deep Work')).toBeNull();
    expect(within(notifDialog).queryByText('Tomorrow Release Sync')).toBeNull();
  });

  it('renders Simplified Chinese labels for Day/Week/Month switcher, Monday-first headers, and sync controls', () => {
    localStorage.setItem(
      'antigravity-space-settings-v2',
      JSON.stringify({ stage: { language: 'zh' } }),
    );
    render(<App companionOptions={{ createVoiceOutput: () => createNoopVoice() }} />);
    const ws = MockWebSocket.instances[0]!;
    const today = '2026-12-21';
    act(() => {
      ws.emit(ServerEventSchema.parse({ kind: 'workspace_updated', workspace: CONNECTED_WORKSPACE }));
      ws.emit(
        ServerEventSchema.parse({
          kind: 'space_updated',
          snapshot: makeSnapshot(today, makeDay(today)),
        }),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: '日历' }));
    const calDialog = screen.getByRole('dialog', { name: '日历' });
    expect(within(calDialog).getByRole('tab', { name: '日' })).not.toBeNull();
    expect(within(calDialog).getByRole('tab', { name: '周' })).not.toBeNull();
    expect(within(calDialog).getByRole('tab', { name: '月' })).not.toBeNull();
    expect(within(calDialog).getByRole('button', { name: '明天' })).not.toBeNull();
    expect(within(calDialog).getByRole('button', { name: '同步当日' })).not.toBeNull();

    fireEvent.click(within(calDialog).getByRole('tab', { name: '月' }));
    expect(within(calDialog).getByRole('button', { name: '同步本月' })).not.toBeNull();
    const zhWeekdays = Array.from(calDialog.querySelectorAll('.ds-month-weekday')).map(
      (el) => el.textContent,
    );
    expect(zhWeekdays).toEqual(['一', '二', '三', '四', '五', '六', '日']);
  });
});
