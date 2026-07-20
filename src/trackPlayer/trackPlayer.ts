import { Event, RepeatMode, State } from './constants';
import { emitter } from './emitter';
import { native } from './native';
import type {
  AddTrack,
  NowPlayingMetadata,
  PlayerOptions,
  Progress,
  ServiceHandler,
  Track,
  UpdateOptions,
} from './types';
import {
  clearQueueCache,
  getIsSetup,
  getProgressIntervalMs,
  getProgressTimer,
  getQueueCache,
  getServiceFactory,
  getServiceStarted,
  insertQueueCache,
  moveQueueCache,
  removeQueueCacheIndexes,
  setIsSetup,
  setProgressIntervalMs,
  setProgressTimer,
  setQueueCache,
  setServiceFactory,
  setServiceStarted,
} from './state';

function ensureSetup() {
  if (!getIsSetup()) {
    throw new Error('The player is not initialized. Call setupPlayer first.');
  }
}

function resolveUrl(url: string | number): string {
  if (typeof url === 'number') {
    // Metro asset number — not resolved natively; apps should pass URI strings.
    return String(url);
  }
  return url;
}

function normalizeTrack(track: AddTrack, index: number): Track {
  return {
    ...track,
    id: track.id ?? String(index),
    url: resolveUrl(track.url),
    title: track.title ?? '',
    artist: track.artist ?? '',
    artwork:
      typeof track.artwork === 'number'
        ? String(track.artwork)
        : track.artwork ?? '',
    duration: track.duration ?? 0,
  };
}

function mapNativeState(value: string): State {
  switch (value) {
    case 'idle':
      return State.None;
    case 'buffering':
    case 'loading':
      return State.Buffering;
    case 'ready':
      return State.Ready;
    case 'playing':
      return State.Playing;
    case 'paused':
      return State.Paused;
    case 'ended':
      return State.Ended;
    case 'stopped':
      return State.Stopped;
    case 'error':
      return State.Error;
    default:
      return State.None;
  }
}

let bridgesAttached = false;

function syncNowPlayingFromActiveTrack() {
  // Metadata-only path: refreshes notification / Now Playing fields.
  // Never calls loadAlbum / setQueue / reset — keeps the gapless queue intact.
  const index = Math.max(0, Math.floor(native.getActiveTrackIndex()));
  const track = getQueueCache()[index];
  if (!track) return;
  native.updateNowPlayingMetadata(
    track.title ?? '',
    track.artist ?? '',
    typeof track.artwork === 'string' ? track.artwork : '',
    track.duration ?? 0
  );
}

function attachNativeBridges() {
  if (bridgesAttached) return;
  bridgesAttached = true;

  native.onPlaybackStateChanged(() => {
    emitter.emit(Event.PlaybackState, {
      state: mapNativeState(native.getPlaybackStateValue()),
    });
  });

  native.onActiveTrackChanged(() => {
    const index = Math.floor(native.getActiveTrackIndex());
    const track = getQueueCache()[index];
    const lastIndex = Math.max(0, index - 1);
    emitter.emit(Event.PlaybackActiveTrackChanged, {
      lastIndex,
      lastTrack: getQueueCache()[lastIndex],
      lastPosition: native.currentTime(),
      index,
      track,
    });
    // Do not also emit PlaybackTrackChanged here — apps often treat that as
    // "auto-advance queue", which wrongly skips one track on manual seeks.
    syncNowPlayingFromActiveTrack();
  });

  native.onTrackEnd(() => {
    // Natural end of a track (forward transition). Useful for queue UIs.
    emitter.emit(Event.PlaybackTrackChanged, {
      track: Math.max(0, Math.floor(native.getActiveTrackIndex()) - 1),
      nextTrack: Math.floor(native.getActiveTrackIndex()),
      position: 0,
    });
  });

  native.onPlaybackQueueEnded(() => {
    emitter.emit(Event.PlaybackQueueEnded, {
      track: Math.floor(native.getActiveTrackIndex()),
      position: native.currentTime(),
    });
  });

  native.onPlaybackError(() => {
    emitter.emit(Event.PlaybackError, {
      code: 'playback',
      message: native.getLastErrorMessage(),
    });
  });

  native.onRemoteCommand(() => {
    const command = native.getLastRemoteCommand();
    const value = native.getLastRemoteValue();
    switch (command) {
      case 'play':
        emitter.emit(Event.RemotePlay, undefined);
        break;
      case 'pause':
        emitter.emit(Event.RemotePause, undefined);
        break;
      case 'stop':
        emitter.emit(Event.RemoteStop, undefined);
        break;
      case 'next':
        emitter.emit(Event.RemoteNext, undefined);
        break;
      case 'previous':
        emitter.emit(Event.RemotePrevious, undefined);
        break;
      case 'seek':
        emitter.emit(Event.RemoteSeek, { position: value });
        break;
      case 'jumpForward':
        emitter.emit(Event.RemoteJumpForward, { interval: value });
        break;
      case 'jumpBackward':
        emitter.emit(Event.RemoteJumpBackward, { interval: value });
        break;
      default:
        break;
    }
  });
}

function restartProgressTimer() {
  const existing = getProgressTimer();
  if (existing) {
    clearInterval(existing);
    setProgressTimer(null);
  }
  const ms = getProgressIntervalMs();
  if (!ms || ms <= 0) return;
  const timer = setInterval(() => {
    if (!getIsSetup()) return;
    const progress = {
      position: native.currentTime(),
      duration: native.duration(),
      buffered: native.buffered(),
      track: Math.floor(native.getActiveTrackIndex()),
    };
    emitter.emit(Event.PlaybackProgressUpdated, progress);
  }, ms * 1000);
  setProgressTimer(timer);
}

async function maybeStartService() {
  if (getServiceStarted()) return;
  const factory = getServiceFactory();
  if (!factory) return;
  setServiceStarted(true);
  await factory();
}

export async function setupPlayer(_options?: PlayerOptions): Promise<void> {
  if (getIsSetup()) return;
  setIsSetup(true);
  attachNativeBridges();
  await maybeStartService();
}

export async function updateOptions(options: UpdateOptions = {}): Promise<void> {
  ensureSetup();
  if (typeof options.progressUpdateEventInterval === 'number') {
    setProgressIntervalMs(options.progressUpdateEventInterval);
    restartProgressTimer();
  }
  if (typeof options.crossfadeDuration === 'number') {
    native.setCrossfadeDuration(Math.max(0, options.crossfadeDuration));
  }
  // capabilities / compactCapabilities / notificationCapabilities are accepted for
  // RNTP API parity but not applied yet — remote buttons stay play/pause/next/prev/seek.
}

export function registerPlaybackService(factory: () => ServiceHandler): void {
  setServiceFactory(() => factory()());
}

export function addEventListener<T = any>(
  event: Event | string,
  listener: (payload: T) => void
) {
  return emitter.addListener(event, listener as any);
}

export async function add(
  tracks: AddTrack | AddTrack[],
  insertBeforeIndex?: number
): Promise<number | void> {
  ensureSetup();
  const list = (Array.isArray(tracks) ? tracks : [tracks]).map((t, i) =>
    normalizeTrack(t, getQueueCache().length + i)
  );
  const insertAt =
    insertBeforeIndex === undefined
      ? getQueueCache().length
      : Math.max(0, Math.min(insertBeforeIndex, getQueueCache().length));

  insertQueueCache(list, insertAt);
  native.addUrls(
    list.map((t) => String(t.url)),
    insertAt
  );
  return insertAt;
}

export async function setQueue(tracks: AddTrack[]): Promise<void> {
  ensureSetup();
  const list = tracks.map((t, i) => normalizeTrack(t, i));
  setQueueCache(list);
  native.setQueueUrls(
    list.map((t) => String(t.url)),
    0
  );
}

export async function remove(indexes: number | number[]): Promise<void> {
  ensureSetup();
  const list = Array.isArray(indexes) ? indexes : [indexes];
  removeQueueCacheIndexes(list);
  native.removeIndexes(list);
}

export async function removeUpcomingTracks(): Promise<void> {
  ensureSetup();
  const active = Math.floor(native.getActiveTrackIndex());
  const toRemove = getQueueCache()
    .map((_, i) => i)
    .filter((i) => i > active);
  removeQueueCacheIndexes(toRemove);
  native.removeUpcomingTracks();
}

export async function move(fromIndex: number, toIndex: number): Promise<void> {
  ensureSetup();
  moveQueueCache(fromIndex, toIndex);
  native.moveTrack(fromIndex, toIndex);
}

export async function reset(): Promise<void> {
  ensureSetup();
  clearQueueCache();
  native.resetQueue();
}

export async function getQueue(): Promise<Track[]> {
  ensureSetup();
  return [...getQueueCache()];
}

export async function getTrack(index: number): Promise<Track | undefined> {
  ensureSetup();
  return getQueueCache()[index];
}

export async function getActiveTrackIndex(): Promise<number | undefined> {
  ensureSetup();
  const index = Math.floor(native.getActiveTrackIndex());
  if (getQueueCache().length === 0) return undefined;
  return index;
}

export async function getActiveTrack(): Promise<Track | undefined> {
  ensureSetup();
  const index = await getActiveTrackIndex();
  if (index === undefined) return undefined;
  return getQueueCache()[index];
}

export async function getProgress(): Promise<Progress> {
  ensureSetup();
  return {
    position: native.currentTime(),
    duration: native.duration(),
    buffered: native.buffered(),
  };
}

export async function getPlaybackState(): Promise<{ state: State }> {
  ensureSetup();
  return { state: mapNativeState(native.getPlaybackStateValue()) };
}

export async function getPlayWhenReady(): Promise<boolean> {
  ensureSetup();
  return native.getPlayWhenReady();
}

export async function setPlayWhenReady(playWhenReady: boolean): Promise<boolean> {
  ensureSetup();
  native.setPlayWhenReady(playWhenReady);
  emitter.emit(Event.PlaybackPlayWhenReadyChanged, { playWhenReady });
  return playWhenReady;
}

export async function play(): Promise<void> {
  ensureSetup();
  native.play();
}

export async function pause(): Promise<void> {
  ensureSetup();
  native.pause();
}

export async function stop(): Promise<void> {
  ensureSetup();
  native.stop();
}

export async function retry(): Promise<void> {
  ensureSetup();
  native.retry();
}

export async function seekTo(position: number): Promise<void> {
  ensureSetup();
  native.seek(Math.max(0, position));
}

export async function skip(index: number, initialPosition?: number): Promise<void> {
  ensureSetup();
  native.skipTo(index);
  if (typeof initialPosition === 'number') {
    native.seek(Math.max(0, initialPosition));
  }
  syncNowPlayingFromActiveTrack();
}

export async function skipToNext(initialPosition?: number): Promise<void> {
  ensureSetup();
  native.next();
  if (typeof initialPosition === 'number') {
    native.seek(Math.max(0, initialPosition));
  }
  syncNowPlayingFromActiveTrack();
}

export async function skipToPrevious(initialPosition?: number): Promise<void> {
  ensureSetup();
  native.previous();
  if (typeof initialPosition === 'number') {
    native.seek(Math.max(0, initialPosition));
  }
  syncNowPlayingFromActiveTrack();
}

export async function getRate(): Promise<number> {
  ensureSetup();
  return native.getRate();
}

export async function setRate(rate: number): Promise<void> {
  ensureSetup();
  native.setRate(rate);
}

export async function getVolume(): Promise<number> {
  ensureSetup();
  return native.volume();
}

export async function setVolume(volume: number): Promise<void> {
  ensureSetup();
  native.setVolume(volume);
}

export async function getRepeatMode(): Promise<RepeatMode> {
  ensureSetup();
  const value = native.getRepeatModeValue();
  if (value === 'track') return RepeatMode.Track;
  if (value === 'queue') return RepeatMode.Queue;
  return RepeatMode.Off;
}

export async function setRepeatMode(mode: RepeatMode): Promise<RepeatMode> {
  ensureSetup();
  native.setRepeatModeValue(mode);
  return mode;
}

export async function updateNowPlayingMetadata(
  metadata: NowPlayingMetadata
): Promise<void> {
  ensureSetup();
  native.updateNowPlayingMetadata(
    metadata.title ?? '',
    metadata.artist ?? '',
    metadata.artwork ?? '',
    metadata.duration ?? 0
  );
}

export async function updateMetadataForTrack(
  trackIndex: number,
  metadata: NowPlayingMetadata
): Promise<void> {
  ensureSetup();
  const queue = getQueueCache();
  if (trackIndex < 0 || trackIndex >= queue.length) return;
  const existing = queue[trackIndex];
  if (!existing) return;
  queue[trackIndex] = {
    ...existing,
    title: metadata.title ?? existing.title,
    artist: metadata.artist ?? existing.artist,
    album: metadata.album ?? existing.album,
    artwork: metadata.artwork ?? existing.artwork,
    duration: metadata.duration ?? existing.duration,
  };
  setQueueCache(queue);
  const active = Math.floor(native.getActiveTrackIndex());
  if (active === trackIndex) {
    await updateNowPlayingMetadata(metadata);
  }
}

/** Sync JS queue metadata after gapless loadAlbum without replacing native media. */
export function syncQueueFromGaplessTracks(tracks: Track[]) {
  setQueueCache(tracks.map((t, i) => normalizeTrack(t as AddTrack, i)));
}
