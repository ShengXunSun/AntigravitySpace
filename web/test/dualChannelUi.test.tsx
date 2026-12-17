// @vitest-environment jsdom
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { App } from '../src/App.js';
import type { VoiceOutput } from '../src/audio/VoiceOutput.js';
import type { AvatarAdapter } from '../src/avatar/AvatarAdapter.js';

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

describe('Dual-channel UI isolation', () => {
  let enqueueSpy: ReturnType<typeof vi.fn>;
  let interruptSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    MockWebSocket.instances = [];
    localStorage.clear();
    enqueueSpy = vi.fn();
    interruptSpy = vi.fn();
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

  function createSpyVoice(): VoiceOutput {
    return {
      enqueue: enqueueSpy,
      updateSettings: vi.fn(),
      interrupt: interruptSpy,
      isBusy: () => false,
      onStart: () => () => {},
      onMouthFrame: () => () => {},
      onIdle: () => () => {},
      dispose: vi.fn(),
    };
  }

  it('keeps Gemini silent, speaks only companion utterances, hides memory_summary, and renders zero mic controls', () => {
    const playCueSpy = vi.fn();
    const createSpyAdapter = (): AvatarAdapter => ({
      mount: vi.fn(),
      setImageSource: vi.fn(),
      setTransform: vi.fn(),
      setMood: vi.fn(),
      setMouth: vi.fn(),
      setPointerTarget: vi.fn(),
      setClickHandler: vi.fn(),
      setClickZoneHandler: vi.fn(),
      setStatusHandler: vi.fn(),
      setCatalogHandler: vi.fn(),
      playCue: playCueSpy,
      setLighting: vi.fn(),
      setCharacter: vi.fn(),
      setTalking: vi.fn(),
      dispose: vi.fn(),
    });
    const { container } = render(
      <App
        companionOptions={{ createVoiceOutput: () => createSpyVoice() }}
        create3dAdapter={createSpyAdapter}
      />,
    );
    const ws = MockWebSocket.instances[0]!;
    act(() => {
      ws.onopen?.();
    });

    // Zero microphone / speech recognition controls anywhere in the rendered DOM.
    expect(container.querySelectorAll('button[aria-label*="mic" i]').length).toBe(0);
    expect(container.querySelectorAll('button[aria-label*="voice input" i]').length).toBe(0);
    expect(container.querySelectorAll('input[type="audio"]').length).toBe(0);

    // Send a Gemini turn and emit Gemini text_delta + turn_complete.
    fireEvent.click(screen.getByRole('button', { name: 'Gemini (Silent)' }));
    const gemInput = screen.getByPlaceholderText(/Message Gemini/i);
    fireEvent.change(gemInput, { target: { value: 'Summarize my schedule' } });
    fireEvent.keyDown(gemInput, { key: 'Enter' });

    act(() => {
      ws.emit({
        channel: 'gemini',
        kind: 'text_delta',
        turnId: 'g-1',
        text: 'You have two tasks today.',
      });
      ws.emit({
        channel: 'gemini',
        kind: 'turn_complete',
        turnId: 'g-1',
        stopReason: 'end_turn',
      });
    });

    expect(enqueueSpy).toHaveBeenCalledTimes(0);
    expect(interruptSpy).toHaveBeenCalledTimes(0);
    expect(playCueSpy).toHaveBeenCalledTimes(0);
    expect(screen.getByText('You have two tasks today.')).not.toBeNull();
    expect(screen.queryByTestId('speech-bubble')).toBeNull();

    // Emit a companion utterance plus a motion cue and a delta containing a <memory_summary> tag.
    act(() => {
      ws.emit({
        channel: 'companion',
        kind: 'companion_motion_cue',
        turnId: 'c-1',
        cue: 'piece',
        source: 'model',
      });
      ws.emit({
        channel: 'companion',
        kind: 'companion_display_delta',
        turnId: 'c-1',
        text: 'Good morning! <memory_summary>secret internal note</memory_summary>',
      });
      ws.emit({
        channel: 'companion',
        kind: 'companion_speakable_utterance',
        turnId: 'c-1',
        text: '[cheerful]おはよう！',
        styleCaption: 'cheerful, warm',
        mood: 'happy',
      });
      ws.emit({
        channel: 'companion',
        kind: 'companion_turn_complete',
        turnId: 'c-1',
        stopReason: 'end_turn',
        spokenText: '[cheerful]おはよう！',
        displayText: 'Good morning!',
      });
    });

    expect(enqueueSpy).toHaveBeenCalledTimes(1);
    expect(playCueSpy).toHaveBeenCalledTimes(1);
    expect(playCueSpy).toHaveBeenCalledWith('piece', { returnToIdle: true });
    expect(enqueueSpy).toHaveBeenCalledWith({
      text: '[cheerful]おはよう！',
      styleCaption: 'cheerful, warm',
      mood: 'happy',
    });

    const bubble = screen.getByTestId('speech-bubble');
    expect(bubble.textContent).toContain('おはよう！');
    expect(bubble.textContent).toContain('Good morning!');
    expect(bubble.textContent).not.toContain('memory_summary');
    expect(bubble.textContent).not.toContain('secret internal note');
    expect(bubble.textContent).not.toContain('[cheerful]');
  });

  it('contains zero SpeechRecognition or getUserMedia calls in web/src', () => {
    const root = resolve(import.meta.dirname, '../src');
    const matches: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) {
          walk(full);
        } else if (/\.(ts|tsx|js|jsx)$/.test(entry)) {
          const text = readFileSync(full, 'utf8');
          if (/SpeechRecognition|getUserMedia/i.test(text)) {
            matches.push(full);
          }
        }
      }
    };
    walk(root);
    expect(matches).toEqual([]);
  });

  it('renders separate turbo local permission toggles and companion permission card independently', () => {
    render(<App companionOptions={{ createVoiceOutput: () => createSpyVoice() }} />);
    const ws = MockWebSocket.instances[0]!;
    act(() => {
      ws.onopen?.();
    });

    // Open Tweaks -> Agent tab.
    fireEvent.click(screen.getByRole('button', { name: 'Tweaks' }));
    fireEvent.click(screen.getByRole('button', { name: 'Agent' }));

    const geminiToggle = screen.getByLabelText(/Gemini turbo local permissions/i) as HTMLInputElement;
    const charToggle = screen.getByLabelText(
      /Character chat turbo local permissions/i,
    ) as HTMLInputElement;
    expect(geminiToggle.checked).toBe(false);
    expect(charToggle.checked).toBe(false);

    fireEvent.click(charToggle);
    expect(charToggle.checked).toBe(true);
    expect(geminiToggle.checked).toBe(false);
    expect(ws.sent.map((s) => JSON.parse(s))).toContainEqual({
      kind: 'set_channel_permissions',
      patch: { companionTurbo: true },
    });

    fireEvent.click(geminiToggle);
    expect(geminiToggle.checked).toBe(true);
    expect(ws.sent.map((s) => JSON.parse(s))).toContainEqual({
      kind: 'set_channel_permissions',
      patch: { geminiTurbo: true },
    });

    // Close Tweaks, emit companion permission request, verify label and Allow click.
    fireEvent.click(screen.getByTitle('Close (Esc)'));
    act(() => {
      ws.emit({
        channel: 'companion',
        kind: 'companion_permission_request',
        request: {
          requestId: 'req-c1',
          channel: 'companion',
          title: 'Create Calendar Event',
          description: 'gcal_create_event',
          options: [
            { optionId: 'allow_once', name: 'Allow once', kind: 'allow_once' },
            { optionId: 'reject_once', name: 'Deny', kind: 'reject_once' },
          ],
        },
      });
    });

    const card = screen.getByRole('alertdialog', { name: 'Create Calendar Event' });
    expect(card.textContent).toContain('Fujita Kotone');
    expect(card.textContent).toContain('Approval Needed');
    fireEvent.click(screen.getByRole('button', { name: 'Allow once' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(ws.sent.map((s) => JSON.parse(s))).toContainEqual({
      kind: 'permission_response',
      requestId: 'req-c1',
      optionId: 'allow_once',
    });
  });
});
