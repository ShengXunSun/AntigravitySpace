import type { AvatarClickZone, AvatarMood, MouthVowel } from '@astra/shared';
import type { AvatarAdapter, AvatarStatusEvent, AvatarTransformConfig } from './AvatarAdapter.js';

export const DEFAULT_KOTONE_AVATAR_URL = '/assets/companion/kotone-default.png';
export const FALLBACK_AVATAR_URL = '/assets/avatar-default.png';

const MOOD_GLOW: Record<AvatarMood, string> = {
  neutral: 'rgba(244, 198, 130, 0.34)',
  happy: 'rgba(251, 146, 179, 0.50)',
  thinking: 'rgba(125, 211, 252, 0.44)',
  surprised: 'rgba(250, 204, 21, 0.50)',
  apologetic: 'rgba(165, 180, 252, 0.36)',
};

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export class SpriteAvatarAdapter implements AvatarAdapter {
  private container: HTMLElement | null = null;
  private wrapper: HTMLDivElement | null = null;
  private img: HTMLImageElement | null = null;
  private aura: HTMLDivElement | null = null;

  private mood: AvatarMood = 'neutral';
  private targetMouth = 0;
  private smoothMouth = 0;
  private activeVowel: MouthVowel = 'aa';
  private pointerX = 0;
  private pointerY = 0;
  private smoothX = 0;
  private smoothY = 0;
  private moodPulse = 0;
  private rafId: number | null = null;
  private startTime = performance.now();
  private clickHandler: (() => void) | null = null;
  private clickZoneHandler: ((zone: AvatarClickZone) => void) | null = null;
  private statusHandler: ((status: AvatarStatusEvent) => void) | null = null;
  private reducedMotion = false;
  private triedFallback = false;
  private lastGlowKey = '';
  private lastMoodBg = '';

  private transform: AvatarTransformConfig = {
    scale: 1,
    offsetX: 0,
    offsetY: 0,
    bounceIntensity: 1,
    auraIntensity: 0.7,
  };

  public mount(container: HTMLElement): void {
    this.container = container;
    this.reducedMotion = prefersReducedMotion();
    this.lastGlowKey = '';
    this.lastMoodBg = '';
    container.innerHTML = '';

    const wrapper = document.createElement('div');
    wrapper.className = 'sprite-avatar-wrapper';

    const aura = document.createElement('div');
    aura.className = 'sprite-avatar-aura';

    const img = document.createElement('img');
    img.className = 'sprite-avatar-image';
    img.alt = 'Companion character';
    img.draggable = false;
    img.addEventListener('error', () => {
      if (this.triedFallback || !this.img) return;
      if (this.img.src.endsWith(FALLBACK_AVATAR_URL)) return;
      this.triedFallback = true;
      this.img.src = FALLBACK_AVATAR_URL;
    });
    img.addEventListener('click', (ev) => {
      this.moodPulse = 1;
      if (this.clickZoneHandler) {
        const rect = img.getBoundingClientRect();
        const relY = rect.height > 0 ? (ev.clientY - rect.top) / rect.height : 0.5;
        this.clickZoneHandler(relY < 0.36 ? 'head' : 'body');
      } else {
        this.clickHandler?.();
      }
      if (this.reducedMotion) {
        this.applyStaticVisuals();
      }
    });

    wrapper.appendChild(aura);
    wrapper.appendChild(img);
    container.appendChild(wrapper);

    this.wrapper = wrapper;
    this.aura = aura;
    this.img = img;
    this.startTime = performance.now();
    this.applyStaticVisuals();
    this.statusHandler?.({ state: 'ready' });
    if (!this.reducedMotion) {
      this.startLoop();
    }
  }

  public setImageSource(url: string): void {
    if (this.img) {
      this.triedFallback = false;
      this.img.src = url;
    }
  }

  public setTransform(config: AvatarTransformConfig): void {
    this.transform = config;
    if (this.reducedMotion) {
      this.applyStaticVisuals();
    }
  }

  public setMood(mood: AvatarMood): void {
    if (this.mood !== mood) {
      this.mood = mood;
      this.moodPulse = 1;
      if (this.reducedMotion) {
        this.applyStaticVisuals();
      }
    }
  }

  public setMouth(amount: number, vowel: MouthVowel = 'aa'): void {
    this.targetMouth = Math.max(0, Math.min(1, amount));
    this.activeVowel = vowel;
    if (this.reducedMotion) {
      this.smoothMouth = this.targetMouth;
      this.applyStaticVisuals();
    }
  }

  public setPointerTarget(nx: number, ny: number): void {
    this.pointerX = Math.max(-1, Math.min(1, nx));
    this.pointerY = Math.max(-1, Math.min(1, ny));
  }

  public setClickHandler(handler: (() => void) | null): void {
    this.clickHandler = handler;
  }

  public setClickZoneHandler(handler: ((zone: AvatarClickZone) => void) | null): void {
    this.clickZoneHandler = handler;
  }

  public setStatusHandler(handler: ((status: AvatarStatusEvent) => void) | null): void {
    this.statusHandler = handler;
    if (this.container && handler) {
      handler({ state: 'ready' });
    }
  }

  public dispose(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.container) {
      this.container.innerHTML = '';
    }
    this.container = null;
    this.wrapper = null;
    this.img = null;
    this.aura = null;
  }

  private applyGlow(mouthLevel: number): void {
    if (!this.img || !this.aura) return;
    const glowColor = MOOD_GLOW[this.mood];
    if (this.lastMoodBg !== this.mood) {
      this.lastMoodBg = this.mood;
      this.aura.style.background = `radial-gradient(circle, ${glowColor} 0%, rgba(0, 0, 0, 0) 68%)`;
    }
    const qMouth = Math.round(mouthLevel * 25) / 25;
    const qAura = Math.round(this.transform.auraIntensity * 20) / 20;
    const glowKey = `${this.mood}:${qMouth}:${qAura}`;
    if (this.lastGlowKey === glowKey) return;
    this.lastGlowKey = glowKey;

    const glowStrength = (12 + qMouth * 22) * qAura;
    this.img.style.filter = `drop-shadow(0 12px 24px rgba(15, 18, 34, 0.34)) drop-shadow(0 0 ${glowStrength.toFixed(1)}px ${glowColor})`;

    const auraOpacity = Math.min(1, (0.22 + qMouth * 0.45) * qAura);
    this.aura.style.opacity = auraOpacity.toFixed(3);
    this.aura.style.transform = `scale(${(0.96 + qMouth * 0.2).toFixed(3)})`;
  }

  private applyStaticVisuals(): void {
    if (!this.wrapper) return;
    this.wrapper.style.transform = `translate3d(${this.transform.offsetX.toFixed(1)}px, ${this.transform.offsetY.toFixed(1)}px, 0) scale(${this.transform.scale.toFixed(4)})`;
    this.applyGlow(this.smoothMouth);
  }

  private startLoop(): void {
    const tick = (now: number) => {
      this.rafId = requestAnimationFrame(tick);
      if (!this.wrapper || !this.img || !this.aura) return;

      const t = (now - this.startTime) / 1000;
      this.smoothMouth += (this.targetMouth - this.smoothMouth) * 0.28;
      if (this.smoothMouth < 0.004 && this.targetMouth === 0) this.smoothMouth = 0;
      this.smoothX += (this.pointerX - this.smoothX) * 0.08;
      this.smoothY += (this.pointerY - this.smoothY) * 0.08;
      this.moodPulse *= 0.9;
      if (this.moodPulse < 0.002) this.moodPulse = 0;

      const bounceMult = this.transform.bounceIntensity;
      const idleFloat = Math.sin(t * 1.7) * 3.5;
      const idleBreathScale = 1 + Math.sin(t * 1.7 - 0.6) * 0.006;

      const vowelTilt =
        this.activeVowel === 'ee' || this.activeVowel === 'ih'
          ? 1.2
          : this.activeVowel === 'ou' || this.activeVowel === 'oh'
            ? -1.2
            : 0.35;

      const talkHop = -this.smoothMouth * 12 * bounceMult;
      const talkStretchY = 1 + this.smoothMouth * 0.024 * bounceMult;
      const talkSquashX = 1 - this.smoothMouth * 0.012 * bounceMult;
      const talkTilt = this.smoothMouth * vowelTilt * bounceMult;

      const thinkingSway = this.mood === 'thinking' ? Math.sin(t * 2.5) * 1.2 : 0;
      const happyPop = this.mood === 'happy' ? -this.moodPulse * 12 : 0;
      const surprisedPop = this.mood === 'surprised' ? this.moodPulse * 0.038 : 0;

      const parallaxX = this.smoothX * 8;
      const parallaxY = this.smoothY * 4;
      const rotZ = talkTilt + thinkingSway + this.smoothX * 0.85;

      const totalX = this.transform.offsetX + parallaxX;
      const totalY = this.transform.offsetY + idleFloat + talkHop + happyPop + parallaxY;
      const scaleX = this.transform.scale * idleBreathScale * talkSquashX + surprisedPop;
      const scaleY = this.transform.scale * idleBreathScale * talkStretchY + surprisedPop;

      this.wrapper.style.transform = `translate3d(${totalX.toFixed(1)}px, ${totalY.toFixed(1)}px, 0) scale(${scaleX.toFixed(4)}, ${scaleY.toFixed(4)}) rotate(${rotZ.toFixed(2)}deg)`;
      this.applyGlow(this.smoothMouth);
    };
    this.rafId = requestAnimationFrame(tick);
  }
}
