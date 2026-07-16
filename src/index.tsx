import type {
  AlbumMetadata,
  GaplessTrack,
  TrackProgress,
} from './MyNativeAudio.nitro';
import { native } from './trackPlayer/native';
import { syncQueueFromGaplessTracks } from './trackPlayer/trackPlayer';

export type { AlbumMetadata, GaplessTrack, TrackProgress };

export {
  default as TrackPlayer,
  default,
  Event,
  State,
  Capability,
  RepeatMode,
  AppKilledPlaybackBehavior,
  useTrackPlayerEvents,
  useProgress,
  usePlaybackState,
  useActiveTrack,
  setupPlayer,
  updateOptions,
  registerPlaybackService,
  addEventListener,
  add,
  setQueue,
  remove,
  removeUpcomingTracks,
  move,
  reset,
  getQueue,
  getTrack,
  getActiveTrack,
  getActiveTrackIndex as getActiveTrackIndexAsync,
  getProgress,
  getPlaybackState,
  getPlayWhenReady,
  setPlayWhenReady,
  play as playAsync,
  pause as pauseAsync,
  stop as stopAsync,
  retry,
  seekTo,
  skip,
  skipToNext,
  skipToPrevious,
  getRate,
  setRate,
  getVolume as getVolumeAsync,
  setVolume,
  getRepeatMode,
  setRepeatMode,
  updateNowPlayingMetadata,
  updateMetadataForTrack,
} from './trackPlayer';

export type {
  Track,
  AddTrack,
  Progress,
  PlaybackState,
  PlayerOptions,
  UpdateOptions,
  NowPlayingMetadata,
  ServiceHandler,
} from './trackPlayer';

function normalizeAlbum(album: AlbumMetadata): AlbumMetadata {
  return {
    id: album.id ?? '',
    title: album.title ?? '',
    artist: album.artist ?? '',
    coverUrl: album.coverUrl ?? '',
    hlsUrl: album.hlsUrl ?? '',
    totalDuration: album.totalDuration ?? 0,
  };
}

function normalizeGaplessTrack(
  track: GaplessTrack,
  fallbackIndex: number
): GaplessTrack {
  return {
    id: track.id ?? String(fallbackIndex),
    index: track.index ?? fallbackIndex + 1,
    title: track.title ?? '',
    artist: track.artist ?? '',
    duration: track.duration ?? 0,
    startTime: track.startTime ?? 0,
    hlsUrl: track.hlsUrl ?? '',
    artwork: track.artwork ?? '',
  };
}

/** Gapless album helper (extension beyond RNTP). */
export function loadAlbum(album: AlbumMetadata, tracks: GaplessTrack[]) {
  let cumulativeStart = 0;
  const normalizedTracks = tracks.map((track, index) => {
    const startTime = track.startTime ?? cumulativeStart;
    cumulativeStart = startTime + (track.duration ?? 0);
    return normalizeGaplessTrack({ ...track, startTime }, index);
  });

  native.loadAlbum(normalizeAlbum(album), normalizedTracks);
  syncQueueFromGaplessTracks(
    normalizedTracks.map((track) => ({
      id: track.id,
      url: track.hlsUrl,
      title: track.title,
      artist: track.artist,
      artwork: track.artwork,
      duration: track.duration,
      type: 'hls' as const,
    }))
  );
}

export function loadHls(hlsUrl: string) {
  native.loadHls(hlsUrl);
}

export function setTrackMap(tracks: GaplessTrack[]) {
  native.setTrackMap(tracks);
}

/** Sync helper kept for existing example code. */
export function getActiveTrackIndex() {
  return native.getActiveTrackIndex();
}

export function getTrackProgress(): TrackProgress {
  return native.getTrackProgress();
}

export function seekToTrack(index: number) {
  native.seekToTrack(index);
}

export function skipToNextTrack() {
  native.skipToNextTrack();
}

export function skipToPreviousTrack() {
  native.skipToPreviousTrack();
}

export function load(url: string) {
  native.load(url);
}

export function loadQueue(urls: string[]) {
  native.loadQueue(urls);
}

export function play() {
  native.play();
}

export function pause() {
  native.pause();
}

export function stop() {
  native.stop();
}

export function seek(time: number) {
  native.seek(Math.max(0, time));
}

export function duration() {
  return native.duration();
}

export function currentTime() {
  return native.currentTime();
}

export function isPlaying() {
  return native.isPlaying();
}

export function next() {
  native.next();
}

export function prev() {
  native.previous();
}

export function increaseVolume(step?: number) {
  native.increaseVolume(step ?? 0.1);
}

export function decreaseVolume(step?: number) {
  native.decreaseVolume(step ?? 0.1);
}

export function getVolume() {
  return native.volume();
}

export function toggleMute() {
  native.toggleMute();
}

/** Direct HybridObject for advanced/custom usage. */
export { native as MyNativeAudioHybridObject };
