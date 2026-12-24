import {themedStyles, useThemeVersion} from '@/theme/themed';
import React, {useEffect, useRef, useState} from 'react';
import {ActivityIndicator, Image, Modal, StyleSheet, View, useWindowDimensions} from 'react-native';
import {Gesture, GestureDetector, GestureHandlerRootView} from 'react-native-gesture-handler';
import Animated, {useAnimatedStyle, useSharedValue, withTiming} from 'react-native-reanimated';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import Svg, {Circle, Path} from 'react-native-svg';
import {colors, spacing} from '@/theme/theme';
import {useCrop} from '@/services/avatarCrop';
import {Button} from './Button';
import {Txt} from './Text';
import {baseScale, cropRect, dragLimits} from './avatarCropMath';

const MAX_ZOOM = 5;

/** The framing screen: the picture under a square frame with a round guide (that is how it is shown everywhere). */
export function AvatarCropHost() {
  useThemeVersion();
  const job = useCrop(s => s.job);
  const insets = useSafeAreaInsets();
  const {width, height} = useWindowDimensions();
  const [nat, setNat] = useState<{w: number; h: number} | null>(null);

  const size = Math.min(width - spacing.lg * 2, height * 0.5, 420);
  const nw = useSharedValue(1);
  const nh = useSharedValue(1);
  const frame = useSharedValue(size);
  const zoom = useSharedValue(1);
  const savedZoom = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const savedTx = useSharedValue(0);
  const savedTy = useSharedValue(0);
  const live = useRef(job);
  live.current = job;

  useEffect(() => {
    frame.value = size;
  }, [size, frame]);

  useEffect(() => {
    setNat(null);
    zoom.value = 1;
    savedZoom.value = 1;
    tx.value = 0;
    ty.value = 0;
    savedTx.value = 0;
    savedTy.value = 0;
    if (!job) {
      return;
    }
    Image.getSize(
      'data:image/jpeg;base64,' + job.b64,
      (w, h) => {
        nw.value = w;
        nh.value = h;
        setNat({w, h});
      },
      () => {
        nw.value = 1;
        nh.value = 1;
        setNat({w: 1, h: 1});
      },
    );
    // a new picture starts from the beginning
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.b64]);

  const keepInside = () => {
    'worklet';
    const {mx, my} = dragLimits(nw.value, nh.value, frame.value, zoom.value);
    tx.value = Math.max(-mx, Math.min(mx, tx.value));
    ty.value = Math.max(-my, Math.min(my, ty.value));
  };

  const pan = Gesture.Pan()
    .onUpdate(e => {
      tx.value = savedTx.value + e.translationX;
      ty.value = savedTy.value + e.translationY;
      keepInside();
    })
    .onEnd(() => {
      savedTx.value = tx.value;
      savedTy.value = ty.value;
    });

  const pinch = Gesture.Pinch()
    .onUpdate(e => {
      zoom.value = Math.min(MAX_ZOOM, Math.max(1, savedZoom.value * e.scale));
      keepInside();
    })
    .onEnd(() => {
      savedZoom.value = zoom.value;
      savedTx.value = tx.value;
      savedTy.value = ty.value;
    });

  // Double-tap: zoom in to 2.5x, or back out to fitted.
  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd(() => {
      const next = zoom.value > 1.05 ? 1 : 2.5;
      zoom.value = withTiming(next, {duration: 180});
      savedZoom.value = next;
      if (next === 1) {
        tx.value = withTiming(0, {duration: 180});
        ty.value = withTiming(0, {duration: 180});
        savedTx.value = 0;
        savedTy.value = 0;
      }
    });

  const gesture = Gesture.Simultaneous(pan, pinch, doubleTap);

  const photoStyle = useAnimatedStyle(() => {
    const k = baseScale(nw.value, nh.value, frame.value);
    return {
      width: nw.value * k,
      height: nh.value * k,
      transform: [{translateX: tx.value}, {translateY: ty.value}, {scale: zoom.value}],
    };
  });

  const finish = (use: boolean) => {
    const j = live.current;
    if (!j) {
      return;
    }
    const box = use && nat ? cropRect(nat.w, nat.h, size, zoom.value, tx.value, ty.value) : null;
    useCrop.setState({job: null});
    j.resolve(box);
  };

  return (
    <Modal visible={!!job} animationType="fade" onRequestClose={() => finish(false)} statusBarTranslucent>
      <GestureHandlerRootView
        style={[styles.root, {paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, spacing.md)}]}
      >
        <View style={styles.head}>
          <Txt variant="title" center>
            Fit your photo
          </Txt>
          <Txt variant="body" tone="secondary" center style={styles.hint}>
            Drag to move it, pinch to zoom. The circle is how it will look.
          </Txt>
        </View>

        <View style={styles.stage}>
          {job && nat ? (
            <GestureDetector gesture={gesture}>
              <View style={{width: size, height: size, overflow: 'hidden', backgroundColor: colors.surface}}>
                <Animated.View style={styles.center}>
                  <Animated.Image
                    source={{uri: 'data:image/jpeg;base64,' + job.b64}}
                    style={photoStyle}
                    resizeMode="cover"
                  />
                </Animated.View>
                <View style={StyleSheet.absoluteFill} pointerEvents="none">
                  <Svg width={size} height={size}>
                    {/* Dark everywhere except inside the circle (a square with a round hole, filled even-odd). */}
                    <Path
                      d={`M0 0H${size}V${size}H0Z M${size / 2} 2a${size / 2 - 2} ${size / 2 - 2} 0 1 0 0 ${size - 4}a${size / 2 - 2} ${size / 2 - 2} 0 1 0 0 ${-(size - 4)}Z`}
                      fill="rgba(0,0,0,0.6)"
                      fillRule="evenodd"
                    />
                    <Circle
                      cx={size / 2}
                      cy={size / 2}
                      r={size / 2 - 2}
                      fill="none"
                      stroke="rgba(255,255,255,0.85)"
                      strokeWidth={2}
                    />
                  </Svg>
                </View>
              </View>
            </GestureDetector>
          ) : (
            <ActivityIndicator color={colors.primary} />
          )}
        </View>

        <View style={styles.foot}>
          <Button label="Cancel" variant="secondary" onPress={() => finish(false)} style={styles.btn} />
          <Button label="Use photo" onPress={() => finish(true)} disabled={!nat} style={styles.btn} />
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    root: {flex: 1, backgroundColor: colors.bg, paddingHorizontal: spacing.lg},
    head: {paddingTop: spacing.lg, gap: spacing.xs},
    hint: {maxWidth: 320, alignSelf: 'center'},
    stage: {flex: 1, alignItems: 'center', justifyContent: 'center'},
    center: {...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center'},
    foot: {flexDirection: 'row', gap: spacing.md},
    btn: {flex: 1},
  }),
);

export default AvatarCropHost;
