import { useEffect, useRef, useState } from 'react';
import { StyleSheet, TouchableOpacity, Animated, Easing } from 'react-native';
import { ThemedView } from './themed-view';
import { useBottomPlayerSheetStore } from '../store/player-bottom-sheet-store';
import { BottomTabInset } from '../constants/theme';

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
      setBackdropZIndex(20);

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
          toValue: Math.max(sheetHeight, 400) * 1.2,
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
  }, [isPlayerVisible, sheetHeight, translateY, backdropOpacity]);

  return (
    <>
      <Animated.View
        pointerEvents={isPlayerVisible ? 'auto' : 'none'}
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
          activeOpacity={1}
          onPress={() => {
            setShowPlayerSheet({ isPlayerVisible: false, children: null });
          }}
        />
      </Animated.View>

      <Animated.View
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          setSheetHeight(h);
          if (!isPlayerVisible) {
            translateY.setValue(h * 1.2);
          }
        }}
        style={[
          sheetStyles.sheet,
          {
            transform: [{ translateY }],
          },
        ]}
      >
        <ThemedView
          style={[sheetStyles.sheetInner, { paddingBottom: BottomTabInset }]}
        >
          {children}
        </ThemedView>
      </Animated.View>
    </>
  );
}

const sheetStyles = StyleSheet.create({
  sheet: {
    width: '100%',
    position: 'absolute',
    bottom: 0,
    borderTopRightRadius: 28,
    borderTopLeftRadius: 28,
    zIndex: 60,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 60,
  },
  sheetInner: {
    width: '100%',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: 8,
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
  },
});

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
});
