import type { AvatarClickZone, AvatarMood, CompanionCue, MouthVowel } from '@antigravity-space/shared';
import type {
  AvatarAdapter,
  AvatarRendererQuality,
  AvatarStatusEvent,
  AvatarTransformConfig,
  GakumasIdolOption,
} from './AvatarAdapter.js';

export type HostCommand =
  | {
      readonly type: 'load_character';
      readonly idolId: string;
      readonly costume: string;
      readonly quality: AvatarRendererQuality;
    }
  | { readonly type: 'play_cue'; readonly cue: CompanionCue; readonly returnToIdle: boolean }
  | { readonly type: 'set_lighting'; readonly lighting: 'day' | 'night' }
  | {
      readonly type: 'set_talk';
      readonly level: number;
      readonly active: boolean;
      readonly profileHint: string;
    }
  | { readonly type: 'set_pointer'; readonly nx: number; readonly ny: number }
  | { readonly type: 'set_transform'; readonly scale: number; readonly offsetX: number; readonly offsetY: number }
  | { readonly type: 'dispose' };

const COALESCE_TYPES = new Set<HostCommand['type']>([
  'load_character',
  'set_lighting',
  'set_talk',
  'set_pointer',
  'set_transform',
]);

export interface Gakumas3dAdapterOptions {
  readonly hostUrl?: string;
  readonly bootTimeoutMs?: number;
  readonly iframeFactory?: () => HTMLIFrameElement;
}

interface HostInboundMessage {
  readonly source?: string;
  readonly type?: string;
  readonly idols?: readonly GakumasIdolOption[];
  readonly idolId?: string;
  readonly costume?: string;
  readonly message?: string;
  readonly zone?: AvatarClickZone;
}

export class Gakumas3dAvatarAdapter implements AvatarAdapter {
  private readonly hostUrl: string;
  private readonly bootTimeoutMs: number;
  private readonly iframeFactory?: () => HTMLIFrameElement;

  private container: HTMLElement | null = null;
  private iframe: HTMLIFrameElement | null = null;
  private hostReady = false;
  private disposed = false;
  private queue: HostCommand[] = [];
  private bootTimer: number | null = null;

  private talkingActive = false;
  private mouthHint = '';
  private lastMouthAmount = 0;

  private clickHandler: (() => void) | null = null;
  private clickZoneHandler: ((zone: AvatarClickZone) => void) | null = null;
  private statusHandler: ((status: AvatarStatusEvent) => void) | null = null;
  private catalogHandler: ((idols: readonly GakumasIdolOption[]) => void) | null = null;

  public constructor(options: Gakumas3dAdapterOptions = {}) {
    this.hostUrl = options.hostUrl ?? '/gakumas-stage/host.html';
    this.bootTimeoutMs = options.bootTimeoutMs ?? 15_000;
    this.iframeFactory = options.iframeFactory;
  }

  public mount(container: HTMLElement): void {
    this.container = container;
    this.disposed = false;
    this.hostReady = false;
    this.queue = [];
    container.innerHTML = '';

    const iframe = this.iframeFactory ? this.iframeFactory() : document.createElement('iframe');
    iframe.className = 'gakumas-stage-frame';
    iframe.title = '3D companion stage';
    iframe.setAttribute('aria-label', '3D companion stage');
    iframe.setAttribute('allowtransparency', 'true');
    iframe.src = this.hostUrl;
    container.appendChild(iframe);
    this.iframe = iframe;

    window.addEventListener('message', this.handleWindowMessage);
    this.statusHandler?.({ state: 'loading', message: 'Starting 3D stage...' });

    if (this.bootTimeoutMs > 0) {
      this.bootTimer = window.setTimeout(() => {
        if (!this.hostReady && !this.disposed) {
          this.statusHandler?.({
            state: 'fallback',
            reason: '3D stage timed out during startup. Using 2D portrait.',
          });
        }
      }, this.bootTimeoutMs);
    }
  }

  public setImageSource(_url: string): void {
    // Unused by the 3D adapter; the 2D fallback overlay handles portrait URLs.
  }

  public setTransform(config: AvatarTransformConfig): void {
    this.send({
      type: 'set_transform',
      scale: config.scale,
      offsetX: config.offsetX,
      offsetY: config.offsetY,
    });
  }

  public setMood(_mood: AvatarMood): void {
    // Semantic cues drive facial expressions and poses in 3D mode.
  }

  public setMouth(amount: number, _vowel?: MouthVowel): void {
    const clamped = Math.max(0, Math.min(1, amount));
    if (Math.abs(clamped - this.lastMouthAmount) < 0.01 && !this.talkingActive) {
      return;
    }
    this.lastMouthAmount = clamped;
    this.send({
      type: 'set_talk',
      level: clamped,
      active: this.talkingActive || clamped > 0.02,
      profileHint: this.mouthHint,
    });
  }

  public setTalking(active: boolean, profileHint?: string): void {
    this.talkingActive = active;
    if (profileHint !== undefined) {
      this.mouthHint = profileHint;
    }
    if (!active) {
      this.lastMouthAmount = 0;
    }
    this.send({
      type: 'set_talk',
      level: active ? this.lastMouthAmount : 0,
      active,
      profileHint: this.mouthHint,
    });
  }

  public setPointerTarget(nx: number, ny: number): void {
    this.send({
      type: 'set_pointer',
      nx: Math.max(-1, Math.min(1, nx)),
      ny: Math.max(-1, Math.min(1, ny)),
    });
  }

  public setLighting(lighting: 'day' | 'night'): void {
    this.send({ type: 'set_lighting', lighting });
  }

  public setCharacter(idolId: string, costume: string, quality: AvatarRendererQuality): void {
    this.send({ type: 'load_character', idolId, costume, quality });
  }

  public playCue(cue: CompanionCue, options?: { readonly returnToIdle?: boolean }): void {
    this.send({
      type: 'play_cue',
      cue,
      returnToIdle: options?.returnToIdle !== false,
    });
  }

  public setClickHandler(handler: (() => void) | null): void {
    this.clickHandler = handler;
  }

  public setClickZoneHandler(handler: ((zone: AvatarClickZone) => void) | null): void {
    this.clickZoneHandler = handler;
  }

  public setStatusHandler(handler: ((status: AvatarStatusEvent) => void) | null): void {
    this.statusHandler = handler;
  }

  public setCatalogHandler(handler: ((idols: readonly GakumasIdolOption[]) => void) | null): void {
    this.catalogHandler = handler;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearBootTimer();
    window.removeEventListener('message', this.handleWindowMessage);
    if (this.hostReady) {
      this.postRaw({ type: 'dispose' });
    }
    this.queue = [];
    this.hostReady = false;
    if (this.iframe && this.iframe.parentElement) {
      this.iframe.parentElement.removeChild(this.iframe);
    }
    if (this.container) {
      this.container.innerHTML = '';
    }
    this.iframe = null;
    this.container = null;
  }

  private clearBootTimer(): void {
    if (this.bootTimer !== null) {
      window.clearTimeout(this.bootTimer);
      this.bootTimer = null;
    }
  }

  private send(cmd: HostCommand): void {
    if (this.disposed) return;
    if (!this.hostReady) {
      if (COALESCE_TYPES.has(cmd.type)) {
        const idx = this.queue.findIndex((item) => item.type === cmd.type);
        if (idx !== -1) {
          this.queue[idx] = cmd;
          return;
        }
      }
      this.queue.push(cmd);
      return;
    }
    this.postRaw(cmd);
  }

  private postRaw(cmd: HostCommand): void {
    const target = this.iframe?.contentWindow;
    if (!target) return;
    try {
      target.postMessage(cmd, window.location.origin);
    } catch {
      // Ignore cross-origin or detached frames.
    }
  }

  private readonly handleWindowMessage = (ev: MessageEvent): void => {
    if (this.disposed || !this.iframe) return;
    if (ev.origin !== window.location.origin) return;
    if (ev.source !== this.iframe.contentWindow) return;
    const msg = ev.data as HostInboundMessage | null;
    if (!msg || typeof msg !== 'object' || msg.source !== 'gakumas-stage-host') return;

    switch (msg.type) {
      case 'host_ready': {
        this.hostReady = true;
        this.clearBootTimer();
        if (Array.isArray(msg.idols)) {
          this.catalogHandler?.(msg.idols);
        }
        const pending = this.queue.splice(0);
        for (const cmd of pending) {
          this.postRaw(cmd);
        }
        break;
      }
      case 'character_loading':
        this.statusHandler?.({
          state: 'loading',
          message: msg.message || 'Loading 3D model...',
        });
        break;
      case 'character_ready':
        this.statusHandler?.({
          state: 'ready',
          idolId: msg.idolId,
          costume: msg.costume,
        });
        break;
      case 'character_error':
        this.statusHandler?.({
          state: 'error',
          message: msg.message || 'Could not load 3D character.',
        });
        break;
      case 'webgl_error':
        this.clearBootTimer();
        this.statusHandler?.({
          state: 'fallback',
          reason: msg.message || 'WebGL unavailable. Using 2D portrait.',
        });
        break;
      case 'click_zone':
        if (msg.zone === 'head' || msg.zone === 'body') {
          if (this.clickZoneHandler) {
            this.clickZoneHandler(msg.zone);
          } else {
            this.clickHandler?.();
          }
        }
        break;
      default:
        break;
    }
  };
}
