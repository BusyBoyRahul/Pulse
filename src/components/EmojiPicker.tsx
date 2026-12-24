import {themedStyles} from '@/theme/themed';
import React, {memo, useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  FlatList,
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import Animated, {FadeIn, FadeOut} from 'react-native-reanimated';
import {colors, elevation, motion, radius, spacing} from '@/theme/theme';
import {EMOJI_CATEGORIES, emojiName, hasSkinTone, searchEmoji, withSkinTone} from '@/services/emojiData';
import {getRecentEmoji, getSkinTone, rememberEmoji, setSkinTone} from '@/services/recentEmoji';
import {Icon} from './Icon';
import {Txt} from './Text';

type Props = {
  onPick: (emoji: string) => void;
  /** Fixed height. Leave out to fill the space it is given. */
  height?: number;
};

type Section = {
  id: string;
  title: string;
  icon: string;
  emojis: string[];
  /** Shown exactly as it was picked (no default skin tone applied). */
  raw: boolean;
};

type Row =
  | {kind: 'title'; key: string; title: string; height: number; offset: number}
  | {kind: 'emoji'; key: string; items: string[]; raw: boolean; height: number; offset: number};

const TITLE_H = 34;
const ROW_H = 44;
const CELL_MIN = 44;
const PAD = spacing.sm;
/** Empty space under the grid, where the parent floats a round delete button. */
const FOOTER_H = 64;
const TAB = 40;
const TAB_GAP = 4;
const TABS_H = 48;
const SEARCH_H = 42;
const BAR_PAD = 6;
const BAR_ITEM = 40;
const BAR_W = BAR_ITEM * 6 + BAR_PAD * 2;
const BAR_H = BAR_ITEM + BAR_PAD * 2;
const TONE_CHOICES = [null, 0, 1, 2, 3, 4];

/** Lay sections out as fixed-height rows: a title row, then the emoji in rows of `cols`. */
function buildRows(sections: Section[], cols: number) {
  const rows: Row[] = [];
  const starts: number[] = [];
  const offsets: number[] = [];
  let y = 0;
  for (const s of sections) {
    starts.push(rows.length);
    offsets.push(y);
    rows.push({kind: 'title', key: `t-${s.id}`, title: s.title, height: TITLE_H, offset: y});
    y += TITLE_H;
    for (let i = 0; i < s.emojis.length; i += cols) {
      rows.push({
        kind: 'emoji',
        key: `${s.id}-${i}`,
        items: s.emojis.slice(i, i + cols),
        raw: s.raw,
        height: ROW_H,
        offset: y,
      });
      y += ROW_H;
    }
  }
  return {rows, starts, offsets, total: y + FOOTER_H};
}

const chunk = (emojis: string[], cols: number): Row[] => {
  const rows: Row[] = [];
  for (let i = 0; i < emojis.length; i += cols) {
    rows.push({
      kind: 'emoji',
      key: `r-${i}`,
      items: emojis.slice(i, i + cols),
      raw: false,
      height: ROW_H,
      offset: (i / cols) * ROW_H,
    });
  }
  return rows;
};

type RowProps = {
  items: string[];
  raw: boolean;
  tone: number | null;
  cellW: number;
  offset: number;
  onPick: (emoji: string) => void;
  onHold: (emoji: string, offset: number, col: number) => void;
};

/** One row of emoji. */
const EmojiRow = memo(function EmojiRow({items, raw, tone, cellW, offset, onPick, onHold}: RowProps) {
  return (
    <View style={styles.row}>
      {items.map((base, col) => {
        const shown = !raw && tone !== null && hasSkinTone(base) ? withSkinTone(base, tone) : base;
        return (
          <Pressable
            key={base}
            onPress={() => onPick(shown)}
            onLongPress={hasSkinTone(base) ? () => onHold(shown, offset, col) : undefined}
            delayLongPress={280}
            accessibilityRole="button"
            accessibilityLabel={emojiName(shown) || 'emoji'}
            style={[styles.cell, {width: cellW}]}
          >
            {({pressed}) => (
              <View style={[styles.glyph, pressed && styles.glyphPressed]}>
                <Text style={styles.emoji}>{shown}</Text>
              </View>
            )}
          </Pressable>
        );
      })}
    </View>
  );
});

/**
 * Every emoji in one scrolling grid: a search box, a tab for each category, and the ones used lately on top. Tap to pick;
 * hold a hand or person to choose a skin tone; the round button after the tabs saves the default tone.
 */
export function EmojiPicker({onPick, height}: Props) {
  const {width: windowW} = useWindowDimensions();
  const [width, setWidth] = useState(windowW);
  const [viewH, setViewH] = useState(0);
  const [query, setQuery] = useState('');
  const [tone, setTone] = useState<number | null>(() => getSkinTone());
  const [toneOpen, setToneOpen] = useState(false);
  const [selected, setSelected] = useState(0);
  const [held, setHeld] = useState<{emoji: string; top: number; left: number} | null>(null);
  // Read once, when the picker opens, so the list does not shuffle under the finger.
  const [recent] = useState<string[]>(() => getRecentEmoji());

  const list = useRef<FlatList<Row>>(null);
  const tabsRef = useRef<ScrollView>(null);
  const tabsW = useRef(0);
  const scrollY = useRef(0);
  const lockUntil = useRef(0);
  const pick = useRef(onPick);
  pick.current = onPick;

  const searching = query.trim().length > 0;
  const cols = Math.max(1, Math.floor((width - PAD * 2) / CELL_MIN));
  const cellW = (width - PAD * 2) / cols;

  const sections = useMemo<Section[]>(() => {
    const all: Section[] = EMOJI_CATEGORIES.map(c => ({
      id: c.id,
      title: c.title,
      icon: c.icon,
      emojis: c.emojis,
      raw: false,
    }));
    return recent.length > 0 ? [{id: 'recent', title: 'Recent', icon: '🕘', emojis: recent, raw: true}, ...all] : all;
  }, [recent]);

  const layout = useMemo(() => buildRows(sections, cols), [sections, cols]);
  const results = useMemo(() => (searching ? searchEmoji(query) : []), [searching, query]);
  const resultRows = useMemo(() => chunk(results, cols), [results, cols]);

  const chosen = useCallback((emoji: string) => {
    rememberEmoji(emoji);
    setHeld(null);
    pick.current(emoji);
  }, []);

  const hold = useCallback(
    (emoji: string, offset: number, col: number) => {
      const centre = PAD + col * cellW + cellW / 2;
      const above = offset - scrollY.current - BAR_H - 2;
      const top = above >= 0 ? above : offset - scrollY.current + ROW_H + 2;
      setToneOpen(false);
      setHeld({emoji, top, left: Math.max(PAD, Math.min(width - BAR_W - PAD, centre - BAR_W / 2))});
    },
    [cellW, width],
  );

  // A new search or a changed width starts at the top again.
  useEffect(() => {
    scrollY.current = 0;
    setHeld(null);
  }, [query, cols]);

  // The tab of the section that is at the top follows the scrolling.
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y;
    scrollY.current = y;
    if (searching || Date.now() < lockUntil.current) {
      return;
    }
    let at = 0;
    layout.offsets.forEach((o, i) => {
      if (o <= y + 8) {
        at = i;
      }
    });
    if (viewH > 0 && y + viewH >= layout.total - 4) {
      at = layout.offsets.length - 1;
    }
    setSelected(at);
  };

  const goTo = (i: number) => {
    setSelected(i);
    setHeld(null);
    lockUntil.current = Date.now() + 700;
    list.current?.scrollToIndex({index: layout.starts[i], animated: true, viewPosition: 0});
  };

  // The selected tab scrolls itself into view.
  useEffect(() => {
    tabsRef.current?.scrollTo({
      x: Math.max(0, PAD + selected * (TAB + TAB_GAP) - tabsW.current / 2 + TAB / 2),
      animated: true,
    });
  }, [selected]);

  const chooseTone = (t: number | null) => {
    setTone(t);
    setSkinTone(t);
    setToneOpen(false);
  };

  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);

  const renderRow = ({item}: {item: Row}) =>
    item.kind === 'title' ? (
      <View style={styles.title}>
        <Txt variant="label" tone="muted">
          {item.title.toUpperCase()}
        </Txt>
      </View>
    ) : (
      <EmojiRow
        items={item.items}
        raw={item.raw}
        tone={tone}
        cellW={cellW}
        offset={item.offset}
        onPick={chosen}
        onHold={hold}
      />
    );

  const getItemLayout = (data: ArrayLike<Row> | null | undefined, index: number) => {
    const row = data?.[index];
    return {length: row?.height ?? ROW_H, offset: row?.offset ?? index * ROW_H, index};
  };

  return (
    <View style={[height !== undefined ? {height} : styles.fill, styles.root]} onLayout={onLayout}>
      <View style={styles.search}>
        <Icon name="search" size={16} color={colors.textMuted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search emoji"
          placeholderTextColor={colors.textMuted}
          selectionColor={colors.primary}
          style={styles.searchInput}
          returnKeyType="search"
          autoCorrect={false}
          maxLength={40}
        />
        {query ? (
          <Pressable onPress={() => setQuery('')} hitSlop={10} accessibilityLabel="Clear search">
            <Icon name="x" size={16} color={colors.textMuted} />
          </Pressable>
        ) : null}
      </View>

      {searching ? null : (
        <View style={styles.tabsRow}>
          <ScrollView
            ref={tabsRef}
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            onLayout={e => {
              tabsW.current = e.nativeEvent.layout.width;
            }}
            style={styles.fill}
            contentContainerStyle={styles.tabs}
          >
            {sections.map((s, i) => (
              <Pressable
                key={s.id}
                onPress={() => goTo(i)}
                accessibilityRole="tab"
                accessibilityLabel={s.title}
                accessibilityState={{selected: i === selected}}
                style={[styles.tab, i === selected && styles.tabOn]}
              >
                <Text style={styles.tabEmoji}>{s.icon}</Text>
              </Pressable>
            ))}
          </ScrollView>
          <Pressable
            onPress={() => {
              setHeld(null);
              setToneOpen(o => !o);
            }}
            accessibilityRole="button"
            accessibilityLabel="Skin tone"
            style={[styles.toneButton, toneOpen && styles.tabOn]}
          >
            <Text style={styles.tabEmoji}>{withSkinTone('✋', tone)}</Text>
          </Pressable>
        </View>
      )}

      <View style={styles.fill} onLayout={e => setViewH(e.nativeEvent.layout.height)}>
        {searching ? (
          <FlatList
            key={`results-${cols}`}
            data={resultRows}
            keyExtractor={r => r.key}
            renderItem={renderRow}
            getItemLayout={getItemLayout}
            extraData={tone}
            initialNumToRender={10}
            windowSize={7}
            removeClippedSubviews
            onScroll={onScroll}
            scrollEventThrottle={32}
            onScrollBeginDrag={() => setHeld(null)}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            ListEmptyComponent={
              <View style={styles.empty}>
                <Txt variant="caption" tone="secondary" center>
                  No matches
                </Txt>
              </View>
            }
            ListFooterComponent={<View style={{height: FOOTER_H}} />}
          />
        ) : (
          <FlatList
            key={`all-${cols}`}
            ref={list}
            data={layout.rows}
            keyExtractor={r => r.key}
            renderItem={renderRow}
            getItemLayout={getItemLayout}
            extraData={tone}
            initialNumToRender={12}
            windowSize={7}
            removeClippedSubviews
            onScroll={onScroll}
            scrollEventThrottle={32}
            onScrollBeginDrag={() => setHeld(null)}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            ListFooterComponent={<View style={{height: FOOTER_H}} />}
          />
        )}

        {held ? (
          <>
            <Pressable style={styles.backdrop} onPress={() => setHeld(null)} accessibilityLabel="Close" />
            <Animated.View
              entering={FadeIn.duration(motion.fast)}
              exiting={FadeOut.duration(motion.close)}
              style={[styles.bar, {top: held.top, left: held.left}]}
            >
              {TONE_CHOICES.map(t => {
                const variant = withSkinTone(held.emoji, t);
                return (
                  <Pressable
                    key={String(t)}
                    onPress={() => chosen(variant)}
                    accessibilityRole="button"
                    accessibilityLabel={emojiName(variant) || 'emoji'}
                    style={({pressed}) => [styles.barItem, pressed && styles.glyphPressed]}
                  >
                    <Text style={styles.emoji}>{variant}</Text>
                  </Pressable>
                );
              })}
            </Animated.View>
          </>
        ) : null}
      </View>

      {toneOpen && !searching ? (
        <>
          <Pressable style={styles.backdrop} onPress={() => setToneOpen(false)} accessibilityLabel="Close" />
          <Animated.View
            entering={FadeIn.duration(motion.fast)}
            exiting={FadeOut.duration(motion.close)}
            style={[styles.bar, {top: SEARCH_H + spacing.sm + TABS_H, right: spacing.lg}]}
          >
            {TONE_CHOICES.map(t => (
              <Pressable
                key={String(t)}
                onPress={() => chooseTone(t)}
                accessibilityRole="button"
                accessibilityLabel={t === null ? 'Default skin tone' : `Skin tone ${t + 1}`}
                accessibilityState={{selected: t === tone}}
                style={[styles.barItem, t === tone && styles.tabOn]}
              >
                <Text style={styles.emoji}>{withSkinTone('✋', t)}</Text>
              </Pressable>
            ))}
          </Animated.View>
        </>
      ) : null}
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    fill: {flex: 1},
    root: {overflow: 'hidden'},
    search: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      marginHorizontal: spacing.lg,
      marginBottom: spacing.sm,
      height: SEARCH_H,
      paddingHorizontal: spacing.md,
      borderRadius: 21,
      backgroundColor: colors.surfaceRaised,
      borderWidth: 1,
      borderColor: colors.border,
    },
    searchInput: {flex: 1, color: colors.text, fontSize: 15, padding: 0},
    tabsRow: {flexDirection: 'row', alignItems: 'center', height: TABS_H},
    tabs: {alignItems: 'center', gap: TAB_GAP, paddingHorizontal: PAD},
    tab: {width: TAB, height: TAB, borderRadius: TAB / 2, alignItems: 'center', justifyContent: 'center'},
    tabOn: {backgroundColor: colors.primaryDim},
    tabEmoji: {fontSize: 22, lineHeight: 28, textAlign: 'center', includeFontPadding: false},
    toneButton: {
      width: TAB,
      height: TAB,
      borderRadius: TAB / 2,
      alignItems: 'center',
      justifyContent: 'center',
      marginHorizontal: spacing.sm,
      backgroundColor: colors.surfaceRaised,
      borderWidth: 1,
      borderColor: colors.border,
    },
    title: {height: TITLE_H, justifyContent: 'flex-end', paddingHorizontal: spacing.lg, paddingBottom: spacing.xs},
    row: {height: ROW_H, flexDirection: 'row', paddingHorizontal: PAD},
    cell: {height: ROW_H, alignItems: 'center', justifyContent: 'center'},
    glyph: {width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center'},
    glyphPressed: {backgroundColor: colors.surfaceRaised},
    emoji: {fontSize: 26, lineHeight: 34, textAlign: 'center', includeFontPadding: false},
    empty: {alignItems: 'center', paddingTop: spacing.xxl, paddingHorizontal: spacing.xl},
    backdrop: {...StyleSheet.absoluteFillObject},
    bar: {
      position: 'absolute',
      width: BAR_W,
      height: BAR_H,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: BAR_PAD,
      borderRadius: radius.pill,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      ...elevation.floating,
    },
    barItem: {
      width: BAR_ITEM,
      height: BAR_ITEM,
      borderRadius: BAR_ITEM / 2,
      alignItems: 'center',
      justifyContent: 'center',
    },
  }),
);

export default EmojiPicker;
