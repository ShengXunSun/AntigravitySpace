// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  DEFAULT_REMINDER_SETTINGS,
  IDOL_ROSTER,
  ServerEventSchema,
  hasJapaneseText,
  stripIrodoriTags,
} from '@antigravity-space/shared';
import { App } from '../src/App.js';
import type { VoiceOutput } from '../src/audio/VoiceOutput.js';
import type { AvatarAdapter, AvatarClickZone } from '../src/avatar/AvatarAdapter.js';
import { pickNextZoneQuip } from '../src/avatar/petQuips.js';
import { MESSAGES_EN, MESSAGES_ZH, type MessageKey } from '../src/i18n/index.js';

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

describe('English and Simplified Chinese localization', () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
    localStorage.clear();
    document.documentElement.lang = 'en';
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

  it('maintains 100% dictionary parity and provides Japanese TTS with Chinese subtitles for all 16 idols', () => {
    const keys = Object.keys(MESSAGES_EN) as MessageKey[];
    expect(keys.length).toBeGreaterThan(40);
    for (const key of keys) {
      expect(MESSAGES_ZH[key]?.trim().length, `missing zh key: ${key}`).toBeGreaterThan(0);
    }

    for (const idol of IDOL_ROSTER) {
      for (const zone of ['head', 'body'] as const) {
        const quipZh = pickNextZoneQuip(zone, -1, idol.idolId, () => 0, 'zh');
        const quipEn = pickNextZoneQuip(zone, -1, idol.idolId, () => 0, 'en');
        expect(hasJapaneseText(stripIrodoriTags(quipZh.spoken)), `${idol.idolId} ${zone} ja`).toBe(true);
        expect(quipZh.spoken).toBe(quipEn.spoken);
        expect(quipZh.subtitle).toContain(idol.userAddress);
        expect(quipZh.subtitle).not.toBe(quipEn.subtitle);
      }
    }
  });

  it('switches UI to Simplified Chinese from Tweaks, syncs subtitleLanguage, keeps Japanese voice output, and persists across reload', () => {
    const voice = createSpyVoice();
    const adapter = makeAdapterHarness();
    render(
      <App
        companionOptions={{ createVoiceOutput: () => voice }}
        create3dAdapter={adapter.create3dAdapter}
      />,
    );
    const ws = MockWebSocket.instances[0]!;

    // Open Tweaks -> Stage -> click 简体中文.
    fireEvent.click(screen.getByRole('button', { name: 'Tweaks' }));
    const stageButtons = screen.getAllByRole('button', { name: 'Stage' });
    fireEvent.click(stageButtons[stageButtons.length - 1]!);

    const zhBtn = screen.getByRole('button', { name: '简体中文' });
    fireEvent.click(zhBtn);

    expect(document.documentElement.lang).toBe('zh-CN');
    expect(localStorage.getItem('antigravity-space-settings-v2')).toContain('"language":"zh"');
    expect(ws.sent.map((s) => JSON.parse(s))).toContainEqual({
      kind: 'companion_save_config',
      patch: { subtitleLanguage: 'zh' },
    });

    // Launcher rail labels switch to Chinese immediately.
    expect(screen.getByRole('button', { name: '目标' })).not.toBeNull();
    expect(screen.getByRole('button', { name: '日程' })).not.toBeNull();
    expect(screen.getByRole('button', { name: '通知' })).not.toBeNull();
    expect(screen.getByRole('button', { name: '自动化' })).not.toBeNull();
    expect(screen.getByRole('button', { name: '设置' })).not.toBeNull();

    // Seed a SpaceSnapshot so Daily Space modals render their cards in Chinese.
    act(() => {
      ws.emit(
        ServerEventSchema.parse({
          kind: 'space_updated',
          snapshot: {
            generatedAt: '2026-12-20T00:00:00Z',
            date: '2026-12-20',
            todayDate: '2026-12-20',
            activeProfile: {
              id: 'workday',
              name: 'Workday',
              activeDays: [1, 2, 3, 4, 5],
              widgets: [],
            },
            profiles: [
              { id: 'workday', name: 'Workday', activeDays: [1, 2, 3, 4, 5], widgets: [] },
            ],
            autoSwitchProfileByDay: true,
            settings: {
              timezone: 'UTC',
              locationName: 'Tokyo',
              latitude: 35.68,
              longitude: 139.76,
              tempUnit: 'C',
              reminderLeadMinutes: 5,
            },
            goals: [],
            plan: {
              date: '2026-12-20',
              goals: [],
              blocks: [],
              calendarEvents: [],
              calendarSyncedAt: null,
            },
            nowAndNext: {
              currentTime: '12:00',
              activeBlock: null,
              nextBlock: null,
              activeRemainingMinutes: null,
              nextStartsInMinutes: null,
              progressRatio: null,
            },
            conflicts: [],
            newsLinks: [],
            weather: null,
            headlines: [],
            newsFetchedAt: null,
          },
        }),
      );
      ws.emit(
        ServerEventSchema.parse({
          kind: 'space_reminder_state',
          settings: DEFAULT_REMINDER_SETTINGS,
          mutedKeys: [],
        }),
      );
    });
    fireEvent.click(screen.getByRole('button', { name: '通知' }));
    expect(screen.getByText('响应日程与目标操作')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));

    // Open Goals modal and verify Chinese tabs and empty state.
    fireEvent.click(screen.getByRole('button', { name: '目标' }));
    expect(screen.getByRole('tab', { name: /进行中/ })).not.toBeNull();
    expect(screen.getByRole('tab', { name: /未来/ })).not.toBeNull();
    expect(screen.getByRole('tab', { name: /已完成/ })).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));

    // Poking the character still speaks Japanese TTS while showing a Chinese subtitle.
    act(() => {
      adapter.clickZone('head');
    });
    expect(voice.enqueue).toHaveBeenCalledTimes(1);
    const enqueued = voice.enqueue.mock.calls[0]?.[0] as { text?: string };
    expect(hasJapaneseText(stripIrodoriTags(enqueued.text ?? ''))).toBe(true);
    const bubbleText = screen.getByTestId('speech-bubble').textContent ?? '';
    expect(/[\u4e00-\u9fff]/.test(bubbleText)).toBe(true);

    // Reloading App restores Simplified Chinese directly from localStorage.
    cleanup();
    const voice2 = createSpyVoice();
    render(<App companionOptions={{ createVoiceOutput: () => voice2 }} />);
    const ws2 = MockWebSocket.instances[1]!;
    expect(document.documentElement.lang).toBe('zh-CN');
    expect(screen.getByRole('button', { name: '目标' })).not.toBeNull();
    expect(screen.getByRole('button', { name: '设置' })).not.toBeNull();

    // Switching back to English restores English labels and syncs subtitleLanguage: 'en'.
    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    const stageBtnsZh = screen.getAllByRole('button', { name: '舞台' });
    fireEvent.click(stageBtnsZh[stageBtnsZh.length - 1]!);
    fireEvent.click(screen.getByRole('button', { name: 'English' }));

    expect(document.documentElement.lang).toBe('en');
    expect(screen.getByRole('button', { name: 'Goals' })).not.toBeNull();
    expect(ws2.sent.map((s) => JSON.parse(s))).toContainEqual({
      kind: 'companion_save_config',
      patch: { subtitleLanguage: 'en' },
    });
  });
});
