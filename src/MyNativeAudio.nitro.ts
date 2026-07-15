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

  // RNTP-style queue mutate (URL-based)
  setQueueUrls(urls: string[], startIndex: number): void;
  addUrls(urls: string[], insertBeforeIndex: number): void;
  removeIndexes(indexes: number[]): void;
  moveTrack(fromIndex: number, toIndex: number): void;
  resetQueue(): void;
  skipTo(index: number): void;
  removeUpcomingTracks(): void;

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
  buffered(): number;
  getPlaybackStateValue(): string;
  getPlayWhenReady(): boolean;
  setPlayWhenReady(value: boolean): void;
  getRate(): number;
  setRate(rate: number): void;
  getRepeatModeValue(): string;
  setRepeatModeValue(mode: string): void;
  retry(): void;

  // Extensions — crossfade between queued items (0 disables)
  setCrossfadeDuration(seconds: number): void;
  getCrossfadeDuration(): number;

  // Volume
  setVolume(value: number): void;
  volume(): number;
  increaseVolume(step: number): void;
  decreaseVolume(step: number): void;
  mute(): void;
  unmute(): void;
  toggleMute(): void;
  isMutedValue(): boolean;

  // Now playing metadata for notifications / lock screen
  updateNowPlayingMetadata(
    title: string,
    artist: string,
    artworkUrl: string,
    duration: number
  ): void;

  // Events
  // Note: avoid (string) => void callbacks — Nitrogen generates Func_void_std__string
  // which breaks Swift↔C++ interop because `__` is reserved in C++ identifiers.
  onTrackEnd(callback: () => void): () => void;
  onActiveTrackChanged(callback: () => void): () => void;
  onPlaybackQueueEnded(callback: () => void): () => void;
  onPlaybackStateChanged(callback: () => void): () => void;
  onPlaybackError(callback: () => void): () => void;
  onRemoteCommand(callback: () => void): () => void;
  getLastErrorMessage(): string;
  getLastRemoteCommand(): string;
  getLastRemoteValue(): number;
}
