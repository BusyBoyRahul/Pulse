import React from 'react';
import {StyleProp, ViewStyle, requireNativeComponent} from 'react-native';

type NativeProps = {
  src: string;
  playing: boolean;
  onError?: () => void;
  style?: StyleProp<ViewStyle>;
};

const Native = requireNativeComponent<NativeProps>('PulseVideo');

/**
 * A video sticker (WebM or MP4) from a file address. It shows a still first frame; with `playing` it plays silently, over and
 * over. Android's own player does the work, so nothing is decoded in JavaScript and no picture text moves around.
 */
export function VideoSticker({
  uri,
  playing = false,
  onError,
  style,
}: {
  uri: string;
  playing?: boolean;
  onError?: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  return <Native src={uri} playing={playing} onError={onError} style={style} />;
}
