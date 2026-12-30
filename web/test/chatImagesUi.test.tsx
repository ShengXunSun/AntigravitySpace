// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { App } from '../src/App.js';
import type { VoiceOutput } from '../src/audio/VoiceOutput.js';

const TINY_PNG_BYTES = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='),
  (c) => c.charCodeAt(0),
);
const TINY_PNG_THUMB =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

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

function makePngFile(name = 'clip.png'): File {
  return new File([TINY_PNG_BYTES], name, { type: 'image/png' });
}

function makeClipboardEventData(files: readonly File[], plainText = '') {
  return {
    items: files.map((file) => ({
      kind: 'file',
      type: file.type,
      getAsFile: () => file,
    })),
    files,
    getData: (type: string) => (type === 'text/plain' ? plainText : ''),
  };
}

describe('Chat image paste, attach, thumbnails, and lightbox UI', () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
    localStorage.clear();
    vi.stubGlobal('WebSocket', MockWebSocket);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : String(input);
        if (url.includes('/api/companion/conversations')) {
          return new Response(
            JSON.stringify({
              conversations: [
                {
                  cardId: 'kotone-default',
                  cardName: 'Fujita Kotone',
                  shortName: 'Kotone',
                  idolId: 'fktn',
                  hasVoiceSample: true,
                  slots: [
                    {
                      slotId: 'default',
                      storyKey: 'kotone-default',
                      label: 'Slot 1 (1 turn)',
                      turnCount: 1,
                      updatedAt: '2026-12-29T10:00:00.000Z',
                    },
                  ],
                  totalTurns: 1,
                  updatedAt: '2026-12-29T10:00:00.000Z',
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.includes('/api/companion/history')) {
          return new Response(
            JSON.stringify({
              cardId: 'kotone-default',
              slotId: 'default',
              storyKey: 'kotone-default',
              totalTurns: 1,
              matchedTurns: 1,
              hasMore: false,
              turns: [
                {
                  turnId: 'turn-img-1',
                  index: 1,
                  createdAt: '2026-12-29T10:00:00.000Z',
                  userName: 'Producer',
                  userMessage: 'Check out this poster!',
                  spokenText: 'すっごい可愛いじゃん！',
                  displayText: 'Whoa, that looks super cute!',
                  mood: 'happy',
                  images: [
                    {
                      name: 'stage-poster.png',
                      mimeType: 'image/png',
                      thumbnailDataUrl: TINY_PNG_THUMB,
                      width: 640,
                      height: 360,
                    },
                  ],
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response('{}', { status: 404 });
      }),
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('pastes, removes, and sends images in both Character Talk and Gemini Assistant, and renders clickable thumbnails in transcript and Character History', async () => {
    const voice = createSpyVoice();
    render(<App companionOptions={{ createVoiceOutput: () => voice }} />);

    // 1. Character Talk: paste image with Ctrl+V into the bottom bar input.
    const charInput = screen.getByLabelText('Message Fujita Kotone') as HTMLInputElement;
    const pasteFile = makePngFile('screenshot.png');

    await act(async () => {
      fireEvent.paste(charInput, { clipboardData: makeClipboardEventData([pasteFile]) });
    });

    await waitFor(() => {
      expect(screen.getByAltText('screenshot.png')).toBeTruthy();
    });
    expect(screen.getByText('1/4')).toBeTruthy();

    // Send button is enabled even with empty text because an image is staged.
    const companionRegion = screen.getByRole('region', { name: 'Chat with Fujita Kotone' });
    const charSend = within(companionRegion).getByRole('button', { name: 'Send' }) as HTMLButtonElement;
    expect(charSend.disabled).toBe(false);

    // Send image-only companion prompt.
    fireEvent.click(charSend);

    const ws = MockWebSocket.instances[0]!;
    const companionCmd = ws.sent
      .map((s) => JSON.parse(s) as Record<string, unknown>)
      .find((m) => m.kind === 'companion_prompt');
    expect(companionCmd).toBeDefined();
    expect(companionCmd?.text).toBe('');
    const sentCompImages = companionCmd?.images as Array<{
      name: string;
      mimeType: string;
      data: string;
      thumbnailDataUrl?: string;
    }>;
    expect(sentCompImages).toHaveLength(1);
    expect(sentCompImages[0]?.name).toBe('screenshot.png');
    expect(sentCompImages[0]?.mimeType).toBe('image/png');
    expect(sentCompImages[0]?.data.length).toBeGreaterThan(20);
    expect(sentCompImages[0]?.thumbnailDataUrl?.startsWith('data:image/')).toBe(true);

    // Staged strip clears after send.
    await waitFor(() => {
      expect(screen.queryByAltText('screenshot.png')).toBeNull();
    });

    // 2. Open Gemini Assistant drawer, paste an image, verify remove works, paste again, and send.
    const geminiLauncher = screen.getByRole('button', { name: /Gemini/i });
    fireEvent.click(geminiLauncher);

    const gemInput = await screen.findByPlaceholderText(/Message Gemini/i);
    await act(async () => {
      fireEvent.paste(gemInput, {
        clipboardData: makeClipboardEventData([makePngFile('diagram.png')]),
      });
    });
    await waitFor(() => {
      expect(screen.getByAltText('diagram.png')).toBeTruthy();
    });

    // Test remove button.
    fireEvent.click(screen.getByRole('button', { name: 'Remove diagram.png' }));
    expect(screen.queryByAltText('diagram.png')).toBeNull();

    // Paste again with caption text and send.
    fireEvent.change(gemInput, { target: { value: 'Explain this diagram' } });
    await act(async () => {
      fireEvent.paste(gemInput, {
        clipboardData: makeClipboardEventData([makePngFile('diagram-v2.png')]),
      });
    });
    await waitFor(() => {
      expect(screen.getByAltText('diagram-v2.png')).toBeTruthy();
    });

    const modal = screen.getByRole('dialog');
    const gemSend = within(modal).getByRole('button', { name: 'Send' });
    fireEvent.click(gemSend);

    const gemCmd = ws.sent
      .map((s) => JSON.parse(s) as Record<string, unknown>)
      .find((m) => m.kind === 'prompt');
    expect(gemCmd).toBeDefined();
    expect(gemCmd?.text).toBe('Explain this diagram');
    expect((gemCmd?.images as Array<{ name: string }>)[0]?.name).toBe('diagram-v2.png');

    // User message in Gemini transcript renders the clickable thumbnail and opens lightbox on click.
    const previewBtn = await within(modal).findByRole('button', { name: 'Preview diagram-v2.png' });
    fireEvent.click(previewBtn);
    const lightbox = await screen.findByRole('dialog', { name: 'diagram-v2.png' });
    expect(lightbox).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'diagram-v2.png' })).toBeNull();
    });

    // Close Gemini drawer, then open Character Chat History and verify persisted thumbnail renders.
    fireEvent.click(within(modal).getByRole('button', { name: 'Close' }));
    const historyBtn = screen.getByRole('button', { name: 'Toggle companion history' });
    fireEvent.click(historyBtn);

    const histThumbBtn = await screen.findByRole('button', { name: 'Preview stage-poster.png' });
    expect(histThumbBtn).toBeTruthy();
    expect(screen.getByText('Check out this poster!')).toBeTruthy();

    // Close history modal and verify dropping an image on CompanionBar attaches it instead of triggering wallpaper upload.
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    const fetchMock = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    const wallpaperCallsBefore = fetchMock.mock.calls.filter(([u]) => String(u).includes('wallpaper')).length;
    const dropFile = makePngFile('dropped.png');
    await act(async () => {
      fireEvent.drop(companionRegion, {
        dataTransfer: { files: [dropFile], types: ['Files'] },
      });
    });
    await waitFor(() => {
      expect(screen.getByAltText('dropped.png')).toBeTruthy();
    });
    const wallpaperCallsAfter = fetchMock.mock.calls.filter(([u]) => String(u).includes('wallpaper')).length;
    expect(wallpaperCallsAfter).toBe(wallpaperCallsBefore);
  });
});
