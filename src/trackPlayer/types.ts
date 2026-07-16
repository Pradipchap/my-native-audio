import type { Capability, RepeatMode, State } from './constants';

export type TrackType = 'default' | 'hls' | 'dash' | 'smoothstreaming';

export interface Track {
  id?: string;
  url: string | number;
  title?: string;
  artist?: string;
  album?: string;
  genre?: string;
  date?: string;
  artwork?: string | number;
  duration?: number;
  headers?: Record<string, string>;
  userAgent?: string;
  contentType?: string;
  pitchAlgorithm?: string;
  type?: TrackType;
  [key: string]: unknown;
}

export type AddTrack = Track;

export interface Progress {
  position: number;
  duration: number;
  buffered: number;
}

export interface PlaybackState {
  state: State;
}

export interface PlayerOptions {
  minBuffer?: number;
  maxBuffer?: number;
  playBuffer?: number;
  backBuffer?: number;
  maxCacheSize?: number;
  iosCategory?: string;
  iosCategoryMode?: string;
  iosCategoryOptions?: string[];
  waitForBuffer?: boolean;
  autoUpdateMetadata?: boolean;
  autoHandleInterruptions?: boolean;
}

export interface UpdateOptions {
  android?: {
    appKilledPlaybackBehavior?: string;
  };
  capabilities?: Capability[];
  compactCapabilities?: Capability[];
  notificationCapabilities?: Capability[];
  progressUpdateEventInterval?: number;
  forwardJumpInterval?: number;
  backwardJumpInterval?: number;
  alwaysPauseOnInterruption?: boolean;
  /** Extension: overlap next track (seconds). `0` disables. Default `0.12` on iOS. */
  crossfadeDuration?: number;
}

export interface NowPlayingMetadata {
  title?: string;
  artist?: string;
  album?: string;
  genre?: string;
  date?: string;
  artwork?: string;
  duration?: number;
  elapsedTime?: number;
}

export type ServiceHandler = () => Promise<void>;

export type { RepeatMode };
