import {themedStyles} from '@/theme/themed';
import React, {useEffect, useMemo, useState} from 'react';
import {BackHandler, FlatList, Pressable, ScrollView, StyleSheet, View} from 'react-native';
import {useFocusEffect, useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';

import Animated, {interpolate, SharedValue, useAnimatedStyle, ZoomIn, ZoomInRotate} from 'react-native-reanimated';
import {
  Screen,
  Txt,
  Card,
  Avatar,
  GroupAvatar,
  Button,
  Icon,
  IconButton,
  IconTile,
  Pressy,
  Popover,
  PopoverItem,
  PopoverDivider,
  ProfileButton,
  HeaderSearchField,
  Reveal,
  Sheet,
  Chip,
} from '@/components';
import {alpha, colors, shadowTone, spacing} from '@/theme/theme';
import type {RootStackParamList} from '@/navigation/types';
import {useCallLogStore, CallEntry} from '@/store/callLogStore';
import {usePairingStore} from '@/store/pairingStore';
import {usePeersStore} from '@/store/peersStore';
import {usePrefsStore} from '@/store/prefsStore';
import {useGroupsStore} from '@/store/groupsStore';
import {placeCall, placeGroupCall} from '@/net/callRouter';
import {displayName} from '@/services/names';
import {shortId} from '@/services/identity';
import {
  CallFilter,
  CallRow,
  callSummary,
  callTone,
  filterCalls,
  groupConsecutive,
  isMissed,
  rowTime,
  searchCalls,
  toneColor,
} from '@/services/callHistory';
import {alertDialog} from '@/components/Dialog';

type Nav = NativeStackNavigationProp<RootStackParamList>;

const FILTERS: [CallFilter, string][] = [
  ['all', 'All'],
  ['missed', 'Missed'],
  ['incoming', 'Incoming'],
  ['outgoing', 'Outgoing'],
  ['video', 'Video'],
  ['group', 'Group'],
];

const EMPTY_TITLE: Record<CallFilter, string> = {
  all: 'No calls yet',
  missed: 'No missed calls',
  incoming: 'No incoming calls',
  outgoing: 'No outgoing calls',
  video: 'No video calls',
  group: 'No group calls',
};

/** What a swipe reveals: a round red tile with a short word that fades and grows as the row is dragged. */
function SwipeDelete({progress}: {progress: SharedValue<number>}) {
  const anim = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.25, 0.7], [0, 0.5, 1], 'clamp'),
    transform: [{scale: interpolate(progress.value, [0, 1], [0.55, 1], 'clamp')}],
  }));
  return (
    <View style={styles.swipe}>
      <Animated.View style={[styles.swipeInner, anim]}>
        <IconTile icon="trash" size={46} color={colors.danger} />
        <Txt variant="caption" tone="secondary" numberOfLines={1}>
          Delete
        </Txt>
      </Animated.View>
    </View>
  );
}

/** Call history: who called, who you called, what you missed — with one tap to call back. */
export default function CallsScreen() {
  const nav = useNavigation<Nav>();
  const insets = useSafeAreaInsets();
  const calls = useCallLogStore(s => s.calls);
  const [filter, setFilter] = useState<CallFilter>('all');
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [picker, setPicker] = useState(false);
  const paired = usePairingStore(s => s.paired);
  const peers = usePeersStore(s => s.peers);
  const prefs = usePrefsStore(s => s.prefs);
  const profiles = usePrefsStore(s => s.profiles);
  const groups = useGroupsStore(s => s.groups);
  const selecting = selected.length > 0;

  // Looking at the tab clears the "missed" badge.
  useFocusEffect(
    React.useCallback(() => {
      useCallLogStore.getState().hydrate();
      const t = setTimeout(() => useCallLogStore.getState().markSeen(), 600);
      return () => clearTimeout(t);
    }, []),
  );

  // Android back closes the selection first, then the search.
  useFocusEffect(
    React.useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (selected.length > 0) {
          setSelected([]);
          return true;
        }
        if (searching) {
          setQuery('');
          setSearching(false);
          return true;
        }
        return false;
      });
      return () => sub.remove();
    }, [selected.length, searching]),
  );
  // Leaving the tab drops the selection.
  useFocusEffect(React.useCallback(() => () => setSelected([]), []));

  const missedCount = useMemo(() => calls.filter(isMissed).length, [calls]);
  const avatarOf = (key: string) => peers[key]?.avatar ?? profiles[key]?.avatar;
  const nameOf = (c: CallEntry) => {
    const grp = c.group ? groups.find(g => g.id === c.peerKey) : undefined;
    return c.group ? (grp?.name ?? c.name) : displayName(c.peerKey, c.name); // their name now, even if an older entry saved only an ID
  };

  const rows = useMemo(() => {
    // Search also finds the name they gave themselves, my nickname for them, and their short ID.
    const textOf = (c: CallEntry) =>
      c.group
        ? `${groups.find(g => g.id === c.peerKey)?.name ?? ''} ${c.name}`
        : `${displayName(c.peerKey, c.name)} ${c.name} ${paired.find(p => p.publicKey === c.peerKey)?.name ?? ''} ${shortId(c.peerKey)}`;
    return groupConsecutive(searchCalls(filterCalls(calls, filter), query, textOf));
    // displayName reads the people stores, so a renamed person is found under the new name too.
  }, [calls, filter, query, groups, paired, prefs, profiles, peers]);

  // A new call can fold into a row that was selected: drop picks that no longer exist.
  useEffect(() => {
    if (selected.length > 0 && !selected.some(id => rows.some(r => r.id === id))) {
      setSelected([]);
    }
  }, [rows, selected]);

  const chosen = rows.filter(r => selected.includes(r.id));
  const toggle = (id: string) => setSelected(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));

  const people = useMemo(
    () => paired.filter(p => !prefs[p.publicKey]?.blocked).sort((a, b) => a.name.localeCompare(b.name)),
    [paired, prefs],
  );

  const closeSearch = () => {
    setQuery('');
    setSearching(false);
  };

  const askDelete = (list: CallRow[], after?: () => void) => {
    const ids = list.flatMap(r => r.entries.map(e => e.id));
    alertDialog(
      ids.length === 1 ? 'Delete this call?' : `Delete ${ids.length} calls?`,
      list.length === 1 && ids.length > 1
        ? `This removes all ${ids.length} calls in this row from your history.`
        : 'They are removed from your history on this phone.',
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            useCallLogStore.getState().removeMany(ids);
            after?.();
          },
        },
      ],
    );
  };

  const clear = () =>
    alertDialog('Clear call history?', 'This removes every call from this list.', [
      {text: 'Cancel', style: 'cancel'},
      {
        text: 'Clear',
        style: 'destructive',
        onPress: () => {
          useCallLogStore.getState().clear();
          setSelected([]);
        },
      },
    ]);

  const renderRow = ({item: r, index}: {item: CallRow; index: number}) => {
    const c = r.latest;
    const bad = callTone(c) === 'missed';
    const on = selected.includes(r.id);
    const grp = c.group ? groups.find(g => g.id === c.peerKey) : undefined;
    const name = nameOf(c);
    const openProfile = () => {
      if (c.group) {
        if (grp) {
          nav.navigate('GroupInfo', {groupId: grp.id});
        }
      } else {
        nav.navigate('Contact', {publicKey: c.peerKey});
      }
    };
    return (
      <Reveal index={Math.min(index, 6)}>
        <ReanimatedSwipeable
          containerStyle={styles.swipeBox}
          enabled={!selecting}
          friction={2}
          overshootRight={false}
          renderRightActions={progress => <SwipeDelete progress={progress} />}
          onSwipeableOpen={(_d, swipeable) => {
            swipeable.close();
            askDelete([r]);
          }}
        >
          <Pressy
            onPress={() =>
              selecting ? toggle(r.id) : nav.navigate('CallDetail', {peerKey: c.peerKey, group: c.group})
            }
            onLongPress={() => toggle(r.id)}
            delayLongPress={300}
            accessibilityRole="button"
            accessibilityLabel={`${name}${r.entries.length > 1 ? `, ${r.entries.length} calls` : ''}, ${callSummary(c)}`}
            accessibilityState={{selected: on}}
            scaleTo={0.985}
          >
            <Card solid flat style={styles.row}>
              {/* Selected: the whole row, edge to edge, takes the accent colour. It is drawn behind the row, so nothing moves. */}
              {on ? <View style={styles.rowSelBg} pointerEvents="none" /> : null}
              <Pressable
                style={styles.avatarWrap}
                onPress={() => (selecting ? toggle(r.id) : openProfile())}
                hitSlop={6}
                accessibilityLabel={`${name} profile`}
              >
                {c.group ? (
                  <GroupAvatar pic={grp?.pic} size={46} />
                ) : (
                  <Avatar name={name} seed={c.peerKey} uri={avatarOf(c.peerKey)} size={46} />
                )}
                {on ? (
                  <View style={styles.tick}>
                    <Icon name="check" size={12} color={colors.onPrimary} strokeWidth={3.5} />
                  </View>
                ) : null}
              </Pressable>
              <View style={styles.text}>
                <View style={styles.titleRow}>
                  <Txt
                    variant="bodyStrong"
                    numberOfLines={1}
                    style={[styles.title, bad ? {color: colors.dangerBright} : undefined]}
                  >
                    {name}
                  </Txt>
                  {r.entries.length > 1 ? (
                    <Txt variant="bodyStrong" tone="muted" style={bad ? {color: colors.dangerBright} : undefined}>
                      ({r.entries.length})
                    </Txt>
                  ) : null}
                </View>
                <View style={styles.meta}>
                  <Icon
                    name={c.direction === 'incoming' ? 'arrowDownLeft' : 'arrowUpRight'}
                    size={13}
                    color={toneColor(c)}
                  />
                  <Txt variant="caption" tone="muted" numberOfLines={1} style={styles.metaTxt}>
                    {c.group ? 'Group · ' : ''}
                    {callSummary(c)} · {rowTime(c.at, Date.now())}
                    {c.via === 'internet' ? ' · Internet' : ''}
                  </Txt>
                </View>
              </View>
              {!selecting && !(c.group && !grp) ? (
                <IconButton
                  icon={c.video ? 'video' : 'phone'}
                  label={`Call ${name} again`}
                  onPress={() => (c.group ? placeGroupCall(c.peerKey, c.video) : placeCall(c.peerKey, name, c.video))}
                />
              ) : null}
            </Card>
          </Pressy>
        </ReanimatedSwipeable>
      </Reveal>
    );
  };

  const searched = query.trim().length > 0;

  return (
    <Screen padded={false}>
      {/* top bar: normal, search, or multi-select */}
      {selecting ? (
        <View style={styles.top}>
          <IconButton icon="x" label="Cancel selection" size="sm" onPress={() => setSelected([])} />
          <Txt variant="subtitle" style={styles.selCount}>
            {selected.length}
          </Txt>
          <View style={styles.spacer} />
          <View style={styles.actions}>
            <IconButton
              icon="selectAll"
              label="Select all"
              size="sm"
              onPress={() => setSelected(rows.map(r => r.id))}
            />
            <IconButton
              icon="trash"
              label="Delete selected"
              size="sm"
              onPress={() => askDelete(chosen, () => setSelected([]))}
            />
          </View>
        </View>
      ) : searching ? (
        <View style={styles.top}>
          <View style={styles.searchWrap}>
            <HeaderSearchField
              value={query}
              onChange={setQuery}
              placeholder="Search calls"
              note={searched ? `${rows.length} found` : undefined}
            />
          </View>
          <Animated.View entering={ZoomInRotate.duration(260)}>
            <IconButton icon="x" label="Close search" onPress={closeSearch} />
          </Animated.View>
        </View>
      ) : (
        <View style={styles.top}>
          <View style={styles.who}>
            <ProfileButton />
            <Txt variant="title">Calls</Txt>
          </View>
          <View style={styles.actions}>
            {calls.length > 0 ? (
              <IconButton icon="search" label="Search calls" onPress={() => setSearching(true)} />
            ) : null}
            <IconButton icon="more" label="Menu" onPress={() => setMenuOpen(true)} />
          </View>
        </View>
      )}

      {/* filter tabs (they stay while selecting, so the list never shifts) */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chips}
        style={[styles.chipScroll, selecting && styles.chipsOff]}
        pointerEvents={selecting ? 'none' : 'auto'}
        keyboardShouldPersistTaps="handled"
      >
        {FILTERS.map(([k, label]) => (
          <Chip
            key={k}
            on={filter === k}
            onPress={() => setFilter(k)}
            label={k === 'missed' && missedCount > 0 ? `${label} ${missedCount}` : label}
          />
        ))}
      </ScrollView>

      <FlatList
        style={styles.listBox}
        data={rows}
        keyExtractor={r => r.id}
        renderItem={renderRow}
        contentContainerStyle={[styles.list, {paddingBottom: insets.bottom + 170}]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        initialNumToRender={12}
        windowSize={7}
        removeClippedSubviews
        ListEmptyComponent={
          <Card solid flat style={styles.empty}>
            <Icon
              name={searched ? 'search' : filter === 'video' ? 'video' : 'phone'}
              size={26}
              color={colors.textMuted}
            />
            <Txt variant="subtitle" center>
              {searched ? 'Nothing matches that' : EMPTY_TITLE[filter]}
            </Txt>
            <Txt variant="caption" tone="muted" center>
              {searched
                ? 'Try a name, or a word like missed, video or group.'
                : filter === 'all'
                  ? 'Calls you make and get show up here.'
                  : 'Nothing here for this filter.'}
            </Txt>
          </Card>
        }
      />

      <Pressy
        onPress={() => setPicker(true)}
        accessibilityRole="button"
        accessibilityLabel="New call"
        scaleTo={0.92}
        entering={ZoomIn.delay(300).springify().damping(12)}
        style={[styles.fab, {bottom: insets.bottom + 100}]}
      >
        <Icon name="phone" size={24} color={colors.onPrimary} />
      </Pressy>

      <Popover visible={menuOpen} onClose={() => setMenuOpen(false)} align="right">
        <PopoverItem
          icon="settings"
          label="Call settings"
          onPress={() => {
            setMenuOpen(false);
            nav.navigate('SettingsCalls');
          }}
        />
        {calls.length > 0 ? <PopoverDivider /> : null}
        {calls.length > 0 ? (
          <PopoverItem
            icon="trash"
            label="Clear all call history"
            danger
            onPress={() => {
              setMenuOpen(false);
              clear();
            }}
          />
        ) : null}
      </Popover>

      <Sheet visible={picker} onClose={() => setPicker(false)} title="New call" scroll>
        {people.length === 0 ? (
          <View style={styles.pickEmpty}>
            <Txt variant="body" tone="muted" center>
              Connect with someone first.
            </Txt>
            <Button
              label="Find people"
              onPress={() => {
                setPicker(false);
                nav.navigate('FindPeople');
              }}
            />
          </View>
        ) : (
          people.map(p => (
            <View key={p.publicKey} style={styles.pickRow}>
              <Avatar
                name={p.name}
                seed={p.publicKey}
                uri={avatarOf(p.publicKey)}
                size={42}
                dot={peers[p.publicKey] ? colors.meshOnline : undefined}
              />
              <Txt variant="bodyStrong" style={styles.pickName} numberOfLines={1}>
                {prefs[p.publicKey]?.nickname || p.name}
              </Txt>
              <IconButton
                icon="phone"
                label={`Voice call ${p.name}`}
                onPress={() => {
                  setPicker(false);
                  placeCall(p.publicKey, p.name, false);
                }}
              />
              <IconButton
                icon="video"
                label={`Video call ${p.name}`}
                onPress={() => {
                  setPicker(false);
                  placeCall(p.publicKey, p.name, true);
                }}
              />
            </View>
          ))
        )}
      </Sheet>
    </Screen>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    top: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.md,
      paddingBottom: spacing.sm,
      // Same height in every state (normal, search, selecting), so nothing below it ever moves.
      minHeight: 64,
    },
    who: {flexDirection: 'row', alignItems: 'center', gap: spacing.md},
    actions: {flexDirection: 'row', alignItems: 'center', gap: spacing.sm},
    searchWrap: {flex: 1},
    selCount: {marginLeft: spacing.sm, minWidth: 18},
    spacer: {flex: 1},
    chipScroll: {flexGrow: 0, flexShrink: 0},
    chips: {paddingHorizontal: spacing.lg, paddingBottom: spacing.sm, gap: spacing.sm, alignItems: 'center'},
    // The filter tabs are switched off (dimmed, untouchable) while calls are being selected.
    chipsOff: {opacity: 0.4},
    // flex: 1 so the list takes the rest of the screen and never squeezes the filter tabs.
    listBox: {flex: 1},
    list: {paddingHorizontal: spacing.lg},
    row: {flexDirection: 'row', alignItems: 'center', paddingVertical: 12},
    rowSelBg: {
      position: 'absolute',
      left: -spacing.lg,
      right: -spacing.lg,
      top: 0,
      bottom: 0,
      backgroundColor: alpha(colors.primary, 0.14),
    },
    avatarWrap: {marginRight: spacing.md},
    tick: {
      position: 'absolute',
      right: -3,
      bottom: -2,
      width: 20,
      height: 20,
      borderRadius: 10,
      backgroundColor: colors.primary,
      borderWidth: 2,
      borderColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    text: {flex: 1, gap: 2, marginRight: spacing.sm},
    titleRow: {flexDirection: 'row', alignItems: 'center', gap: 6},
    title: {flexShrink: 1},
    meta: {flexDirection: 'row', alignItems: 'center', gap: 5},
    metaTxt: {flexShrink: 1},
    swipeBox: {overflow: 'visible'},
    swipe: {width: 96, alignItems: 'center', justifyContent: 'center'},
    swipeInner: {alignItems: 'center', gap: 4},
    empty: {alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xl, marginTop: spacing.lg},
    fab: {
      position: 'absolute',
      right: spacing.lg,
      width: 58,
      height: 58,
      borderRadius: 29,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
      shadowColor: shadowTone(),
      elevation: 3,
    },
    pickRow: {flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm},
    pickName: {flex: 1, marginLeft: spacing.xs},
    pickEmpty: {gap: spacing.md, paddingVertical: spacing.lg},
  }),
);
