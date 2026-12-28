import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Image, ImageResizeMode, LayoutChangeEvent, StyleProp, StyleSheet, View, ViewStyle} from 'react-native';
import Animated, {
  Easing,
  SharedValue,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import {DustField} from './DustField';
import {Tile, makeTiles} from './dustMath';

const DURATION = 1100;

function Piece({
  tile,
  t,
  uri,
  W,
  H,
  resizeMode,
}: {
  tile: Tile;
  t: SharedValue<number>;
  uri: string;
  W: number;
  H: number;
  resizeMode: ImageResizeMode;
}) {
  const style = useAnimatedStyle(() => {
    const local = Math.min(1, Math.max(0, (t.value - tile.delay) / (1 - tile.delay)));
    const e = 1 - Math.pow(1 - local, 3);
    return {
      opacity: Math.min(1, local * 3),
      transform: [
        {translateX: (1 - e) * tile.dx},
        {translateY: (1 - e) * tile.dy},
        {rotate: (1 - e) * tile.spin + 'deg'},
        {scale: 0.3 + 0.7 * e},
      ],
    };
  });
  return (
    <Animated.View
      style={[
        {position: 'absolute', left: tile.x, top: tile.y, width: tile.w, height: tile.h, overflow: 'hidden'},
        style,
      ]}
    >
      <Image
        source={{uri}}
        fadeDuration={0}
        resizeMode={resizeMode}
        style={{position: 'absolute', left: -tile.x, top: -tile.y, width: W, height: H}}
      />
    </Animated.View>
  );
}

type Props = {
  uri: string;
  style?: StyleProp<ViewStyle>;
  resizeMode?: ImageResizeMode;
  blurRadius?: number;
  /** Change this number to play the "photo forms out of dust" animation (0 = never). */
  play?: number;
  onDone?: () => void;
  /** The picture could not be loaded (its file is gone). */
  onError?: () => void;
};

/**
 * A picture. When `play` changes it is rebuilt from its own pieces: they fly in from a loose cloud and settle while dust
 * drifts away, then the plain picture takes over. Until then it costs nothing more than an ordinary Image.
 */
export function DustImage({uri, style, resizeMode = 'cover', blurRadius = 0, play = 0, onDone, onError}: Props) {
  const [box, setBox] = useState({w: 0, h: 0});
  const [running, setRunning] = useState(false);
  const [blow, setBlow] = useState(false);
  // A picture that is meant to play on arrival starts hidden, so it never flashes whole before it breaks apart.
  const t = useSharedValue(play > 0 ? 0 : 1);
  const started = useRef(0);

  const finish = useCallback(() => {
    setRunning(false);
    setBlow(false);
    onDone?.();
  }, [onDone]);

  useEffect(() => {
    if (play === 0 || play === started.current || box.w <= 0) {
      return;
    }
    started.current = play;
    setRunning(true);
    setBlow(false);
    t.value = 0;
    t.value = withTiming(1, {duration: DURATION, easing: Easing.out(Easing.cubic)}, ok => {
      if (ok) {
        runOnJS(finish)();
      }
    });
    const id = setTimeout(() => setBlow(true), 520);
    return () => clearTimeout(id);
  }, [play, box.w, t, finish]);

  const tiles = useMemo(() => (running ? makeTiles(box.w, box.h) : []), [running, box.w, box.h]);
  const base = useAnimatedStyle(() => ({opacity: Math.min(1, Math.max(0, (t.value - 0.82) / 0.18))}));
  const pieces = useAnimatedStyle(() => ({opacity: 1 - Math.min(1, Math.max(0, (t.value - 0.82) / 0.18))}));

  return (
    <View
      style={[style, styles.clip]}
      onLayout={(e: LayoutChangeEvent) => setBox({w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height})}
    >
      <Animated.Image
        source={{uri}}
        onError={onError}
        style={[StyleSheet.absoluteFill, base]}
        resizeMode={resizeMode}
        blurRadius={blurRadius}
      />
      {running ? (
        <>
          <Animated.View style={[StyleSheet.absoluteFill, pieces]} pointerEvents="none">
            {tiles.map((tile, i) => (
              <Piece key={i} tile={tile} t={t} uri={uri} W={box.w} H={box.h} resizeMode={resizeMode} />
            ))}
          </Animated.View>
          <DustField width={box.w} height={box.h} density={900} dissolve={blow} />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({clip: {overflow: 'hidden'}});

export default DustImage;
