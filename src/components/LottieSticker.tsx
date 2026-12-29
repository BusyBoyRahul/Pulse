import React from 'react';
import {StyleProp, ViewStyle, requireNativeComponent} from 'react-native';

type NativeProps = {
  src: string;
  playing: boolean;
  onError?: () => void;
  style?: StyleProp<ViewStyle>;
};

const Native = requireNativeComponent<NativeProps>('PulseLottie');

/**
 * An animated vector sticker (Telegram's .tgs, or a Lottie .json) from a file address. It shows its first frame; with
 * `playing` it plays over and over. Drawn by the phone's own drawing code, nothing is decoded in JavaScript.
 */
export function LottieSticker({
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
