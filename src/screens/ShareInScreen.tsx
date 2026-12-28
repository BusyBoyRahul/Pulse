import {themedStyles} from '@/theme/themed';
import React, {useEffect, useMemo, useState} from 'react';
import {Image, ScrollView, StyleSheet, ToastAndroid, View} from 'react-native';
import {RouteProp, useNavigation, useRoute} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import {Avatar, Button, Chip, PackCard, Pressy, ProgressBar, Screen, Sheet, Txt} from '@/components';
import {colors, radius, spacing} from '@/theme/theme';
import type {RootStackParamList} from '@/navigation/types';
import {mediaFiles} from '@/services/mediaFiles';
import {STICKER_DIM, saveMany} from '@/services/stickerFlow';
import {importedText, openPackFrom, OpenResult} from '@/services/stickerPack';
import {
  DEFAULT_PACK_NAME,
  fitsAsSticker,
  MAX_GIF_CHARS,
  MAX_STICKER_CHARS,
  useStickerStore,
} from '@/store/stickerStore';
import {useChatStore} from '@/store/chatStore';
import {useGroupsStore} from '@/store/groupsStore';
import {usePairingStore} from '@/store/pairingStore';
import {usePrefsStore} from '@/store/prefsStore';
import type {ConversationKind} from '@/types';

type Nav = NativeStackNavigationProp<RootStackParamList>;

/** Most pictures sent into a chat in one go. */
const MAX_SEND = 10;

const toast = (t: string) => ToastAndroid.show(t, ToastAndroid.SHORT);

/**
 * Pictures shared to Pulse from another app (Android's Share menu): keep them as stickers or GIFs, or send them to a chat.
 * Nothing leaves this phone until a chat is picked.
 */
export default function ShareInScreen() {
  const nav = useNavigation<Nav>();
  const {items: shared} = useRoute<RouteProp<RootStackParamList, 'ShareIn'>>().params;
  // A sticker pack file (a Pulse pack, a WhatsApp pack or a ZIP of stickers) is added whole; pictures are handled one by one.
  const packFiles = useMemo(() => shared.filter(i => /.(pulsestickers|wastickers|zip)$/i.test(i.name ?? '')), [shared]);
  const items = shared.filter(i => !packFiles.includes(i));
  const packs = useStickerStore(s => s.packs);
  const groups = useGroupsStore(s => s.groups);
  const paired = usePairingStore(s => s.paired);
  const prefs = usePrefsStore(s => s.prefs);
  const [pack, setPack] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [asSticker, setAsSticker] = useState(false);
  // Each pack file is opened first, so its cover, name and size show before anything is added.
  const [opened, setOpened] = useState<Record<string, OpenResult>>({});
  const [progress, setProgress] = useState<{done: number; total: number} | null>(null);
  useEffect(() => {
    // Saved packs must be loaded before anything is added, or the new pack would replace them.
    useStickerStore.getState().hydrate();
    let alive = true;
    packFiles.forEach(f => {
      void openPackFrom(f.uri, f.name ?? '').then(r => alive && setOpened(o => ({...o, [f.uri]: r})));
    });
    return () => {
      alive = false;
    };
  }, [packFiles]);

  const target = pack ?? packs.find(p => p.name === DEFAULT_PACK_NAME)?.id ?? packs[0]?.id;
  const gifs = items.filter(i => i.mime === 'image/gif');
  const others = items.filter(i => i.mime !== 'image/gif');

  const chats = useMemo(
    () => [
      ...paired
        .filter(p => !prefs[p.publicKey]?.blocked)
        .map(p => ({
          id: p.publicKey,
          kind: 'direct' as ConversationKind,
          title: prefs[p.publicKey]?.nickname || p.name,
        })),
      ...groups.map(g => ({id: g.id, kind: 'group' as ConversationKind, title: g.name})),
    ],
    [paired, groups, prefs],
  );

  const keep = async (uris: string[], opts: {stickers?: boolean; gifs?: boolean}) => {
    setBusy(true);
    const said = await saveMany(uris, {...opts, packId: target});
    setBusy(false);
    toast(said);
    nav.goBack();
  };

  const addPack = async (file: {uri: string}) => {
    const o = opened[file.uri];
    if (!o?.ok) {
      return;
    }
    setBusy(true);
    const r = await o.pack.add((done, total) => setProgress({done, total}));
    setBusy(false);
    setProgress(null);
    toast(importedText(r));
    if (r.ok) {
      nav.replace('StickerManager');
    }
  };

  const sendTo = (id: string, kind: ConversationKind, title: string) => {
    setChoosing(false);
    const chat = useChatStore.getState();
    // The pictures go out one after another while the chat is already open.
    void (async () => {
      for (const it of items.slice(0, MAX_SEND)) {
        if (it.mime === 'image/gif') {
          const r = await mediaFiles.readUri(it.uri, Math.floor(MAX_GIF_CHARS * 0.74));
          if (r && !('tooLarge' in r)) {
            await chat.sendImage(id, kind, r.b64, undefined, {media: 'gif', mime: 'image/gif'});
          }
        } else if (asSticker) {
          const r = await mediaFiles.readUri(it.uri, 6_000_000);
          if (!r || 'tooLarge' in r) {
            continue;
          }
          let data = r.b64;
          let mime = r.mime;
          if (!fitsAsSticker(data, mime)) {
            const made = await mediaFiles.fitSticker(data, STICKER_DIM, MAX_STICKER_CHARS);
            if (!made) {
              continue;
            }
            data = made.b64;
            mime = made.mime;
          }
          await chat.sendImage(id, kind, data, undefined, {media: 'sticker', mime});
        } else {
          const photo = await mediaFiles.galleryPhoto(it.uri);
          if (photo) {
            await chat.sendImage(id, kind, photo);
          }
        }
      }
    })();
    nav.replace('Conversation', {conversationId: id, kind, title});
  };

  return (
    <Screen scroll edges={['left', 'right']} bottomClear={false}>
      <Txt variant="title">
        {items.length === 0
          ? packFiles.length === 1
            ? 'Sticker pack'
            : 'Sticker packs'
          : items.length === 1
            ? 'Shared picture'
            : `${items.length} shared pictures`}
      </Txt>
      {items.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
          {items.slice(0, 12).map(it => (
            <View key={it.uri} style={styles.thumb}>
              <Image source={{uri: it.uri}} style={styles.fill} resizeMode="contain" />
            </View>
          ))}
        </ScrollView>
      ) : null}

      {others.length > 0 && packs.length > 1 ? (
        <>
          <Txt variant="label" tone="secondary">
            ADD TO PACK
          </Txt>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {packs.map(p => (
              <Chip key={p.id} label={p.name} on={target === p.id} onPress={() => setPack(p.id)} />
            ))}
          </ScrollView>
        </>
      ) : null}

      <View style={styles.actions}>
        {packFiles.map(f => {
          const o = opened[f.uri];
          return (
            <View key={f.uri} style={styles.packBox}>
              {!o ? (
                <ProgressBar label={`Reading ${f.name || 'the pack'}…`} />
              ) : o.ok ? (
                <>
                  <PackCard name={o.pack.name} count={o.pack.count} parts={o.pack.parts} covers={o.pack.covers} />
                  {busy ? (
                    <ProgressBar
                      value={progress ? progress.done / progress.total : undefined}
                      label={progress ? `Adding ${progress.done} of ${progress.total}` : 'Starting…'}
                    />
                  ) : null}
                  <Button
                    label={o.pack.parts > 1 ? `Add ${o.pack.parts} packs` : 'Add this pack'}
                    loading={busy}
                    onPress={() => void addPack(f)}
                  />
                </>
              ) : (
                <>
                  <Txt variant="bodyStrong">{f.name || 'Sticker pack'}</Txt>
                  <Txt variant="caption" tone="secondary">
                    {o.message}
                  </Txt>
                </>
              )}
            </View>
          );
        })}
        {others.length > 0 ? (
          <Button
            label={others.length === 1 ? 'Add to my stickers' : `Add ${others.length} to my stickers`}
            loading={busy}
            onPress={() =>
              void keep(
                others.map(o => o.uri),
                {gifs: false},
              )
            }
          />
        ) : null}
        {gifs.length > 0 ? (
          <Button
            label={gifs.length === 1 ? 'Save GIF' : `Save ${gifs.length} GIFs`}
            variant={others.length > 0 ? 'secondary' : 'primary'}
            loading={busy}
            onPress={() =>
              void keep(
                gifs.map(g => g.uri),
                {stickers: false},
              )
            }
          />
        ) : null}
        {items.length > 0 ? (
          <Button label="Send in a chat" variant="secondary" onPress={() => setChoosing(true)} />
        ) : null}
        <Button label="Cancel" variant="ghost" onPress={() => nav.goBack()} />
      </View>

      <Sheet visible={choosing} onClose={() => setChoosing(false)} title="Send to…">
        {others.length > 0 ? (
          <View style={styles.asRow}>
            <Chip label="As photo" on={!asSticker} onPress={() => setAsSticker(false)} />
            <Chip label="As sticker" on={asSticker} onPress={() => setAsSticker(true)} />
          </View>
        ) : null}
        {items.length > MAX_SEND ? (
          <Txt variant="caption" tone="secondary">
            The first {MAX_SEND} pictures are sent.
          </Txt>
        ) : null}
        {chats.length === 0 ? (
          <Txt variant="caption" tone="secondary">
            Connect with someone first, then share again.
          </Txt>
        ) : (
          <ScrollView style={styles.chatList}>
            {chats.map(c => (
              <Pressy
                key={c.id}
                onPress={() => sendTo(c.id, c.kind, c.title)}
                accessibilityRole="button"
                accessibilityLabel={`Send to ${c.title}`}
                style={styles.chatRow}
              >
                <Avatar name={c.title} seed={c.id} size={38} />
                <Txt variant="bodyStrong" numberOfLines={1} style={styles.chatName}>
                  {c.title}
                </Txt>
              </Pressy>
            ))}
          </ScrollView>
        )}
      </Sheet>
    </Screen>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    fill: {width: '100%', height: '100%'},
    strip: {gap: spacing.sm, paddingVertical: spacing.md},
    thumb: {
      width: 110,
      height: 110,
      borderRadius: radius.md,
      overflow: 'hidden',
      backgroundColor: colors.surfaceRaised,
    },
    chips: {gap: spacing.sm, paddingVertical: spacing.sm},
    actions: {gap: spacing.sm, marginTop: spacing.lg},
    packBox: {
      gap: spacing.md,
      padding: spacing.md,
      borderRadius: radius.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    asRow: {flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.sm},
    chatList: {maxHeight: 320},
    chatRow: {flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm},
    chatName: {flex: 1},
  }),
);
