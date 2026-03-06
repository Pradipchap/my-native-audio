import type { HybridObject } from 'react-native-nitro-modules';

export interface MyNativeAudio
  extends HybridObject<{ ios: 'swift'; android: 'kotlin' }> {
  load(urlString: string): void;
  loadQueue(urls: string[]): void;
  play(): void;
  pause(): void;
  stop(): void;
  next(): void;
  previous(): void;
  seek(seconds: number): void;
  isPlaying(): boolean;
  duration(): number;
  currentTime(): number;
  currentIndexValue(): number;

  // MARK - Volume controls

  setVolume(value: number): void;
  volume(): number;
  increaseVolume(step: number): void;
  decreaseVolume(step: number): void;
  mute(): void;
  unmute(): void;
  toggleMute(): void;
  isMutedValue(): boolean;

  //event methods

  onTrackEnd(callback: () => void): () => void;
}
