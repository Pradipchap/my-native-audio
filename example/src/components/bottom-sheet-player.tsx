import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Dimensions,
  Easing,
  type LayoutChangeEvent,
  PanResponder,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { ThemedText } from './themed-text';
import { ThemedView } from './themed-view';
import { useGetCurrentTrack, useGetIsPlaying } from '../store/audioStore';
import { useAudioPlayer } from '../hooks/use-audio-player';
import CustomIcon from './CustomIcon';
import { useSeekMusic } from '../hooks/use-seek-music';
import { useHandleRepeatMode } from '../hooks/use-handle-repeat-mode';
import { REPEAT_MODE } from '../../types';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

export const BottomSheetPlayer = () => {
  const currentTrack = useGetCurrentTrack();
  const { togglePlayPause, handleNext, handlePrev } = useAudioPlayer();
  const isPlaying = useGetIsPlaying();
  const imageScale = useRef(new Animated.Value(1)).current;
  const spinValue = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (isPlaying) {
      spinValue.setValue(0);
      Animated.loop(
        Animated.timing(spinValue, {
          toValue: 1,
          duration: 20000,
          easing: Easing.linear,
          useNativeDriver: true,
        })
      ).start();
    } else {
      spinValue.stopAnimation();
    }
  }, [isPlaying, spinValue]);

  const spin = spinValue.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  const handlePlayPulse = () => {
    Animated.sequence([
      Animated.timing(imageScale, {
        toValue: 0.95,
        duration: 100,
        useNativeDriver: true,
      }),
      Animated.spring(imageScale, {
        toValue: 1,
        tension: 150,
        friction: 3,
        useNativeDriver: true,
      }),
    ]).start();

    togglePlayPause();
  };

  if (!currentTrack) return null;
  const { title, artist, thumbnail } = currentTrack;

  return (
    <ThemedView style={[styles.container, { paddingBottom: 24 }]}>
      <View style={styles.handle} />

      <View style={styles.albumContainer}>
        <Animated.View
          style={[styles.albumWrapper, { transform: [{ rotate: spin }] }]}
        >
          <Animated.Image
            source={{ uri: thumbnail as string }}
            style={[styles.albumArt, { transform: [{ scale: imageScale }] }]}
            resizeMode="cover"
          />
          <View style={styles.albumOverlay} />
        </Animated.View>
      </View>

      <View style={styles.trackInfo}>
        <View style={styles.textWrapper}>
          <ThemedText style={styles.title} numberOfLines={1}>
            {title}
          </ThemedText>
          <ThemedText style={styles.artist} numberOfLines={1}>
            {artist}
          </ThemedText>
        </View>
      </View>

      <Seeker />

      <View style={styles.mainControls}>
        <TouchableOpacity
          onPress={handlePrev}
          style={[styles.controlButton, styles.navButton]}
          hitSlop={8}
        >
          <CustomIcon name="Prev" size={28} color="#1a1a1a" />
        </TouchableOpacity>

        <TouchableOpacity
          onPress={handlePlayPulse}
          style={styles.playPauseButton}
          hitSlop={8}
        >
          <View style={styles.playButtonGlow}>
            <CustomIcon
              name={isPlaying ? 'Pause' : 'Play'}
              size={32}
              color="white"
            />
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={handleNext}
          style={[styles.controlButton, styles.navButton]}
          hitSlop={8}
        >
          <CustomIcon name="Next" size={28} color="#1a1a1a" />
        </TouchableOpacity>

        <RepeatModeToggler />
      </View>
    </ThemedView>
  );
};

function formatTime(sec: number) {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function Seeker() {
  const { duration, currentTime, onSeek } = useSeekMusic();
  const [sliding, setSliding] = useState(false);
  const [slideValue, setSlideValue] = useState(0);
  const barWidthRef = useRef(0);
  const durationRef = useRef(duration);
  const onSeekRef = useRef(onSeek);
  const grantXRef = useRef(0);

  durationRef.current = duration;
  onSeekRef.current = onSeek;

  const displayTime = sliding ? slideValue : currentTime;
  const safeDuration = duration > 0 ? duration : 1;
  const progressPercentage = Math.max(
    0,
    Math.min(100, (displayTime / safeDuration) * 100)
  );

  const seekFromX = (x: number) => {
    const trackDuration = durationRef.current;
    const barWidth = barWidthRef.current;
    if (barWidth <= 0 || trackDuration <= 0) return null;

    const ratio = Math.max(0, Math.min(1, x / barWidth));
    const nextTime = ratio * trackDuration;
    setSlideValue(nextTime);
    return nextTime;
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => durationRef.current > 0,
        onMoveShouldSetPanResponder: () => durationRef.current > 0,
        onPanResponderGrant: (event) => {
          setSliding(true);
          grantXRef.current = event.nativeEvent.locationX;
          seekFromX(event.nativeEvent.locationX);
        },
        onPanResponderMove: (_event, gestureState) => {
          seekFromX(grantXRef.current + gestureState.dx);
        },
        onPanResponderRelease: (_event, gestureState) => {
          const nextTime = seekFromX(grantXRef.current + gestureState.dx);
          if (nextTime != null) {
            onSeekRef.current(nextTime);
          }
          // Clear sliding after onSeek so UI does not flash the pre-seek time.
          setSliding(false);
        },
        onPanResponderTerminate: () => {
          setSliding(false);
        },
      }),
    []
  );

  const onBarLayout = (event: LayoutChangeEvent) => {
    barWidthRef.current = event.nativeEvent.layout.width;
  };

  return (
    <View style={styles.seekerContainer}>
      <View style={styles.timeLabels}>
        <ThemedText style={styles.time}>{formatTime(displayTime)}</ThemedText>
        <ThemedText style={styles.time}>{formatTime(duration)}</ThemedText>
      </View>

      <View
        style={styles.progressBarContainer}
        onLayout={onBarLayout}
        {...panResponder.panHandlers}
      >
        <View style={styles.progressBackground} pointerEvents="none">
          <View
            style={[styles.progressFill, { width: `${progressPercentage}%` }]}
          />
        </View>
        <View
          pointerEvents="none"
          style={[
            styles.sliderThumb,
            { left: `${progressPercentage}%`, marginLeft: -10 },
          ]}
        />
      </View>
    </View>
  );
}

function RepeatModeToggler() {
  const { repeatMode, handleToggleRepeatMode } = useHandleRepeatMode();
  const isLoopingTrack = repeatMode === REPEAT_MODE.TRACK_LOOP;

  return (
    <TouchableOpacity
      style={styles.controlButton}
      onPress={handleToggleRepeatMode}
      hitSlop={8}
    >
      <CustomIcon
        name="Repeat"
        size={24}
        color={isLoopingTrack ? '#1DB954' : '#666'}
      />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 24,
    paddingTop: 8,
    width: '100%',
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(0, 0, 0, 0.15)',
    marginBottom: 20,
  },
  albumContainer: {
    alignItems: 'center',
    marginBottom: 28,
  },
  albumWrapper: {
    width: SCREEN_WIDTH * 0.55,
    height: SCREEN_WIDTH * 0.55,
    borderRadius: SCREEN_WIDTH * 0.275,
    overflow: 'hidden',
    backgroundColor: '#eee',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.2,
    shadowRadius: 16,
    elevation: 10,
  },
  albumArt: {
    width: '100%',
    height: '100%',
  },
  albumOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.06)',
  },
  trackInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 24,
  },
  textWrapper: {
    flex: 1,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    marginBottom: 4,
    letterSpacing: -0.5,
  },
  artist: {
    fontSize: 16,
    opacity: 0.7,
    fontWeight: '500',
  },
  seekerContainer: {
    marginBottom: 32,
  },
  timeLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  time: {
    fontSize: 13,
    fontWeight: '600',
    opacity: 0.8,
  },
  progressBarContainer: {
    position: 'relative',
    height: 32,
    justifyContent: 'center',
  },
  progressBackground: {
    height: 4,
    backgroundColor: '#e0e0e0',
    borderRadius: 2,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#1DB954',
    borderRadius: 2,
  },
  sliderThumb: {
    position: 'absolute',
    top: 6,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#1DB954',
    borderWidth: 3,
    borderColor: 'white',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 4,
  },
  mainControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
  },
  controlButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navButton: {
    backgroundColor: 'rgba(0, 0, 0, 0.05)',
    borderRadius: 22,
  },
  playPauseButton: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playButtonGlow: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#1DB954',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#1DB954',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 6,
  },
});
