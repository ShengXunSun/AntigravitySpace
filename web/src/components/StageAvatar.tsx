import { useEffect, useRef, useState } from 'react';
import type { AvatarClickZone, AvatarMood, CompanionCue, MouthVowel, TurnPhase } from '@antigravity-space/shared';
import type {
  AvatarAdapter,
  AvatarRendererMode,
  AvatarRendererQuality,
  AvatarStatusEvent,
  AvatarTransformConfig,
  GakumasIdolOption,
} from '../avatar/AvatarAdapter.js';
import { Gakumas3dAvatarAdapter } from '../avatar/Gakumas3dAvatarAdapter.js';
import { SpriteAvatarAdapter } from '../avatar/SpriteAvatarAdapter.js';
import { useI18n } from '../i18n/index.js';

function localizeStageStatusMessage(message: string, isZh: boolean): string {
  if (!isZh) return message;
  if (message === 'Starting 3D stage...') return '正在启动 3D 舞台...';
  if (message.startsWith('Loading ')) return `正在加载 ${message.slice('Loading '.length)}`;
  return message;
}

export interface CueTrigger {
  readonly id: number;
  readonly cue: CompanionCue;
}

export interface StageAvatarProps {
  readonly avatarUrl: string;
  readonly rendererMode?: AvatarRendererMode;
  readonly idolId?: string;
  readonly costume?: string;
  readonly quality?: AvatarRendererQuality;
  readonly lighting?: 'day' | 'night';
  readonly transform: AvatarTransformConfig;
  readonly mood: AvatarMood;
  readonly phase: TurnPhase;
  readonly cueTrigger?: CueTrigger | null;
  readonly mouthProfileHint?: string;
  readonly activeTool?: string | null;
  readonly subscribeMouth: (cb: (amount: number, vowel?: MouthVowel) => void) => () => void;
  readonly onPetClick: () => void;
  readonly onClickZone?: (zone: AvatarClickZone) => void;
  readonly onCatalogLoaded?: (idols: readonly GakumasIdolOption[]) => void;
  readonly onRendererFallback?: (reason: string) => void;
  readonly onSwitchTo2d?: () => void;
  readonly create3dAdapter?: () => AvatarAdapter;
}

export function StageAvatar(props: StageAvatarProps) {
  const { isZh, t, pick } = useI18n();
  const mode: AvatarRendererMode = props.rendererMode ?? '2d';
  const idolId = props.idolId ?? 'fktn';
  const costume = props.costume ?? 'Default';
  const quality: AvatarRendererQuality = props.quality ?? 'high';
  const lighting = props.lighting ?? 'day';
  const isTalking = props.phase === 'speaking';
  const mouthProfileHint = props.mouthProfileHint ?? '';

  const hostRef = useRef<HTMLDivElement | null>(null);
  const adapterRef = useRef<AvatarAdapter | null>(null);
  const lastCueIdRef = useRef<number>(-1);
  const [status, setStatus] = useState<AvatarStatusEvent>(() =>
    mode === '3d' ? { state: 'loading', message: 'Starting 3D stage...' } : { state: 'ready' },
  );

  const onPetClickRef = useRef(props.onPetClick);
  const onClickZoneRef = useRef(props.onClickZone);
  const onCatalogRef = useRef(props.onCatalogLoaded);
  const onFallbackRef = useRef(props.onRendererFallback);
  const create3dRef = useRef(props.create3dAdapter);
  onPetClickRef.current = props.onPetClick;
  onClickZoneRef.current = props.onClickZone;
  onCatalogRef.current = props.onCatalogLoaded;
  onFallbackRef.current = props.onRendererFallback;
  create3dRef.current = props.create3dAdapter;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    lastCueIdRef.current = -1;

    const adapter: AvatarAdapter =
      mode === '3d'
        ? (create3dRef.current?.() ?? new Gakumas3dAvatarAdapter())
        : new SpriteAvatarAdapter();

    adapter.setStatusHandler?.((next) => {
      setStatus(next);
      if (next.state === 'fallback') {
        onFallbackRef.current?.(next.reason);
      }
    });
    adapter.setCatalogHandler?.((idols) => {
      onCatalogRef.current?.(idols);
    });
    adapter.setClickHandler(() => onPetClickRef.current());
    adapter.setClickZoneHandler?.((zone) => {
      if (onClickZoneRef.current) onClickZoneRef.current(zone);
      else onPetClickRef.current();
    });

    if (mode === '3d') {
      setStatus({ state: 'loading', message: 'Starting 3D stage...' });
    } else {
      setStatus({ state: 'ready' });
    }

    adapter.mount(host);
    adapter.setImageSource(props.avatarUrl);
    adapter.setTransform(props.transform);
    adapter.setMood(props.mood);
    adapter.setLighting?.(lighting);
    adapter.setTalking?.(isTalking, mouthProfileHint);
    if (mode === '3d') {
      adapter.setCharacter?.(idolId, costume, quality);
    }
    adapterRef.current = adapter;

    const unsubMouth = props.subscribeMouth((amount, vowel) => {
      adapter.setMouth(amount, vowel);
    });

    const onPointerMove = (ev: MouseEvent) => {
      const nx = (ev.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      const ny = (ev.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
      adapter.setPointerTarget(nx, ny);
    };
    window.addEventListener('mousemove', onPointerMove, { passive: true });

    return () => {
      window.removeEventListener('mousemove', onPointerMove);
      unsubMouth();
      adapter.dispose();
      if (adapterRef.current === adapter) {
        adapterRef.current = null;
      }
    };
    // Intentionally recreate the adapter only when rendererMode or mouth subscription changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, props.subscribeMouth]);

  useEffect(() => {
    adapterRef.current?.setImageSource(props.avatarUrl);
  }, [props.avatarUrl]);

  useEffect(() => {
    adapterRef.current?.setTransform(props.transform);
  }, [props.transform]);

  useEffect(() => {
    adapterRef.current?.setMood(props.mood);
  }, [props.mood]);

  useEffect(() => {
    adapterRef.current?.setLighting?.(lighting);
  }, [lighting]);

  useEffect(() => {
    if (mode === '3d') {
      adapterRef.current?.setCharacter?.(idolId, costume, quality);
    }
  }, [mode, idolId, costume, quality]);

  useEffect(() => {
    adapterRef.current?.setTalking?.(isTalking, mouthProfileHint);
  }, [isTalking, mouthProfileHint]);

  useEffect(() => {
    const trigger = props.cueTrigger;
    if (!trigger || trigger.id === lastCueIdRef.current) return;
    lastCueIdRef.current = trigger.id;
    adapterRef.current?.playCue?.(trigger.cue, {
      returnToIdle: trigger.cue !== 'think' && trigger.cue !== 'sit' && trigger.cue !== 'idle',
    });
  }, [props.cueTrigger]);

  const show3dPlaceholder = mode === '3d' && status.state !== 'ready';

  return (
    <div className={`stage-avatar-container ${mode === '3d' ? 'stage-avatar-container--3d' : ''}`}>
      <div
        ref={hostRef}
        className={`stage-avatar-host ${mode === '3d' && status.state !== 'ready' ? 'is-hidden-3d' : ''}`}
      />
      {mode === '3d' && (
        <div
          className={`stage-3d-placeholder ${show3dPlaceholder ? 'is-visible' : ''}`}
          aria-hidden={!show3dPlaceholder}
        >
          <div className="sprite-avatar-wrapper">
            <img
              className="sprite-avatar-image stage-3d-placeholder-img"
              src={props.avatarUrl}
              alt=""
              draggable={false}
            />
          </div>
          {status.state === 'loading' && (
            <div className="stage-3d-status-pill" role="status" aria-live="polite">
              <span className="spinner-dot" />
              <span>{localizeStageStatusMessage(status.message, isZh)}</span>
            </div>
          )}
          {status.state === 'error' && (
            <div className="stage-3d-status-pill stage-3d-status-pill--error" role="status">
              <span>{localizeStageStatusMessage(status.message, isZh)}</span>
              <button
                type="button"
                className="stage-3d-status-btn"
                onClick={() => adapterRef.current?.setCharacter?.(idolId, costume, quality)}
              >
                {t('common.retry')}
              </button>
              {props.onSwitchTo2d && (
                <button
                  type="button"
                  className="stage-3d-status-btn"
                  onClick={props.onSwitchTo2d}
                >
                  {pick('Use 2D', '切换为 2D')}
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {(props.phase === 'thinking' || props.activeTool) && (
        <div className="avatar-activity-chip">
          <span className="spinner-dot" />
          <span>
            {props.activeTool
              ? pick(`Using ${props.activeTool}`, `正在使用 ${props.activeTool}`)
              : pick('Thinking...', '思考中...')}
          </span>
        </div>
      )}
    </div>
  );
}
