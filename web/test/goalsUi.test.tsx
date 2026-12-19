// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ServerEventSchema } from '@antigravity-space/shared';
import type { DailyGoal } from '@daily-space/core/browser';
import { App } from '../src/App.js';
import { GoalsCard } from '../src/components/space/GoalsCard.js';
import type { VoiceOutput } from '../src/audio/VoiceOutput.js';
import { COMPANION_BUBBLE_AUTO_HIDE_MS } from '../src/hooks/useCompanion.js';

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

function createNoopVoice(): VoiceOutput & { enqueue: ReturnType<typeof vi.fn> } {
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

function makeGoal(overrides: Partial<DailyGoal> & Pick<DailyGoal, 'id' | 'title'>): DailyGoal {
  const status = overrides.status ?? (overrides.done ? 'done' : 'active');
  return {
    priority: 'medium',
    done: status === 'done',
    status,
    targetDate: null,
    notes: '',
    createdAt: '2026-12-19T00:00:00.000Z',
    completedAt: status === 'done' ? '2026-12-19T12:00:00.000Z' : null,
    updatedAt: '2026-12-19T00:00:00.000Z',
    ...overrides,
  };
}

describe('Persistent Goals board UI and celebrations', () => {
  beforeEach(() => {
    vi.useFakeTimers();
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
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('switches Active, Future, and Done tabs, changes priority inline, pushes to future, and highlights goal on Done', async () => {
    const onMutate = vi.fn().mockResolvedValue(true);
    const goals: DailyGoal[] = [
      makeGoal({
        id: 'g1',
        title: 'Finish TTS setup',
        priority: 'high',
        status: 'active',
        targetDate: '2026-12-25',
      }),
      makeGoal({
        id: 'g2',
        title: 'Android companion',
        priority: 'low',
        status: 'future',
      }),
      makeGoal({
        id: 'g3',
        title: 'Ship v2.4',
        priority: 'medium',
        status: 'done',
      }),
    ];

    render(
      <GoalsCard
        date="2026-12-19"
        goals={goals}
        blocks={[]}
        onMutate={onMutate}
      />,
    );

    // No obsolete Carry over yesterday button.
    expect(screen.queryByText(/Carry over yesterday/i)).toBeNull();

    // Active tab shows g1 with prominent green Done button and Push to future.
    expect(screen.getByText('Finish TTS setup')).not.toBeNull();
    expect(screen.getByText('2026-12-25')).not.toBeNull();
    expect(screen.queryByText('Android companion')).toBeNull();

    // Inline priority dropdown emits set_goal_priority immediately.
    const prioSelect = screen.getByLabelText('Priority for Finish TTS setup') as HTMLSelectElement;
    expect(prioSelect.value).toBe('high');
    fireEvent.change(prioSelect, { target: { value: 'low' } });
    expect(onMutate).toHaveBeenCalledWith({
      kind: 'set_goal_priority',
      goalId: 'g1',
      priority: 'low',
    });

    // Push to future emits set_goal_status('future').
    fireEvent.click(screen.getByRole('button', { name: 'Push to future' }));
    expect(onMutate).toHaveBeenCalledWith({
      kind: 'set_goal_status',
      goalId: 'g1',
      status: 'future',
    });

    // Prominent green Done button emits set_goal_status('done') and renders completion highlight banner.
    const doneBtn = screen.getByRole('button', { name: 'Mark "Finish TTS setup" done' });
    expect(doneBtn.className).toContain('ds-goal-done-btn');
    await act(async () => {
      fireEvent.click(doneBtn);
    });
    expect(onMutate).toHaveBeenCalledWith({
      kind: 'set_goal_status',
      goalId: 'g1',
      status: 'done',
    });
    expect(screen.getByText(/Completed/i)).not.toBeNull();

    // Switch to Future tab and verify Activate button.
    fireEvent.click(screen.getByRole('tab', { name: /Future/i }));
    expect(screen.getByText('Android companion')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Activate' }));
    expect(onMutate).toHaveBeenCalledWith({
      kind: 'set_goal_status',
      goalId: 'g2',
      status: 'active',
    });

    // Switch to Done tab and verify Reopen button.
    fireEvent.click(screen.getByRole('tab', { name: /Done/i }));
    expect(screen.getByText('Ship v2.4')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Reopen' }));
    expect(onMutate).toHaveBeenCalledWith({
      kind: 'set_goal_status',
      goalId: 'g3',
      status: 'active',
    });
  });

  it('triggers CelebrationBurst and accented Goal Done card above open Goals modal, and shows Future reaction without burst', () => {
    const voice = createNoopVoice();
    render(<App companionOptions={{ createVoiceOutput: () => voice }} />);
    const ws = MockWebSocket.instances[0]!;

    // Open Goals modal.
    fireEvent.click(screen.getByRole('button', { name: 'Goals' }));
    expect(screen.getByRole('dialog', { name: 'Goals' })).not.toBeNull();

    // Emit goal_done celebration reaction.
    act(() => {
      ws.emit(
        ServerEventSchema.parse({
          kind: 'companion_reaction',
          id: 'goal-react:g1:1',
          source: 'goal_action',
          action: 'goal_done',
          goalId: 'g1',
          goalTitle: 'Finish TTS setup',
          celebrate: true,
          spokenText: '[excited, energetic] やったねプロデューサー！目標達成おめでとう！！',
          subtitle: 'You did it, プロデューサー! Congrats on Finish TTS setup!',
          mood: 'happy',
          cue: 'clap',
          willSpeak: true,
          createdAt: '2026-12-19T15:00:00Z',
        }),
      );
    });

    expect(screen.getByTestId('celebration-burst')).not.toBeNull();
    expect(screen.getByText('Goal Done!')).not.toBeNull();
    const celebCard = screen
      .getByRole('button', { name: 'Dismiss character reaction' })
      .closest('.stage-toast--celebration');
    expect(celebCard).not.toBeNull();
    expect(screen.getByRole('dialog', { name: 'Goals' })).not.toBeNull();
    expect(voice.enqueue).toHaveBeenCalledTimes(1);

    // Burst clears after 2.4s while card stays until bubbleAutoHideMs.
    act(() => {
      vi.advanceTimersByTime(2500);
    });
    expect(screen.queryByTestId('celebration-burst')).toBeNull();
    expect(screen.getByText('Goal Done!')).not.toBeNull();

    act(() => {
      vi.advanceTimersByTime(COMPANION_BUBBLE_AUTO_HIDE_MS);
    });
    expect(screen.queryByText('Goal Done!')).toBeNull();

    // goal_future shows Future badge WITHOUT triggering CelebrationBurst.
    act(() => {
      ws.emit(
        ServerEventSchema.parse({
          kind: 'companion_reaction',
          id: 'goal-react:g2:2',
          source: 'goal_action',
          action: 'goal_future',
          goalId: 'g2',
          goalTitle: 'Android companion',
          celebrate: false,
          spokenText: '[warm, gentle] おっけープロデューサー、未来リストにしまっておくね！',
          subtitle: 'Saved Android companion in Future!',
          mood: 'neutral',
          cue: 'anshin',
          willSpeak: false,
          createdAt: '2026-12-19T15:05:00Z',
        }),
      );
    });
    expect(screen.queryByTestId('celebration-burst')).toBeNull();
    expect(screen.getByText('Future')).not.toBeNull();
  });
});
