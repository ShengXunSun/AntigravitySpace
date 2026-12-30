// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createInitialClockSnapshot, type ClockSnapshot } from '@antigravity-space/shared';
import { App } from '../src/App.js';
import { ClockCard } from '../src/components/space/ClockCard.js';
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

function createSpyVoice(): VoiceOutput {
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

describe('ClockCard and stage floating clock integration', () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
    localStorage.clear();
    vi.stubGlobal('WebSocket', MockWebSocket);
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('{}', { status: 404 }))),
    );
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => {});
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('defaults Countdown to Time up only, accepts custom H:M:S reminders, and switches cleanly to Stopwatch', () => {
    const onConfigureCountdown = vi.fn();
    const onControlCountdown = vi.fn();
    const onAddCountdownReminder = vi.fn();
    const onToggleCountdownReminder = vi.fn();
    const onRemoveCountdownReminder = vi.fn();
    const onConfigureStopwatch = vi.fn();
    const onControlStopwatch = vi.fn();
    const onAddStopwatchReminder = vi.fn();
    const onToggleStopwatchReminder = vi.fn();
    const onRemoveStopwatchReminder = vi.fn();

    const clock: ClockSnapshot = createInitialClockSnapshot(Date.parse('2026-12-24T12:00:00Z'));

    render(
      <ClockCard
        clock={clock}
        onConfigureCountdown={onConfigureCountdown}
        onControlCountdown={onControlCountdown}
        onAddCountdownReminder={onAddCountdownReminder}
        onToggleCountdownReminder={onToggleCountdownReminder}
        onRemoveCountdownReminder={onRemoveCountdownReminder}
        onConfigureStopwatch={onConfigureStopwatch}
        onControlStopwatch={onControlStopwatch}
        onAddStopwatchReminder={onAddStopwatchReminder}
        onToggleStopwatchReminder={onToggleStopwatchReminder}
        onRemoveStopwatchReminder={onRemoveStopwatchReminder}
      />,
    );

    // Default single reminder: Time up only.
    expect(screen.getByText('Time up')).not.toBeNull();
    expect(screen.getByTestId('countdown-digits').textContent).toBe('25:00');

    // Add a 5m 30s left reminder with a note.
    fireEvent.change(screen.getByLabelText('Countdown reminder minutes'), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText('Countdown reminder seconds'), { target: { value: '30' } });
    fireEvent.change(screen.getByLabelText('Countdown reminder note'), { target: { value: 'Check oven' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add reminder' }));
    expect(onAddCountdownReminder).toHaveBeenCalledWith(330, 'Check oven');

    // Rejects a reminder longer than the 25m duration.
    fireEvent.change(screen.getByLabelText('Countdown reminder minutes'), { target: { value: '30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add reminder' }));
    expect(screen.getByRole('alert').textContent).toMatch(/must be less than/i);

    // Start countdown.
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(onControlCountdown).toHaveBeenCalledWith('start');

    // Switch to Stopwatch tab and add a 15m preset milestone.
    fireEvent.click(screen.getByRole('tab', { name: 'Stopwatch' }));
    expect(screen.getByText('No stopwatch reminders set yet.')).not.toBeNull();
    fireEvent.change(screen.getByLabelText('Stopwatch reminder minutes'), { target: { value: '15' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add reminder' }));
    expect(onAddStopwatchReminder).toHaveBeenCalledWith(900, undefined);

    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(onControlStopwatch).toHaveBeenCalledWith('start');
  });

  it('opens Clock modal from rail or floating pill and shows live running timer chip on the stage', () => {
    render(<App companionOptions={{ createVoiceOutput: () => createSpyVoice() }} />);
    const ws = MockWebSocket.instances[0]!;
    const now = Date.now();

    act(() => {
      ws.emit({
        kind: 'clock_state',
        clock: {
          countdown: {
            label: 'Laundry',
            durationSec: 600,
            status: 'running',
            remainingMs: 300_000,
            endAtMs: now + 300_000,
            reminders: [
              { id: 'cd-60', atSec: 60, enabled: true, fired: false },
              { id: 'time-up', atSec: 0, enabled: true, fired: false },
            ],
          },
          stopwatch: {
            label: '',
            status: 'idle',
            accumulatedMs: 0,
            startedAtMs: null,
            laps: [],
            reminders: [],
          },
          serverNowMs: now,
        },
      });
    });

    // Live floating chip appears on the stage while modal is closed.
    const liveChip = screen.getByRole('button', { name: 'Open running countdown timer' });
    expect(liveChip.textContent).toContain('Laundry');

    // Clicking the live chip opens the Clock modal with Laundry timer shown.
    fireEvent.click(liveChip);
    expect(screen.getByLabelText('Countdown timer')).not.toBeNull();
    expect(screen.getByText('1m left')).not.toBeNull();
    expect(screen.getByText('Time up')).not.toBeNull();
  });

  it('preserves live elapsed and remaining time when closing and reopening the Clock modal later', () => {
    vi.useFakeTimers();
    const t0 = Date.parse('2026-12-24T15:00:00Z');
    vi.setSystemTime(t0);

    try {
      render(<App companionOptions={{ createVoiceOutput: () => createSpyVoice() }} />);
      const ws = MockWebSocket.instances[0]!;

      act(() => {
        ws.emit({
          kind: 'clock_state',
          clock: {
            countdown: {
              label: 'Oven',
              durationSec: 60,
              status: 'running',
              remainingMs: 60_000,
              endAtMs: t0 + 60_000,
              reminders: [{ id: 'time-up', atSec: 0, enabled: true, fired: false }],
            },
            stopwatch: {
              label: 'Cook',
              status: 'running',
              accumulatedMs: 0,
              startedAtMs: t0,
              laps: [],
              reminders: [],
            },
            serverNowMs: t0,
          },
        });
      });

      // Open Clock modal, then close it via X.
      fireEvent.click(screen.getByRole('button', { name: 'Clock' }));
      expect(screen.getByTestId('countdown-digits').textContent).toBe('01:00');
      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      expect(screen.queryByTestId('countdown-digits')).toBeNull();

      // Advance 25 seconds while modal is closed with NO new server clock_state broadcast.
      act(() => {
        vi.advanceTimersByTime(25_000);
      });

      // Reopen Clock modal: countdown must show 00:35 (not reset to 01:00) and stopwatch must show 00:25.0.
      fireEvent.click(screen.getByRole('button', { name: 'Clock' }));
      expect(screen.getByTestId('countdown-digits').textContent).toBe('00:35');

      fireEvent.click(screen.getByRole('tab', { name: 'Stopwatch' }));
      expect(screen.getByTestId('stopwatch-digits').textContent).toBe('00:25.0');
    } finally {
      vi.useRealTimers();
    }
  });
});
