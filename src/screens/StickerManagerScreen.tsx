import {themedStyles} from '@/theme/themed';
import React, {useEffect, useState} from 'react';
import {Image, ScrollView, StyleSheet, ToastAndroid, View} from 'react-native';
import {
  Button,
  Popover,
  PopoverDivider,
  PopoverItem,
  Pressy,
  Reveal,
  Screen,
  SettingGroup,
  SettingLabel,
  SettingRow,
  Sheet,
  TextField,
  Txt,
  Icon,
} from '@/components';
import {alertDialog} from '@/components/Dialog';
import {colors, radius, spacing} from '@/theme/theme';
import {mediaFiles} from '@/services/mediaFiles';
import {exportPack, importPackFrom, sharePackFile, PACK_EXT} from '@/services/stickerPack';
import {StickerPack, useStickerStore} from '@/store/stickerStore';

const toast = (t: string) => ToastAndroid.show(t, ToastAndroid.SHORT);

/** A few of a pack's stickers, small, in a row. */
function Thumbs({pack}: {pack: StickerPack}) {
  const [pics, setPics] = useState<{id: string; uri: string}[]>([]);
  useEffect(() => {
    let alive = true;
    void Promise.all(
      pack.items.slice(0, 5).map(async i => {
        const d = await useStickerStore.getState().dataOf('sticker', i.id);
        return d ? {id: i.id, uri: `data:${i.mime};base64,${d}`} : null;
      }),
    ).then(list => alive && setPics(list.filter((x): x is {id: string; uri: string} => !!x)));
    return () => {
      alive = false;
    };
  }, [pack.items]);
  return (
    <View style={styles.thumbs}>
      {pics.map(p => (
        <Image key={p.id} source={{uri: p.uri}} style={styles.thumb} resizeMode="contain" />
      ))}
    </View>
  );
}

/**
 * Sticker manager: every pack on this phone, and the ways in and out: pack files, sharing through Android, and stickers
 * from WhatsApp, Telegram and other apps. All on the phone; no account.
 */
export default function StickerManagerScreen() {
  const packs = useStickerStore(s => s.packs);
  const [menu, setMenu] = useState<StickerPack | null>(null);
  const [name, setName] = useState<{id?: string; text: string} | null>(null);
  const [how, setHow] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => useStickerStore.getState().hydrate(), []);

  const importFile = async () => {
    const picked = await mediaFiles.pick('*/*');
    if (!picked.ok) {
      if (picked.reason === 'too-large') {
        toast('That file is too big');
      } else if (picked.reason === 'error') {
        toast('Couldn’t open that file');
      }
      return;
    }
    setBusy(true);
    const f = picked.file;
    const r = await importPackFrom(`file://${f.path}`, f.name);
    void mediaFiles.remove(f.path);
    setBusy(false);
    toast(r.ok ? `Added “${r.name}” · ${r.saved} sticker${r.saved === 1 ? '' : 's'}` : r.message);
  };

  const share = async (p: StickerPack) => {
    setMenu(null);
    if (!(await sharePackFile(p))) {
      toast('Couldn’t share that pack');
    }
  };

  const save = async (p: StickerPack) => {
    setMenu(null);
    const r = await exportPack(p);
    toast(r === 'saved' ? `Saved “${p.name}${PACK_EXT}”` : r === 'failed' ? 'Couldn’t save that pack' : 'Not saved');
  };

  const confirmDelete = (p: StickerPack) => {
    setMenu(null);
    alertDialog(
      `Delete “${p.name}”?`,
      'The pack and its stickers are removed from this phone. Chats keep what was sent.',
      [
        {text: 'Cancel', style: 'cancel'},
        {text: 'Delete', style: 'destructive', onPress: () => useStickerStore.getState().deletePack(p.id)},
      ],
    );
  };

  const saveName = () => {
    if (!name) {
      return;
    }
    const store = useStickerStore.getState();
    if (name.id) {
      store.renamePack(name.id, name.text);
    } else if (!store.createPack(name.text)) {
      toast('Couldn’t make a pack with that name');
    }
    setName(null);
  };

  return (
    <Screen scroll>
      <Reveal>
        <SettingLabel>BRING STICKERS IN</SettingLabel>
        <SettingGroup>
          <SettingRow
            icon="download"
            title="Import a pack file"
            subtitle={`A ${PACK_EXT} file, a WhatsApp .wastickers pack or a ZIP of stickers`}
            onPress={busy ? undefined : () => void importFile()}
            disabled={busy}
          />
          <SettingRow
            icon="sticker"
            title="Stickers from WhatsApp, Telegram…"
            subtitle="Share them to Pulse from that app"
            onPress={() => setHow(true)}
          />
          <SettingRow icon="plus" title="New empty pack" onPress={() => setName({text: ''})} />
        </SettingGroup>
      </Reveal>

      <Reveal index={1}>
        <SettingLabel>{`MY PACKS · ${packs.length}`}</SettingLabel>
        {packs.length === 0 ? (
          <View style={styles.empty}>
            <Txt variant="caption" tone="secondary" center>
              No packs yet. Import one above, or tap a sticker in a chat and choose “Add to stickers”.
            </Txt>
          </View>
        ) : (
          <SettingGroup>
            {packs.map(p => (
              <PackRow key={p.id} pack={p} onMenu={() => setMenu(p)} />
            ))}
          </SettingGroup>
        )}
      </Reveal>

      <Popover visible={!!menu} onClose={() => setMenu(null)} align="right">
        {menu ? (
          <>
            <PopoverItem
              icon="send"
              label="Share pack"
              onPress={() => (menu.items.length ? void share(menu) : toast('This pack is empty'))}
            />
            <PopoverItem
              icon="download"
              label="Save as a file"
              onPress={() => (menu.items.length ? void save(menu) : toast('This pack is empty'))}
            />
            <PopoverItem
              icon="edit"
              label="Rename"
              onPress={() => {
                const p = menu;
                setMenu(null);
                setName({id: p.id, text: p.name});
              }}
            />
            <PopoverItem
              icon="chevronLeft"
              label="Move earlier"
              onPress={() => {
                useStickerStore.getState().movePack(menu.id, -1);
                setMenu(null);
              }}
            />
            <PopoverItem
              icon="chevronRight"
              label="Move later"
              onPress={() => {
                useStickerStore.getState().movePack(menu.id, 1);
                setMenu(null);
              }}
            />
            <PopoverDivider />
            <PopoverItem icon="trash" label="Delete pack" danger onPress={() => confirmDelete(menu)} />
          </>
        ) : null}
      </Popover>

      <Sheet visible={!!name} onClose={() => setName(null)} title={name?.id ? 'Rename pack' : 'New pack'}>
        <TextField
          label="Pack name"
          value={name?.text ?? ''}
          onChangeText={t => setName(n => (n ? {...n, text: t.slice(0, 30)} : n))}
          placeholder="My stickers"
          autoFocus
          maxLength={30}
        />
        <Button label={name?.id ? 'Save' : 'Create'} disabled={!name?.text.trim()} onPress={saveName} />
      </Sheet>

      <Sheet visible={how} onClose={() => setHow(false)} title="Stickers from other apps">
        <ScrollView style={styles.how}>
          <Txt variant="bodyStrong">One sticker, or several</Txt>
          <Txt variant="caption" tone="secondary" style={styles.para}>
            In WhatsApp, Telegram or any app: open the sticker (or select several), tap Share and choose Pulse. Pulse
            asks where to keep them. Photos are turned into stickers and see-through parts are kept.
          </Txt>
          <Txt variant="bodyStrong">A whole pack</Txt>
          <Txt variant="caption" tone="secondary" style={styles.para}>
            Save or share the pack as a file (a .wastickers or .zip, or a Pulse {PACK_EXT} file) and open it with Pulse,
            or use “Import a pack file” here. Pulse can read WhatsApp’s pack format and ZIP files of stickers.
          </Txt>
          <Txt variant="bodyStrong">Good to know</Txt>
          <Txt variant="caption" tone="secondary" style={styles.para}>
            Telegram does not let other apps read a whole pack straight from its servers without an account, so use its
            Share on the stickers you want. Moving animated stickers (.tgs) is not possible; PNG and WebP stickers are.
          </Txt>
        </ScrollView>
        <Button label="Got it" onPress={() => setHow(false)} />
      </Sheet>
    </Screen>
  );
}

function PackRow({pack, onMenu}: {pack: StickerPack; onMenu: () => void}) {
  return (
    <Pressy
      onPress={onMenu}
      accessibilityRole="button"
      accessibilityLabel={`${pack.name}, ${pack.items.length} stickers. Options`}
      style={styles.pack}
    >
      <View style={styles.packText}>
        <Txt variant="bodyStrong" numberOfLines={1}>
          {pack.name}
        </Txt>
        <Txt variant="caption" tone="muted">
          {pack.items.length} {pack.items.length === 1 ? 'sticker' : 'stickers'}
        </Txt>
        <Thumbs pack={pack} />
      </View>
      <View style={styles.more}>
        <Icon name="more" size={18} color={colors.text} />
      </View>
    </Pressy>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    empty: {paddingVertical: spacing.xl, paddingHorizontal: spacing.lg},
    pack: {flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md},
    packText: {flex: 1, gap: 2},
    thumbs: {flexDirection: 'row', gap: 6, marginTop: spacing.xs, minHeight: 36},
    thumb: {width: 36, height: 36},
    more: {
      width: 36,
      height: 36,
      borderRadius: radius.pill,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceRaised,
      borderWidth: 1,
      borderColor: colors.border,
    },
    how: {maxHeight: 360},
    para: {marginTop: 2, marginBottom: spacing.md},
  }),
);
