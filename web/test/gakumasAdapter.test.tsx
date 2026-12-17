// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Gakumas3dAvatarAdapter } from '../src/avatar/Gakumas3dAvatarAdapter.js';
import type { AvatarStatusEvent, GakumasIdolOption } from '../src/avatar/AvatarAdapter.js';

function createFakeIframe() {
  const posted: Array<{ readonly data: unknown; readonly targetOrigin: string }> = [];
  const iframe = document.createElement('iframe');
  const fakeWindow = {
    postMessage(data: unknown, targetOrigin: string) {
      posted.push({ data, targetOrigin });
    },
  } as unknown as Window;
  Object.defineProperty(iframe, 'contentWindow', {
    configurable: true,
    value: fakeWindow,
  });
  return { iframe, fakeWindow, posted };
}

describe('Gakumas3dAvatarAdapter', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.useRealTimers();
  });

  it('queues and coalesces commands until host_ready, forwards catalog, and ignores untrusted messages', () => {
    const { iframe, fakeWindow, posted } = createFakeIframe();
    const host = document.createElement('div');
    document.body.appendChild(host);

    const statuses: AvatarStatusEvent[] = [];
    let catalog: readonly GakumasIdolOption[] = [];
    const zones: string[] = [];

    const adapter = new Gakumas3dAvatarAdapter({
      bootTimeoutMs: 0,
      iframeFactory: () => iframe,
    });
    adapter.setStatusHandler((s) => statuses.push(s));
    adapter.setCatalogHandler((idols) => {
      catalog = idols;
    });
    adapter.setClickZoneHandler((z) => zones.push(z));

    adapter.mount(host);
    adapter.setCharacter('fktn', 'Default', 'high');
    adapter.setPointerTarget(0.1, 0.2);
    adapter.setPointerTarget(0.6, -0.3);
    adapter.setLighting('night');
    adapter.playCue('piece');
    expect(posted).toHaveLength(0);

    // Wrong origin must be rejected.
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: 'https://evil.example',
        source: fakeWindow,
        data: { source: 'gakumas-stage-host', type: 'click_zone', zone: 'head' },
      }),
    );
    // Wrong source window must be rejected.
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        source: window,
        data: { source: 'gakumas-stage-host', type: 'click_zone', zone: 'body' },
      }),
    );
    expect(zones).toEqual([]);

    // Valid host_ready flushes queued commands with set_pointer coalesced to the latest value.
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        source: fakeWindow,
        data: {
          source: 'gakumas-stage-host',
          type: 'host_ready',
          idols: [
            {
              id: 'fktn',
              name: '藤田琴音',
              hasDedicatedVisemes: true,
              costumes: [{ id: 'Default', label: 'Default', group: 'default', localOnly: false }],
            },
          ],
        },
      }),
    );

    expect(catalog.map((i) => i.id)).toEqual(['fktn']);
    expect(posted.map((p) => p.data)).toEqual([
      { type: 'load_character', idolId: 'fktn', costume: 'Default', quality: 'high' },
      { type: 'set_pointer', nx: 0.6, ny: -0.3 },
      { type: 'set_lighting', lighting: 'night' },
      { type: 'play_cue', cue: 'piece', returnToIdle: true },
    ]);
    expect(posted.every((p) => p.targetOrigin === window.location.origin)).toBe(true);

    // Valid click_zone and character_ready fire callbacks.
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        source: fakeWindow,
        data: { source: 'gakumas-stage-host', type: 'character_ready', idolId: 'fktn', costume: 'Default' },
      }),
    );
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        source: fakeWindow,
        data: { source: 'gakumas-stage-host', type: 'click_zone', zone: 'head' },
      }),
    );

    expect(zones).toEqual(['head']);
    expect(statuses[statuses.length - 1]).toEqual({
      state: 'ready',
      idolId: 'fktn',
      costume: 'Default',
    });

    adapter.dispose();
    expect(posted[posted.length - 1]?.data).toEqual({ type: 'dispose' });
    expect(host.querySelector('iframe')).toBeNull();
  });

  it('emits fallback status on webgl_error and on startup timeout', () => {
    vi.useFakeTimers();
    const { iframe, fakeWindow } = createFakeIframe();
    const host = document.createElement('div');
    document.body.appendChild(host);

    const statuses: AvatarStatusEvent[] = [];
    const adapter = new Gakumas3dAvatarAdapter({
      bootTimeoutMs: 5000,
      iframeFactory: () => iframe,
    });
    adapter.setStatusHandler((s) => statuses.push(s));
    adapter.mount(host);

    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        source: fakeWindow,
        data: { source: 'gakumas-stage-host', type: 'webgl_error', message: 'No WebGL2' },
      }),
    );
    expect(statuses[statuses.length - 1]).toEqual({ state: 'fallback', reason: 'No WebGL2' });
    adapter.dispose();

    // Timeout fallback when host_ready never arrives.
    const { iframe: iframe2 } = createFakeIframe();
    const statuses2: AvatarStatusEvent[] = [];
    const adapter2 = new Gakumas3dAvatarAdapter({
      bootTimeoutMs: 2500,
      iframeFactory: () => iframe2,
    });
    adapter2.setStatusHandler((s) => statuses2.push(s));
    adapter2.mount(host);
    vi.advanceTimersByTime(2600);
    expect(statuses2[statuses2.length - 1]?.state).toBe('fallback');
    adapter2.dispose();
  });
});
