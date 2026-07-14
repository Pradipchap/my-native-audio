import { NitroModules } from 'react-native-nitro-modules';
import type {
  AlbumMetadata,
  GaplessTrack,
  MyNativeAudio,
  TrackProgress,
} from './MyNativeAudio.nitro';

export type { AlbumMetadata, GaplessTrack, TrackProgress };

const MyNativeAudioHybridObject =
  NitroModules.createHybridObject<MyNativeAudio>('MyNativeAudio');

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

function normalizeTrack(track: GaplessTrack, fallbackIndex: number): GaplessTrack {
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

export function loadAlbum(album: AlbumMetadata, tracks: GaplessTrack[]) {
  let cumulativeStart = 0;
  const normalizedTracks = tracks.map((track, index) => {
    const startTime = track.startTime ?? cumulativeStart;
    cumulativeStart = startTime + (track.duration ?? 0);
    return normalizeTrack({ ...track, startTime }, index);
  });

  MyNativeAudioHybridObject.loadAlbum(normalizeAlbum(album), normalizedTracks);
}

export function loadHls(hlsUrl: string) {
  MyNativeAudioHybridObject.loadHls(hlsUrl);
}

export function setTrackMap(tracks: GaplessTrack[]) {
  MyNativeAudioHybridObject.setTrackMap(tracks);
}

export function getActiveTrackIndex() {
  return MyNativeAudioHybridObject.getActiveTrackIndex();
}

export function getTrackProgress(): TrackProgress {
  return MyNativeAudioHybridObject.getTrackProgress();
}

export function seekToTrack(index: number) {
  MyNativeAudioHybridObject.seekToTrack(index);
}

export function skipToNextTrack() {
  MyNativeAudioHybridObject.skipToNextTrack();
}

export function skipToPreviousTrack() {
  MyNativeAudioHybridObject.skipToPreviousTrack();
}

export function load(url: string) {
  MyNativeAudioHybridObject.load(url);
}

export function loadQueue(urls: string[]) {
  MyNativeAudioHybridObject.loadQueue(urls);
}

export function play() {
  MyNativeAudioHybridObject.play();
}

export function pause() {
  MyNativeAudioHybridObject.pause();
}

export function stop() {
  MyNativeAudioHybridObject.stop();
}

export function seek(time: number) {
  MyNativeAudioHybridObject.seek(Math.max(0, time));
}

export function duration() {
  return MyNativeAudioHybridObject.duration();
}

export function currentTime() {
  return MyNativeAudioHybridObject.currentTime();
}

export function isPlaying() {
  return MyNativeAudioHybridObject.isPlaying();
}

export function next() {
  MyNativeAudioHybridObject.next();
}

export function prev() {
  MyNativeAudioHybridObject.previous();
}

export function increaseVolume(step?: number) {
  MyNativeAudioHybridObject.increaseVolume(step ?? 0.1);
}

export function decreaseVolume(step?: number) {
  MyNativeAudioHybridObject.decreaseVolume(step ?? 0.1);
}

export function getVolume() {
  return MyNativeAudioHybridObject.volume();
}

export function toggleMute() {
  MyNativeAudioHybridObject.toggleMute();
}

export default MyNativeAudioHybridObject;
