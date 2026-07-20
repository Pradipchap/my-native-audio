import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Image,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { BottomSheetPlayer } from './bottom-sheet-player';
import { ThemedText } from './themed-text';
import { useBottomPlayerSheetStore } from '../store/player-bottom-sheet-store';
import { useGetCurrentTrack, useGetIsPlaying } from '../store/audioStore';
import { useAudioPlayer } from '../hooks/use-audio-player';
import CustomIcon from './CustomIcon';
import { useSeekMusic } from '../hooks/use-seek-music';
import { BottomTabInset } from '../constants/theme';

export const MiniPlayer = () => {
  const { setShowPlayerSheet, isPlayerVisible } = useBottomPlayerSheetStore();
  const currentTrack = useGetCurrentTrack();
  const { togglePlayPause, handleNext, handlePrev } = useAudioPlayer();
  const isPlaying = useGetIsPlaying();

  const slideAnim = useRef(new Animated.Value(0)).current;
  const scaleAnim = useRef(new Animated.Value(1)).current;
  const rotateAnim = useRef(new Animated.Value(0)).current;
  const pulseAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.spring(slideAnim, {
      toValue: 1,
      tension: 100,
      friction: 10,
      useNativeDriver: true,
    }).start();
  }, [slideAnim]);

  useEffect(() => {
    if (isPlaying) {
      Animated.loop(
        Animated.timing(rotateAnim, {
          toValue: 1,
          duration: 20000,
          easing: Easing.linear,
          useNativeDriver: true,
        })
      ).start();

      Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, {
            toValue: 1.08,
            duration: 1000,
            easing: Easing.ease,
            useNativeDriver: true,
          }),
          Animated.timing(pulseAnim, {
            toValue: 1,
            duration: 1000,
            easing: Easing.ease,
            useNativeDriver: true,
          }),
        ])
      ).start();
    } else {
      rotateAnim.stopAnimation();
      pulseAnim.stopAnimation();
      rotateAnim.setValue(0);
      pulseAnim.setValue(1);
    }
  }, [isPlaying, pulseAnim, rotateAnim]);

  const onMiniPlayerPress = () => {
    setShowPlayerSheet({
      isPlayerVisible: true,
      children: <BottomSheetPlayer />,
    });
  };

  const handlePlayPause = () => {
    Animated.sequence([
      Animated.timing(scaleAnim, {
        toValue: 0.9,
        duration: 100,
        useNativeDriver: true,
      }),
      Animated.spring(scaleAnim, {
        toValue: 1,
        tension: 150,
        friction: 3,
        useNativeDriver: true,
      }),
    ]).start();

    togglePlayPause();
  };

  const handleNavPress = (direction: 'prev' | 'next') => {
    Animated.sequence([
      Animated.timing(scaleAnim, {
        toValue: 0.95,
        duration: 80,
        useNativeDriver: true,
      }),
      Animated.spring(scaleAnim, {
        toValue: 1,
        tension: 150,
        friction: 3,
        useNativeDriver: true,
      }),
    ]).start();

    if (direction === 'prev') handlePrev();
    else handleNext();
  };

  if (!currentTrack || isPlayerVisible) return null;
  const { thumbnail, title, artist } = currentTrack;

  const rotateInterpolate = rotateAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  const slideInterpolate = slideAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [120, 0],
  });

  return (
    <View pointerEvents="box-none" style={styles.dock}>
      <Animated.View
        style={[
          styles.shadowContainer,
          {
            marginBottom: BottomTabInset,
            transform: [{ translateY: slideInterpolate }],
            opacity: slideAnim,
          },
        ]}
      >
        <Pressable
          onPress={onMiniPlayerPress}
          style={({ pressed }) => [styles.container, pressed && styles.pressed]}
        >
          <View style={styles.albumContainer}>
            <Animated.View
              style={[
                styles.albumWrapper,
                { transform: [{ rotate: rotateInterpolate }] },
              ]}
            >
              <Image
                source={{ uri: thumbnail as string }}
                style={styles.thumbnail}
                resizeMode="cover"
              />
            </Animated.View>

            {isPlaying ? (
              <View style={styles.playingIndicator}>
                <View style={styles.pulseDot} />
              </View>
            ) : null}
          </View>

          <View style={styles.textContainer}>
            <View style={styles.textWrapper}>
              <ThemedText numberOfLines={1} style={styles.title}>
                {title}
              </ThemedText>
              {artist ? (
                <ThemedText numberOfLines={1} style={styles.artist}>
                  {artist}
                </ThemedText>
              ) : null}
            </View>
            <ProgressFill />
          </View>

          <Animated.View
            style={[styles.controls, { transform: [{ scale: scaleAnim }] }]}
          >
            <Pressable
              onPress={handlePlayPause}
              style={({ pressed }) => [
                styles.playButton,
                isPlaying && styles.pauseButton,
                pressed && styles.buttonPressed,
              ]}
              hitSlop={10}
            >
              <Animated.View style={{ transform: [{ scale: pulseAnim }] }}>
                <Ionicons
                  name={isPlaying ? 'pause' : 'play'}
                  size={isPlaying ? 18 : 20}
                  color="white"
                />
              </Animated.View>
            </Pressable>

            <Pressable
              onPress={() => handleNavPress('next')}
              style={({ pressed }) => [
                styles.controlButton,
                pressed && styles.buttonPressed,
              ]}
              hitSlop={10}
            >
              <CustomIcon name="Next" size={22} color="#1a1a1a" />
            </Pressable>
          </Animated.View>
        </Pressable>
      </Animated.View>
    </View>
  );
};

const ProgressFill = () => {
  const { currentTime, duration } = useSeekMusic();
  const safeDuration = duration > 0 ? duration : 1;
  const widthInPercentage = Math.max(
    0,
    Math.min(100, Math.ceil((currentTime * 100) / safeDuration))
  );

  return (
    <View style={styles.progressContainer}>
      <View style={styles.progressBar}>
        <View
          style={[styles.progressFill, { width: `${widthInPercentage}%` }]}
        />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  dock: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'flex-end',
    zIndex: 50,
    elevation: 50,
  },
  shadowContainer: {
    marginHorizontal: 12,
    borderRadius: 18,
    backgroundColor: '#ffffff',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.28,
    shadowRadius: 20,
    elevation: 24,
  },
  container: {
    borderRadius: 18,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: 'rgba(0, 0, 0, 0.08)',
  },
  pressed: {
    backgroundColor: '#f4f6f5',
  },
  albumContainer: {
    position: 'relative',
    marginRight: 12,
  },
  albumWrapper: {
    width: 48,
    height: 48,
    overflow: 'hidden',
    borderRadius: 10,
    backgroundColor: '#e8e8e8',
  },
  thumbnail: {
    height: '100%',
    width: '100%',
  },
  playingIndicator: {
    position: 'absolute',
    top: 2,
    right: 2,
    width: 10,
    height: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulseDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#1DB954',
    borderWidth: 1.5,
    borderColor: '#ffffff',
  },
  textContainer: {
    flex: 1,
    marginRight: 8,
  },
  textWrapper: {
    marginBottom: 6,
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: -0.3,
    marginBottom: 2,
    color: '#111',
  },
  artist: {
    fontSize: 12,
    color: '#666',
    fontWeight: '500',
  },
  progressContainer: {
    marginTop: 2,
  },
  progressBar: {
    height: 3,
    backgroundColor: 'rgba(0, 0, 0, 0.08)',
    borderRadius: 2,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#1DB954',
    borderRadius: 2,
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  controlButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(0, 0, 0, 0.06)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonPressed: {
    opacity: 0.7,
  },
  playButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#1DB954',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pauseButton: {
    backgroundColor: '#FF3B30',
  },
});
