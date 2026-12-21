import {themedStyles} from '@/theme/themed';
import React, {useEffect} from 'react';
import {Pressable, StyleSheet} from 'react-native';
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import {colors, motion} from '@/theme/theme';

type Props = {
  value: boolean;
  onValueChange?: (v: boolean) => void;
  disabled?: boolean;
  accessibilityLabel?: string;
};

const W = 50;
const H = 30;
const KNOB = 24;
const PAD = (H - KNOB) / 2;

/**
 * Pulse's own on/off switch: the knob glides across with a soft spring, stretches a little under the finger,
 * and the track colour melts from grey to the accent instead of flipping.
 */
export function Toggle({value, onValueChange, disabled, accessibilityLabel}: Props) {
  const on = useSharedValue(value ? 1 : 0);
  const press = useSharedValue(0);
  useEffect(() => {
    on.value = withSpring(value ? 1 : 0, motion.springPop);
  }, [value, on]);

  const track = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(
      Math.min(Math.max(on.value, 0), 1),
      [0, 1],
      [colors.surfaceHover, colors.primary],
    ),
  }));
  const knob = useAnimatedStyle(() => ({
    width: KNOB + press.value * 5,
    transform: [{translateX: PAD + on.value * (W - KNOB - PAD * 2) - on.value * press.value * 5}],
    backgroundColor: interpolateColor(Math.min(Math.max(on.value, 0), 1), [0, 1], [colors.textMuted, colors.onPrimary]),
  }));

  return (
    <Pressable
      onPress={() => onValueChange?.(!value)}
      onPressIn={() => {
        press.value = withTiming(1, {duration: 90});
      }}
      onPressOut={() => {
        press.value = withTiming(0, {duration: 140});
      }}
      disabled={disabled}
      hitSlop={8}
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{checked: value, disabled: !!disabled}}
      style={disabled ? styles.disabled : undefined}
    >
      <Animated.View style={[styles.track, track]}>
        <Animated.View style={[styles.knob, knob]} />
      </Animated.View>
    </Pressable>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    track: {width: W, height: H, borderRadius: H / 2, justifyContent: 'center'},
    knob: {position: 'absolute', top: PAD, left: 0, height: KNOB, borderRadius: KNOB / 2},
    disabled: {opacity: 0.45},
  }),
);

export default Toggle;
