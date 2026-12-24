import {themedStyles} from '@/theme/themed';
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {FlatList, ScrollView, StyleSheet, View} from 'react-native';
import Animated, {FadeInDown} from 'react-native-reanimated';
import {useSafeAreaInsets} from 'react-native-safe-area-context';

import {colors, spacing} from '@/theme/theme';
import {useChatStore} from '@/store/chatStore';
import {getJSON, setJSON, StorageKeys} from '@/services/storage';
import {pad2} from '@/services/format';
import {formatDuration} from '@/services/mediaFiles';
import {
  DEFAULT_LIMIT,
  RECENT_MAX,
  addRecent,
  canBrowse,
  createIndexWarmer,
  globalSearch,
  highlight,
  removeRecent,
} from '@/services/globalSearch';
import type {MessageHit, SearchChat, SearchFilter, SearchFrom} from '@/services/globalSearch';
import type {ChatMessage} from '@/types';
import {Avatar} from './Avatar';
import {Button} from './Button';
import {Chip} from './Chip';
import {GroupAvatar} from './GroupAvatar';
import {Icon, IconName} from './Icon';
import {IconButton} from './IconButton';
import {Pressy} from './Pressy';
import {Reveal} from './Reveal';
import {IconTile} from './Tile3D';
import {Txt} from './Text';

const FILTERS: {kind: SearchFilter; label: string}[] = [
  {kind: 'all', label: 'All'},
  {kind: 'chats', label: 'Chats'},
  {kind: 'messages', label: 'Messages'},
  {kind: 'files', label: 'Files'},
  {kind: 'photos', label: 'Photos'},
  {kind: 'links', label: 'Links'},
  {kind: 'starred', label: 'Starred'},
];

type Row =
  | {t: 'head'; key: string; title: string}
  | {t: 'chat'; key: string; chat: SearchChat}
  | {t: 'hit'; key: string; hit: MessageHit}
  | {t: 'more'; key: string}
  | {t: 'recent'; key: string; text: string};

/** The time of a result: the clock today, "Yesterday", the day this year, and the year too before that. */
function stamp(ts: number): string {
  if (!ts) {
    return '';
  }
  const d = new Date(ts);
  const now = new Date();
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  if (diff === 0) {
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }
  if (diff === 1) {
    return 'Yesterday';
  }
  return d.toLocaleDateString(
    undefined,
    d.getFullYear() === now.getFullYear()
      ? {day: 'numeric', month: 'short'}
      : {day: 'numeric', month: 'short', year: 'numeric'},
  );
}

/** The small picture for what a message holds, or null for plain text. */
function typeIcon(m: ChatMessage): IconName | null {
  if (m.type === 'image') {
    return m.media === 'sticker' ? 'sticker' : 'image';
  }
  if (m.type === 'poll') {
    return 'note';
  }
  if (m.type === 'contact') {
    return 'user';
  }
  if (m.type === 'file') {
    return m.file?.kind === 'voice' || m.file?.kind === 'audio' ? 'mic' : m.file?.kind === 'video' ? 'video' : 'file';
  }
  return null;
}

/** What to show when a result has no words of its own (a photo without a caption, a voice note). */
function plainLabel(m: ChatMessage): string {
  if (m.type === 'image') {
    return m.media === 'sticker' ? 'Sticker' : m.media === 'gif' ? 'GIF' : 'Photo';
  }
  if (m.file?.kind === 'voice') {
    return `Voice message ${formatDuration(m.file.dur)}`;
  }
  if (m.file?.kind === 'video') {
    return 'Video';
  }
  return m.file?.name ?? 'Message';
}

/** Text with the searched words drawn bold, in the accent colour. */
function Marked({
  text,
  terms,
  variant,
  tone,
  lines,
}: {
  text: string;
  terms: string[];
  variant: 'bodyStrong' | 'caption';
  tone: 'primary' | 'secondary' | 'muted';
  lines: number;
}) {
  const segs = useMemo(() => highlight(text, terms), [text, terms]);
  return (
    <Txt variant={variant} tone={tone} numberOfLines={lines}>
      {segs.map((s, i) =>
        s.hit ? (
          <Txt key={i} variant={variant} tone="accent" style={styles.hit}>
            {s.text}
          </Txt>
        ) : (
          s.text
        ),
      )}
    </Txt>
  );
}

function ChatPic({chat}: {chat: SearchChat}) {
  return chat.kind === 'group' ? (
    <GroupAvatar pic={chat.avatar} size={44} />
  ) : (
    <Avatar name={chat.title} seed={chat.id} uri={chat.avatar} size={44} />
  );
}

/**
 * The page under the Chats search box: filters on top, then what was found in every chat (names, messages, files,
 * photos, links), or the recent searches when nothing is typed. Tapping a message opens its chat at that message.
 */
export function GlobalSearchResults({
  query,
  chats,
  inLocked,
  submitTick,
  onQuery,
  onOpen,
}: {
  query: string;
  chats: SearchChat[];
  /** Searching inside the Locked chats folder: nothing from here is remembered as a recent search. */
  inLocked: boolean;
  /** Goes up each time the keyboard's search key is pressed, which saves the search as a recent one. */
  submitTick: number;
  onQuery: (q: string) => void;
  onOpen: (chat: SearchChat, jumpTo?: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const byConversation = useChatStore(s => s.byConversation);
  const [filter, setFilter] = useState<SearchFilter>('all');
  const [from, setFrom] = useState<SearchFrom>('any');
  const [recents, setRecents] = useState<string[]>(() =>
    getJSON<unknown[]>(StorageKeys.recentSearches, [])
      .filter((x): x is string => typeof x === 'string')
      .slice(0, RECENT_MAX),
  );
  const listRef = useRef<FlatList<Row>>(null);

  // Typing is searched a moment after the last key; clearing the box shows at once.
  const [applied, setApplied] = useState(query);
  useEffect(() => {
    if (!query.trim()) {
      setApplied(query);
      return undefined;
    }
    const t = setTimeout(() => setApplied(query), 150);
    return () => clearTimeout(t);
  }, [query]);

  // "Show more" raises the limit for the current search only.
  const searchKey = `${applied}|${filter}|${from}`;
  const [more, setMore] = useState({key: '', n: DEFAULT_LIMIT});
  const limit = more.key === searchKey ? more.n : DEFAULT_LIMIT;

  // Read every message once in the background, so the first word typed is as fast as the next.
  useEffect(() => {
    const warm = createIndexWarmer(chats, byConversation);
    let t: ReturnType<typeof setTimeout> | undefined;
    const run = () => {
      t = warm.step(400) ? undefined : setTimeout(run, 16);
    };
    t = setTimeout(run, 120);
    return () => {
      if (t) {
        clearTimeout(t);
      }
    };
  }, [chats, byConversation]);

  const result = useMemo(
    () => globalSearch({query: applied, filter, from, chats, byConversation, limit}),
    [applied, filter, from, chats, byConversation, limit],
  );

  useEffect(() => {
    listRef.current?.scrollToOffset({offset: 0, animated: false});
  }, [applied, filter, from]);

  const remember = (q: string) => {
    if (inLocked || !q.trim()) {
      return;
    }
    const next = addRecent(recents, q);
    setRecents(next);
    setJSON(StorageKeys.recentSearches, next);
  };
  useEffect(() => {
    if (submitTick > 0) {
      remember(query);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submitTick]);

  const typed = query.trim().length > 0;
  // While the last keys are still waiting to be searched, an empty list is not "no results" yet.
  const settled = applied === query;
  const showRecents = !typed && !canBrowse(filter);
  const rows = useMemo<Row[]>(() => {
    if (showRecents) {
      return inLocked || recents.length === 0
        ? []
        : [
            {t: 'head', key: 'h:recent', title: 'Recent searches'},
            ...recents.map<Row>(text => ({t: 'recent', key: `r:${text}`, text})),
          ];
    }
    const out: Row[] = [];
    const section = (id: string, title: string, items: Row[], cut: boolean) => {
      if (items.length === 0) {
        return;
      }
      out.push({t: 'head', key: `h:${id}`, title}, ...items);
      if (cut) {
        out.push({t: 'more', key: `more:${id}`});
      }
    };
    const hits = (list: MessageHit[]) => list.map<Row>(hit => ({t: 'hit', key: `m:${hit.msg.id}`, hit}));
    section(
      'chats',
      'Chats',
      result.chats.map<Row>(chat => ({t: 'chat', key: `c:${chat.id}`, chat})),
      result.more.chats,
    );
    section(
      'messages',
      filter === 'links' ? 'Links' : filter === 'starred' ? 'Starred messages' : 'Messages',
      hits(result.messages),
      result.more.messages,
    );
    section('files', 'Files', hits(result.files), result.more.files);
    section('photos', 'Photos and videos', hits(result.photos), result.more.photos);
    return out;
  }, [showRecents, inLocked, recents, result, filter]);

  const open = (chat: SearchChat, jumpTo?: string) => {
    remember(query);
    onOpen(chat, jumpTo);
  };

  const renderRow = ({item, index}: {item: Row; index: number}) => {
    const entering = index < 10 ? FadeInDown.delay(index * 40).duration(300) : undefined;
    if (item.t === 'head') {
      return (
        <Animated.View entering={entering} style={styles.headRow}>
          <Txt variant="label" tone="muted">
            {item.title.toUpperCase()}
          </Txt>
          {item.key === 'h:recent' ? (
            <Pressy
              onPress={() => {
                setRecents([]);
                setJSON(StorageKeys.recentSearches, []);
              }}
              accessibilityRole="button"
              accessibilityLabel="Clear recent searches"
              hitSlop={10}
            >
              <Txt variant="caption" tone="accent">
                Clear all
              </Txt>
            </Pressy>
          ) : null}
        </Animated.View>
      );
    }
    if (item.t === 'more') {
      return (
        <View style={styles.moreRow}>
          <Button
            label="Show more"
            variant="secondary"
            size="sm"
            fullWidth={false}
            onPress={() => setMore({key: searchKey, n: limit + DEFAULT_LIMIT})}
          />
        </View>
      );
    }
    if (item.t === 'recent') {
      return (
        <Animated.View entering={entering}>
          <Pressy
            onPress={() => onQuery(item.text)}
            accessibilityRole="button"
            accessibilityLabel={`Search ${item.text}`}
            scaleTo={0.985}
            style={styles.row}
          >
            <View style={styles.recentIcon}>
              <Icon name="clock" size={18} color={colors.textSecondary} />
            </View>
            <Txt variant="body" numberOfLines={1} style={styles.rowText}>
              {item.text}
            </Txt>
            <IconButton
              icon="x"
              label={`Remove ${item.text}`}
              size="sm"
              tone="plain"
              onPress={() => {
                const next = removeRecent(recents, item.text);
                setRecents(next);
                setJSON(StorageKeys.recentSearches, next);
              }}
            />
          </Pressy>
        </Animated.View>
      );
    }
    if (item.t === 'chat') {
      const c = item.chat;
      return (
        <Animated.View entering={entering}>
          <Pressy
            onPress={() => open(c)}
            accessibilityRole="button"
            accessibilityLabel={c.title}
            scaleTo={0.985}
            style={styles.row}
          >
            <View style={styles.pic}>
              <ChatPic chat={c} />
            </View>
            <View style={styles.rowText}>
              <View style={styles.titleRow}>
                <View style={styles.titleText}>
                  <Marked text={c.title} terms={result.terms} variant="bodyStrong" tone="primary" lines={1} />
                </View>
                {c.secret ? <Icon name="lock" size={12} color={colors.primaryBright} /> : null}
              </View>
              <Txt variant="caption" tone="muted" numberOfLines={1}>
                {c.self ? 'Message yourself' : c.secret ? 'Secret chat' : c.kind === 'group' ? 'Group' : 'Chat'}
              </Txt>
            </View>
            <Txt variant="label" tone="muted" style={styles.time}>
              {stamp(c.last)}
            </Txt>
          </Pressy>
        </Animated.View>
      );
    }
    const {hit} = item;
    const m = hit.msg;
    const media = hit.kind !== 'message';
    const small = media ? null : typeIcon(m);
    const who = m.mine ? 'You: ' : hit.chat.kind === 'group' ? `${m.fromName}: ` : '';
    return (
      <Animated.View entering={entering}>
        <Pressy
          onPress={() => open(hit.chat, m.id)}
          accessibilityRole="button"
          accessibilityLabel={`${hit.chat.title}: ${hit.snippet || plainLabel(m)}`}
          scaleTo={0.985}
          style={styles.row}
        >
          <View style={styles.pic}>
            {media ? (
              <IconTile icon={typeIcon(m) ?? 'file'} size={44} color={colors.primary} />
            ) : (
              <ChatPic chat={hit.chat} />
            )}
          </View>
          <View style={styles.rowText}>
            <View style={styles.titleRow}>
              <View style={styles.titleText}>
                <Txt variant="bodyStrong" numberOfLines={1}>
                  {hit.chat.title}
                </Txt>
              </View>
              {hit.chat.secret ? <Icon name="lock" size={12} color={colors.primaryBright} /> : null}
              {m.starred ? <Icon name="star" size={12} color={colors.warning} fill={colors.warning} /> : null}
            </View>
            <View style={styles.snippetRow}>
              {small ? <Icon name={small} size={14} color={colors.textMuted} /> : null}
              <View style={styles.titleText}>
                <Marked
                  text={who + (hit.snippet || plainLabel(m))}
                  terms={result.terms}
                  variant="caption"
                  tone="secondary"
                  lines={2}
                />
              </View>
            </View>
          </View>
          <Txt variant="label" tone="muted" style={styles.time}>
            {stamp(m.timestamp)}
          </Txt>
        </Pressy>
      </Animated.View>
    );
  };

  const empty = typed
    ? {
        icon: 'search' as IconName,
        title: `No results for “${query.trim()}”`,
        hint: 'Check the spelling or try another filter.',
      }
    : filter === 'files'
      ? {icon: 'file' as IconName, title: 'No files yet', hint: 'Files shared in your chats show up here.'}
      : filter === 'photos'
        ? {
            icon: 'image' as IconName,
            title: 'No photos or videos yet',
            hint: 'Pictures shared in your chats show up here.',
          }
        : filter === 'links'
          ? {icon: 'globe' as IconName, title: 'No links yet', hint: 'Web links sent in your chats show up here.'}
          : filter === 'starred'
            ? {icon: 'star' as IconName, title: 'No starred messages', hint: 'Hold a message in a chat, then tap Star.'}
            : {
                icon: 'search' as IconName,
                title: 'Search all your chats',
                hint: 'Find people, messages, files, photos and links.',
              };

  return (
    <View style={styles.root}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chips}
        style={styles.chipScroll}
        keyboardShouldPersistTaps="handled"
      >
        {FILTERS.map(f => (
          <Chip key={f.kind} on={filter === f.kind} onPress={() => setFilter(f.kind)} label={f.label} />
        ))}
        <View style={styles.chipGap} />
        <Chip on={from === 'me'} onPress={() => setFrom(from === 'me' ? 'any' : 'me')} label="From me" />
        <Chip
          on={from === 'others'}
          onPress={() => setFrom(from === 'others' ? 'any' : 'others')}
          label="From others"
        />
      </ScrollView>
      <FlatList
        ref={listRef}
        style={styles.list}
        data={rows}
        keyExtractor={r => r.key}
        renderItem={renderRow}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        initialNumToRender={14}
        maxToRenderPerBatch={10}
        windowSize={7}
        contentContainerStyle={[styles.content, {paddingBottom: insets.bottom + 120}]}
        ListEmptyComponent={
          typed && !settled ? null : (
            <Reveal kind="fade">
              <View style={styles.empty}>
                <Icon name={empty.icon} size={26} color={colors.textMuted} />
                <Txt variant="subtitle" center>
                  {empty.title}
                </Txt>
                <Txt variant="caption" tone="muted" center>
                  {empty.hint}
                </Txt>
              </View>
            </Reveal>
          )
        }
      />
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    root: {flex: 1},
    chipScroll: {flexGrow: 0, flexShrink: 0},
    chips: {paddingHorizontal: spacing.lg, paddingBottom: spacing.sm, gap: spacing.sm, alignItems: 'center'},
    chipGap: {width: spacing.sm},
    list: {flex: 1},
    content: {paddingHorizontal: spacing.lg},
    headRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: spacing.md,
      marginBottom: spacing.xs,
    },
    row: {flexDirection: 'row', alignItems: 'center', paddingVertical: 12},
    pic: {marginRight: spacing.md},
    recentIcon: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: spacing.md,
      backgroundColor: colors.surfaceRaised,
    },
    rowText: {flex: 1, marginRight: spacing.sm},
    titleRow: {flexDirection: 'row', alignItems: 'center', gap: 6},
    titleText: {flexShrink: 1},
    snippetRow: {flexDirection: 'row', alignItems: 'center', gap: 5},
    time: {fontSize: 11, alignSelf: 'flex-start', marginTop: 4},
    hit: {fontWeight: '700'},
    moreRow: {alignItems: 'center', paddingVertical: spacing.md},
    empty: {alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xl, marginTop: spacing.xl},
  }),
);
