export interface ITrack {
  id: string;
  url: string;
  title?: string;
  artist?: string;
  thumbnail: string;
}

export enum REPEAT_MODE {
  TRACK_LOOP = 'single-loop',
  QUEUE_LOOP = 'queue-loop',
  OFF = 'off',
}
