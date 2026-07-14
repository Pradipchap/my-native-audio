import type { AlbumMetadata, GaplessTrack } from 'react-native-my-native-audio';

export interface ApiTrack {
  index: number;
  id: string;
  title: string;
  filename: string;
  duration: number;
  startTime?: number;
  hlsUrl: string;
}

export interface ApiAlbum {
  id: string;
  title: string;
  artist: string;
  coverUrl: string;
  hlsUrl: string | null;
  totalDuration?: number;
}

export interface TracksResponse {
  hlsReady: boolean;
  album: ApiAlbum;
  count: number;
  tracks: ApiTrack[];
  message?: string;
}

export interface ITrack {
  id: string;
  title: string;
  artist?: string;
  duration: number;
  startTime: number;
  index: number;
  thumbnail: string;
}

export enum REPEAT_MODE {
  TRACK_LOOP = 'single-loop',
  QUEUE_LOOP = 'queue-loop',
  OFF = 'off',
}

export function toAlbumMetadata(album: ApiAlbum, tracks: ApiTrack[]): AlbumMetadata {
  const totalDuration =
    album.totalDuration ??
    tracks.reduce((sum, track) => sum + track.duration, 0);

  return {
    id: album.id ?? '',
    title: album.title ?? '',
    artist: album.artist ?? '',
    coverUrl: album.coverUrl ?? '',
    hlsUrl: album.hlsUrl ?? tracks[0]?.hlsUrl ?? '',
    totalDuration,
  };
}

export function toGaplessTracks(
  tracks: ApiTrack[],
  album: ApiAlbum
): GaplessTrack[] {
  let cumulativeStart = 0;

  return tracks.map((track) => {
    const startTime = track.startTime ?? cumulativeStart;
    cumulativeStart = startTime + (track.duration ?? 0);

    return {
      id: track.id,
      index: track.index,
      title: track.title,
      artist: album.artist ?? '',
      duration: track.duration ?? 0,
      startTime,
      hlsUrl: track.hlsUrl,
      artwork: album.coverUrl ?? '',
    };
  });
}

export function toUiTracks(tracks: ApiTrack[], album: ApiAlbum): ITrack[] {
  let cumulativeStart = 0;

  return tracks.map((track) => {
    const startTime = track.startTime ?? cumulativeStart;
    cumulativeStart = startTime + (track.duration ?? 0);
    return toUiTrack(track, album, startTime);
  });
}

export function toUiTrack(track: ApiTrack, album: ApiAlbum, startTime = 0): ITrack {
  return {
    id: track.id,
    title: track.title,
    artist: album.artist,
    duration: track.duration,
    startTime: track.startTime ?? startTime,
    index: track.index,
    thumbnail: album.coverUrl ?? '',
  };
}

export function resolveTrackIndex(tracks: ITrack[], time: number): number {
  for (let i = tracks.length - 1; i >= 0; i--) {
    const track = tracks[i];
    if (track && time >= track.startTime) return i;
  }
  return 0;
}
