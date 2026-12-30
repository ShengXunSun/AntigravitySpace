// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import {
  DEFAULT_REMINDER_SETTINGS,
  ServerEventSchema,
  makeAutomationOccurrenceKey,
  makeBlockOccurrenceKey,
  makeCalendarOccurrenceKey,
  AutomationJobSchema,
} from '@antigravity-space/shared';
import { App } from '../src/App.js';
import { CalendarCard } from '../src/components/space/CalendarCard.js';
import { RemindersCard } from '../src/components/space/RemindersCard.js';
import { ScheduleCard } from '../src/components/space/ScheduleCard.js';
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

function createSpyVoice(): VoiceOutput & { enqueue: ReturnType<typeof vi.fn> } {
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

describe('Reminder UI and sync', () => {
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

  it('keeps inline Undo on in-app Stop reminders and emits space_dismiss_reminder on Keep reminding', () => {
    const voice = createSpyVoice();
    render(<App companionOptions={{ createVoiceOutput: () => voice }} />);
    const ws = MockWebSocket.instances[0]!;
    const key = '2026-12-18:gcal:raid:m30:2026-12-18T20:00:00Z';
    const occKey = makeCalendarOccurrenceKey('2026-12-18', 'raid', '2026-12-18T20:00:00Z');

    act(() => {
      ws.emit({
        kind: 'space_reminder_fired',
        key,
        occurrenceKey: occKey,
        source: 'calendar',
        eventTitle: 'WoW raid',
        minutesUntilStart: 30,
        remainingLeadMinutes: [15, 0],
        title: 'In 30 min: WoW raid',
        body: '20:00 to 22:00',
        firedAt: '2026-12-18T19:30:00Z',
        spokenText: '[cheerful, animated] ねぇねぇプロデューサー！あと30分でレイドだよ？',
        subtitle: 'プロデューサー, "WoW raid" starts in 30 minutes.',
        mood: 'happy',
        cue: 'glad',
        willSpeak: true,
      });
    });

    expect(voice.enqueue).toHaveBeenCalledTimes(1);
    expect(screen.getByText('In 30 min: WoW raid')).not.toBeNull();
    expect(screen.getByText('Next: 15m, at start')).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Stop reminders' }));
    expect(ws.sent.map((s) => JSON.parse(s))).toContainEqual({
      kind: 'space_set_reminder_muted',
      occurrenceKey: occKey,
      muted: true,
    });
    expect(screen.getByText('Future reminders stopped.')).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(ws.sent.map((s) => JSON.parse(s))).toContainEqual({
      kind: 'space_set_reminder_muted',
      occurrenceKey: occKey,
      muted: false,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Keep reminding' }));
    expect(screen.queryByText('In 30 min: WoW raid')).toBeNull();
    expect(ws.sent.map((s) => JSON.parse(s))).toContainEqual({
      kind: 'space_dismiss_reminder',
      key,
      occurrenceKey: occKey,
    });
  });

  it('keeps the in-app toast with Undo when Windows sends reason mute and drops late speech', () => {
    const voice = createSpyVoice();
    render(<App companionOptions={{ createVoiceOutput: () => voice }} />);
    const ws = MockWebSocket.instances[0]!;
    const key = '2026-12-18:gcal:raid:m30:2026-12-18T20:00:00Z';
    const occKey = makeCalendarOccurrenceKey('2026-12-18', 'raid', '2026-12-18T20:00:00Z');

    act(() => {
      ws.emit({
        kind: 'space_reminder_fired',
        key,
        occurrenceKey: occKey,
        remainingLeadMinutes: [15, 0],
        title: 'In 30 min: WoW raid',
        body: '20:00 to 22:00',
        firedAt: '2026-12-18T19:30:00Z',
        willSpeak: true,
        speechPending: true,
      });
    });
    expect(screen.getByText('In 30 min: WoW raid')).not.toBeNull();

    act(() => {
      ws.emit(
        ServerEventSchema.parse({
          kind: 'space_reminder_dismissed',
          key,
          occurrenceKey: occKey,
          reason: 'mute',
        }),
      );
      ws.emit(
        ServerEventSchema.parse({
          kind: 'space_reminder_state',
          settings: DEFAULT_REMINDER_SETTINGS,
          mutedKeys: [occKey],
        }),
      );
      ws.emit(
        ServerEventSchema.parse({
          kind: 'space_reminder_speech_ready',
          key,
          occurrenceKey: occKey,
          spokenText: '[cheerful] プロデューサー、あと30分だよ！',
          subtitle: 'Late muted subtitle',
          mood: 'happy',
          cue: 'glad',
          willSpeak: true,
        }),
      );
    });
    expect(screen.getByText('In 30 min: WoW raid')).not.toBeNull();
    expect(screen.getByText('Future reminders stopped.')).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Stop reminders' })).toBeNull();
    expect(voice.enqueue).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(ws.sent.map((s) => JSON.parse(s))).toContainEqual({
      kind: 'space_set_reminder_muted',
      occurrenceKey: occKey,
      muted: false,
    });
    expect(screen.getByRole('button', { name: 'Keep reminding' })).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Stop reminders' })).not.toBeNull();
  });

  it('removes the in-app toast immediately when Windows sends reason dismiss or open', () => {
    const voice = createSpyVoice();
    render(<App companionOptions={{ createVoiceOutput: () => voice }} />);
    const ws = MockWebSocket.instances[0]!;

    for (const reason of ['dismiss', 'open'] as const) {
      const key = `2026-12-18:gcal:${reason}:m30:2026-12-18T20:00:00Z`;
      const occKey = makeCalendarOccurrenceKey('2026-12-18', reason, '2026-12-18T20:00:00Z');
      act(() => {
        ws.emit({
          kind: 'space_reminder_fired',
          key,
          occurrenceKey: occKey,
          remainingLeadMinutes: [15, 0],
          title: `In 30 min: ${reason}`,
          body: '20:00 to 22:00',
          firedAt: '2026-12-18T19:30:00Z',
        });
      });
      expect(screen.getByText(`In 30 min: ${reason}`)).not.toBeNull();

      act(() => {
        ws.emit(
          ServerEventSchema.parse({
            kind: 'space_reminder_dismissed',
            key,
            occurrenceKey: occKey,
            reason,
          }),
        );
      });
      expect(screen.queryByText(`In 30 min: ${reason}`)).toBeNull();
    }
  });

  it('renders speechPending toast immediately, plays on space_reminder_speech_ready, and drops speech if dismissed first', () => {
    const voice = createSpyVoice();
    render(<App companionOptions={{ createVoiceOutput: () => voice }} />);
    const ws = MockWebSocket.instances[0]!;
    const occKey = makeCalendarOccurrenceKey('2026-12-18', 'raid', '2026-12-18T20:00:00Z');
    const key30 = '2026-12-18:gcal:raid:m30:2026-12-18T20:00:00Z';
    const key15 = '2026-12-18:gcal:raid:m15:2026-12-18T20:00:00Z';

    act(() => {
      ws.emit({
        kind: 'space_reminder_fired',
        key: key30,
        occurrenceKey: occKey,
        remainingLeadMinutes: [15, 0],
        title: 'In 30 min: WoW raid',
        body: '20:00 to 22:00',
        firedAt: '2026-12-18T19:30:00Z',
        willSpeak: true,
        speechPending: true,
      });
    });

    expect(screen.getByText('In 30 min: WoW raid')).not.toBeNull();
    expect(screen.getByText('20:00 to 22:00')).not.toBeNull();
    expect(voice.enqueue).not.toHaveBeenCalled();

    // Dismiss 30m before its speech arrives -> 30m speech must be dropped.
    fireEvent.click(screen.getByRole('button', { name: 'Keep reminding' }));
    act(() => {
      ws.emit(
        ServerEventSchema.parse({
          kind: 'space_reminder_speech_ready',
          key: key30,
          occurrenceKey: occKey,
          spokenText: '[cheerful] プロデューサー、あと30分だよ！',
          subtitle: 'Late 30m subtitle',
          mood: 'happy',
          cue: 'glad',
          willSpeak: true,
        }),
      );
    });
    expect(voice.enqueue).not.toHaveBeenCalled();

    // Later 15m checkpoint for the same occurrenceKey must still play when ready.
    act(() => {
      ws.emit({
        kind: 'space_reminder_fired',
        key: key15,
        occurrenceKey: occKey,
        remainingLeadMinutes: [0],
        title: 'In 15 min: WoW raid',
        body: '20:00 to 22:00',
        firedAt: '2026-12-18T19:45:00Z',
        willSpeak: true,
        speechPending: true,
      });
      ws.emit(
        ServerEventSchema.parse({
          kind: 'space_reminder_speech_ready',
          key: key15,
          occurrenceKey: occKey,
          spokenText: '[cheerful] プロデューサー、あと15分だよ！',
          subtitle: 'Fresh 15m subtitle',
          mood: 'happy',
          cue: 'glad',
          willSpeak: true,
        }),
      );
    });
    expect(voice.enqueue).toHaveBeenCalledTimes(1);
    expect(screen.getAllByText('Fresh 15m subtitle').length).toBeGreaterThan(0);
  });

  it('hides Stop reminders on final 0m reminder and keeps unvoiced nasr silent', () => {
    const voice = createSpyVoice();
    render(<App companionOptions={{ createVoiceOutput: () => voice }} />);
    const ws = MockWebSocket.instances[0]!;

    const nasrStateEvent = ServerEventSchema.parse({
      channel: 'companion',
      kind: 'companion_state',
      state: {
        card: {
          id: 'idol-nasr',
          idolId: 'nasr',
          voiceId: null,
          name: 'Neo Asari',
          description: '',
          personality: '',
          scenario: '',
          firstMessage: '',
          messageExample: '',
          systemPrompt: '',
          postHistoryInstructions: '',
          authorsNote: '',
          authorsNoteEnabled: false,
          updatedAt: '2026-12-18T00:00:00Z',
        },
        cards: [],
        persona: { name: 'プロデューサーくん', description: '', updatedAt: '2026-12-18T00:00:00Z' },
        memories: [],
        config: {
          recentFullFloors: 10,
          summaryLengthHint: 160,
          maxResumeTokens: 48000,
          cooldownTurns: 12,
          anchorRefreshInterval: 8,
          rotateAtContextRatio: 0.65,
          rotateEveryTurns: 40,
          lorebookTokenBudget: 2048,
          replyLanguage: 'ja_with_subtitle',
          subtitleLanguage: 'en',
          model: 'gemini-4-hydrogen',
          thoughtLevel: 'low',
        },
        liveState: { location: '', mood: 'neutral', outfit: '', summary: '' },
        activeSlotId: 'default',
        slots: [],
        turns: [],
        totalTurns: 0,
        turnsSinceRotation: 0,
        contextUsed: 0,
        contextSize: 1000,
        contextRatio: 0,
      },
    });

    act(() => {
      ws.emit(nasrStateEvent);
      ws.emit({
        kind: 'space_reminder_fired',
        key: '2026-12-18:gcal:raid:m0:2026-12-18T20:00:00Z',
        occurrenceKey: makeCalendarOccurrenceKey('2026-12-18', 'raid', '2026-12-18T20:00:00Z'),
        source: 'calendar',
        eventTitle: 'WoW raid',
        minutesUntilStart: 0,
        remainingLeadMinutes: [],
        title: 'Now: WoW raid',
        body: '20:00 to 22:00',
        firedAt: '2026-12-18T20:00:00Z',
        spokenText: '[excited, energetic] プロデューサーくん、お時間ですよー！',
        subtitle: 'プロデューサーくん, "WoW raid" is starting now.',
        mood: 'happy',
        cue: 'yaruki',
        willSpeak: true,
      });
    });

    expect(voice.enqueue).not.toHaveBeenCalled();
    expect(screen.getByText('Now: WoW raid')).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Stop reminders' })).toBeNull();
  });

  it('renders standalone RemindersCard without universal timing bar and edits per-item timings inline', () => {
    const onSave = vi.fn();
    const onMute = vi.fn();
    const onTest = vi.fn();
    const onUpdateBlockNotif = vi.fn();
    const onSetCalNotif = vi.fn();
    const onUpdateAutoNotif = vi.fn();
    const calKey = makeCalendarOccurrenceKey('2026-12-18', 'ev1', '2026-12-18T20:00:00Z');
    const blkKey = makeBlockOccurrenceKey('2026-12-18', 'blk1', '18:30');

    const autoWeekly = AutomationJobSchema.parse({
      id: 'auto-weekly-1',
      name: 'Weekly Goal Review',
      runner: 'gemini',
      cron: '0 17 * * 5',
      timezone: 'UTC',
      prompt: 'Review goals',
      enabled: true,
      nextRunAt: '2026-12-25T17:00:00Z',
    });
    const autoChar = AutomationJobSchema.parse({
      id: 'auto-char-1',
      name: 'Two-Hour Check-In',
      runner: 'character',
      cron: '0 */2 * * *',
      timezone: 'UTC',
      prompt: 'Say hi',
      enabled: true,
      nextRunAt: '2026-12-18T20:00:00Z',
    });
    const autoPaused = AutomationJobSchema.parse({
      id: 'auto-paused-1',
      name: 'Paused Digest',
      runner: 'gemini',
      cron: '0 9 * * *',
      timezone: 'UTC',
      prompt: 'Digest',
      enabled: false,
      nextRunAt: null,
    });
    const autoCharKey = makeAutomationOccurrenceKey(autoChar.id);

    const baseProps = {
      date: '2026-12-18',
      timezone: 'UTC',
      automations: [autoWeekly, autoChar, autoPaused],
      blocks: [
        {
          id: 'blk1',
          startTime: '18:30',
          endTime: '19:00',
          title: 'Prep notes',
          instruction: '',
          status: 'planned' as const,
          goalId: null,
          remindLeadMinutes: 10 as const,
          notification: { leadMinutes: [0] },
          triggerAgentCheckIn: false,
        },
        {
          id: 'blk-done',
          startTime: '10:00',
          endTime: '10:30',
          title: 'Finished task',
          instruction: '',
          status: 'done' as const,
          goalId: null,
          remindLeadMinutes: 10 as const,
          triggerAgentCheckIn: false,
        },
      ],
      events: [
        {
          id: 'ev1',
          summary: 'WoW raid',
          startIso: '2026-12-18T20:00:00Z',
          endIso: '2026-12-18T22:00:00Z',
          allDay: false,
          location: '',
          htmlLink: '',
        },
      ],
      settings: DEFAULT_REMINDER_SETTINGS,
      activeShortName: 'Asari-sensei',
      hasVoiceSample: false,
      onSaveSettings: onSave,
      onSetMuted: onMute,
      onUpdateBlockNotification: onUpdateBlockNotif,
      onSetCalendarNotification: onSetCalNotif,
      onUpdateAutomationNotification: onUpdateAutoNotif,
      onSendTest: onTest,
    };

    const { rerender } = render(<RemindersCard {...baseProps} mutedKeys={[]} />);

    expect(screen.getByText(/Asari-sensei has no voice sample/i)).not.toBeNull();
    expect(screen.getByText('Prep notes')).not.toBeNull();
    expect(screen.getByText('WoW raid')).not.toBeNull();
    expect(screen.queryByText('Finished task')).toBeNull();

    // Universal timing bar is removed.
    expect(screen.queryByText(/Remind before Calendar and Schedule items/i)).toBeNull();

    // Expand Schedule item timing editor right inside Notifications and add 10m.
    fireEvent.click(screen.getByRole('button', { name: 'Configure notification timing for Prep notes' }));
    fireEvent.click(screen.getByRole('button', { name: '10m' }));
    expect(onUpdateBlockNotif).toHaveBeenCalledWith(
      '2026-12-18',
      baseProps.blocks[0],
      { leadMinutes: [10, 0] },
    );

    // Expand Calendar item timing editor independently and add 15m.
    fireEvent.click(screen.getByRole('button', { name: 'Configure notification timing for WoW raid' }));
    fireEvent.click(screen.getByRole('button', { name: '15m' }));
    expect(onSetCalNotif).toHaveBeenCalledWith('ev1', '2026-12-18T20:00:00Z', {
      leadMinutes: [15, 0],
    });

    // Expand Automation timing editor and add 5m before.
    fireEvent.click(
      screen.getByRole('button', { name: 'Configure notification timing for Two-Hour Check-In' }),
    );
    fireEvent.click(screen.getByRole('button', { name: '5m before' }));
    expect(onUpdateAutoNotif).toHaveBeenCalledWith('auto-char-1', {
      notifyOnFinish: true,
      preRunLeadMinutes: [5],
      speakInCharacter: false,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Template only' }));
    expect(onSave).toHaveBeenCalledWith({ speechMode: 'template' });

    fireEvent.click(screen.getByRole('button', { name: 'Send test notification' }));
    expect(onTest).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByLabelText('Automations'));
    expect(onSave).toHaveBeenCalledWith({ automationsEnabled: false });

    expect(screen.getByText('Weekly Goal Review')).not.toBeNull();
    expect(screen.getByText('Two-Hour Check-In')).not.toBeNull();
    expect(screen.queryByText('Paused Digest')).toBeNull();
    expect(screen.queryByRole('button', { name: /pause|disable|delete/i })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Mute notifications for Two-Hour Check-In' }));
    expect(onMute).toHaveBeenCalledWith(autoCharKey, true);

    fireEvent.click(screen.getByRole('button', { name: 'Stop reminders for Prep notes' }));
    expect(onMute).toHaveBeenCalledWith(blkKey, true);

    fireEvent.click(screen.getByRole('button', { name: 'Stop reminders for WoW raid' }));
    expect(onMute).toHaveBeenCalledWith(calKey, true);

    rerender(<RemindersCard {...baseProps} mutedKeys={[calKey]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Resume reminders for WoW raid' }));
    expect(onMute).toHaveBeenCalledWith(calKey, false);

    const reactBox = screen.getByLabelText('React to schedule & goal actions') as HTMLInputElement;
    expect(reactBox.checked).toBe(true);
    expect(reactBox.disabled).toBe(false);
    fireEvent.click(reactBox);
    expect(onSave).toHaveBeenCalledWith({ scheduleReactionsEnabled: false });

    rerender(
      <RemindersCard
        {...baseProps}
        settings={{ ...DEFAULT_REMINDER_SETTINGS, enabled: false, scheduleReactionsEnabled: false }}
        mutedKeys={[]}
      />,
    );
    const popupBox = screen.getByRole('checkbox', { name: 'Windows pop-up' }) as HTMLInputElement;
    const speakBox = screen.getByRole('checkbox', {
      name: 'Speak in character',
    }) as HTMLInputElement;
    const reactBoxOff = screen.getByRole('checkbox', {
      name: 'React to schedule & goal actions',
    }) as HTMLInputElement;
    expect(popupBox.disabled).toBe(true);
    expect(speakBox.disabled).toBe(true);
    expect(reactBoxOff.disabled).toBe(false);
    fireEvent.click(reactBoxOff);
    expect(onSave).toHaveBeenCalledWith({ scheduleReactionsEnabled: true });
  });

  it('defaults new Schedule blocks to Now and lets Schedule and Calendar set independent timings', async () => {
    const onMutate = vi.fn().mockResolvedValue(true);
    render(
      <ScheduleCard
        date="2026-12-22"
        todayDate="2026-12-22"
        blocks={[]}
        goals={[]}
        conflicts={[]}
        defaultLeadMinutes={5}
        onMutate={onMutate}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Add block' }));
    fireEvent.change(screen.getByLabelText('Block title'), { target: { value: 'Lunch reminder' } });
    // Submit immediately without touching notification pills -> defaults to Now ([0]).
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    expect(onMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'upsert_block',
        block: expect.objectContaining({
          title: 'Lunch reminder',
          notification: { leadMinutes: [0] },
        }),
      }),
      '2026-12-22',
    );

    // Add a second block with extra pre-event pills (15m + 5m + Now).
    fireEvent.click(screen.getByRole('button', { name: 'Add block' }));
    fireEvent.change(screen.getByLabelText('Block title'), { target: { value: 'Deep focus' } });
    fireEvent.click(screen.getByRole('button', { name: '15m' }));
    fireEvent.click(screen.getByRole('button', { name: '5m' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    expect(onMutate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        kind: 'upsert_block',
        block: expect.objectContaining({
          title: 'Deep focus',
          notification: { leadMinutes: [15, 5, 0] },
        }),
      }),
      '2026-12-22',
    );

    cleanup();

    const onCreateCal = vi.fn();
    const onSetCalNotif = vi.fn();
    render(
      <CalendarCard
        date="2026-12-22"
        todayDate="2026-12-22"
        events={[
          {
            id: 'cal-1',
            summary: 'Dentist',
            startIso: '2026-12-22T15:00:00Z',
            endIso: '2026-12-22T16:00:00Z',
            allDay: false,
            location: 'Clinic',
            htmlLink: '',
          },
        ]}
        syncedAt="2026-12-22T08:00:00Z"
        timezone="UTC"
        conflicts={[]}
        blocks={[]}
        canSendMessage={true}
        onCreateCalendarEvent={onCreateCal}
        onSetCalendarNotification={onSetCalNotif}
        onOpenLink={vi.fn().mockResolvedValue(undefined)}
        onSyncCalendar={vi.fn()}
      />,
    );

    // Register a new calendar event independently with 30m + Now.
    fireEvent.click(screen.getByRole('button', { name: 'Add event' }));
    fireEvent.change(screen.getByLabelText('Event title'), { target: { value: 'Flight check-in' } });
    const calFormPicker = within(screen.getByRole('group', { name: 'Calendar event notifications' }));
    fireEvent.click(calFormPicker.getByRole('button', { name: '30m' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onCreateCal).toHaveBeenCalledWith(
      expect.objectContaining({
        date: '2026-12-22',
        summary: 'Flight check-in',
        allDay: false,
        notification: { leadMinutes: [30, 0] },
      }),
    );

    // Toggle Calendar event timings directly on the card row without clicking Edit.
    const dentistInline = within(screen.getByRole('group', { name: 'Notification timings for Dentist' }));
    fireEvent.click(dentistInline.getByRole('button', { name: '15m' }));
    expect(onSetCalNotif).toHaveBeenLastCalledWith('cal-1', '2026-12-22T15:00:00Z', {
      leadMinutes: [15, 0],
    });
    fireEvent.click(dentistInline.getByRole('button', { name: 'Now' }));
    expect(onSetCalNotif).toHaveBeenLastCalledWith('cal-1', '2026-12-22T15:00:00Z', {
      leadMinutes: [],
    });

    // Edit existing calendar event's notification via Edit form -> calls onSetCalendarNotification locally.
    fireEvent.click(screen.getByRole('button', { name: 'Edit Dentist' }));
    const calEditPicker = within(screen.getByRole('group', { name: 'Calendar event notifications' }));
    fireEvent.click(calEditPicker.getByRole('button', { name: '10m' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSetCalNotif).toHaveBeenLastCalledWith('cal-1', '2026-12-22T15:00:00Z', {
      leadMinutes: [10, 0],
    });
  });

  it('toggles Now/5m/10m/15m/30m directly on a Schedule block card without clicking Edit', () => {
    const onMutate = vi.fn().mockResolvedValue(true);
    render(
      <ScheduleCard
        date="2026-12-25"
        todayDate="2026-12-22"
        blocks={[
          {
            id: 'blk-train',
            startTime: '22:00',
            endTime: '22:30',
            title: 'Go to sleep for train',
            instruction: 'Catch the 8:00 AM train',
            status: 'planned',
            goalId: null,
            remindLeadMinutes: 5,
            notification: { leadMinutes: [0] },
            triggerAgentCheckIn: false,
          },
        ]}
        goals={[]}
        conflicts={[]}
        defaultLeadMinutes={5}
        onMutate={onMutate}
      />,
    );

    const inlineGroup = within(
      screen.getByRole('group', { name: 'Notification timings for Go to sleep for train' }),
    );
    expect(inlineGroup.getByRole('button', { name: 'Now' }).getAttribute('aria-pressed')).toBe('true');
    expect(inlineGroup.getByRole('button', { name: '5m' }).getAttribute('aria-pressed')).toBe('false');
    expect(inlineGroup.getByRole('button', { name: '10m' }).getAttribute('aria-pressed')).toBe('false');
    expect(inlineGroup.getByRole('button', { name: '15m' }).getAttribute('aria-pressed')).toBe('false');
    expect(inlineGroup.getByRole('button', { name: '30m' }).getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(inlineGroup.getByRole('button', { name: '15m' }));
    expect(onMutate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        kind: 'upsert_block',
        date: '2026-12-25',
        block: expect.objectContaining({
          id: 'blk-train',
          notification: { leadMinutes: [15, 0] },
        }),
      }),
      '2026-12-25',
    );
  });
});
