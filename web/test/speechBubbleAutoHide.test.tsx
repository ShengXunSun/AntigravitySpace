// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ServerEventSchema } from '@antigravity-space/shared';
import { App } from '../src/App.js';
import type { VoiceOutput } from '../src/audio/VoiceOutput.js';
import type { AvatarAdapter, AvatarClickZone } from '../src/avatar/AvatarAdapter.js';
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

interface ControllableVoice {
  readonly voice: VoiceOutput;
  readonly enqueueSpy: ReturnType<typeof vi.fn>;
  finish(): void;
}

function createControllableVoice(speaks = true): ControllableVoice {
  let busy = false;
  const startListeners = new Set<() => void>();
  const idleListeners = new Set<() => void>();
  const enqueueSpy = vi.fn();

  const voice: VoiceOutput = {
    enqueue(utterance) {
      enqueueSpy(utterance);
      if (!speaks) return;
      const text = typeof utterance === 'string' ? utterance.trim() : utterance.text.trim();
      if (!text) return;
      if (!busy) {
        busy = true;
        for (const cb of startListeners) cb();
      }
    },
    updateSettings: vi.fn(),
    interrupt() {
      if (busy) {
        busy = false;
        for (const cb of idleListeners) cb();
      }
    },
    isBusy: () => busy,
    onStart(cb) {
      startListeners.add(cb);
      return () => startListeners.delete(cb);
    },
    onMouthFrame: () => () => {},
    onIdle(cb) {
      idleListeners.add(cb);
      return () => idleListeners.delete(cb);
    },
    dispose() {
      voice.interrupt();
    },
  };

  return {
    voice,
    enqueueSpy,
    finish() {
      if (!busy) return;
      busy = false;
      for (const cb of idleListeners) cb();
    },
  };
}

function makeCompanionStateEvent(turns: ReadonlyArray<{
  readonly turnId: string;
  readonly userText: string;
  readonly spokenText: string;
  readonly displayText: string;
}>) {
  const card = {
    id: 'kotone-default',
    name: 'Fujita Kotone',
    idolId: 'fktn',
    voiceId: 'kotone',
    description: '',
    personality: '',
    scenario: '',
    firstMessage: 'おはよう！',
    messageExample: '',
    systemPrompt: '',
    postHistoryInstructions: '',
    authorsNote: '',
    authorsNoteEnabled: false,
    updatedAt: new Date(0).toISOString(),
  };
  return ServerEventSchema.parse({
    channel: 'companion',
    kind: 'companion_state',
    state: {
      card,
      cards: [card],
      persona: { name: 'プロデューサー', description: '', updatedAt: new Date(0).toISOString() },
      memories: [],
      config: {
        recentFullFloors: 10,
        summaryLengthHint: 160,
        maxResumeTokens: 48_000,
        cooldownTurns: 12,
        anchorRefreshInterval: 8,
        rotateAtContextRatio: 0.65,
        rotateEveryTurns: 40,
        lorebookTokenBudget: 2048,
        replyLanguage: 'ja_with_subtitle',
        subtitleLanguage: 'en',
      },
      liveState: { location: 'Cozy Dorm Room', mood: 'neutral', outfit: '', summary: '' },
      activeSlotId: 'default',
      slots: [],
      turns: turns.map((t, index) => ({
        index: index + 1,
        turnId: t.turnId,
        createdAt: new Date(0).toISOString(),
        userName: 'プロデューサー',
        userMessage: t.userText,
        spokenText: t.spokenText,
        displayText: t.displayText,
        mood: 'happy' as const,
      })),
      totalTurns: turns.length,
      turnsSinceRotation: 0,
      contextUsed: 0,
      contextSize: 1000,
      contextRatio: 0,
    },
  });
}

function makeAdapterHarness() {
  let clickZoneHandler: ((zone: AvatarClickZone) => void) | null = null;
  const create3dAdapter = (): AvatarAdapter => ({
    mount: vi.fn(),
    setImageSource: vi.fn(),
    setTransform: vi.fn(),
    setMood: vi.fn(),
    setMouth: vi.fn(),
    setPointerTarget: vi.fn(),
    setClickHandler: vi.fn(),
    setClickZoneHandler: (cb) => {
      clickZoneHandler = cb;
    },
    setStatusHandler: vi.fn(),
    setCatalogHandler: vi.fn(),
    playCue: vi.fn(),
    setLighting: vi.fn(),
    setCharacter: vi.fn(),
    setTalking: vi.fn(),
    dispose: vi.fn(),
  });
  return {
    create3dAdapter,
    clickZone: (zone: AvatarClickZone) => clickZoneHandler?.(zone),
  };
}

describe('SpeechBubble auto-hide after audio finishes', () => {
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

  it('keeps a voiced reply open while thinking and speaking, closes it after the post-audio delay, and ignores later same-scope companion_state', () => {
    const audio = createControllableVoice(true);
    const adapter = makeAdapterHarness();
    render(
      <App
        companionOptions={{ createVoiceOutput: () => audio.voice }}
        create3dAdapter={adapter.create3dAdapter}
      />,
    );
    const ws = MockWebSocket.instances[0]!;

    // Seed an existing turn and let the initial bubble finish auto-hiding.
    act(() => {
      ws.emit(makeCompanionStateEvent([]));
    });
    expect(screen.getByTestId('speech-bubble').textContent).toContain('おはよう！');

    // Submit a prompt to enter thinking phase.
    const input = screen.getByPlaceholderText(/Talk to /i);
    fireEvent.change(input, { target: { value: 'Hello Kotone' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByTestId('speech-bubble').textContent).toContain('Thinking...');

    // Stays open well past the delay while thinking.
    act(() => {
      vi.advanceTimersByTime(COMPANION_BUBBLE_AUTO_HIDE_MS * 3);
    });
    expect(screen.getByTestId('speech-bubble')).not.toBeNull();

    // Utterance begins speaking and turn completes while audio is still playing.
    act(() => {
      ws.emit({
        channel: 'companion',
        kind: 'companion_display_delta',
        turnId: 't-1',
        text: 'Good evening, Producer!',
      });
      ws.emit({
        channel: 'companion',
        kind: 'companion_speakable_utterance',
        turnId: 't-1',
        text: '[cheerful]こんばんは、プロデューサー！',
        mood: 'happy',
      });
      ws.emit({
        channel: 'companion',
        kind: 'companion_turn_complete',
        turnId: 't-1',
        stopReason: 'end_turn',
        spokenText: '[cheerful]こんばんは、プロデューサー！',
        displayText: 'Good evening, Producer!',
      });
    });
    expect(screen.getByTestId('speech-bubble').textContent).toContain('こんばんは、プロデューサー！');

    // Still open while audio plays longer than the hide delay.
    act(() => {
      vi.advanceTimersByTime(COMPANION_BUBBLE_AUTO_HIDE_MS * 2);
    });
    expect(screen.getByTestId('speech-bubble')).not.toBeNull();

    // Audio finishes: wait 1ms less than delay -> still visible; 1ms more -> closed.
    act(() => {
      audio.finish();
    });
    act(() => {
      vi.advanceTimersByTime(COMPANION_BUBBLE_AUTO_HIDE_MS - 1);
    });
    expect(screen.getByTestId('speech-bubble')).not.toBeNull();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByTestId('speech-bubble')).toBeNull();

    // A later companion_state refresh for the same character/slot must not resurrect it.
    act(() => {
      ws.emit(
        makeCompanionStateEvent([
          {
            turnId: 't-1',
            userText: 'Hello Kotone',
            spokenText: '[cheerful]こんばんは、プロデューサー！',
            displayText: 'Good evening, Producer!',
          },
        ]),
      );
    });
    expect(screen.queryByTestId('speech-bubble')).toBeNull();
  });

  it('waits across a multi-utterance streaming turn until both companion_turn_complete and final audio finish', () => {
    const audio = createControllableVoice(true);
    const adapter = makeAdapterHarness();
    render(
      <App
        companionOptions={{ createVoiceOutput: () => audio.voice }}
        create3dAdapter={adapter.create3dAdapter}
      />,
    );
    const ws = MockWebSocket.instances[0]!;

    act(() => {
      ws.emit({
        channel: 'companion',
        kind: 'companion_speakable_utterance',
        turnId: 't-2',
        text: '一つ目だよ！',
        mood: 'happy',
      });
    });

    // First clip finishes while the turn is still streaming (no companion_turn_complete yet).
    act(() => {
      audio.finish();
    });
    act(() => {
      vi.advanceTimersByTime(COMPANION_BUBBLE_AUTO_HIDE_MS * 2);
    });
    expect(screen.getByTestId('speech-bubble')).not.toBeNull();

    // Second clip plays and turn completes.
    act(() => {
      ws.emit({
        channel: 'companion',
        kind: 'companion_speakable_utterance',
        turnId: 't-2',
        text: '二つ目だよ！',
        mood: 'happy',
      });
      ws.emit({
        channel: 'companion',
        kind: 'companion_turn_complete',
        turnId: 't-2',
        stopReason: 'end_turn',
      });
    });
    act(() => {
      vi.advanceTimersByTime(COMPANION_BUBBLE_AUTO_HIDE_MS * 2);
    });
    expect(screen.getByTestId('speech-bubble')).not.toBeNull();

    act(() => {
      audio.finish();
    });
    act(() => {
      vi.advanceTimersByTime(COMPANION_BUBBLE_AUTO_HIDE_MS);
    });
    expect(screen.queryByTestId('speech-bubble')).toBeNull();
  });

  it('closes click-triggered bubbles after audio finishes, reopens on the next click, and also closes silent clicks', () => {
    const audio = createControllableVoice(true);
    const adapter = makeAdapterHarness();
    render(
      <App
        companionOptions={{ createVoiceOutput: () => audio.voice }}
        create3dAdapter={adapter.create3dAdapter}
      />,
    );

    act(() => {
      adapter.clickZone('head');
    });
    expect(screen.getByTestId('speech-bubble')).not.toBeNull();

    act(() => {
      vi.advanceTimersByTime(COMPANION_BUBBLE_AUTO_HIDE_MS * 2);
    });
    expect(screen.getByTestId('speech-bubble')).not.toBeNull();

    act(() => {
      audio.finish();
    });
    act(() => {
      vi.advanceTimersByTime(COMPANION_BUBBLE_AUTO_HIDE_MS);
    });
    expect(screen.queryByTestId('speech-bubble')).toBeNull();

    // Clicking again opens a fresh bubble and hides it after the new clip finishes.
    act(() => {
      adapter.clickZone('body');
    });
    expect(screen.getByTestId('speech-bubble')).not.toBeNull();
    act(() => {
      audio.finish();
    });
    act(() => {
      vi.advanceTimersByTime(COMPANION_BUBBLE_AUTO_HIDE_MS);
    });
    expect(screen.queryByTestId('speech-bubble')).toBeNull();

    cleanup();

    // Silent voice backend (no onStart/onIdle) still auto-hides after the delay.
    const silent = createControllableVoice(false);
    const silentAdapter = makeAdapterHarness();
    render(
      <App
        companionOptions={{ createVoiceOutput: () => silent.voice }}
        create3dAdapter={silentAdapter.create3dAdapter}
      />,
    );
    act(() => {
      silentAdapter.clickZone('head');
    });
    expect(screen.getByTestId('speech-bubble')).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(COMPANION_BUBBLE_AUTO_HIDE_MS);
    });
    expect(screen.queryByTestId('speech-bubble')).toBeNull();
  });

  it('pauses auto-hide while hovered, resets on Replay, and keeps companion errors visible', () => {
    const audio = createControllableVoice(true);
    const adapter = makeAdapterHarness();
    render(
      <App
        companionOptions={{ createVoiceOutput: () => audio.voice }}
        create3dAdapter={adapter.create3dAdapter}
      />,
    );
    const ws = MockWebSocket.instances[0]!;

    act(() => {
      adapter.clickZone('head');
    });
    act(() => {
      audio.finish();
    });
    act(() => {
      vi.advanceTimersByTime(COMPANION_BUBBLE_AUTO_HIDE_MS - 1_000);
    });

    const bubble = screen.getByTestId('speech-bubble');
    fireEvent.mouseEnter(bubble);
    act(() => {
      vi.advanceTimersByTime(COMPANION_BUBBLE_AUTO_HIDE_MS * 3);
    });
    expect(screen.getByTestId('speech-bubble')).not.toBeNull();

    // Leaving restarts the countdown; clicking Replay before it expires holds it open again.
    fireEvent.mouseLeave(screen.getByTestId('speech-bubble'));
    act(() => {
      vi.advanceTimersByTime(COMPANION_BUBBLE_AUTO_HIDE_MS - 1_000);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Replay voice line' }));
    act(() => {
      vi.advanceTimersByTime(COMPANION_BUBBLE_AUTO_HIDE_MS * 2);
    });
    expect(screen.getByTestId('speech-bubble')).not.toBeNull();

    act(() => {
      audio.finish();
    });
    act(() => {
      vi.advanceTimersByTime(COMPANION_BUBBLE_AUTO_HIDE_MS);
    });
    expect(screen.queryByTestId('speech-bubble')).toBeNull();

    // Companion error stays visible until cleared.
    act(() => {
      ws.emit({
        channel: 'companion',
        kind: 'companion_error',
        message: 'Bridge unavailable',
      });
    });
    act(() => {
      vi.advanceTimersByTime(COMPANION_BUBBLE_AUTO_HIDE_MS * 3);
    });
    expect(screen.getByTestId('speech-bubble').textContent).toContain('Bridge unavailable');
  });

  it('uses the millisecond hide delay edited in Tweaks, handles clearing and 0 ms, and enqueues all spokenChunks', () => {
    const audio = createControllableVoice(true);
    const adapter = makeAdapterHarness();
    render(
      <App
        companionOptions={{ createVoiceOutput: () => audio.voice }}
        create3dAdapter={adapter.create3dAdapter}
      />,
    );
    const ws = MockWebSocket.instances[0]!;

    fireEvent.click(screen.getByRole('button', { name: 'Tweaks' }));
    const stageButtons = screen.getAllByRole('button', { name: 'Stage' });
    fireEvent.click(stageButtons[stageButtons.length - 1]!);
    const delayInput = screen.getByLabelText('Speech bubble hide delay (ms)') as HTMLInputElement;
    expect(delayInput.value).toBe('5000');

    // Clearing the field mid-edit leaves the input empty without overwriting persisted delay.
    fireEvent.change(delayInput, { target: { value: '' } });
    expect(delayInput.value).toBe('');

    fireEvent.change(delayInput, { target: { value: '1500' } });
    fireEvent.blur(delayInput);
    expect(delayInput.value).toBe('1500');
    expect(screen.getByText(/Speech bubble hide delay \(1\.5s\)/)).not.toBeNull();
    expect(localStorage.getItem('antigravity-space-settings-v2')).toContain('"bubbleAutoHideMs":1500');

    act(() => {
      ws.emit(
        ServerEventSchema.parse({
          kind: 'space_reminder_fired',
          key: 'auto:j1:1',
          occurrenceKey: 'auto:j1',
          source: 'automation',
          title: 'Automation: Check-In',
          body: 'Long greeting',
          firedAt: '2026-12-18T12:00:00Z',
          spokenText: '[cheerful] 一つ目だよ！二つ目だよ！',
          spokenChunks: ['[cheerful] 一つ目だよ！', '[cheerful] 二つ目だよ！'],
          subtitle: 'First! Second!',
          mood: 'happy',
          cue: 'glad',
          willSpeak: true,
        }),
      );
    });
    expect(audio.enqueueSpy).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('speech-bubble')).not.toBeNull();

    act(() => {
      audio.finish();
    });
    act(() => {
      vi.advanceTimersByTime(1499);
    });
    expect(screen.getByTestId('speech-bubble')).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByTestId('speech-bubble')).toBeNull();

    // 0 ms shows Immediate and hides right after audio finishes.
    fireEvent.change(delayInput, { target: { value: '0' } });
    fireEvent.blur(delayInput);
    expect(screen.getByText(/Speech bubble hide delay \(Immediate\)/)).not.toBeNull();
    act(() => {
      adapter.clickZone('head');
    });
    act(() => {
      audio.finish();
    });
    act(() => {
      vi.advanceTimersByTime(0);
    });
    expect(screen.queryByTestId('speech-bubble')).toBeNull();
  });

  it('shows compact floating reaction overlay above open modals and Grid mode, keeps unobstructed Stage deduplicated, pauses on hover, and applies latest-wins', () => {
    const audio = createControllableVoice(true);
    const adapter = makeAdapterHarness();
    render(
      <App
        companionOptions={{ createVoiceOutput: () => audio.voice }}
        create3dAdapter={adapter.create3dAdapter}
      />,
    );
    const ws = MockWebSocket.instances[0]!;

    act(() => {
      ws.emit(makeCompanionStateEvent([]));
    });

    // 1. On unobstructed Stage, companion_reaction updates SpeechBubble without rendering a duplicate overlay card.
    act(() => {
      ws.emit(
        ServerEventSchema.parse({
          kind: 'companion_reaction',
          id: 'sched-react:b1:1',
          source: 'schedule_status',
          action: 'active',
          blockId: 'b1',
          blockTitle: 'Draft deck',
          spokenText: '[cheerful] よーしプロデューサー、スタートだね！',
          spokenChunks: ['[cheerful] よーしプロデューサー、スタートだね！'],
          subtitle: 'Let us start Draft deck!',
          mood: 'happy',
          cue: 'yaruki',
          willSpeak: true,
          createdAt: '2026-12-19T14:00:00Z',
        }),
      );
    });
    expect(audio.enqueueSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('speech-bubble').textContent).toContain('スタートだね！');
    expect(screen.queryByRole('button', { name: 'Dismiss character reaction' })).toBeNull();

    // 2. While speaking b1, rapid done + skipped reactions arrive: latest-action-wins drops done and plays skipped after audio finishes.
    act(() => {
      ws.emit(
        ServerEventSchema.parse({
          kind: 'companion_reaction',
          id: 'sched-react:b1:2',
          source: 'schedule_status',
          action: 'done',
          blockId: 'b1',
          blockTitle: 'Draft deck',
          spokenText: '[excited] お疲れさまプロデューサー！',
          subtitle: 'Finished Draft deck!',
          mood: 'happy',
          cue: 'glad',
          willSpeak: true,
          createdAt: '2026-12-19T14:01:00Z',
        }),
      );
      ws.emit(
        ServerEventSchema.parse({
          kind: 'companion_reaction',
          id: 'sched-react:b2:3',
          source: 'schedule_status',
          action: 'skipped',
          blockId: 'b2',
          blockTitle: 'Gym session',
          spokenText: '[soft] ねぇプロデューサー、今はゆっくり休んでね。',
          subtitle: 'Rest up after skipping Gym session.',
          mood: 'apologetic',
          cue: 'komaru',
          willSpeak: true,
          createdAt: '2026-12-19T14:01:01Z',
        }),
      );
    });

    // Open Schedule modal so the floating reaction card appears once skipped plays.
    fireEvent.click(screen.getByRole('button', { name: 'Schedule' }));
    act(() => {
      audio.finish();
      vi.advanceTimersByTime(100);
    });
    expect(audio.enqueueSpy).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Skipped')).not.toBeNull();
    expect(screen.getAllByText(/今はゆっくり休んでね/).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Dismiss character reaction' })).not.toBeNull();

    // 3. Finish audio, hover the floating card to pause auto-hide, leave, then confirm auto-hide fires.
    act(() => {
      audio.finish();
    });
    const overlayCard = screen
      .getByRole('button', { name: 'Dismiss character reaction' })
      .closest('.stage-toast--reaction')!;
    fireEvent.mouseEnter(overlayCard);
    act(() => {
      vi.advanceTimersByTime(COMPANION_BUBBLE_AUTO_HIDE_MS * 2);
    });
    expect(screen.getByRole('button', { name: 'Dismiss character reaction' })).not.toBeNull();

    fireEvent.mouseLeave(overlayCard);
    act(() => {
      vi.advanceTimersByTime(COMPANION_BUBBLE_AUTO_HIDE_MS);
    });
    expect(screen.queryByRole('button', { name: 'Dismiss character reaction' })).toBeNull();
    expect(screen.queryByTestId('speech-bubble')).toBeNull();

    // 4. Switch to Grid mode -> overlay card appears and X closes it immediately.
    fireEvent.click(screen.getByRole('button', { name: 'Grid' }));
    act(() => {
      ws.emit(
        ServerEventSchema.parse({
          kind: 'companion_reaction',
          id: 'sched-react:b3:4',
          source: 'schedule_status',
          action: 'done',
          blockId: 'b3',
          blockTitle: 'Wrap up',
          spokenText: '[excited] やったねプロデューサー、全部クリア！',
          subtitle: 'All done!',
          mood: 'happy',
          cue: 'glad',
          willSpeak: false,
          createdAt: '2026-12-19T18:00:00Z',
        }),
      );
    });
    expect(audio.enqueueSpy).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Done')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss character reaction' }));
    expect(screen.queryByRole('button', { name: 'Dismiss character reaction' })).toBeNull();
  });
});
