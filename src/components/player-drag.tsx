import { router, useNavigation } from 'expo-router';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { Animated, Easing, PanResponder, StyleSheet, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Mini } from '@/components/glass-tabbar';

const close = () => (router.canGoBack() ? router.back() : router.replace('/'));

/** Screen y of the mini player's top edge: above the tab bar, or floating on pushed pages. */
function miniTop(height: number, bottomInset: number, tabs: boolean) {
  const MINI = 58;
  if (tabs) return height - Math.max(18, bottomInset + 6) - 64 - 10 - MINI; // tab bar 64, gap 10
  return height - Math.max(18, bottomInset + 10) - MINI;
}

interface Dock {
  /** Glide the player down into the mini player, then close it. */
  dismiss: () => void;
  /** Scrolling players report their offset, so a downward drag scrolls until the top is reached. */
  onScroll: (e: { nativeEvent: { contentOffset: { y: number } } }) => void;
}
const DockCtx = createContext<Dock>({ dismiss: close, onScroll: () => {} });
export const useDock = () => useContext(DockCtx);

/**
 * Wraps every Now Playing style. Drag down anywhere and the player follows the finger, fades, and
 * a mini player bar forms on its top edge that lands on the real mini player underneath (the
 * player screen is a transparent modal, so the app shows through while dragging).
 */
export function DragToMini({ children }: { children: ReactNode }) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const nav = useNavigation();
  const navState = nav.getState();
  const below = navState ? navState.routes[navState.index - 1]?.name : undefined;
  const dock = miniTop(height, insets.bottom, !below || below === '(tabs)');

  const [dragY] = useState(() => new Animated.Value(0));
  const [gone] = useState(() => new Animated.Value(1));
  const [ctl] = useState(() => {
    let scrollY = 0;
    let target = dock;
    const toMini = () =>
      Animated.sequence([
        Animated.timing(dragY, { toValue: target, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.timing(gone, { toValue: 0, duration: 90, useNativeDriver: true }),
      ]).start(() => close());
    const down = (_: unknown, g: { dx: number; dy: number }) => scrollY <= 2 && g.dy > 10 && g.dy > Math.abs(g.dx) * 1.3;
    const pan = PanResponder.create({
      // Capture: a downward drag wins even when it starts on a button or the cover. Sliders
      // refuse to hand over, so seeking and volume keep working.
      onMoveShouldSetPanResponderCapture: down,
      onMoveShouldSetPanResponder: down,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => dragY.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_, g) => {
        if (g.dy > 110 || g.vy > 0.8) toMini();
        else Animated.spring(dragY, { toValue: 0, useNativeDriver: true, bounciness: 4 }).start();
      },
      onPanResponderTerminate: () => Animated.spring(dragY, { toValue: 0, useNativeDriver: true }).start(),
    });
    return {
      pan,
      setTarget: (t: number) => { target = t; },
      value: {
        dismiss: toMini,
        onScroll: (e: { nativeEvent: { contentOffset: { y: number } } }) => { scrollY = e.nativeEvent.contentOffset.y; },
      } as Dock,
    };
  });
  ctl.setTarget(dock);

  const contentOpacity = dragY.interpolate({ inputRange: [0, dock * 0.6], outputRange: [1, 0], extrapolate: 'clamp' });
  const miniOpacity = dragY.interpolate({ inputRange: [dock * 0.3, dock * 0.75], outputRange: [0, 1], extrapolate: 'clamp' });

  return (
    <DockCtx.Provider value={ctl.value}>
      <Animated.View {...ctl.pan.panHandlers} style={{ flex: 1, opacity: gone, transform: [{ translateY: dragY }] }}>
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: contentOpacity }]}>{children}</Animated.View>
        <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 12, right: 12, opacity: miniOpacity }}>
          <Mini />
        </Animated.View>
      </Animated.View>
    </DockCtx.Provider>
  );
}
