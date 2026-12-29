import {themedStyles} from '@/theme/themed';
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  Animated as RNAnimated,
  FlatList,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  ToastAndroid,
  View,
  useWindowDimensions,
} from 'react-native';
import Animated, {FadeIn, SlideInDown, SlideOutDown} from 'react-native-reanimated';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {colors, radius, spacing} from '@/theme/theme';
import {
  MAX_PER_PACK,
  StickerItem,
  StickerMime,
  StickerPack,
  DEFAULT_PACK_NAME,
  useStickerStore,
} from '@/store/stickerStore';
import {gifSearchConfigured, OnlinePicture} from '@/services/gifSearch';
import {Button} from './Button';
import {alertDialog} from './Dialog';
import {Icon} from './Icon';
import {EmojiPicker} from './EmojiPicker';
import {OnlinePictures} from './OnlinePictures';
import {Popover, PopoverDivider, PopoverItem} from './Popover';
import {Pressy} from './Pressy';
import {Sheet} from './Sheet';
import {StoredImage} from './StoredImage';
import {TextField} from './TextField';
import {Txt} from './Text';

export type PanelTab = 'emoji' | 'gif' | 'stickers';

type Props = {
  /** The height to take when resting (the keyboard's, so the panel sits in the keyboard's place). */
  height: number;
  /** The height when pulled up to see more GIFs and stickers at once. */
  maxHeight: number;
  /** Pulled up (true) or resting at keyboard height (false). Controlled by the screen so Back can shrink it. */
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  /** Pulled down from the resting height: put the panel away. */
  onClose: () => void;
  tab: PanelTab;
  onTab: (tab: PanelTab) => void;
  /** An emoji was tapped: type it into the message. */
  onEmoji: (emoji: string) => void;
  /** The round delete button: remove the emoji (or letter) before the cursor. */
  onBackspace: () => void;
  onSticker: (sticker: StickerItem) => void;
  /** A saved GIF was picked (its id and file type). */
  onGif: (id: string, mime: string) => void;
  /** A picture from the online search was picked: the chat screen downloads it and sends it. */
  onOnline: (pic: OnlinePicture) => void;
  /** Send this whole pack into the chat. */
  onSharePack: (packId: string) => void;
  /** Open the Sticker manager screen (import, export, share packs). */
  onManage: () => void;
};

const toast = (t: string) => ToastAndroid.show(t, ToastAndroid.SHORT);

const TABS: {id: PanelTab; label: string}[] = [
  {id: 'emoji', label: 'Emoji'},
  {id: 'gif', label: 'GIF'},
  {id: 'stickers', label: 'Stickers'},
];

/** A sticker or saved GIF, read from its file the first time it is shown. */
function Pic({
  kind,
  id,
  mime,
  style,
  playing,
}: {
  kind: 'sticker' | 'gif';
  id: string;
  mime: string;
  style: object;
  /** A video sticker plays only while this is true (the cell is on screen). */
  playing?: boolean;
}) {
  const [data, setData] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void useStickerStore
      .getState()
      .fileOf(kind, id, mime)
      .then(d => alive && setData(d));
    return () => {
      alive = false;
    };
  }, [kind, id, mime]);
  return data ? (
    <Animated.View entering={FadeIn.duration(140)} style={style}>
      <StoredImage
        id={`${kind}-${id}`}
        mime={mime}
        b64={data}
        playing={playing}
        style={styles.fill}
        resizeMode="contain"
      />
    </Animated.View>
  ) : (
    <View style={[style, styles.loading]} />
  );
}

/**
 * The panel that takes the keyboard's place under the message box: Emoji, GIF and Stickers (the button turns into a keyboard
 * button to go back). Picking an emoji types it; picking a sticker or GIF sends it. Stickers and GIFs are the ones saved on this phone (see stickerStore).
 */
export function ChatPanel({
  height,
  maxHeight,
  expanded,
  onExpandedChange,
  onClose,
  tab,
  onTab,
  onEmoji,
  onBackspace,
  onSticker,
  onGif,
  onOnline,
  onSharePack,
  onManage,
}: Props) {
  const insets = useSafeAreaInsets();

  // The grab bar at the top drags the panel: up for a taller panel (more GIFs and stickers at once), down to shrink or close it.
  // (A tap on the bar does the same as pulling it up or back.) Same feel as the attach panel.
  const hAnim = useRef(new RNAnimated.Value(expanded ? maxHeight : height)).current;
  const cur = useRef(expanded ? maxHeight : height);
  const start = useRef(0);
  const live = useRef({height, maxHeight, expanded, onExpandedChange, onClose});
  live.current = {height, maxHeight, expanded, onExpandedChange, onClose};
  useEffect(() => {
    const id = hAnim.addListener(({value}) => {
      cur.current = value;
    });
    return () => hAnim.removeListener(id);
  }, [hAnim]);
  useEffect(() => {
    RNAnimated.timing(hAnim, {toValue: expanded ? maxHeight : height, duration: 220, useNativeDriver: false}).start();
  }, [expanded, height, maxHeight, hAnim]);
  const handlePan = useMemo(() => {
    const settle = (dy: number, vy: number) => {
      const L = live.current;
      if (!L.expanded) {
        if (dy > 70 || vy > 0.9) {
          return L.onClose();
        }
        if (dy < -40 || vy < -0.5) {
          return L.onExpandedChange(true);
        }
      } else if (dy > 90 || vy > 0.6) {
        return L.onExpandedChange(false);
      }
      // not far enough: spring back to where it was
      RNAnimated.timing(hAnim, {
        toValue: L.expanded ? L.maxHeight : L.height,
        duration: 160,
        useNativeDriver: false,
      }).start();
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        start.current = cur.current;
      },
      onPanResponderMove: (_e, g) => {
        const L = live.current;
        hAnim.setValue(Math.max(L.height * 0.55, Math.min(L.maxHeight, start.current - g.dy)));
      },
      onPanResponderRelease: (_e, g) => {
        if (Math.abs(g.dy) < 6 && Math.abs(g.dx) < 6) {
          return live.current.onExpandedChange(!live.current.expanded);
        }
        settle(g.dy, g.vy);
      },
      onPanResponderTerminate: (_e, g) => settle(g.dy, g.vy),
    });
  }, [hAnim]);

  return (
    <Animated.View entering={SlideInDown.springify().damping(20).stiffness(220)} exiting={SlideOutDown.duration(170)}>
      <RNAnimated.View style={[styles.panel, {height: hAnim, paddingBottom: insets.bottom}]}>
        <View
          style={styles.handleZone}
          {...handlePan.panHandlers}
          accessibilityRole="button"
          accessibilityLabel={expanded ? 'Make the panel smaller' : 'Pull up to see more'}
        >
          <View style={styles.grabber} />
        </View>
        <View style={styles.tabs}>
          {TABS.map(t => (
            <Pressy
              key={t.id}
              onPress={() => onTab(t.id)}
              accessibilityRole="tab"
              accessibilityState={{selected: tab === t.id}}
              scaleTo={0.97}
              style={[styles.tab, tab === t.id && styles.tabOn]}
            >
              <Txt
                variant="bodyStrong"
                style={tab === t.id ? styles.tabOnTxt : undefined}
                tone={tab === t.id ? undefined : 'secondary'}
              >
                {t.label}
              </Txt>
            </Pressy>
          ))}
        </View>
        <View style={styles.body}>
          {tab === 'emoji' ? (
            <>
              <EmojiPicker onPick={onEmoji} />
              <Pressy
                onPress={onBackspace}
                accessibilityRole="button"
                accessibilityLabel="Delete"
                style={styles.backspace}
                scaleTo={0.9}
              >
                <Icon name="backspace" size={20} color={colors.text} />
              </Pressy>
            </>
          ) : tab === 'stickers' ? (
            <StickersTab onSticker={onSticker} onSharePack={onSharePack} onManage={onManage} onOnline={onOnline} />
          ) : (
            <GifsTab onGif={onGif} onOnline={onOnline} />
          )}
        </View>
      </RNAnimated.View>
    </Animated.View>
  );
}

// ---- stickers ------------------------------------------------------------------------------------------------

const RECENT = 'recent';

/** The first and last grid row on screen: the scroll position and the list's height, in rows of `cell` plus the gap. */
const visibleRows = (scrollY: number, height: number, cell: number) => {
  const rowH = cell + spacing.sm;
  return {first: Math.max(0, Math.floor(scrollY / rowH)), last: Math.max(0, Math.floor((scrollY + height) / rowH))};
};

function StickersTab({
  onSticker,
  onSharePack,
  onManage,
  onOnline,
}: {
  onSticker: (s: StickerItem) => void;
  onSharePack: (packId: string) => void;
  onManage: () => void;
  onOnline: (pic: OnlinePicture) => void;
}) {
  const [online, setOnline] = useState(false);
  const packs = useStickerStore(s => s.packs);
  const recent = useStickerStore(s => s.recent);
  const [sel, setSel] = useState<string>(RECENT);
  const [addMenu, setAddMenu] = useState(false);
  const [packMenu, setPackMenu] = useState(false);
  const [name, setName] = useState<{id?: string; text: string} | null>(null);
  const [held, setHeld] = useState<{pack: string; item: StickerItem} | null>(null);
  // Which rows of the grid are on screen (from the scroll position): video stickers play only there.
  const [rows, setRows] = useState({first: 0, last: 3});
  const listH = useRef(0);
  const {width} = useWindowDimensions();

  useEffect(() => useStickerStore.getState().hydrate(), []);

  const recentItems = useMemo(() => {
    const all = new Map<string, StickerItem>();
    packs.forEach(p => p.items.forEach(i => all.set(i.id, i)));
    return recent.map(id => all.get(id)).filter((i): i is StickerItem => !!i);
  }, [packs, recent]);

  // The first time there is nothing recent, show the first pack instead.
  const pack = packs.find(p => p.id === sel);
  const showing: StickerItem[] = sel === RECENT ? recentItems : (pack?.items ?? []);
  const current = sel === RECENT || !pack ? null : pack;
  useEffect(() => {
    if (sel !== RECENT && !packs.some(p => p.id === sel)) {
      setSel(packs[0]?.id ?? RECENT);
    }
  }, [packs, sel]);
  useEffect(() => {
    if (sel === RECENT && recentItems.length === 0 && packs.length > 0) {
      setSel(packs[0].id);
    }
    // only when the packs first appear
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [packs.length]);

  const cols = 4;
  const cell = Math.floor((width - spacing.lg * 2 - spacing.sm * (cols - 1)) / cols);

  const confirmDelete = (p: StickerPack) =>
    alertDialog(
      `Delete “${p.name}”?`,
      'The pack and its stickers are removed from this phone. Chats keep what was sent.',
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            useStickerStore.getState().deletePack(p.id);
          },
        },
      ],
    );

  const saveName = () => {
    if (!name) {
      return;
    }
    const store = useStickerStore.getState();
    if (name.id) {
      store.renamePack(name.id, name.text);
    } else {
      const id = store.createPack(name.text);
      if (id) {
        setSel(id);
      } else {
        toast('Couldn’t make a pack with that name');
      }
    }
    setName(null);
  };

  if (online) {
    return (
      <View style={styles.flex}>
        <View style={styles.modes}>
          <Pressy onPress={() => setOnline(false)} accessibilityRole="button" style={styles.mode}>
            <Txt variant="bodyStrong" tone="secondary">
              ‹ My stickers
            </Txt>
          </Pressy>
        </View>
        <OnlinePictures kind="sticker" onSend={onOnline} />
      </View>
    );
  }

  if (packs.length === 0) {
    return (
      <View style={styles.empty}>
        <View style={styles.emptyIcon}>
          <Icon name="sticker" size={28} color={colors.textMuted} />
        </View>
        <Txt variant="subtitle" center>
          No stickers yet
        </Txt>
        <Txt variant="caption" tone="secondary" center style={styles.emptyNote}>
          Tap any sticker in a chat and choose “Add to stickers”, or open the Sticker manager to bring in packs from
          files, WhatsApp, Telegram and other apps.
        </Txt>
        <View style={styles.emptyRow}>
          <Button size="sm" label="Sticker manager" onPress={onManage} />
          {gifSearchConfigured() ? (
            <Button size="sm" variant="secondary" label="Search online" onPress={() => setOnline(true)} />
          ) : null}
        </View>
      </View>
    );
  }

  return (
    <View style={styles.flex}>
      <View style={styles.packRow}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.packs}>
          {recentItems.length > 0 ? (
            <Pressy
              onPress={() => setSel(RECENT)}
              accessibilityRole="button"
              accessibilityLabel="Recent stickers"
              style={[styles.packChip, sel === RECENT && styles.packChipOn]}
            >
              <Icon name="clock" size={20} color={sel === RECENT ? colors.onPrimary : colors.textSecondary} />
            </Pressy>
          ) : null}
          {packs.map(p => (
            <Pressy
              key={p.id}
              onPress={() => setSel(p.id)}
              accessibilityRole="button"
              accessibilityLabel={p.name}
              style={[styles.packChip, sel === p.id && styles.packChipOn]}
            >
              {p.items[0] ? (
                <Pic kind="sticker" id={p.items[0].id} mime={p.items[0].mime} style={styles.packThumb} />
              ) : (
                <Icon name="sticker" size={20} color={sel === p.id ? colors.onPrimary : colors.textSecondary} />
              )}
            </Pressy>
          ))}
        </ScrollView>
        <Pressy
          onPress={() => setAddMenu(true)}
          accessibilityRole="button"
          accessibilityLabel="Add stickers"
          style={styles.round}
          hitSlop={4}
          scaleTo={0.9}
        >
          <Icon name="plus" size={20} color={colors.text} />
        </Pressy>
      </View>

      <View style={styles.packHead}>
        <Txt variant="label" tone="secondary" numberOfLines={1} style={styles.flex}>
          {(sel === RECENT ? 'RECENT' : (current?.name ?? '')).toUpperCase()}
        </Txt>
        {gifSearchConfigured() ? (
          <Pressy onPress={() => setOnline(true)} accessibilityRole="button" style={styles.mode}>
            <Txt variant="bodyStrong" tone="secondary">
              Search online
            </Txt>
          </Pressy>
        ) : null}
        {current ? (
          <Pressy
            onPress={() => setPackMenu(true)}
            accessibilityRole="button"
            accessibilityLabel="Pack options"
            style={styles.roundSmall}
            hitSlop={5}
            scaleTo={0.9}
          >
            <Icon name="more" size={18} color={colors.text} />
          </Pressy>
        ) : null}
      </View>

      {showing.length === 0 ? (
        <View style={styles.empty}>
          <Txt variant="caption" tone="secondary" center style={styles.emptyNote}>
            {sel === RECENT
              ? 'Stickers you send show up here.'
              : 'This pack is empty. Add stickers from a chat, or import a pack in the Sticker manager.'}
          </Txt>
        </View>
      ) : (
        <FlatList
          data={showing}
          key={`${cols}-${sel}`}
          numColumns={cols}
          keyExtractor={i => i.id}
          columnWrapperStyle={{gap: spacing.sm}}
          contentContainerStyle={styles.grid}
          ItemSeparatorComponent={() => <View style={{height: spacing.sm}} />}
          initialNumToRender={12}
          windowSize={5}
          extraData={rows}
          scrollEventThrottle={50}
          onLayout={e => {
            listH.current = e.nativeEvent.layout.height;
            setRows(visibleRows(0, listH.current, cell));
          }}
          onScroll={e => {
            const next = visibleRows(e.nativeEvent.contentOffset.y, listH.current, cell);
            setRows(r => (r.first === next.first && r.last === next.last ? r : next));
          }}
          showsVerticalScrollIndicator={false}
          renderItem={({item, index}) => (
            <Pressable
              onPress={() => onSticker(item)}
              onLongPress={() => current && setHeld({pack: current.id, item})}
              delayLongPress={300}
              accessibilityRole="button"
              accessibilityLabel="Sticker"
              style={{width: cell, height: cell}}
            >
              <Pic
                kind="sticker"
                id={item.id}
                mime={item.mime}
                style={styles.fill}
                playing={Math.floor(index / cols) >= rows.first && Math.floor(index / cols) <= rows.last}
              />
            </Pressable>
          )}
        />
      )}

      <Popover visible={addMenu} onClose={() => setAddMenu(false)} align="right" from="bottom">
        <PopoverItem
          icon="plus"
          label="New pack"
          onPress={() => {
            setAddMenu(false);
            setName({text: ''});
          }}
        />
        <PopoverItem
          icon="sticker"
          label="Sticker manager"
          onPress={() => {
            setAddMenu(false);
            onManage();
          }}
        />
      </Popover>

      <Popover visible={packMenu} onClose={() => setPackMenu(false)} align="right" from="bottom">
        {current ? (
          <>
            <PopoverItem
              icon="send"
              label="Share this pack in the chat"
              onPress={() => {
                setPackMenu(false);
                if (current.items.length < 2) {
                  toast('Add at least 2 stickers to share a pack');
                } else {
                  onSharePack(current.id);
                }
              }}
            />
            <PopoverItem
              icon="edit"
              label="Rename"
              onPress={() => {
                setPackMenu(false);
                setName({id: current.id, text: current.name});
              }}
            />
            <PopoverItem
              icon="chevronLeft"
              label="Move earlier"
              onPress={() => {
                setPackMenu(false);
                useStickerStore.getState().movePack(current.id, -1);
              }}
            />
            <PopoverItem
              icon="chevronRight"
              label="Move later"
              onPress={() => {
                setPackMenu(false);
                useStickerStore.getState().movePack(current.id, 1);
              }}
            />
            <PopoverDivider />
            <PopoverItem
              icon="trash"
              label="Delete pack"
              danger
              onPress={() => {
                setPackMenu(false);
                confirmDelete(current);
              }}
            />
          </>
        ) : null}
      </Popover>

      <Popover visible={!!held} onClose={() => setHeld(null)} align="right" from="bottom">
        {held ? (
          <>
            <PopoverItem
              icon="send"
              label="Send"
              onPress={() => {
                onSticker(held.item);
                setHeld(null);
              }}
            />
            {packs
              .filter(p => p.id !== held.pack)
              .slice(0, 5)
              .map(p => (
                <PopoverItem
                  key={p.id}
                  icon="folder"
                  label={`Move to “${p.name}”`}
                  onPress={() => {
                    if (p.items.length >= MAX_PER_PACK) {
                      toast(`“${p.name}” is full`);
                    } else {
                      useStickerStore.getState().moveSticker(held.item.id, held.pack, p.id);
                    }
                    setHeld(null);
                  }}
                />
              ))}
            <PopoverDivider />
            <PopoverItem
              icon="trash"
              label="Remove from pack"
              danger
              onPress={() => {
                useStickerStore.getState().removeSticker(held.pack, held.item.id);
                setHeld(null);
              }}
            />
          </>
        ) : null}
      </Popover>

      <Sheet visible={!!name} onClose={() => setName(null)} title={name?.id ? 'Rename pack' : 'New pack'}>
        <TextField
          label="Pack name"
          value={name?.text ?? ''}
          onChangeText={t => setName(n => (n ? {...n, text: t.slice(0, 30)} : n))}
          placeholder={DEFAULT_PACK_NAME}
          autoFocus
          maxLength={30}
        />
        <Button label={name?.id ? 'Save' : 'Create'} disabled={!name?.text.trim()} onPress={saveName} />
      </Sheet>
    </View>
  );
}

// ---- GIFs ----------------------------------------------------------------------------------------------------

function SavedGifs({onGif}: {onGif: (id: string, mime: string) => void}) {
  const gifs = useStickerStore(s => s.gifs);
  const [held, setHeld] = useState<string | null>(null);
  const {width} = useWindowDimensions();
  useEffect(() => useStickerStore.getState().hydrate(), []);

  const cols = 2; // two across: a GIF needs room to be seen
  const cell = Math.floor((width - spacing.lg * 2 - spacing.sm * (cols - 1)) / cols);

  if (gifs.length === 0) {
    return (
      <View style={styles.empty}>
        <View style={styles.emptyIcon}>
          <Icon name="image" size={28} color={colors.textMuted} />
        </View>
        <Txt variant="subtitle" center>
          No saved GIFs
        </Txt>
        <Txt variant="caption" tone="secondary" center style={styles.emptyNote}>
          Tap a GIF in a chat and choose “Save GIF”, or share a GIF to Pulse from another app.
        </Txt>
      </View>
    );
  }

  return (
    <View style={styles.flex}>
      <View style={styles.packHead}>
        <Txt variant="label" tone="secondary" style={styles.flex}>
          SAVED GIFS
        </Txt>
      </View>
      <FlatList
        data={gifs}
        numColumns={cols}
        keyExtractor={g => g.id}
        columnWrapperStyle={{gap: spacing.sm}}
        contentContainerStyle={styles.grid}
        ItemSeparatorComponent={() => <View style={{height: spacing.sm}} />}
        initialNumToRender={6}
        windowSize={3}
        showsVerticalScrollIndicator={false}
        renderItem={({item}) => (
          <Pressable
            onPress={() => onGif(item.id, item.mime ?? 'image/gif')}
            onLongPress={() => setHeld(item.id)}
            delayLongPress={300}
            accessibilityRole="button"
            accessibilityLabel="GIF"
            style={[styles.gifCell, {width: cell, height: cell}]}
          >
            <Pic kind="gif" id={item.id} mime={item.mime ?? 'image/gif'} style={styles.fill} />
          </Pressable>
        )}
      />
      <Popover visible={!!held} onClose={() => setHeld(null)} align="right" from="bottom">
        <PopoverItem
          icon="send"
          label="Send"
          onPress={() => {
            const g = gifs.find(x => x.id === held);
            if (g) {
              onGif(g.id, g.mime ?? 'image/gif');
            }
            setHeld(null);
          }}
        />
        <PopoverItem
          icon="trash"
          label="Remove GIF"
          danger
          onPress={() => {
            if (held) {
              useStickerStore.getState().removeGif(held);
            }
            setHeld(null);
          }}
        />
      </Popover>
    </View>
  );
}

/** GIFs: search online (when set up) or the ones saved on this phone. */
function GifsTab({
  onGif,
  onOnline,
}: {
  onGif: (id: string, mime: string) => void;
  onOnline: (pic: OnlinePicture) => void;
}) {
  const configured = gifSearchConfigured();
  const [mode, setMode] = useState<'search' | 'saved'>('search');
  if (!configured) {
    return <SavedGifs onGif={onGif} />;
  }
  return (
    <View style={styles.flex}>
      <View style={styles.modes}>
        {(['search', 'saved'] as const).map(m => (
          <Pressy
            key={m}
            onPress={() => setMode(m)}
            accessibilityRole="button"
            accessibilityState={{selected: mode === m}}
            style={[styles.mode, mode === m && styles.modeOn]}
          >
            <Txt
              variant="bodyStrong"
              tone={mode === m ? undefined : 'secondary'}
              style={mode === m ? styles.tabOnTxt : undefined}
            >
              {m === 'search' ? 'Search' : 'Saved'}
            </Txt>
          </Pressy>
        ))}
      </View>
      {mode === 'search' ? <OnlinePictures kind="gif" onSend={onOnline} /> : <SavedGifs onGif={onGif} />}
    </View>
  );
}

/** The kinds of sticker file, for callers that build a StickerItem. */
export type {StickerMime};

const styles = themedStyles(() =>
  StyleSheet.create({
    panel: {backgroundColor: colors.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border},
    flex: {flex: 1},
    handleZone: {height: 24, alignItems: 'center', justifyContent: 'center'},
    grabber: {width: 40, height: 5, borderRadius: 3, backgroundColor: colors.border},
    fill: {width: '100%', height: '100%'},
    loading: {backgroundColor: colors.surfaceRaised, borderRadius: radius.md, opacity: 0.5},
    // One rounded track holding the three tabs; the chosen one is a filled pill inside it.
    tabs: {
      flexDirection: 'row',
      marginHorizontal: spacing.lg,
      marginTop: spacing.md,
      marginBottom: spacing.sm,
      padding: 4,
      height: 48,
      borderRadius: 24,
      backgroundColor: colors.surfaceRaised,
      borderWidth: 1,
      borderColor: colors.border,
    },
    tab: {flex: 1, borderRadius: 20, alignItems: 'center', justifyContent: 'center'},
    tabOn: {backgroundColor: colors.primary},
    backspace: {
      position: 'absolute',
      right: spacing.lg,
      bottom: spacing.md,
      width: 46,
      height: 46,
      borderRadius: 23,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceRaised,
      borderWidth: 1,
      borderColor: colors.border,
    },
    modes: {flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingBottom: spacing.sm},
    mode: {
      height: 34,
      paddingHorizontal: spacing.md,
      borderRadius: 17,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceRaised,
      borderWidth: 1,
      borderColor: colors.border,
    },
    modeOn: {backgroundColor: colors.primary, borderColor: colors.primary},
    tabOnTxt: {color: colors.onPrimary},
    body: {flex: 1},
    packRow: {flexDirection: 'row', alignItems: 'center', paddingRight: spacing.lg},
    packs: {gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.xs},
    packChip: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceRaised,
      borderWidth: 1,
      borderColor: colors.border,
    },
    packChipOn: {backgroundColor: colors.primary, borderColor: colors.primary},
    packThumb: {width: 28, height: 28},
    round: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceRaised,
      borderWidth: 1,
      borderColor: colors.border,
    },
    roundSmall: {
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceRaised,
      borderWidth: 1,
      borderColor: colors.border,
    },
    packHead: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.xs,
    },
    grid: {paddingHorizontal: spacing.lg, paddingBottom: spacing.xl},
    gifCell: {borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.surfaceRaised},
    empty: {flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingHorizontal: spacing.xl},
    emptyIcon: {
      width: 64,
      height: 64,
      borderRadius: 32,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceRaised,
    },
    emptyNote: {maxWidth: 300},
    emptyRow: {flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm},
  }),
);

export default ChatPanel;
