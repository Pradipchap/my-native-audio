import { useCallback } from 'react';
import type { ITrack } from '../../types';
import {
  useGetCurrentTrack,
  useGetIsPlaying,
  usePlayerStore,
} from '../store/audioStore';
import {
  loadAlbum,
  next,
  pause,
  play,
  prev,
  seekToTrack,
  setupPlayer,
} from 'react-native-my-native-audio';
import type { AlbumMetadata, GaplessTrack } from 'react-native-my-native-audio';
import {
  useGetCurrentQueue,
  useQueueNext,
  useQueuePrev,
  useSetQueue,
} from '../store/queue-store';

export function useAudioPlayer() {
  const set = usePlayerStore((s) => s.set);
  const isPlaying = useGetIsPlaying();
  const currentTrack = useGetCurrentTrack();
  const setQueue = useSetQueue();
  const queue = useGetCurrentQueue();
  const nextState = useQueueNext();
  const prevState = useQueuePrev();

  const loadGaplessAlbum = useCallback(
    async (album: AlbumMetadata, tracks: GaplessTrack[], uiTracks: ITrack[]) => {
      await setupPlayer();
      loadAlbum(album, tracks);
      setQueue(uiTracks, 0);
      set({ currentTrack: uiTracks[0] ?? null, isPlaying: true });
      play();
    },
    [set, setQueue]
  );

  const playTrack = (track: ITrack) => {
    if (track.id === currentTrack?.id) {
      if (isPlaying) {
        pauseTrack();
      } else {
        play();
        set({ isPlaying: true });
      }
      return;
    }

    // Use playlist position (0-based), not API track.index (often 1-based).
    const playlistIndex = queue.findIndex((t) => t.id === track.id);
    const index = playlistIndex >= 0 ? playlistIndex : Math.max(0, track.index - 1);
    seekToTrack(index);
    setQueue(queue, index);
    play();
    set({ currentTrack: track, isPlaying: true });
  };

  const closeIsPlaying = useCallback(() => {
    set({ isPlaying: false });
  }, [set]);

  const pauseTrack = () => {
    pause();
    set({ isPlaying: false });
  };

  const resumeTrack = useCallback(() => {
    play();
    set({ isPlaying: true });
  }, [set]);

  const togglePlayPause = () => {
    if (isPlaying) {
      pause();
      set({ isPlaying: false });
    } else {
      resumeTrack();
    }
  };

  const handleNext = () => {
    const track = nextState();
    if (track) {
      set({ currentTrack: track });
      const playlistIndex = queue.findIndex((t) => t.id === track.id);
      seekToTrack(playlistIndex >= 0 ? playlistIndex : Math.max(0, track.index - 1));
      play();
    } else {
      next();
    }
  };

  const handleAutoNext = () => {
    // Keep queue-store index in sync when native advances naturally.
    const track = nextState();
    if (track) {
      set({ currentTrack: track });
    }
  };

  const handlePrev = () => {
    const track = prevState();
    if (track) {
      set({ currentTrack: track });
      const playlistIndex = queue.findIndex((t) => t.id === track.id);
      seekToTrack(playlistIndex >= 0 ? playlistIndex : Math.max(0, track.index - 1));
    } else {
      prev();
    }
  };

  const toggleMute = () => {
    set({ isMuted: false });
  };

  return {
    loadGaplessAlbum,
    handleAutoNext,
    playTrack,
    pauseTrack,
    togglePlayPause,
    resumeTrack,
    handleNext,
    handlePrev,
    closeIsPlaying,
    toggleMute,
  };
}
