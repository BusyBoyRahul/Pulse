import {useEffect, useState} from 'react';
import {runOnJS, SharedValue, useSharedValue, withSpring, withTiming, Easing} from 'react-native-reanimated';
import {motion} from '@/theme/theme';

/**
 * Lets a pop-up play its CLOSE animation. A Modal vanishes the instant `visible` turns false, so the animation never
 * gets to run. This keeps it on screen until the exit has finished.
 *
 * `mounted` — render the Modal with this (true from the moment it opens until the close animation ends).
 * `progress` — 0 (closed) → 1 (open), springs open and eases shut; drive opacity/scale/translate from it.
 */
export function usePresence(visible: boolean): {mounted: boolean; progress: SharedValue<number>} {
  const [mounted, setMounted] = useState(visible);
  const progress = useSharedValue(0);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      progress.value = withSpring(1, motion.springPop);
    } else {
      progress.value = withTiming(0, {duration: motion.close, easing: Easing.in(Easing.quad)}, finished => {
        if (finished) {
          runOnJS(setMounted)(false);
        }
      });
    }
  }, [visible, progress]);

  return {mounted: mounted || visible, progress};
}
