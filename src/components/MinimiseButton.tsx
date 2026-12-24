import {themedStyles} from '@/theme/themed';
import React from 'react';
import {Pressable, StyleProp, StyleSheet, ViewStyle} from 'react-native';
import {colors, spacing} from '@/theme/theme';
import {Icon} from './Icon';
import {Txt} from './Text';

type Props = {
  onPress: () => void;
  /** Colour of the arrow and the word. */
  color?: string;
  /** Over a video: a dark pill instead of the normal one. */
  dark?: boolean;
  style?: StyleProp<ViewStyle>;
};

/** The pill on a call screen that leaves the screen but keeps the call going. */
export function MinimiseButton({onPress, color = colors.textSecondary, dark, style}: Props) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={14}
      accessibilityRole="button"
      accessibilityLabel="Minimise the call"
      style={[styles.minimise, dark && styles.minimiseVideo, style]}
    >
      <Icon name="chevronDown" size={18} color={color} />
      <Txt variant="label" style={{color}}>
        Minimise
      </Txt>
    </Pressable>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    minimise: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      height: 36,
      paddingHorizontal: spacing.md,
      borderRadius: 18,
      backgroundColor: colors.surfaceRaised,
      borderWidth: 1,
      borderColor: colors.border,
    },
    minimiseVideo: {backgroundColor: 'rgba(0,0,0,0.45)', borderColor: 'transparent'},
  }),
);

export default MinimiseButton;
