import {themedStyles} from '@/theme/themed';
import React, {useMemo, useState} from 'react';
import {Pressable, ScrollView, StyleSheet, ToastAndroid, View, useWindowDimensions} from 'react-native';
import {colors, radius, spacing} from '@/theme/theme';
import type {ChatMessage} from '@/types';
import {DEFAULT_PACK_NAME, isStickerMime, useStickerStore} from '@/store/stickerStore';
import {useChatStore} from '@/store/chatStore';
import {addToStickers, saveGif} from '@/services/stickerFlow';
import {pictureBytes} from '@/services/storage';
import {Button} from './Button';
import {Chip} from './Chip';
import {Icon} from './Icon';
import {Sheet} from './Sheet';
import {StoredImage} from './StoredImage';
import {useRowVisible} from './rowVisibility';
import {Txt} from './Text';

/** Long-press and tap-while-selecting, the same hooks the photo bubbles get from the chat screen. */
type Press = {selecting: boolean; toggle: () => void; longPress: () => void};

/** How big a sticker or GIF is drawn in a chat: a share of the screen width, so it is easy to see on any phone. */
const stickerSize = (screenW: number) => Math.min(240, Math.round(screenW * 0.52));
const gifWidth = (screenW: number) => Math.min(320, Math.round(screenW * 0.76));

const mimeOf = (m: ChatMessage) => m.mime ?? (m.media === 'gif' ? 'image/gif' : 'image/webp');

/**
 * A sticker or a GIF in a chat. A sticker has no bubble around it, so its see-through parts show the wallpaper; a GIF
 * plays on its own in a rounded frame. Tap opens the picture's sheet (add to my stickers / save the GIF).
 */
export function StickerBubble({
  msg,
  onOpen,
  press,
}: {
  msg: ChatMessage;
  onOpen: (m: ChatMessage) => void;
  press?: Press;
}) {
  const gif = msg.media === 'gif';
  const {width: screenW} = useWindowDimensions();
  const STICKER = stickerSize(screenW);
  const GIF_W = gifWidth(screenW);
  const [ratio, setRatio] = useState(gif ? 4 / 3 : 1);
  const w = gif ? GIF_W : STICKER;
  const h = gif ? Math.round(Math.min(460, Math.max(140, GIF_W / ratio))) : STICKER;

  const visible = useRowVisible(msg.id);

  if (!msg.image) {
    return (
      <View style={[styles.wait, {width: w, height: gif ? 150 : STICKER}]}>
        <Icon name={gif ? 'image' : 'sticker'} size={24} color={colors.textMuted} />
        <Txt variant="caption" tone="muted">
          {msg.status === 'failed'
            ? `${gif ? 'GIF' : 'Sticker'} didn’t arrive`
            : msg.mediaGone
              ? 'No longer stored'
              : msg.progress === undefined
                ? 'Loading…'
                : `Receiving… ${Math.round(msg.progress * 100)}%`}
        </Txt>
      </View>
    );
  }

  return (
    <Pressable
      onPress={() => (press?.selecting ? press.toggle() : onOpen(msg))}
      onLongPress={press?.longPress}
      delayLongPress={220}
      accessibilityRole="button"
      accessibilityLabel={gif ? 'GIF' : 'Sticker'}
      style={[{width: w, height: h}, gif && styles.gif]}
    >
      <StoredImage
        id={msg.id}
        mime={mimeOf(msg)}
        b64={visible ? msg.image : undefined}
        playing={!press?.selecting}
        onGone={() => useChatStore.getState().reopenMedia(msg.conversationId, msg.id)}
        style={styles.fill}
        resizeMode={gif ? 'cover' : 'contain'}
        onLoad={e => {
          const {width, height} = e.nativeEvent.source;
          if (gif && width > 0 && height > 0) {
            setRatio(width / height);
          }
        }}
      />
      {gif ? (
        <View style={styles.badge} pointerEvents="none">
          <Txt variant="label" style={styles.badgeTxt}>
            GIF
          </Txt>
        </View>
      ) : null}
    </Pressable>
  );
}

/**
 * A sticker pack someone shared: a small preview of its stickers, its name, and a button that keeps the whole pack.
 * The stickers arrive one after the other, so the button waits until all of them are here.
 */
export function StickerPackCard({members, press}: {members: ChatMessage[]; press?: Press}) {
  const packs = useStickerStore(s => s.packs);
  const name = members.find(m => m.pack)?.pack ?? 'Stickers';
  const total = members[0]?.album?.n ?? members.length;
  const ready = members.length >= total && members.every(m => !!m.image);
  const pictures = useMemo(
    () =>
      members
        .filter(m => m.image && m.mime && isStickerMime(m.mime))
        .map(m => ({data: m.image as string, mime: m.mime as string})),
    [members],
  );
  const have = useMemo(
    () =>
      pictures.length > 0 &&
      packs.some(p => p.name.toLowerCase() === name.toLowerCase() && p.items.length >= pictures.length),
    [packs, pictures, name],
  );
  const [busy, setBusy] = useState(false);

  const add = async () => {
    if (!ready || busy || have) {
      return;
    }
    setBusy(true);
    const real = await Promise.all(pictures.map(async p => ({mime: p.mime, data: (await pictureBytes(p.data)) ?? ''})));
    const r = await useStickerStore.getState().addPack(
      name,
      real.filter(p => p.data),
    );
    setBusy(false);
    ToastAndroid.show(
      r ? `Added “${name}” · ${r.saved} sticker${r.saved === 1 ? '' : 's'}` : 'Couldn’t add that pack',
      ToastAndroid.SHORT,
    );
  };

  return (
    <Pressable
      onPress={press?.selecting ? press.toggle : undefined}
      onLongPress={press?.longPress}
      delayLongPress={220}
      style={styles.card}
    >
      <View style={styles.preview}>
        {members.slice(0, 8).map(m => (
          <View key={m.id} style={styles.thumb}>
            {m.image ? (
              <StoredImage id={m.id} mime={mimeOf(m)} b64={m.image} style={styles.fill} resizeMode="contain" />
            ) : null}
          </View>
        ))}
      </View>
      <Txt variant="bodyStrong" numberOfLines={1} style={styles.packName}>
        {name}
      </Txt>
      <Txt variant="caption" tone="secondary">
        {total} stickers
      </Txt>
      <Pressable
        onPress={press?.selecting ? press.toggle : () => void add()}
        disabled={!ready || busy || have}
        accessibilityRole="button"
        accessibilityLabel={have ? 'Pack already added' : 'Add pack'}
        style={({pressed}) => [styles.add, (!ready || have) && styles.addOff, pressed && {opacity: 0.85}]}
      >
        <Txt variant="bodyStrong" style={have || !ready ? styles.addOffTxt : styles.addTxt}>
          {have ? 'Added' : ready ? 'Add pack' : 'Receiving…'}
        </Txt>
      </Pressable>
    </Pressable>
  );
}

/**
 * The pop-up for a sticker, GIF or photo from a chat: a big look at it and the way to keep it. A sticker or photo goes into
 * one of my packs (choose which; the first is "My stickers"); a GIF goes to Saved GIFs.
 */
export function PictureSheet({msg, onClose}: {msg: ChatMessage | null; onClose: () => void}) {
  const packs = useStickerStore(s => s.packs);
  const [pick, setPick] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const gif = msg?.media === 'gif';
  const {width: screenW, height: screenH} = useWindowDimensions();
  const target = pick ?? packs.find(p => p.name === DEFAULT_PACK_NAME)?.id ?? packs[0]?.id;

  const keep = async () => {
    if (!msg?.image || busy) {
      return;
    }
    setBusy(true);
    const data = await pictureBytes(msg.image);
    const said = !data
      ? 'Couldn’t read that picture'
      : gif
        ? await saveGif(data, msg.mime)
        : await addToStickers(data, msg.mime, target);
    setBusy(false);
    ToastAndroid.show(said, ToastAndroid.SHORT);
    onClose();
  };

  return (
    <Sheet visible={!!msg} onClose={onClose} title={gif ? 'GIF' : msg?.media === 'sticker' ? 'Sticker' : 'Picture'}>
      {msg?.image ? (
        <View
          style={[
            styles.sheetPic,
            {height: Math.min(440, Math.round(screenH * 0.5)), width: Math.min(screenW - 64, 440)},
          ]}
        >
          <StoredImage
            id={msg.id}
            mime={mimeOf(msg)}
            b64={msg.image}
            playing
            style={styles.fill}
            resizeMode="contain"
          />
        </View>
      ) : null}
      {!gif && packs.length > 1 ? (
        <>
          <Txt variant="label" tone="secondary">
            ADD TO PACK
          </Txt>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {packs.map(p => (
              <Chip key={p.id} label={p.name} on={target === p.id} onPress={() => setPick(p.id)} />
            ))}
          </ScrollView>
        </>
      ) : null}
      <Button
        label={gif ? 'Save GIF' : 'Add to stickers'}
        loading={busy}
        disabled={!msg?.image}
        onPress={() => void keep()}
      />
    </Sheet>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    sheetPic: {alignSelf: 'center', marginBottom: spacing.sm},
    chips: {gap: spacing.sm, paddingBottom: spacing.sm},
    fill: {width: '100%', height: '100%'},
    wait: {
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs,
      borderRadius: radius.lg,
      backgroundColor: colors.surfaceRaised,
    },
    gif: {borderRadius: radius.lg, overflow: 'hidden', backgroundColor: colors.surfaceRaised},
    badge: {
      position: 'absolute',
      left: 8,
      top: 8,
      paddingHorizontal: 7,
      height: 20,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(0,0,0,0.5)',
    },
    badgeTxt: {color: '#FFFFFF', fontSize: 11, lineHeight: 14},
    card: {
      width: 232,
      padding: spacing.md,
      gap: 2,
      borderRadius: radius.lg,
      backgroundColor: colors.surfaceRaised,
      borderWidth: 1,
      borderColor: colors.border,
    },
    preview: {flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: spacing.sm},
    thumb: {width: 48, height: 48},
    packName: {marginTop: 2},
    add: {
      marginTop: spacing.sm,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.primary,
    },
    addOff: {backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border},
    addTxt: {color: colors.onPrimary},
    addOffTxt: {color: colors.textSecondary},
  }),
);
