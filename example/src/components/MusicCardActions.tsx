import React from 'react';
import {
  Animated,
  Image,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import type { ITrack } from '../../types';
import CustomIcon from './CustomIcon';

interface MusicCardProps extends Omit<ITrack, 'index'> {
  isPlaying?: boolean;
  onPress?: () => void;
  index?: number;
}

const MusicCard: React.FC<MusicCardProps> = ({
  title,
  artist,
  thumbnail,
  isPlaying = false,
  onPress,
}) => {
  const scaleAnim = React.useRef(new Animated.Value(1)).current;
  const rotateAnim = React.useRef(new Animated.Value(0)).current;

  const handlePressIn = () => {
    Animated.spring(scaleAnim, {
      toValue: 0.98,
      tension: 150,
      friction: 3,
      useNativeDriver: true,
    }).start();
  };

  const handlePressOut = () => {
    Animated.spring(scaleAnim, {
      toValue: 1,
      tension: 150,
      friction: 3,
      useNativeDriver: true,
    }).start();
  };

  React.useEffect(() => {
    if (isPlaying) {
      Animated.loop(
        Animated.timing(rotateAnim, {
          toValue: 1,
          duration: 20000,
          useNativeDriver: true,
        })
      ).start();
    } else {
      rotateAnim.setValue(0);
      Animated.timing(rotateAnim, { useNativeDriver: true, toValue: 4 }).stop();
    }
  }, [isPlaying, rotateAnim]);

  const rotateInterpolate = rotateAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  return (
    <Animated.View
      style={[styles.shadowContainer, { transform: [{ scale: scaleAnim }] }]}
    >
      <Pressable
        onPress={onPress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        style={({ pressed }) => [styles.container, pressed && styles.pressed]}
      >
        <View style={styles.imageWrapper}>
          <Animated.View
            style={[
              styles.imageContainer,
              isPlaying && { transform: [{ rotate: rotateInterpolate }] },
            ]}
          >
            <Image
              source={{ uri: thumbnail as string }}
              style={styles.rotatingImage}
              height={56}
              width={56}
              resizeMode="cover"
            />
          </Animated.View>

          {isPlaying && (
            <View style={styles.playingIndicator}>
              <View style={styles.pulsingDot} />
            </View>
          )}

          <View style={styles.imageOverlay} />
        </View>

        <View style={styles.infoContainer}>
          <View style={styles.textContainer}>
            <Text
              numberOfLines={1}
              style={[styles.title, isPlaying && styles.playingTitle]}
            >
              {title}
            </Text>

            {artist ? (
              <Text numberOfLines={1} style={styles.artist}>
                {artist}
              </Text>
            ) : null}
          </View>
        </View>

        <TouchableOpacity
          onPress={onPress}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={isPlaying ? 'Pause' : 'Play'}
        >
          <View
            style={[styles.actionButton, isPlaying && styles.playingButton]}
          >
            <CustomIcon
              name={isPlaying ? 'Pause' : 'Play'}
              size={20}
              color="white"
            />
          </View>
        </TouchableOpacity>
      </Pressable>
    </Animated.View>
  );
};

export default MusicCard;

const styles = StyleSheet.create({
  shadowContainer: {
    marginHorizontal: 16,
    marginVertical: 6,
    borderRadius: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
    backgroundColor: 'transparent',
  },
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 16,
    width: '100%',
    backgroundColor: '#ffffff',
    overflow: 'hidden',
    minHeight: 80,
  },
  pressed: {
    backgroundColor: 'rgba(29, 185, 84, 0.06)',
  },
  imageWrapper: {
    width: 56,
    height: 56,
    borderRadius: 12,
    overflow: 'hidden',
    position: 'relative',
  },
  imageContainer: {
    width: '100%',
    height: '100%',
    borderRadius: 12,
  },
  rotatingImage: {
    width: '100%',
    height: '100%',
  },
  imageOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.06)',
    borderRadius: 12,
  },
  playingIndicator: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 8,
    height: 8,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 1,
  },
  pulsingDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#1DB954',
  },
  infoContainer: {
    flex: 1,
    marginLeft: 14,
    justifyContent: 'center',
  },
  textContainer: {
    flex: 1,
    justifyContent: 'center',
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: -0.3,
    marginBottom: 4,
    color: '#1a1a1a',
  },
  playingTitle: {
    color: '#1DB954',
    fontWeight: '800',
  },
  artist: {
    fontSize: 13,
    color: '#666',
    fontWeight: '500',
    letterSpacing: -0.2,
  },
  actionButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#1DB954',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  playingButton: {
    backgroundColor: '#FF3B30',
  },
});
