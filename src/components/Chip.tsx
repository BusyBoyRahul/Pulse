import {themedStyles} from '@/theme/themed';
import React, {useEffect} from 'react';
import {StyleSheet} from 'react-native';
import Animated, {useAnimatedStyle, useSharedValue, withTiming} from 'react-native-reanimated';
import {colors} from '@/theme/theme';
import {Pressy} from './Pressy';
import {Txt} from './Text';

type Props = {label: string; on: boolean; onPress: () => void};

/** A filter pill. When it becomes the chosen one, the accent fills in and the text turns light, instead of flipping at once. */
export function Chip({label, on, onPress}: Props) {
  const p = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    p.value = withTiming(on ? 1 : 0, {duration: 200});
  }, [on, p]);
  const fill = useAnimatedStyle(() => ({opacity: p.value}));
  const plain = useAnimatedStyle(() => ({opacity: 1 - p.value}));

  return (
    <Pressy
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{selected: on}}
      accessibilityLabel={label}
      style={styles.chip}
    >
      <Animated.View style={[styles.fill, fill]} />
      <Animated.View style={plain}>
        <Txt variant="bodyStrong" style={styles.label}>
          {label}
        </Txt>
      </Animated.View>
      <Animated.View style={[styles.over, fill]}>
        <Txt variant="bodyStrong" style={[styles.label, styles.labelOn]}>
          {label}
        </Txt>
      </Animated.View>
    </Pressy>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    chip: {
      height: 36,
      paddingHorizontal: 14,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    fill: {
      position: 'absolute',
      top: -1,
      left: -1,
      right: -1,
      bottom: -1,
      borderRadius: 18,
      backgroundColor: colors.primary,
    },
    over: {position: 'absolute', alignItems: 'center', justifyContent: 'center'},
    label: {fontSize: 14, color: colors.textSecondary},
    labelOn: {color: colors.onPrimary},
  }),
);

export default Chip;
