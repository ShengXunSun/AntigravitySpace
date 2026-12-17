// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { CompanionStateSnapshot } from '@antigravity-space/shared';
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

const SAMPLE_STATE: CompanionStateSnapshot = {
  card: {
    id: 'kotone-default',
    name: 'Fujita Kotone',
    description: 'Cheerful idol student.',
    personality: 'Bright and warm.',
    scenario: 'Cozy dorm room.',
    firstMessage: 'Yahho, {{user}}!',
    messageExample: '',
    systemPrompt: 'Stay in character.',
    postHistoryInstructions: 'Keep replies brief.',
    authorsNote: '',
    authorsNoteEnabled: false,
    updatedAt: '2026-12-17T00:00:00.000Z',
  },
  cards: [
    {
      id: 'kotone-default',
      name: 'Fujita Kotone',
      description: 'Cheerful idol student.',
      personality: 'Bright and warm.',
      scenario: 'Cozy dorm room.',
      firstMessage: 'Yahho, {{user}}!',
      messageExample: '',
      systemPrompt: 'Stay in character.',
      postHistoryInstructions: 'Keep replies brief.',
      authorsNote: '',
      authorsNoteEnabled: false,
      updatedAt: '2026-12-17T00:00:00.000Z',
    },
  ],
  persona: {
    name: 'Producer',
    description: 'Checks in daily.',
    updatedAt: '2026-12-17T00:00:00.000Z',
  },
  memories: [
    {
      id: 'mem-tea',
      title: 'Favorite tea',
      content: 'Producer likes roasted hojicha.',
      constant: false,
      keys: ['tea', 'hojicha'],
      secondaryKeys: [],
      enabled: true,
      order: 50,
      updatedAt: '2026-12-17T00:00:00.000Z',
    },
  ],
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
  liveState: {
    location: 'Cozy Dorm Room',
    mood: 'happy',
    outfit: 'Pastel windbreaker',
    summary: '',
  },
  activeSlotId: 'default',
  slots: [
    {
      slotId: 'default',
      storyKey: 'kotone-default',
      label: 'Slot 1 (1 turns)',
      turnCount: 1,
      updatedAt: '2026-12-17T01:00:00.000Z',
    },
  ],
  turns: [
    {
      turnId: 'turn-1',
      index: 1,
      createdAt: '2026-12-17T01:00:00.000Z',
      userName: 'Producer',
      userMessage: 'My favorite tea is hojicha.',
      spokenText: '[cheerful]ほうじ茶だね！覚えたよ！',
      displayText: 'Hojicha! Got it!',
      mood: 'happy',
      memorySummary: 'Producer likes hojicha.',
    },
  ],
  totalTurns: 1,
  turnsSinceRotation: 1,
  contextUsed: 320_000,
  contextSize: 1_000_000,
  contextRatio: 0.32,
};

describe('Character and Memory UI commands', () => {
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

  it('emits save_card for Author Note, upsert_memory when pinning, rotate_session, and edit_summary', () => {
    render(<App companionOptions={{ createVoiceOutput: () => createNoopVoice() }} />);
    const ws = MockWebSocket.instances[0]!;
    act(() => {
      ws.onopen?.();
      ws.emit({
        channel: 'companion',
        kind: 'companion_state',
        state: SAMPLE_STATE,
      });
    });

    fireEvent.click(screen.getByRole('button', { name: 'Character' }));
    fireEvent.click(screen.getByRole('tab', { name: /Memories/i }));

    // Edit Author's Note and enable it.
    fireEvent.click(screen.getByLabelText(/Inject every turn/i));
    fireEvent.change(screen.getByLabelText("Author's Note"), {
      target: { value: 'Speak softly because it is late.' },
    });
    fireEvent.click(screen.getByRole('button', { name: "Save Author's Note" }));

    // Pin existing memory entry.
    fireEvent.click(screen.getByRole('button', { name: 'Pin' }));

    // Open Context tab and click Refresh Memory Session.
    fireEvent.click(screen.getByRole('tab', { name: 'Context' }));
    fireEvent.click(screen.getByRole('button', { name: /Refresh Memory Session/i }));

    // Open turn history and edit a turn summary.
    fireEvent.click(screen.getByRole('button', { name: 'Open turn history' }));
    const summaryInput = screen.getByLabelText('Memory summary');
    fireEvent.change(summaryInput, {
      target: { value: 'Producer prefers iced hojicha in the evening.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save summary' }));

    const parsed = ws.sent.map((raw) => JSON.parse(raw) as Record<string, unknown>);
    expect(parsed).toContainEqual(
      expect.objectContaining({
        kind: 'companion_save_card',
        card: expect.objectContaining({
          authorsNoteEnabled: true,
          authorsNote: 'Speak softly because it is late.',
        }),
      }),
    );
    expect(parsed).toContainEqual(
      expect.objectContaining({
        kind: 'companion_upsert_memory',
        entry: expect.objectContaining({
          id: 'mem-tea',
          constant: true,
        }),
      }),
    );
    expect(parsed).toContainEqual({ kind: 'companion_rotate_session' });
    expect(parsed).toContainEqual({
      kind: 'companion_edit_summary',
      turnId: 'turn-1',
      summary: 'Producer prefers iced hojicha in the evening.',
    });
  });
});
