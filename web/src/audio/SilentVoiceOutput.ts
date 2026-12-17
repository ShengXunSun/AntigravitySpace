import type { MouthVowel } from '@antigravity-space/shared';
import type { VoiceOutput, VoiceSettings, VoiceUtterance } from './VoiceOutput.js';

export class SilentVoiceOutput implements VoiceOutput {
  public enqueue(_utterance: string | VoiceUtterance): void {}
  public updateSettings(_settings: VoiceSettings): void {}
  public interrupt(): void {}
  public isBusy(): boolean {
    return false;
  }
  public onStart(_cb: () => void): () => void {
    return () => {};
  }
  public onMouthFrame(_cb: (amount: number, vowel?: MouthVowel) => void): () => void {
    return () => {};
  }
  public onIdle(_cb: () => void): () => void {
    return () => {};
  }
  public dispose(): void {}
}
