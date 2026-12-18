// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  DEFAULT_REMINDER_SETTINGS,
  ServerEventSchema,
  makeCalendarOccurrenceKey,
} from '@antigravity-space/shared';
import { App } from '../src/App.js';
import { CalendarCard } from '../src/components/space/CalendarCard.js';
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

describe('Calendar reminder UI', () => {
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

  it('shows Keep reminding, Stop reminders, Undo, and enqueues voice for voiced idols', () => {
    const voice = createSpyVoice();
    render(<App companionOptions={{ createVoiceOutput: () => voice }} />);
    const ws = MockWebSocket.instances[0]!;
    const occKey = makeCalendarOccurrenceKey('2026-12-18', 'raid', '2026-12-18T20:00:00Z');

    act(() => {
      ws.emit({
        kind: 'space_reminder_fired',
        key: '2026-12-18:gcal:raid:m30:2026-12-18T20:00:00Z',
        occurrenceKey: occKey,
        source: 'calendar',
        eventTitle: 'WoW raid',
        minutesUntilStart: 30,
        remainingLeadMinutes: [15, 0],
        title: 'In 30m: WoW raid',
        body: '20:00-22:00',
        firedAt: '2026-12-18T19:30:00Z',
        spokenText: '[cheerful, animated] ねぇねぇプロデューサー！あと30分でレイドだよ？',
        subtitle: 'プロデューサー, "WoW raid" starts in 30 minutes.',
        mood: 'happy',
        cue: 'glad',
        willSpeak: true,
      });
    });

    expect(voice.enqueue).toHaveBeenCalledTimes(1);
    expect(screen.getByText('In 30m: WoW raid')).not.toBeNull();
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
    expect(screen.queryByText('In 30m: WoW raid')).toBeNull();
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
    });

    act(() => {
      ws.emit({
        kind: 'space_reminder_fired',
        key: '2026-12-18:gcal:raid:m0:2026-12-18T20:00:00Z',
        occurrenceKey: makeCalendarOccurrenceKey('2026-12-18', 'raid', '2026-12-18T20:00:00Z'),
        source: 'calendar',
        eventTitle: 'WoW raid',
        minutesUntilStart: 0,
        remainingLeadMinutes: [],
        title: 'Now: WoW raid',
        body: '20:00-22:00',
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

  it('toggles CalendarCard reminder settings, test reminder, and per-event mute/resume', () => {
    const onSave = vi.fn();
    const onMute = vi.fn();
    const onTest = vi.fn();
    const occKey = makeCalendarOccurrenceKey('2026-12-18', 'ev1', '2026-12-18T20:00:00Z');

    const { rerender } = render(
      <CalendarCard
        date="2026-12-18"
        events={[
          {
            id: 'ev1',
            summary: 'WoW raid',
            startIso: '2026-12-18T20:00:00Z',
            endIso: '2026-12-18T22:00:00Z',
            allDay: false,
            location: '',
            htmlLink: '',
          },
        ]}
        syncedAt="2026-12-18T12:00:00Z"
        timezone="UTC"
        conflicts={[]}
        blocks={[]}
        canSendMessage
        reminderSettings={DEFAULT_REMINDER_SETTINGS}
        mutedReminderKeys={[]}
        activeShortName="Asari-sensei"
        hasVoiceSample={false}
        onSaveReminderSettings={onSave}
        onSetReminderMuted={onMute}
        onSendTestReminder={onTest}
        onOpenLink={async () => {}}
        onSyncCalendar={() => {}}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /^Reminders/i }));
    expect(screen.getByText(/Asari-sensei has no voice sample/i)).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '10m' }));
    expect(onSave).toHaveBeenCalledWith({ leadMinutes: [30, 15, 10, 0] });

    fireEvent.click(screen.getByRole('button', { name: 'Template only' }));
    expect(onSave).toHaveBeenCalledWith({ speechMode: 'template' });

    fireEvent.click(screen.getByRole('button', { name: 'Send test reminder' }));
    expect(onTest).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Stop reminders for WoW raid' }));
    expect(onMute).toHaveBeenCalledWith(occKey, true);

    rerender(
      <CalendarCard
        date="2026-12-18"
        events={[
          {
            id: 'ev1',
            summary: 'WoW raid',
            startIso: '2026-12-18T20:00:00Z',
            endIso: '2026-12-18T22:00:00Z',
            allDay: false,
            location: '',
            htmlLink: '',
          },
        ]}
        syncedAt="2026-12-18T12:00:00Z"
        timezone="UTC"
        conflicts={[]}
        blocks={[]}
        canSendMessage
        reminderSettings={DEFAULT_REMINDER_SETTINGS}
        mutedReminderKeys={[occKey]}
        onSaveReminderSettings={onSave}
        onSetReminderMuted={onMute}
        onSendTestReminder={onTest}
        onOpenLink={async () => {}}
        onSyncCalendar={() => {}}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Resume reminders for WoW raid' }));
    expect(onMute).toHaveBeenCalledWith(occKey, false);
  });
});
