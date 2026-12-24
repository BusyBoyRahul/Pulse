import {themedStyles} from '@/theme/themed';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  StyleSheet,
  TextInput,
  ToastAndroid,
  View,
  useWindowDimensions,
} from 'react-native';
import {colors, radius, spacing} from '@/theme/theme';
import {
  GifSearchError,
  OnlinePicture,
  SearchPage,
  downloadPicture,
  searchPictures,
  trendingPictures,
} from '@/services/gifSearch';
import {addToStickers, saveGif} from '@/services/stickerFlow';
import {MAX_GIF_CHARS, MAX_STICKER_CHARS} from '@/store/stickerStore';
import {Button} from './Button';
import {Icon} from './Icon';
import {Popover, PopoverItem} from './Popover';
import {Txt} from './Text';

type Props = {
  kind: 'gif' | 'sticker';
  /** Send this one (the chat screen downloads it and sends it). */
  onSend: (pic: OnlinePicture) => void;
};

const toast = (t: string) => ToastAndroid.show(t, ToastAndroid.SHORT);

/** The most a downloaded picture may weigh, in bytes (the limits stored as base64 text, turned back into bytes). */
export const onlineMaxBytes = (kind: 'gif' | 'sticker'): number =>
  Math.floor((kind === 'gif' ? MAX_GIF_CHARS : MAX_STICKER_CHARS) * 0.74);

const wordsFor = (e: unknown): string => {
  const code = e instanceof GifSearchError ? e.code : 'server';
  return code === 'offline'
    ? 'No internet connection'
    : code === 'rate-limited'
      ? 'Too many searches right now. Try again in a little while.'
      : code === 'not-configured'
        ? 'Online search is not set up'
        : 'Couldn’t search just now';
};

/**
 * Search GIFs or stickers online (GIPHY) and pick one. With nothing typed it shows what is trending. Tap sends; hold keeps it
 * (Saved GIFs, or My stickers). The internet is only used while this is open.
 */
export function OnlinePictures({kind, onSend}: Props) {
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<OnlinePicture[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [held, setHeld] = useState<OnlinePicture | null>(null);
  const run = useRef(0);
  const {width} = useWindowDimensions();
  const cols = kind === 'gif' ? 2 : 4; // two across: a GIF needs room to be seen
  const cell = Math.floor((width - spacing.lg * 2 - spacing.sm * (cols - 1)) / cols);

  const load = useCallback(
    async (q: string, page: string | null, append: boolean) => {
      const id = ++run.current;
      setLoading(true);
      setError(null);
      try {
        const r: SearchPage = q.trim() ? await searchPictures(kind, q, page) : await trendingPictures(kind, page);
        if (id !== run.current) {
          return;
        }
        setItems(prev => (append ? [...prev, ...r.items.filter(n => !prev.some(p => p.id === n.id))] : r.items));
        setNext(r.next);
      } catch (e) {
        if (id === run.current) {
          setError(wordsFor(e));
          if (!append) {
            setItems([]);
          }
          setNext(null);
        }
      } finally {
        if (id === run.current) {
          setLoading(false);
        }
      }
    },
    [kind],
  );

  // What is trending at first; a search a moment after the last key press.
  useEffect(() => {
    const t = setTimeout(() => void load(query, null, false), query ? 450 : 0);
    return () => clearTimeout(t);
  }, [query, load]);

  const keep = async (pic: OnlinePicture) => {
    setHeld(null);
    const got = await downloadPicture(pic, onlineMaxBytes(kind));
    if (!got) {
      toast('Couldn’t get that one');
    } else if ('tooLarge' in got) {
      toast('That one is too big');
    } else {
      toast(kind === 'gif' ? await saveGif(got.b64, got.mime) : await addToStickers(got.b64, got.mime));
    }
  };

  return (
    <View style={styles.flex}>
      <View style={styles.search}>
        <Icon name="search" size={16} color={colors.textMuted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search GIPHY"
          placeholderTextColor={colors.textMuted}
          selectionColor={colors.primary}
          style={styles.searchInput}
          returnKeyType="search"
          autoCorrect={false}
          maxLength={60}
        />
        {query ? (
          <Pressable onPress={() => setQuery('')} hitSlop={16} accessibilityLabel="Clear search">
            <Icon name="x" size={16} color={colors.textMuted} />
          </Pressable>
        ) : null}
      </View>
      {error && items.length === 0 ? (
        <View style={styles.center}>
          <Txt variant="caption" tone="secondary" center>
            {error}
          </Txt>
          <Button size="sm" variant="secondary" label="Try again" onPress={() => void load(query, null, false)} />
        </View>
      ) : (
        <FlatList
          data={items}
          key={cols}
          numColumns={cols}
          keyExtractor={i => i.id}
          columnWrapperStyle={{gap: spacing.sm}}
          contentContainerStyle={styles.grid}
          ItemSeparatorComponent={() => <View style={{height: spacing.sm}} />}
          initialNumToRender={9}
          windowSize={5}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          onEndReachedThreshold={0.6}
          onEndReached={() => {
            if (next && !loading) {
              void load(query, next, true);
            }
          }}
          ListEmptyComponent={
            loading ? null : (
              <View style={styles.center}>
                <Txt variant="caption" tone="secondary" center>
                  Nothing found
                </Txt>
              </View>
            )
          }
          ListFooterComponent={
            loading ? (
              <ActivityIndicator color={colors.primary} style={styles.spinner} />
            ) : items.length > 0 ? (
              <Txt variant="label" tone="muted" center style={styles.credit}>
                POWERED BY GIPHY
              </Txt>
            ) : null
          }
          renderItem={({item}) => (
            <Pressable
              onPress={() => onSend(item)}
              onLongPress={() => setHeld(item)}
              delayLongPress={300}
              accessibilityRole="button"
              accessibilityLabel={item.title || (kind === 'gif' ? 'GIF' : 'Sticker')}
              style={[kind === 'gif' && styles.gifCell, {width: cell, height: cell}]}
            >
              <Image
                source={{uri: item.previewUrl}}
                style={styles.fill}
                resizeMode={kind === 'gif' ? 'cover' : 'contain'}
              />
            </Pressable>
          )}
        />
      )}
      <Popover visible={!!held} onClose={() => setHeld(null)} align="right" from="bottom">
        <PopoverItem
          icon="send"
          label="Send"
          onPress={() => {
            if (held) {
              onSend(held);
            }
            setHeld(null);
          }}
        />
        <PopoverItem
          icon={kind === 'gif' ? 'download' : 'sticker'}
          label={kind === 'gif' ? 'Save GIF' : 'Add to stickers'}
          onPress={() => held && void keep(held)}
        />
      </Popover>
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    flex: {flex: 1},
    fill: {width: '100%', height: '100%'},
    search: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      marginHorizontal: spacing.lg,
      marginBottom: spacing.sm,
      height: 42,
      paddingHorizontal: spacing.md,
      borderRadius: 21,
      backgroundColor: colors.surfaceRaised,
      borderWidth: 1,
      borderColor: colors.border,
    },
    searchInput: {flex: 1, color: colors.text, fontSize: 15, padding: 0},
    grid: {paddingHorizontal: spacing.lg, paddingBottom: spacing.xl},
    gifCell: {borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.surfaceRaised},
    center: {flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.xl, gap: spacing.md},
    spinner: {marginVertical: spacing.lg},
    credit: {marginVertical: spacing.md},
  }),
);
