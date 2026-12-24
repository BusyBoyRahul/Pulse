import React, {useEffect, useRef, useState} from 'react';
import {Pressable, StyleSheet, View} from 'react-native';
import Reanimated, {FadeIn, SharedValue, useAnimatedStyle, useSharedValue} from 'react-native-reanimated';
import {spacing} from '@/theme/theme';
import {usePeersStore} from '@/store/peersStore';
import {usePrefsStore} from '@/store/prefsStore';
import {AVATAR_SIZE, Run, stickyBottom} from '@/services/stickyAvatar';
import {Avatar} from './Avatar';

/** Where each message row sits in the list (along it, from its newest end). Kept by the chat screen's rows. */
export type RowBoxes = Map<string, {y: number; h: number}>;

/** What the chat screen calls to keep the pictures right. */
export type StickyApi = {
  /** The rows that are on screen now. */
  setVisible: (ids: string[]) => void;
  /** A row has moved or changed size. */
  moved: () => void;
};

type Props = {
  runs: Run[];
  boxes: React.MutableRefObject<RowBoxes>;
  apiRef: React.MutableRefObject<StickyApi | null>;
  scrollY: SharedValue<number>;
  /** Height of the list on screen. */
  viewH: SharedValue<number>;
  /** Height of the message box floating over the bottom of the list. */
  dock: SharedValue<number>;
  /** Top of the list within its parent. */
  top: number;
  /** While messages are being selected the pictures do not take taps. */
  selecting: boolean;
  onOpen: (key: string) => void;
};

/**
 * The sender's picture in a group chat. It rests on the bottom of their newest message in a run, and when that is out
 * of sight (a long run, or one very long message) it rides along at the bottom of what is on screen, so you can always
 * see who is talking. It is drawn over the list and moves with the scroll, on the UI thread.
 */
export function StickyAvatars({runs, boxes, apiRef, scrollY, viewH, dock, top, selecting, onOpen}: Props) {
  const [visible, setVisible] = useState<string[]>([]);
  const [, redraw] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const peers = usePeersStore(s => s.peers);
  const profiles = usePrefsStore(s => s.profiles);

  useEffect(() => {
    apiRef.current = {
      setVisible: ids =>
        setVisible(prev => (prev.length === ids.length && prev.every((x, i) => x === ids[i]) ? prev : ids)),
      moved: () => {
        // Many rows report at once (a new message, a photo loading): redraw once for all of them.
        if (!timer.current) {
          timer.current = setTimeout(() => {
            timer.current = null;
            redraw(n => n + 1);
          }, 40);
        }
      },
    };
    // Rows are measured one after the other as the chat opens: look again a few times so the pictures are there at once.
    const again = [250, 800, 2000].map(ms => setTimeout(() => redraw(n => n + 1), ms));
    return () => {
      again.forEach(clearTimeout);
      apiRef.current = null;
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }
    };
  }, [apiRef]);

  // Before the list has said what is on screen (when the chat has just opened) the newest runs are the ones in view.
  const seen = new Set(visible.length > 0 ? visible : runs.slice(-3).flatMap(r => r.ids));
  return (
    <View pointerEvents="box-none" style={[styles.layer, {top}]}>
      {runs.map(run => {
        if (!run.ids.some(id => seen.has(id))) {
          return null;
        }
        let lo = Infinity;
        let hi = -Infinity;
        for (const id of run.ids) {
          const b = boxes.current.get(id);
          if (b) {
            lo = Math.min(lo, b.y);
            hi = Math.max(hi, b.y + b.h);
          }
        }
        if (lo === Infinity) {
          return null;
        }
        return (
          <StickyAvatar
            key={run.id}
            run={run}
            uri={peers[run.from]?.avatar ?? profiles[run.from]?.avatar}
            lo={lo}
            hi={hi}
            scrollY={scrollY}
            viewH={viewH}
            dock={dock}
            selecting={selecting}
            onOpen={onOpen}
          />
        );
      })}
    </View>
  );
}

function StickyAvatar({
  run,
  uri,
  lo,
  hi,
  scrollY,
  viewH,
  dock,
  selecting,
  onOpen,
}: {
  run: Run;
  uri?: string;
  lo: number;
  hi: number;
  scrollY: SharedValue<number>;
  viewH: SharedValue<number>;
  dock: SharedValue<number>;
  selecting: boolean;
  onOpen: (key: string) => void;
}) {
  const low = useSharedValue(lo);
  const high = useSharedValue(hi);
  useEffect(() => {
    low.value = lo;
    high.value = hi;
  }, [lo, hi, low, high]);

  const style = useAnimatedStyle(() => {
    const bottom = stickyBottom(scrollY.value, dock.value, low.value, high.value, AVATAR_SIZE);
    return {transform: [{translateY: viewH.value - (bottom - scrollY.value) - AVATAR_SIZE}]};
  });

  return (
    <Reanimated.View
      entering={FadeIn.duration(160)}
      pointerEvents={selecting ? 'none' : 'auto'}
      style={[styles.avatar, style]}
    >
      <Pressable
        onPress={() => onOpen(run.from)}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={`${run.name}’s profile`}
      >
        <Avatar name={run.name} seed={run.from} uri={uri} size={AVATAR_SIZE} />
      </Pressable>
    </Reanimated.View>
  );
}

const styles = StyleSheet.create({
  layer: {position: 'absolute', left: 0, right: 0, bottom: 0},
  avatar: {position: 'absolute', left: spacing.lg, top: 0, width: AVATAR_SIZE, height: AVATAR_SIZE},
});

export default StickyAvatars;
