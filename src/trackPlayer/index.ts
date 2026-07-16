export * from './constants';
export * from './types';
export * from './hooks';
export * from './trackPlayer';

import * as TrackPlayerAPI from './trackPlayer';

const TrackPlayer = {
  setupPlayer: TrackPlayerAPI.setupPlayer,
  updateOptions: TrackPlayerAPI.updateOptions,
  registerPlaybackService: TrackPlayerAPI.registerPlaybackService,
  addEventListener: TrackPlayerAPI.addEventListener,
  add: TrackPlayerAPI.add,
  setQueue: TrackPlayerAPI.setQueue,
  remove: TrackPlayerAPI.remove,
  removeUpcomingTracks: TrackPlayerAPI.removeUpcomingTracks,
  move: TrackPlayerAPI.move,
  reset: TrackPlayerAPI.reset,
  getQueue: TrackPlayerAPI.getQueue,
  getTrack: TrackPlayerAPI.getTrack,
  getActiveTrackIndex: TrackPlayerAPI.getActiveTrackIndex,
  getActiveTrack: TrackPlayerAPI.getActiveTrack,
  getProgress: TrackPlayerAPI.getProgress,
  getPlaybackState: TrackPlayerAPI.getPlaybackState,
  getPlayWhenReady: TrackPlayerAPI.getPlayWhenReady,
  setPlayWhenReady: TrackPlayerAPI.setPlayWhenReady,
  play: TrackPlayerAPI.play,
  pause: TrackPlayerAPI.pause,
  stop: TrackPlayerAPI.stop,
  retry: TrackPlayerAPI.retry,
  seekTo: TrackPlayerAPI.seekTo,
  skip: TrackPlayerAPI.skip,
  skipToNext: TrackPlayerAPI.skipToNext,
  skipToPrevious: TrackPlayerAPI.skipToPrevious,
  getRate: TrackPlayerAPI.getRate,
  setRate: TrackPlayerAPI.setRate,
  getVolume: TrackPlayerAPI.getVolume,
  setVolume: TrackPlayerAPI.setVolume,
  getRepeatMode: TrackPlayerAPI.getRepeatMode,
  setRepeatMode: TrackPlayerAPI.setRepeatMode,
  updateNowPlayingMetadata: TrackPlayerAPI.updateNowPlayingMetadata,
  updateMetadataForTrack: TrackPlayerAPI.updateMetadataForTrack,
};

export default TrackPlayer;
