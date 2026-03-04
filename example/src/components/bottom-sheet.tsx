import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, TouchableOpacity, Animated, Easing } from 'react-native';
import { ThemedView } from './themed-view';
import { useBottomPlayerSheetStore } from '../store/player-bottom-sheet-store';

export function BottomSheet() {
  const duration = 500;
  const { isPlayerVisible, setShowPlayerSheet, children } =
    useBottomPlayerSheetStore();

  const translateY = useRef(new Animated.Value(0)).current;
  const backdropOpacity = useRef(new Animated.Value(0)).current;

  const [sheetHeight, setSheetHeight] = useState(0);
  const [backdropZIndex, setBackdropZIndex] = useState(-1);

  useEffect(() => {
    if (isPlayerVisible) {
      setBackdropZIndex(1);

      Animated.parallel([
        Animated.timing(translateY, {
          toValue: 0,
          duration,
          easing: Easing.out(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(backdropOpacity, {
          toValue: 1,
          duration,
          useNativeDriver: true,
        }),
      ]).start();
    } else {
      Animated.parallel([
        Animated.timing(translateY, {
          toValue: sheetHeight * 2,
          duration,
          easing: Easing.in(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(backdropOpacity, {
          toValue: 0,
          duration,
          useNativeDriver: true,
        }),
      ]).start(() => {
        setBackdropZIndex(-1);
      });
    }
  }, [isPlayerVisible, sheetHeight]);

  return (
    <>
      <Animated.View
        style={[
          sheetStyles.backdrop,
          {
            opacity: backdropOpacity,
            zIndex: backdropZIndex,
          },
        ]}
      >
        <TouchableOpacity
          style={styles.flex}
          onPress={() => {
            setShowPlayerSheet({ isPlayerVisible: false, children: null });
          }}
        />
      </Animated.View>

      <Animated.View
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          setSheetHeight(h);
          translateY.setValue(isPlayerVisible ? 0 : h * 2);
        }}
        style={[
          sheetStyles.sheet,
          {
            transform: [{ translateY }],
          },
        ]}
      >
        <ThemedView
          style={{
            height: '100%',
            width: '100%',
            borderRadius: 10,
            paddingVertical: 10,
          }}
        >
          {children}
        </ThemedView>
      </Animated.View>
    </>
  );
}

const sheetStyles = StyleSheet.create({
  sheet: {
    // height: 150,
    width: '100%',
    position: 'absolute',
    bottom: 0,
    borderTopRightRadius: 20,
    borderTopLeftRadius: 20,
    zIndex: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0, 0, 0, 0.3)',
  },
});

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  container: {
    flex: 1,
    height: 250,
  },
  buttonContainer: {
    marginTop: 16,
    display: 'flex',
    flexDirection: 'row',
    width: '100%',
    justifyContent: 'space-around',
  },
  toggleButton: {
    backgroundColor: '#b58df1',
    padding: 12,
    borderRadius: 48,
  },
  toggleButtonText: {
    color: 'white',
  },
  safeArea: {
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
  },
  bottomSheetButton: {
    display: 'flex',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingBottom: 2,
  },
  bottomSheetButtonText: {
    fontWeight: 600,
    textDecorationLine: 'underline',
  },
});
