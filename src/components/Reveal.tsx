import React from 'react';
import {StyleProp, ViewStyle} from 'react-native';
import Animated, {FadeInDown, FadeIn, FadeOut, LinearTransition, ZoomIn} from 'react-native-reanimated';

type Props = {
  children: React.ReactNode;
  /** Position in a list: each item starts a little after the one before. */
  index?: number;
  kind?: 'rise' | 'fade' | 'pop';
  style?: StyleProp<ViewStyle>;
};

const STEP = 45;

/** True inside a Reveal, so a component with its own entrance (SettingGroup) does not animate twice. */
export const InsideReveal = React.createContext(false);

/** Things glide in, one after another, instead of snapping onto the screen. */
export function Reveal({children, index = 0, kind = 'rise', style}: Props) {
  const delay = Math.min(index, 12) * STEP;
  const entering =
    kind === 'fade'
      ? FadeIn.delay(delay).duration(320)
      : kind === 'pop'
        ? ZoomIn.delay(delay).springify().damping(14)
        : FadeInDown.delay(delay).duration(380).springify().damping(18);
  return (
    <Animated.View
      entering={entering}
      exiting={FadeOut.duration(140)}
      layout={LinearTransition.duration(200)}
      style={style}
    >
      <InsideReveal.Provider value>{children}</InsideReveal.Provider>
    </Animated.View>
  );
}

export default Reveal;
