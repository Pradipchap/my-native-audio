import { useCallback, useEffect, useRef, useState } from 'react';
import { useGetCurrentTrack, usePlayerStore } from '../store/audioStore';
import {
  getTrackProgress,
  isPlaying,
  play,
  seek,
} from 'react-native-my-native-audio';

/** How close native position must be (seconds) before we trust the poll again. */
const SEEK_SETTLE_EPSILON_SEC = 0.85;
/** Fallback if HLS seek never reports near the target. */
const SEEK_SETTLE_TIMEOUT_MS = 2000;

export const useSeekMusic = () => {
  const [totalDuration, setDuration] = useState(0);
  const [time, setCurrentTime] = useState(0);
  const currentTrack = useGetCurrentTrack();
  const pendingSeekRef = useRef<number | null>(null);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearPendingSeek = useCallback(() => {
    pendingSeekRef.current = null;
    if (settleTimerRef.current) {
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    clearPendingSeek();
  }, [currentTrack?.id, clearPendingSeek]);

  useEffect(() => {
    const timer = setInterval(() => {
      const progress = getTrackProgress();
      setDuration(progress.duration);

      const pending = pendingSeekRef.current;
      if (pending != null) {
        // Ignore stale native positions until seek lands near the target.
        if (Math.abs(progress.position - pending) <= SEEK_SETTLE_EPSILON_SEC) {
          clearPendingSeek();
          setCurrentTime(progress.position);
        }
        return;
      }

      setCurrentTime(progress.position);
    }, 250);

    return () => clearInterval(timer);
  }, [currentTrack?.id, clearPendingSeek]);

  const onSeek = useCallback(
    (seekTime: number) => {
      const clamped = Math.max(0, Math.min(seekTime, totalDuration || seekTime));
      // Prefer UI/store intent — native isPlaying() is often false mid-seek.
      const wasPlaying =
        usePlayerStore.getState().isPlaying || isPlaying();
      pendingSeekRef.current = clamped;
      setCurrentTime(clamped);
      // Keep app UI in sync with intent (notification/native may lag).
      if (wasPlaying) {
        usePlayerStore.getState().set({ isPlaying: true });
      }
      seek(clamped);

      // Do not call play() immediately — races with async native seek and can
      // leave rate at 0. Retry after HLS/Exo settle.
      if (resumeTimerRef.current) {
        clearTimeout(resumeTimerRef.current);
      }
      if (wasPlaying) {
        resumeTimerRef.current = setTimeout(() => {
          resumeTimerRef.current = null;
          if (!isPlaying()) {
            play();
            usePlayerStore.getState().set({ isPlaying: true });
          }
        }, 400);
      }

      if (settleTimerRef.current) {
        clearTimeout(settleTimerRef.current);
      }
      settleTimerRef.current = setTimeout(() => {
        if (pendingSeekRef.current === clamped) {
          pendingSeekRef.current = null;
          settleTimerRef.current = null;
        }
      }, SEEK_SETTLE_TIMEOUT_MS);
    },
    [totalDuration]
  );

  useEffect(() => {
    return () => {
      if (settleTimerRef.current) {
        clearTimeout(settleTimerRef.current);
      }
      if (resumeTimerRef.current) {
        clearTimeout(resumeTimerRef.current);
      }
    };
  }, []);

  return {
    duration: totalDuration,
    currentTime: time,
    currentTrack,
    isPlaying: isPlaying(),
    onSeek,
  };
};
