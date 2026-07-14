import { useCallback, useEffect, useState } from 'react';
import { useGetCurrentTrack } from '../store/audioStore';
import {
  getTrackProgress,
  isPlaying,
  seek,
} from 'react-native-my-native-audio';

export const useSeekMusic = () => {
  const [totalDuration, setDuration] = useState(0);
  const [time, setCurrentTime] = useState(0);
  const currentTrack = useGetCurrentTrack();

  useEffect(() => {
    const timer = setInterval(() => {
      const progress = getTrackProgress();
      setCurrentTime(progress.position);
      setDuration(progress.duration);
    }, 250);

    return () => {
      clearInterval(timer);
    };
  }, [currentTrack]);

  const onSeek = useCallback((seekTime: number) => {
    const clamped = Math.max(0, Math.min(seekTime, totalDuration || seekTime));
    seek(clamped);
    setCurrentTime(clamped);
  }, [totalDuration]);

  return {
    duration: totalDuration,
    currentTime: time,
    currentTrack,
    isPlaying: isPlaying(),
    onSeek,
  };
};
