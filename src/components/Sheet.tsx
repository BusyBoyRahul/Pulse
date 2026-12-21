import {themedStyles} from '@/theme/themed';
import React, {useEffect, useState} from 'react';
import {Keyboard, Modal, Pressable, ScrollView, StyleSheet, View} from 'react-native';
import {Gesture, GestureDetector, GestureHandlerRootView} from 'react-native-gesture-handler';
import Animated, {
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import {colors, elevation, motion, radius, spacing} from '@/theme/theme';
import {Icon} from './Icon';
import {Txt} from './Text';
import {usePresence} from './usePresence';

type Props = {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  /** Tap the dimmed area around the card to close. */
  dismissOnBackdrop?: boolean;
  /** Not used: the card always scrolls if its content is taller than the screen. */
  scroll?: boolean;
};

/**
 * A pop-up card in the middle of the screen: dims what is behind it, closes with the X, a tap outside, a pull down on
 * the title, or Back. It is centred, not at the bottom edge, because bottom sheets sat differently on every phone.
 * It lifts above the keyboard.
 */
export function Sheet({visible, onClose, title, children, dismissOnBackdrop = true}: Props) {
  const [kb, setKb] = useState(0);
  const {mounted, progress} = usePresence(visible);
  // Pull the card down by its title to dismiss: it follows the finger, and flies away if you let go past a third of the way.
  const drag = useSharedValue(0);
  useEffect(() => {
    if (visible) {
      drag.value = 0;
    }
  }, [visible, drag]);
  const pull = Gesture.Pan()
    .activeOffsetY([8, 9999])
    .failOffsetX([-24, 24])
    .onUpdate(e => {
      drag.value = Math.max(0, e.translationY);
    })
    .onEnd(e => {
      if (drag.value > 90 || e.velocityY > 900) {
        drag.value = withTiming(520, {duration: 160}, () => runOnJS(onClose)());
      } else {
        drag.value = withSpring(0, motion.springSoft);
      }
    });
  const scrimStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, progress.value) * interpolate(drag.value, [0, 300], [1, 0.3], 'clamp'),
  }));
  const cardStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, progress.value * 1.5),
    transform: [{translateY: (1 - progress.value) * 28 + drag.value}, {scale: 0.94 + 0.06 * progress.value}],
  }));

  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', e => setKb(e.endCoordinates.height));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKb(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <GestureHandlerRootView style={[styles.wrap, {paddingBottom: kb}]}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.scrim, scrimStyle]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={dismissOnBackdrop ? onClose : undefined}
            accessibilityLabel="Close"
          />
        </Animated.View>
        <Animated.View style={[styles.card, cardStyle]}>
          {title ? (
            <GestureDetector gesture={pull}>
              <View style={styles.header}>
                <Txt variant="heading" style={styles.title} numberOfLines={2}>
                  {title}
                </Txt>
                <Pressable
                  onPress={onClose}
                  hitSlop={12}
                  style={styles.close}
                  accessibilityLabel="Close"
                  accessibilityRole="button"
                >
                  <Icon name="x" size={18} color={colors.textSecondary} />
                </Pressable>
              </View>
            </GestureDetector>
          ) : null}
          <ScrollView
            style={styles.body}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            bounces={false}
          >
            {children}
          </ScrollView>
        </Animated.View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    wrap: {flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.lg},
    scrim: {backgroundColor: 'rgba(3,4,12,0.55)'},
    card: {
      width: '100%',
      maxWidth: 420,
      maxHeight: '84%',
      backgroundColor: colors.surfaceRaised,
      borderRadius: radius.xl,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.glassBorder,
      paddingHorizontal: spacing.xl,
      paddingTop: spacing.xl,
      paddingBottom: spacing.xl,
      ...elevation.floating,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      marginBottom: spacing.lg,
    },
    title: {flex: 1},
    close: {
      width: 32,
      height: 32,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    body: {flexGrow: 0},
  }),
);

export default Sheet;
