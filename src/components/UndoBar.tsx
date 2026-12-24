import {themedStyles, useThemeVersion} from '@/theme/themed';
import React from 'react';
import {StyleSheet, View} from 'react-native';
import Animated, {FadeInDown, FadeOutDown} from 'react-native-reanimated';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {create} from 'zustand';
import {colors, elevation, radius, spacing} from '@/theme/theme';
import {Button} from './Button';
import {Txt} from './Text';

type Item = {id: number; text: string; onUndo: () => void};
const useUndo = create<{item: Item | null}>(() => ({item: null}));

const SHOWN_MS = 5000;
let seq = 0;
let timer: ReturnType<typeof setTimeout> | null = null;

/**
 * A small message at the bottom with an Undo button, for an action that happened straight away (a swipe, a tap) and is easy to
 * take back. It leaves by itself after a few seconds. Needs <UndoHost/> once at the app root.
 */
export function showUndo(text: string, onUndo: () => void): void {
  if (timer) {
    clearTimeout(timer);
  }
  const id = ++seq;
  useUndo.setState({item: {id, text, onUndo}});
  timer = setTimeout(() => {
    if (useUndo.getState().item?.id === id) {
      useUndo.setState({item: null});
    }
  }, SHOWN_MS);
}

/** Draws the message above the tab bar. Mount once, near the root. */
export function UndoHost() {
  useThemeVersion();
  const item = useUndo(s => s.item);
  const insets = useSafeAreaInsets();
  return (
    <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, styles.wrap, {paddingBottom: insets.bottom + 96}]}>
      {item ? (
        <Animated.View
          key={item.id}
          entering={FadeInDown.duration(180)}
          exiting={FadeOutDown.duration(140)}
          style={styles.bar}
        >
          <Txt variant="body" numberOfLines={2} style={styles.text}>
            {item.text}
          </Txt>
          <Button
            size="sm"
            variant="ghost"
            label="Undo"
            onPress={() => {
              useUndo.setState({item: null});
              item.onUndo();
            }}
          />
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    wrap: {justifyContent: 'flex-end', alignItems: 'center', paddingHorizontal: spacing.lg},
    bar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      alignSelf: 'stretch',
      minHeight: 52,
      paddingLeft: spacing.lg,
      paddingRight: spacing.xs,
      borderRadius: radius.lg,
      backgroundColor: colors.surfaceRaised,
      borderWidth: 1,
      borderColor: colors.border,
      ...elevation.floating,
    },
    text: {flex: 1},
  }),
);

export default UndoHost;
