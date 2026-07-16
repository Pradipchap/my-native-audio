export enum State {
  None = 'none',
  Ready = 'ready',
  Playing = 'playing',
  Paused = 'paused',
  Stopped = 'stopped',
  Ended = 'ended',
  Buffering = 'buffering',
  Loading = 'loading',
  Error = 'error',
}

export enum Event {
  PlaybackState = 'playback-state',
  PlaybackError = 'playback-error',
  PlaybackQueueEnded = 'playback-queue-ended',
  PlaybackTrackChanged = 'playback-track-changed',
  PlaybackActiveTrackChanged = 'playback-active-track-changed',
  PlaybackProgressUpdated = 'playback-progress-updated',
  PlaybackPlayWhenReadyChanged = 'playback-play-when-ready-changed',
  RemotePlay = 'remote-play',
  RemotePause = 'remote-pause',
  RemoteStop = 'remote-stop',
  RemoteNext = 'remote-next',
  RemotePrevious = 'remote-previous',
  RemoteSeek = 'remote-seek',
  RemoteJumpForward = 'remote-jump-forward',
  RemoteJumpBackward = 'remote-jump-backward',
}

export enum Capability {
  Play = 'play',
  Pause = 'pause',
  Stop = 'stop',
  SeekTo = 'seekTo',
  Skip = 'skip',
  SkipToNext = 'skipToNext',
  SkipToPrevious = 'skipToPrevious',
  JumpForward = 'jumpForward',
  JumpBackward = 'jumpBackward',
  SetRating = 'setRating',
  Like = 'like',
  Dislike = 'dislike',
  Bookmark = 'bookmark',
}

export enum RepeatMode {
  Off = 'off',
  Track = 'track',
  Queue = 'queue',
}

export enum AppKilledPlaybackBehavior {
  ContinuePlayback = 'continue-playback',
  PausePlayback = 'pause-playback',
  StopPlaybackAndRemoveNotification = 'stop-playback-and-remove-notification',
}
