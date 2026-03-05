import { useCallback } from 'react';
import type { ITrack } from '../../types';
import {
  useGetCurrentTrack,
  useGetIsPlaying,
  usePlayerStore,
} from '../store/audioStore';
import {
  load,
  loadQueue,
  next,
  pause,
  play,
  prev,
} from 'react-native-my-native-audio';
import { useQueueNext, useQueuePrev, useSetQueue } from '../store/queue-store';

export function useAudioPlayer() {
  const set = usePlayerStore((s) => s.set);
  const isPlaying = useGetIsPlaying();
  const currentTrack = useGetCurrentTrack();
  const setQueue = useSetQueue();
  const nextState = useQueueNext();
  const prevState = useQueuePrev();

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
    load(track.url);
    play();
    set({ currentTrack: track, isPlaying: true });
  };

  const closeIsPlaying = useCallback(() => {
    set({ isPlaying: false });
  }, []);

  const pauseTrack = () => {
    pause();
    set({ isPlaying: false });
  };

  const resumeTrack = useCallback(() => {
    play();
    set({ isPlaying: true });
  }, []);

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
    set({ currentTrack: track });
    console.log('track', track?.title);
    next();
    play();
  };
  const handleAutoNext = () => {
    const track = nextState();
    set({ currentTrack: track });
    console.log('track', track?.title);
  };

  const handlePrev = () => {
    const track = prevState();
    set({ currentTrack: track });
    prev();
  };

  const toggleMute = () => {
    const isMuted = false;
    // const isMuted = audioManager.toggleMute();
    set({ isMuted });
  };

  const loadTracksInQueue = (queue: ITrack[]) => {
    loadQueue(queue.map((item) => item.url));
    setQueue(queue);
  };

  return {
    handleAutoNext,
    playTrack,
    pauseTrack,
    togglePlayPause,
    resumeTrack,
    handleNext,
    handlePrev,
    closeIsPlaying,
    toggleMute,
    loadQueue: loadTracksInQueue,
  };
}
