import {themedStyles} from '@/theme/themed';
import React, {useEffect, useState} from 'react';
import {LayoutChangeEvent, StyleSheet, View} from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import {colors, radius, spacing} from '@/theme/theme';
import {Txt} from './Text';

type Props = {
  /** 0 to 1. Leave out when the length of the job is not known: a bar slides back and forth instead. */
  value?: number;
  /** A line under the bar, e.g. "Adding 31 of 130". */
  label?: string;
};

/**
 * A thin progress bar for a job that takes a while (a sticker pack coming in, a backup), so it never looks stuck.
 * With `value` it fills as the job goes; without it, a short bar slides along until the job is done.
 */
export function ProgressBar({value, label}: Props) {
  const [width, setWidth] = useState(0);
  const filled = useSharedValue(0);
  const slide = useSharedValue(0);
  const known = value !== undefined;

  useEffect(() => {
    if (known) {
      cancelAnimation(slide);
      filled.value = withTiming(Math.max(0, Math.min(1, value)), {duration: 260, easing: Easing.out(Easing.cubic)});
    } else {
      slide.value = 0;
      slide.value = withRepeat(withTiming(1, {duration: 1100, easing: Easing.inOut(Easing.quad)}), -1, true);
    }
    return () => cancelAnimation(slide);
  }, [known, value, filled, slide]);

  const fillStyle = useAnimatedStyle(() => {
    if (known) {
      return {width: width * filled.value, transform: [{translateX: 0}]};
    }
    const bar = width * 0.35;
    return {width: bar, transform: [{translateX: (width - bar) * slide.value}]};
  });

  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityValue={known ? {min: 0, max: 100, now: Math.round(value * 100)} : undefined}
      style={styles.wrap}
    >
      <View style={styles.track} onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}>
        <Animated.View style={[styles.fill, fillStyle]} />
      </View>
      {label ? (
        <Txt variant="caption" tone="secondary" center>
          {label}
        </Txt>
      ) : null}
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    wrap: {gap: spacing.xs},
    track: {height: 8, borderRadius: radius.pill, overflow: 'hidden', backgroundColor: colors.surfaceRaised},
    fill: {height: 8, borderRadius: radius.pill, backgroundColor: colors.primary},
  }),
);
