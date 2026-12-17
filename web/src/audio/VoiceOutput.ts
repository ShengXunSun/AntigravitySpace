import type { AvatarMood, MouthVowel } from '@antigravity-space/shared';

export interface VoiceSettings {
  readonly volume: number;
  readonly muted: boolean;
}

export interface VoiceUtterance {
  readonly text: string;
  readonly styleCaption?: string;
  readonly mood?: AvatarMood;
  readonly voice?: string;
}

export interface VoiceOutput {
  enqueue(utterance: string | VoiceUtterance): void;
  updateSettings(settings: VoiceSettings): void;
  interrupt(): void;
  isBusy(): boolean;
  onStart(cb: () => void): () => void;
  onMouthFrame(cb: (amount: number, vowel?: MouthVowel) => void): () => void;
  onIdle(cb: () => void): () => void;
  dispose(): void;
}
