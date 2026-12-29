import React, {useEffect, useRef, useState} from 'react';
import {Image, ImageProps, StyleProp, View, ViewStyle} from 'react-native';
import {mediaFiles} from '@/services/mediaFiles';
import {DustImage} from './DustImage';
import {TGS_MIME, isLottieMime} from '@/services/mimeExt';
import {LottieSticker} from './LottieSticker';
import {VideoSticker} from './VideoSticker';

const EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/webm': 'webm',
  'video/mp4': 'mp4',
  [TGS_MIME]: 'tgs',
};

// Short addresses made this session (picture name -> file:// address), and the ones being made right now.
const known = new Map<string, string>();
const making = new Map<string, Promise<string | null>>();

/** The name a picture is kept under: its id and its length (a new, sharper copy of the same message is a new file). */
export const pictureName = (id: string, mime: string, b64: string): string =>
  `${id.replace(/[^A-Za-z0-9_-]/g, '')}-${b64.length}.${EXT[mime] ?? 'img'}`;

/**
 * A picture kept as a file in the cache folder, and its short file:// address. Handing the screen megabytes of base64 text
 * every time a picture appears is what froze chats; an address is a few dozen characters, and Android's image library
 * remembers the picture by it. Made once (a file from an earlier visit is reused). null = could not be made.
 */
export function pictureAddress(name: string, b64: string): Promise<string | null> {
  const hit = known.get(name);
  if (hit) {
    return Promise.resolve(hit);
  }
  let job = making.get(name);
  if (!job) {
    job = (async () => {
      const uri = (await mediaFiles.cachedPicture(name)) ?? (await mediaFiles.cachePicture(name, b64));
      if (uri) {
        known.set(name, uri);
      }
      return uri;
    })().finally(() => making.delete(name));
    making.set(name, job);
  }
  return job;
}

/**
 * The short address for a picture: undefined while it is being made, null if it cannot be (then draw it from the text),
 * else the file:// address. `redo()` makes it again (the file was cleared by Android).
 */
export function usePictureAddress(
  id: string,
  mime: string,
  b64: string | undefined,
): {uri: string | null | undefined; redo: () => void} {
  // A message whose picture was opened from the vault already holds a short file address: it is used as it is.
  const direct = b64 && b64.startsWith('file://') ? b64 : undefined;
  const name = b64 && !direct ? pictureName(id, mime, b64) : '';
  const [uri, setUri] = useState<string | null | undefined>(() => (name ? known.get(name) : undefined));
  const [tick, setTick] = useState(0);
  const text = useRef(b64);
  text.current = b64;
  useEffect(() => {
    if (!name || !text.current) {
      setUri(undefined);
      return;
    }
    const hit = known.get(name);
    if (hit) {
      setUri(hit);
      return;
    }
    let alive = true;
    setUri(undefined);
    void pictureAddress(name, text.current).then(u => alive && setUri(u));
    return () => {
      alive = false;
    };
  }, [name, tick]);
  const redo = () => {
    known.delete(name);
    setTick(t => t + 1);
  };
  return {uri: direct ?? uri, redo};
}

type Props = Omit<ImageProps, 'source'> & {
  /** What the picture belongs to (a message id, a sticker id): with its length, it names the file. */
  id: string;
  mime: string;
  /** The picture itself as base64 text, or the file:// address of it; nothing is drawn until there is one. */
  b64?: string;
  /** The picture's file is gone (Android cleared its cache): the owner should open it again. */
  onGone?: () => void;
  /** A video sticker plays only while this is true; otherwise it shows its first frame. (Pictures ignore it.) */
  playing?: boolean;
};

/**
 * Draws a picture kept as base64 text without handing that text to the screen: it is saved once as a file and drawn from
 * its short address. While the file is being made an empty box of the same size is shown.
 */
export function StoredImage({id, mime, b64, onError, onGone, playing, style, ...rest}: Props) {
  const {uri, redo} = usePictureAddress(id, mime, b64);
  const retried = useRef(false);
  if (!b64 || uri === undefined) {
    return <View style={style} />;
  }
  if (mime.startsWith('video/') || isLottieMime(mime)) {
    // A video or animation cannot be drawn from text: it needs its file. Without one there is nothing to show.
    const Moving = isLottieMime(mime) ? LottieSticker : VideoSticker;
    return uri ? (
      <Moving
        uri={uri}
        playing={playing}
        style={style as StyleProp<ViewStyle>}
        onError={() => {
          if (!retried.current) {
            retried.current = true;
            if (b64.startsWith('file://')) {
              onGone?.();
            } else {
              redo();
            }
          }
        }}
      />
    ) : (
      <View style={style} />
    );
  }
  return (
    <Image
      {...rest}
      style={style}
      source={{uri: uri ?? `data:${mime};base64,${b64}`}}
      onError={e => {
        // The cache file is gone (Android clears that folder when space is short): make it again, once.
        if (uri && !retried.current) {
          retried.current = true;
          if (b64?.startsWith('file://')) {
            onGone?.();
          } else {
            redo();
          }
        }
        onError?.(e);
      }}
    />
  );
}

/** The address to draw: the short file address, or the text itself if no file can be made; undefined while it is made. */
export function useDrawableUri(id: string, mime: string, b64: string | undefined): string | undefined {
  const {uri} = usePictureAddress(id, mime, b64);
  return !b64 || uri === undefined ? undefined : (uri ?? `data:${mime};base64,${b64}`);
}

/** A chat photo with the "forms out of dust" animation, drawn from its short file address. */
export function StoredDustImage({
  id,
  b64,
  onGone,
  ...rest
}: Omit<React.ComponentProps<typeof DustImage>, 'uri' | 'onError'> & {id: string; b64: string; onGone?: () => void}) {
  const uri = useDrawableUri(id, 'image/jpeg', b64);
  return uri ? (
    <DustImage {...rest} uri={uri} onError={b64.startsWith('file://') ? onGone : undefined} />
  ) : (
    <View style={rest.style} />
  );
}

/** A name for a picture that has no id of its own: its length and a few characters from the middle of its text. */
export const anonId = (b64: string): string => `v${b64.length}${b64.slice(b64.length >> 1, (b64.length >> 1) + 24)}`;
