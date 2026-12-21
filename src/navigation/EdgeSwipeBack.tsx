import {themedStyles} from '@/theme/themed';
import React from 'react';
import {StyleSheet, View} from 'react-native';
import {Gesture, GestureDetector} from 'react-native-gesture-handler';
import Animated, {interpolate, runOnJS, useAnimatedStyle, useSharedValue, withSpring} from 'react-native-reanimated';
import {useNavigation} from '@react-navigation/native';
import {Icon} from '@/components/Icon';
import {colors, motion, shadowTone} from '@/theme/theme';

const EDGE = 26; // how far in from the left edge the swipe may start
const ARM = 78; // how far you must pull before letting go goes back
const BUBBLE = 42;

/**
 * Swipe in from the left edge to go back. A round arrow follows the finger, fills with the accent once you have pulled
 * far enough (that is the "let go now" signal), and the screen then slides away exactly like the Back button does.
 * Only the first few pixels of the screen react, so scrolling, sliders and swipeable rows are never disturbed.
 * (On phones whose system gesture already takes the edge, that system gesture does the same job natively.)
 */
export function EdgeSwipeBack({children}: {children: React.ReactNode}) {
  const nav = useNavigation();
  const dx = useSharedValue(0);
  const y = useSharedValue(0);

  const back = () => {
    if (nav.canGoBack()) {
      nav.goBack();
    }
  };

  const pan = Gesture.Pan()
    .hitSlop({left: 0, width: EDGE})
    .activeOffsetX(10)
    .failOffsetY([-16, 16])
    .onStart(e => {
      y.value = e.y;
    })
    .onUpdate(e => {
      dx.value = Math.max(0, e.translationX);
    })
    .onEnd(e => {
      if (dx.value > ARM || e.velocityX > 800) {
        runOnJS(back)();
      }
    })
    .onFinalize(() => {
      dx.value = withSpring(0, motion.springSoft);
    });

  const bubble = useAnimatedStyle(() => {
    const p = Math.min(dx.value / ARM, 1);
    return {
      opacity: Math.min(1, dx.value / 24),
      top: y.value - BUBBLE / 2,
      transform: [
        {translateX: interpolate(dx.value, [0, ARM, ARM * 2], [-BUBBLE, 12, 28], 'clamp')},
        {scale: 0.7 + 0.35 * p},
      ],
      backgroundColor: p >= 1 ? colors.primary : colors.surfaceRaised,
    };
  });
  const arrow = useAnimatedStyle(() => ({transform: [{translateX: interpolate(dx.value, [0, ARM], [3, 0], 'clamp')}]}));
  // Two arrows cross-fade: dark-on-light while pulling, light-on-accent once armed.
  const armed = useAnimatedStyle(() => ({opacity: dx.value >= ARM ? 1 : 0, position: 'absolute'}));
  const idle = useAnimatedStyle(() => ({opacity: dx.value >= ARM ? 0 : 1}));

  return (
    <GestureDetector gesture={pan}>
      <View style={styles.fill}>
        {children}
        <Animated.View pointerEvents="none" style={[styles.bubble, bubble]}>
          <Animated.View style={arrow}>
            <Animated.View style={idle}>
              <Icon name="chevronLeft" size={22} color={colors.text} />
            </Animated.View>
            <Animated.View style={armed}>
              <Icon name="chevronLeft" size={22} color={colors.onPrimary} />
            </Animated.View>
          </Animated.View>
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

/** Wraps a pushed screen so it gets the edge-swipe-back gesture. */
export function withEdgeBack<P extends object>(C: React.ComponentType<P>): React.ComponentType<P> {
  const cached = cache.get(C);
  if (cached) {
    return cached as React.ComponentType<P>;
  }
  const Wrapped = (props: P) => (
    <EdgeSwipeBack>
      <C {...props} />
    </EdgeSwipeBack>
  );
  Wrapped.displayName = 'EdgeBack(' + (C.displayName || C.name || 'Screen') + ')';
  cache.set(C, Wrapped);
  return Wrapped;
}
const cache = new WeakMap<object, React.ComponentType<any>>();

const styles = themedStyles(() =>
  StyleSheet.create({
    fill: {flex: 1},
    bubble: {
      position: 'absolute',
      left: 0,
      width: BUBBLE,
      height: BUBBLE,
      borderRadius: BUBBLE / 2,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: colors.glassBorder,
      shadowColor: shadowTone(),
      shadowOffset: {width: 0, height: 4},
      shadowOpacity: 0.2,
      shadowRadius: 10,
      elevation: 6,
    },
  }),
);
