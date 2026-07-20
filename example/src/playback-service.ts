import TrackPlayer, { Event } from 'react-native-my-native-audio';

/**
 * RNTP-style playback service for lock-screen / notification remotes.
 *
 * Native (MPRemoteCommandCenter / MediaSession / MusicService actions) already
 * executes play/pause/next/prev/seek on the existing gapless queue.
 *
 * Handlers must NOT call loadAlbum / setQueue / reset, and must NOT re-call
 * transport APIs — that causes double-skip and Android play/pause feedback loops.
 */
export default async function playbackService() {
  TrackPlayer.addEventListener(Event.RemotePlay, () => {
    // Native already called play().
  });

  TrackPlayer.addEventListener(Event.RemotePause, () => {
    // Native already called pause().
  });

  TrackPlayer.addEventListener(Event.RemoteStop, () => {
    // Native already called stop().
  });

  TrackPlayer.addEventListener(Event.RemoteNext, () => {
    // Native already advanced in-queue.
  });

  TrackPlayer.addEventListener(Event.RemotePrevious, () => {
    // Native already called previous() on the existing playlist.
  });

  TrackPlayer.addEventListener(Event.RemoteSeek, () => {
    // Native already seeked (iOS remote / Android MediaSession).
  });
}
