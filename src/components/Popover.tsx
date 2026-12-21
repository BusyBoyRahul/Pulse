import {themedStyles} from '@/theme/themed';
import React, {useState} from 'react';
import {Modal, Pressable, StyleSheet, View} from 'react-native';
import Animated, {FadeInDown, useAnimatedStyle} from 'react-native-reanimated';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {colors, radius, spacing, shadowTone} from '@/theme/theme';
import {Icon, IconName} from './Icon';
import {Txt} from './Text';
import {usePresence} from './usePresence';

type Props = {
  visible: boolean;
  onClose: () => void;
  /** Which top corner the menu hangs from (under the button that opened it). */
  align?: 'left' | 'right';
  /** 'bottom' rises from just above the message box (for the attach menu). */
  from?: 'top' | 'bottom';
  children: React.ReactNode;
};

/**
 * A small dropdown menu that hangs from the top corner, under the button that opened it.
 * For short lists of actions. Use a Sheet for things that need room (forms, long pickers).
 */
export function Popover({visible, onClose, align = 'right', from = 'top', children}: Props) {
  const insets = useSafeAreaInsets();
  const {mounted, progress} = usePresence(visible);
  const [size, setSize] = useState({w: 0, h: 0});
  const right = align === 'right';
  const up = from === 'bottom';

  // The menu GROWS out of the corner it hangs from (and shrinks back into it), instead of just fading.
  const card = useAnimatedStyle(() => {
    const p = progress.value;
    const s = 0.72 + 0.28 * p;
    // Scaling happens around the middle, so slide the card by half the lost size to keep its anchor corner still.
    return {
      opacity: Math.min(1, p * 1.6),
      transform: [
        {translateX: (right ? 1 : -1) * (size.w / 2) * (1 - s)},
        {translateY: (up ? 1 : -1) * (size.h / 2) * (1 - s)},
        {scale: s},
      ],
    };
  });
  const scrim = useAnimatedStyle(() => ({opacity: Math.min(1, progress.value)}));

  const items = React.Children.toArray(children);
  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <Animated.View style={[StyleSheet.absoluteFill, scrim]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close menu" />
      </Animated.View>
      <Animated.View
        onLayout={e => setSize({w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height})}
        style={[
          styles.card,
          up ? {bottom: insets.bottom + 84} : {top: insets.top + 60},
          right ? {right: spacing.lg} : {left: spacing.lg},
          card,
        ]}
      >
        {items.map((child, i) => (
          <Animated.View
            key={(child as React.ReactElement).key ?? i}
            entering={FadeInDown.delay(30 + i * 22).duration(180)}
          >
            {child}
          </Animated.View>
        ))}
      </Animated.View>
    </Modal>
  );
}

type ItemProps = {
  icon: IconName;
  label: string;
  /** Small text on the right (a count, the current value). */
  value?: string;
  danger?: boolean;
  selected?: boolean;
  onPress: () => void;
  /** Leading element instead of an icon (e.g. an avatar). */
  lead?: React.ReactNode;
};

export function PopoverItem({icon, label, value, danger, selected, onPress, lead}: ItemProps) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({pressed}) => [styles.item, selected && styles.itemOn, pressed && {backgroundColor: colors.surfaceHover}]}
    >
      {lead ?? <Icon name={icon} size={20} color={danger ? colors.dangerBright : colors.text} />}
      <Txt variant="body" tone={danger ? 'danger' : 'primary'} numberOfLines={1} style={styles.label}>
        {label}
      </Txt>
      {value ? (
        <Txt variant="caption" tone="muted">
          {value}
        </Txt>
      ) : null}
      {selected ? <Icon name="check" size={18} color={colors.primaryBright} /> : null}
    </Pressable>
  );
}

export function PopoverDivider() {
  return <View style={styles.divider} />;
}

const styles = themedStyles(() =>
  StyleSheet.create({
    card: {
      position: 'absolute',
      minWidth: 230,
      maxWidth: 320,
      backgroundColor: colors.surfaceRaised,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: colors.glassBorder,
      paddingVertical: spacing.xs,
      overflow: 'hidden',
      shadowColor: shadowTone(),
      shadowOffset: {width: 0, height: 8},
      shadowOpacity: 0.2,
      shadowRadius: 20,
      elevation: 6,
    },
    // Inset and rounded, so a selected or pressed row never meets the card's edge with square corners.
    item: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.md,
      minHeight: 48,
      marginHorizontal: spacing.xs,
      borderRadius: radius.md,
    },
    itemOn: {backgroundColor: colors.primaryDim},
    label: {flex: 1},
    divider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.border,
      marginVertical: spacing.xs,
      marginHorizontal: spacing.md,
    },
  }),
);

export default Popover;
