import React, {useEffect, useMemo, useState} from 'react';
import {StyleProp, StyleSheet, View, ViewStyle} from 'react-native';
import Animated, {
  Easing,
  SharedValue,
  cancelAnimation,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import {Mote, makeMotes} from './dustMath';

function Speck({
  m,
  clock,
  gone,
  color,
}: {
  m: Mote;
  clock: SharedValue<number>;
  gone: SharedValue<number>;
  color: string;
}) {
  const style = useAnimatedStyle(() => {
    const a = (clock.value * m.speed + m.phase) * Math.PI * 2;
    const twinkle = 0.2 + 0.8 * Math.abs(Math.sin(a));
    return {
      opacity: twinkle * (1 - gone.value),
      transform: [
        {translateX: Math.sin(a) * m.ax + gone.value * m.dx},
        {translateY: Math.cos(a * 0.7) * m.ay - gone.value * m.rise},
        {scale: 1 + gone.value * 0.8},
      ],
    };
  });
  return (
    <Animated.View
      style={[
        {
          position: 'absolute',
          left: m.x,
          top: m.y,
          width: m.size,
          height: m.size,
          borderRadius: m.size,
          backgroundColor: color,
        },
        style,
      ]}
    />
  );
}

type Props = {
  width: number;
  height: number;
  /** About one speck per this many square pixels (smaller = denser). */
  density?: number;
  color?: string;
  /** Thicker, bigger specks that stay clearly visible on top of a blurred photo. */
  bold?: boolean;
  /** true = the dust scatters and fades away (then call onGone). */
  dissolve?: boolean;
  onGone?: () => void;
  style?: StyleProp<ViewStyle>;
};

/**
 * A cloud of tiny specks that drift and twinkle over something, such as a hidden photo. When `dissolve` turns on, the
 * specks blow outward and fade, which is how a spoiler is revealed.
 */
export function DustField({
  width,
  height,
  density = 420,
  color = 'rgba(255,255,255,0.95)',
  bold,
  dissolve,
  onGone,
  style,
}: Props) {
  const count = Math.max(10, Math.min(bold ? 180 : 110, Math.round((width * height) / density)));
  const motes = useMemo(() => makeMotes(count, width, height, bold ? 1.5 : 1), [count, width, height, bold]);
  const clock = useSharedValue(0);
  const gone = useSharedValue(0);

  useEffect(() => {
    clock.value = withRepeat(withTiming(1, {duration: 5200, easing: Easing.linear}), -1, false);
    return () => cancelAnimation(clock);
  }, [clock]);

  useEffect(() => {
    if (dissolve) {
      gone.value = withTiming(1, {duration: 750, easing: Easing.out(Easing.quad)}, finished => {
        if (finished && onGone) {
          runOnJS(onGone)();
        }
      });
    } else {
      gone.value = 0;
    }
  }, [dissolve, gone, onGone]);

  if (width <= 0 || height <= 0) {
    return null;
  }
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, style]}>
      {motes.map((m, i) => (
        <Speck key={i} m={m} clock={clock} gone={gone} color={color} />
      ))}
    </View>
  );
}

/** A spoiler's dust: stays while hidden, and scatters for a moment after the photo is revealed. */
export function SpoilerDust({on, width, height}: {on: boolean; width: number; height: number}) {
  const [shown, setShown] = useState(on);
  useEffect(() => {
    if (on) {
      setShown(true);
    }
  }, [on]);
  if (!shown || width <= 0) {
    return null;
  }
  return <DustField bold density={300} width={width} height={height} dissolve={!on} onGone={() => setShown(false)} />;
}

export default DustField;
