// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, act } from '@testing-library/react';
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

describe('Stage Mode and ToolModal', () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
    localStorage.clear();
    vi.stubGlobal('WebSocket', MockWebSocket);
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('{}', { status: 404 }))),
    );
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      return window.setTimeout(() => cb(performance.now()), 0);
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id));
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('starts with all tool modals hidden and opens and closes each via X, Escape, and backdrop', async () => {
    render(<App companionOptions={{ createVoiceOutput: () => createNoopVoice() }} />);

    expect(screen.queryByRole('dialog')).toBeNull();

    const goalsBtn = screen.getByRole('button', { name: 'Goals' });
    goalsBtn.focus();
    fireEvent.click(goalsBtn);

    const dialog = screen.getByRole('dialog', { name: 'Daily Goals' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');

    // Close via top-right X button and check focus returns to the launcher icon.
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(goalsBtn);

    // Open Schedule and close via Escape.
    const scheduleBtn = screen.getByRole('button', { name: 'Schedule' });
    scheduleBtn.focus();
    fireEvent.click(scheduleBtn);
    expect(screen.getByRole('dialog', { name: 'Schedule' })).not.toBeNull();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(scheduleBtn);

    // Open Gemini (Silent) and close via backdrop click.
    const geminiBtn = screen.getByRole('button', { name: 'Gemini (Silent)' });
    geminiBtn.focus();
    fireEvent.click(geminiBtn);
    expect(screen.getByRole('dialog', { name: 'Gemini Assistant' })).not.toBeNull();
    fireEvent.mouseDown(screen.getByTestId('tool-modal-backdrop'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(geminiBtn);

    // Open Character, Calendar, Weather, News, Loops, Plugins, Usage, Tweaks.
    const pairs: readonly (readonly [string, string])[] = [
      ['Calendar', 'Calendar'],
      ['Notifications', 'Notifications'],
      ['Weather', 'Weather'],
      ['News', 'News and Media'],
      ['Character', 'Character and Memory'],
      ['Automations', 'Automations'],
      ['Plugins', 'Plugins and Workspace'],
      ['Usage', 'Usage and Quota'],
      ['Tweaks', 'Tweak Studio'],
    ];
    for (const [btnLabel, title] of pairs) {
      fireEvent.click(screen.getByRole('button', { name: btnLabel }));
      expect(screen.getByRole('dialog', { name: title })).not.toBeNull();
      await act(async () => {
        fireEvent.click(screen.getByTitle('Close (Esc)'));
      });
      expect(screen.queryByRole('dialog')).toBeNull();
    }
  });
});
