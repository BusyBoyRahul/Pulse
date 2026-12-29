import {themedStyles} from '@/theme/themed';
import React from 'react';
import {Image, StyleSheet, View} from 'react-native';
import {colors, radius, spacing} from '@/theme/theme';
import {isLottieMime} from '@/services/mimeExt';
import {StoredImage} from './StoredImage';
import {Txt} from './Text';

type Picture = {data: string; mime: string};

type Props = {
  name: string;
  count: number;
  /** More than one when a big pack is split into packs of 30. */
  parts?: number;
  /** The pack's first stickers (up to 4): shown together as its cover. */
  covers?: Picture[];
  /** Cover size in dp. */
  size?: number;
};

/** The cover of a pack: its first stickers in a 2 × 2 grid (one sticker fills it, two or three leave gaps). */
export function PackCover({covers, size = 96}: {covers: Picture[]; size?: number}) {
  const shown = covers.slice(0, 4);
  const cell = shown.length === 1 ? size : size / 2;
  // Two rows of up to two pictures each, laid out by hand (a wrapping row put them all in one column).
  const rows = [shown.slice(0, 2), shown.slice(2, 4)].filter(r => r.length > 0);
  return (
    <View style={[styles.cover, {width: size, height: size}]}>
      {rows.map((row, r) => (
        <View key={r} style={styles.coverRow}>
          {row.map((p, i) =>
            p.mime.startsWith('video/') || isLottieMime(p.mime) ? (
              // a video sticker shows its first frame (it is read from a small file, not from the text)
              <StoredImage
                key={i}
                id={`cover-${p.data.length}-${p.data.slice(60, 76)}`}
                mime={p.mime}
                b64={p.data}
                style={{width: cell, height: shown.length === 1 ? size : cell}}
              />
            ) : (
              <Image
                key={i}
                source={{uri: `data:${p.mime};base64,${p.data}`}}
                style={{width: cell, height: shown.length === 1 ? size : cell}}
                resizeMode="contain"
                accessibilityIgnoresInvertColors
              />
            ),
          )}
        </View>
      ))}
    </View>
  );
}

/** A sticker pack as it will be added: its cover, its name and how many stickers it holds. */
export function PackCard({name, count, parts = 1, covers = [], size}: Props) {
  return (
    <View style={styles.row}>
      <PackCover covers={covers} size={size} />
      <View style={styles.text}>
        <Txt variant="subtitle" numberOfLines={2}>
          {name}
        </Txt>
        <Txt variant="caption" tone="secondary">
          {count} {count === 1 ? 'sticker' : 'stickers'}
        </Txt>
        {parts > 1 ? (
          <Txt variant="caption" tone="muted">
            Added as {parts} packs of up to 30
          </Txt>
        ) : null}
      </View>
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    row: {flexDirection: 'row', alignItems: 'center', gap: spacing.md},
    cover: {
      borderRadius: radius.md,
      overflow: 'hidden',
      backgroundColor: colors.surfaceRaised,
      borderWidth: 1,
      borderColor: colors.border,
    },
    coverRow: {flexDirection: 'row'},
    text: {flex: 1, gap: 2},
  }),
);
