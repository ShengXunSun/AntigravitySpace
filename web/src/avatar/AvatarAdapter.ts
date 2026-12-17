import type { AvatarClickZone, AvatarMood, CompanionCue, MouthVowel } from '@antigravity-space/shared';

export type AvatarRendererMode = '3d' | '2d';
export type AvatarRendererQuality = 'high' | 'balanced';

export interface AvatarTransformConfig {
  readonly scale: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly bounceIntensity: number;
  readonly auraIntensity: number;
}

export interface GakumasCostumeOption {
  readonly id: string;
  readonly label: string;
  readonly group: string;
  readonly localOnly: boolean;
}

export interface GakumasIdolOption {
  readonly id: string;
  readonly name: string;
  readonly hasDedicatedVisemes: boolean;
  readonly costumes: readonly GakumasCostumeOption[];
}

export type AvatarStatusEvent =
  | { readonly state: 'loading'; readonly message: string }
  | { readonly state: 'ready'; readonly idolId?: string; readonly costume?: string }
  | { readonly state: 'fallback'; readonly reason: string }
  | { readonly state: 'error'; readonly message: string };

export interface AvatarAdapter {
  mount(container: HTMLElement): void;
  setImageSource(url: string): void;
  setTransform(config: AvatarTransformConfig): void;
  setMood(mood: AvatarMood): void;
  setMouth(amount: number, vowel?: MouthVowel): void;
  setPointerTarget(nx: number, ny: number): void;
  setClickHandler(handler: (() => void) | null): void;
  setClickZoneHandler?(handler: ((zone: AvatarClickZone) => void) | null): void;
  setStatusHandler?(handler: ((status: AvatarStatusEvent) => void) | null): void;
  setCatalogHandler?(handler: ((idols: readonly GakumasIdolOption[]) => void) | null): void;
  playCue?(cue: CompanionCue, options?: { readonly returnToIdle?: boolean }): void;
  setLighting?(lighting: 'day' | 'night'): void;
  setCharacter?(idolId: string, costume: string, quality: AvatarRendererQuality): void;
  setTalking?(active: boolean, profileHint?: string): void;
  dispose(): void;
}
