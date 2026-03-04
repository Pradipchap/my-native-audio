import { useEffect, useState } from 'react';
import { useGetCurrentTrack } from '../store/audioStore';
import { currentTime, duration, seek } from 'react-native-my-native-audio';

export const useSeekMusic = () => {
  const [totalDuration, setDuration] = useState(0);
  const [time, setCurrentTime] = useState(0);
  const currentTrack = useGetCurrentTrack();

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(currentTime());
      setDuration(duration());
    }, 500);

    return () => {
      clearInterval(timer);
    };
  }, [currentTrack]);

  const onSeek = (seekTime: number) => {
    seek(seekTime);
    // setPlayer({ isPlaying: true });
  };

  return { duration: totalDuration, currentTime: time, currentTrack, onSeek };
};
