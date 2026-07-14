import type { HybridObject } from 'react-native-nitro-modules';

export interface GaplessTrack {
  id: string;
  index: number;
  title: string;
  artist: string;
  duration: number;
  startTime: number;
  hlsUrl: string;
  artwork: string;
}

export interface AlbumMetadata {
  id: string;
  title: string;
  artist: string;
  coverUrl: string;
  hlsUrl: string;
  totalDuration: number;
}

export interface TrackProgress {
  position: number;
  duration: number;
  albumPosition: number;
}

export interface MyNativeAudio
  extends HybridObject<{ ios: 'swift'; android: 'kotlin' }> {
  // Gapless HLS album
  loadAlbum(album: AlbumMetadata, tracks: GaplessTrack[]): void;
  loadHls(hlsUrl: string): void;
  setTrackMap(tracks: GaplessTrack[]): void;
  getActiveTrackIndex(): number;
  getTrackProgress(): TrackProgress;
  seekToTrack(index: number): void;
  skipToNextTrack(): void;
  skipToPreviousTrack(): void;

  // Legacy single-file / multi-file queue
  load(urlString: string): void;
  loadQueue(urls: string[]): void;

  // Transport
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

  // Volume
  setVolume(value: number): void;
  volume(): number;
  increaseVolume(step: number): void;
  decreaseVolume(step: number): void;
  mute(): void;
  unmute(): void;
  toggleMute(): void;
  isMutedValue(): boolean;

  // Events
  onTrackEnd(callback: () => void): () => void;
  onActiveTrackChanged(callback: () => void): () => void;
  onPlaybackQueueEnded(callback: () => void): () => void;
}
