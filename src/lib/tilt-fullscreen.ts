import { Accelerometer } from 'expo-sensors';
import { useEffect, type RefObject } from 'react';

type Fullscreenable = { enterFullscreen(): Promise<void> };

/**
 * Turning the phone sideways opens the video full screen, like YouTube. The app is locked to
 * portrait, so the tilt comes from the accelerometer. After the user leaves full screen while
 * still holding the phone sideways, it waits for the phone to come back upright first.
 */
export function useTiltFullscreen(ref: RefObject<Fullscreenable | null>, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    let armed = true;
    let since = 0;
    let alive = true;
    Accelerometer.setUpdateInterval(200);
    const sub = Accelerometer.addListener(({ x, y }) => {
      if (Math.abs(y) > 0.7) armed = true;
      const sideways = Math.abs(x) > 0.75 && Math.abs(y) < 0.45;
      if (!sideways || !armed) {
        since = 0;
        return;
      }
      since ||= Date.now();
      if (Date.now() - since < 350) return; // held sideways, not a passing wobble
      armed = false;
      since = 0;
      if (alive) ref.current?.enterFullscreen().catch(() => {});
    });
    return () => {
      alive = false;
      sub.remove();
    };
  }, [ref, enabled]);
}
