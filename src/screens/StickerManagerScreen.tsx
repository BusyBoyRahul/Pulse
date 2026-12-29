import {themedStyles} from '@/theme/themed';
import React, {useEffect, useState} from 'react';
import {ScrollView, StyleSheet, ToastAndroid, View} from 'react-native';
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
  PackCard,
  PackCover,
  ProgressBar,
} from '@/components';
import {alertDialog} from '@/components/Dialog';
import {colors, radius, spacing} from '@/theme/theme';
import {mediaFiles} from '@/services/mediaFiles';
import {importFromPhone} from '@/services/stickerFlow';
import {exportPack, importedText, openPackFrom, OpenedPack, sharePackFile, PACK_EXT} from '@/services/stickerPack';
import {StickerPack, useStickerStore} from '@/store/stickerStore';

const toast = (t: string) => ToastAndroid.show(t, ToastAndroid.SHORT);

/** The cover of a saved pack: its first four stickers together. */
function Cover({pack}: {pack: StickerPack}) {
  const [pics, setPics] = useState<{data: string; mime: string}[]>([]);
  useEffect(() => {
    let alive = true;
    void Promise.all(
      pack.items.slice(0, 4).map(async i => {
        const data = await useStickerStore.getState().dataOf('sticker', i.id);
        return data ? {data, mime: i.mime} : null;
      }),
    ).then(list => alive && setPics(list.flatMap(x => (x ? [x] : []))));
    return () => {
      alive = false;
    };
  }, [pack.items]);
  return <PackCover covers={pics} size={64} />;
}

/** Biggest pack file Pulse will copy in to read (sticker packs are a few MB; this is far above that). */
const PACK_PICK_BYTES = 150 * 1024 * 1024;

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
  // A pack file that was opened and waits for "Add": the copy Pulse made of it, and what it holds.
  const [preview, setPreview] = useState<{pack: OpenedPack; path: string} | null>(null);
  const [progress, setProgress] = useState<{done: number; total: number} | null>(null);
  // What the bar says while Pulse works with nothing to count yet.
  const [workText, setWorkText] = useState('Reading the pack…');
  useEffect(() => useStickerStore.getState().hydrate(), []);

  const importFile = async () => {
    setWorkText('Opening the file…');
    setBusy(true);
    const picked = await mediaFiles.pick('*/*', PACK_PICK_BYTES);
    setBusy(false);
    if (!picked.ok) {
      if (picked.reason === 'too-large') {
        toast('That file is too big');
      } else if (picked.reason === 'error') {
        toast('Couldn’t open that file');
      }
      return;
    }
    setWorkText('Reading the pack…');
    setBusy(true);
    const f = picked.file;
    const r = await openPackFrom(`file://${f.path}`, f.name);
    setBusy(false);
    if (r.ok) {
      setPreview({pack: r.pack, path: f.path});
    } else {
      void mediaFiles.remove(f.path);
      toast(r.message);
    }
  };

  const closePreview = () => {
    if (preview) {
      void mediaFiles.remove(preview.path);
    }
    setPreview(null);
  };

  const addPreview = async () => {
    if (!preview) {
      return;
    }
    setBusy(true);
    const r = await preview.pack.add((done, total) => setProgress({done, total}));
    setBusy(false);
    setProgress(null);
    closePreview();
    toast(importedText(r));
  };

  /** Choose pictures from the gallery and make them stickers in this pack. */
  const addPictures = async (packId: string, fresh = false) => {
    setWorkText('Reading your pictures…');
    const said = await importFromPhone({
      packId,
      gifs: false,
      onProgress: (done, total) => {
        setBusy(true);
        setProgress({done, total});
      },
    });
    setBusy(false);
    setProgress(null);
    if (said) {
      toast(said);
    } else if (fresh) {
      toast('Pack made. Add pictures any time from its menu');
    }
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
    } else {
      const id = store.createPack(name.text);
      if (!id) {
        toast('Couldn’t make a pack with that name');
      } else {
        // A new pack is filled straight away: the gallery opens so its pictures can be chosen.
        void addPictures(id, true);
      }
    }
    setName(null);
  };

  return (
    <Screen scroll edges={['left', 'right']} bottomClear={false}>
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
          <SettingRow
            icon="plus"
            title="New pack"
            subtitle="Name it, then choose pictures from your gallery to make stickers"
            onPress={() => setName({text: ''})}
          />
        </SettingGroup>
      </Reveal>

      {busy && !preview ? (
        <ProgressBar
          value={progress ? progress.done / progress.total : undefined}
          label={progress ? `Adding ${progress.done} of ${progress.total}` : workText}
        />
      ) : null}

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
              icon="plus"
              label="Add pictures"
              onPress={() => {
                const p = menu;
                setMenu(null);
                void addPictures(p.id);
              }}
            />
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

      <Sheet visible={!!preview} onClose={busy ? () => undefined : closePreview} title="Add this pack?">
        {preview ? (
          <View style={styles.previewBox}>
            <PackCard
              name={preview.pack.name}
              count={preview.pack.count}
              parts={preview.pack.parts}
              covers={preview.pack.covers}
            />
            {busy ? (
              <ProgressBar
                value={progress ? progress.done / progress.total : undefined}
                label={progress ? `Adding ${progress.done} of ${progress.total}` : 'Starting…'}
              />
            ) : null}
            <Button
              label={preview.pack.parts > 1 ? `Add ${preview.pack.parts} packs` : 'Add pack'}
              loading={busy}
              onPress={() => void addPreview()}
            />
            <Button label="Cancel" variant="ghost" disabled={busy} onPress={closePreview} />
          </View>
        ) : null}
      </Sheet>

      <Sheet visible={!!name} onClose={() => setName(null)} title={name?.id ? 'Rename pack' : 'New pack'}>
        <TextField
          label="Pack name"
          value={name?.text ?? ''}
          onChangeText={t => setName(n => (n ? {...n, text: t.slice(0, 30)} : n))}
          placeholder="My stickers"
          autoFocus
          maxLength={30}
        />
        <Button label={name?.id ? 'Save' : 'Next: choose pictures'} disabled={!name?.text.trim()} onPress={saveName} />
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
            Share on the stickers you want. Pulse keeps pictures (WebP, PNG, GIF, JPEG, HEIC), videos (WebM, MP4) and
            Telegram’s animated stickers (.tgs), and you can import a single file as well as a whole pack.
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
      <Cover pack={pack} />
      <View style={styles.packText}>
        <Txt variant="bodyStrong" numberOfLines={2}>
          {pack.name}
        </Txt>
        <Txt variant="caption" tone="muted">
          {pack.items.length} {pack.items.length === 1 ? 'sticker' : 'stickers'}
        </Txt>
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
    previewBox: {gap: spacing.md},
    how: {maxHeight: 360},
    para: {marginTop: 2, marginBottom: spacing.md},
  }),
);
