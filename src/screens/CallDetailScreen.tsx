import {themedStyles} from '@/theme/themed';
import React, {useEffect, useLayoutEffect, useMemo, useState} from 'react';
import {BackHandler, Pressable, StyleSheet, View} from 'react-native';
import {RouteProp, useNavigation, useRoute} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';

import {
  Screen,
  Txt,
  Card,
  Avatar,
  GroupAvatar,
  Icon,
  IconButton,
  ActionTile,
  Popover,
  PopoverItem,
  PopoverDivider,
  Reveal,
  SettingLabel,
} from '@/components';
import {alpha, colors, spacing} from '@/theme/theme';
import type {RootStackParamList} from '@/navigation/types';
import {useCallLogStore, CallEntry} from '@/store/callLogStore';
import {usePairingStore} from '@/store/pairingStore';
import {usePeersStore} from '@/store/peersStore';
import {usePrefsStore} from '@/store/prefsStore';
import {useGroupsStore} from '@/store/groupsStore';
import {placeCall, placeGroupCall} from '@/net/callRouter';
import {displayName} from '@/services/names';
import {getIdentity, shortId} from '@/services/identity';
import {formatDuration} from '@/services/mediaFiles';
import {callsWith, callTitle, callTone, clockTime, groupByDay, summaryLine, toneColor} from '@/services/callHistory';
import {alertDialog} from '@/components/Dialog';

type Nav = NativeStackNavigationProp<RootStackParamList>;
type R = RouteProp<RootStackParamList, 'CallDetail'>;

/** Every call with one person (or group): who, when, how long, and the buttons to call or message them again. */
export default function CallDetailScreen() {
  const nav = useNavigation<Nav>();
  const {peerKey, group: isGroup} = useRoute<R>().params;
  const group = !!isGroup;
  const calls = useCallLogStore(s => s.calls);
  const peer = usePeersStore(s => s.peers[peerKey]);
  const known = usePrefsStore(s => s.profiles[peerKey]);
  const prefs = usePrefsStore(s => s.prefs[peerKey]);
  const isPaired = usePairingStore(s => s.paired.some(p => p.publicKey === peerKey));
  const grp = useGroupsStore(s => (group ? s.groups.find(g => g.id === peerKey) : undefined));
  usePairingStore(s => s.paired); // a renamed connection updates the title
  const [menuOpen, setMenuOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const selecting = selected.length > 0;

  const entries = useMemo(() => callsWith(calls, peerKey, group), [calls, peerKey, group]);
  const days = useMemo(() => groupByDay(entries, Date.now()), [entries]);

  const name = group ? (grp?.name ?? entries[0]?.name ?? 'Group') : displayName(peerKey, entries[0]?.name);
  const avatar = peer?.avatar ?? known?.avatar;
  const blocked = !!prefs?.blocked;
  const callsOff = !group && prefs?.allowCalls === false;
  // Same rule as the group chat's own call buttons: a member who has joined, with someone to call.
  const canGroupCall = !!grp && grp.joined.includes(getIdentity().publicKey) && grp.members.length > 1;
  const canMessage = group ? !!grp : isPaired;

  const toggle = (id: string) => setSelected(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));

  const askDelete = (ids: string[], after?: () => void) =>
    alertDialog(
      ids.length === 1 ? 'Delete this call?' : `Delete ${ids.length} calls?`,
      'They are removed from your history on this phone.',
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

  const clearHistory = () =>
    alertDialog(
      `Clear history with ${name}?`,
      `This removes all ${entries.length} ${entries.length === 1 ? 'call' : 'calls'} with them.`,
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Clear',
          style: 'destructive',
          onPress: () => {
            useCallLogStore.getState().removeMany(entries.map(e => e.id));
            setSelected([]);
          },
        },
      ],
    );

  // Android back leaves the selection first.
  useEffect(() => {
    if (!selecting) {
      return undefined;
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setSelected([]);
      return true;
    });
    return () => sub.remove();
  }, [selecting]);

  // Calls that were deleted elsewhere (or just now) can not stay picked.
  useEffect(() => {
    if (selected.length > 0 && !selected.some(id => entries.some(e => e.id === id))) {
      setSelected([]);
    }
  }, [entries, selected]);

  useLayoutEffect(() => {
    if (selecting) {
      nav.setOptions({
        headerBackVisible: false,
        headerLeft: () => <IconButton icon="x" label="Cancel selection" onPress={() => setSelected([])} />,
        headerTitle: () => (
          <View style={styles.hdrCount}>
            <Txt variant="title">{String(selected.length)}</Txt>
          </View>
        ),
        headerRight: () => (
          <View style={styles.hdrRow}>
            <IconButton icon="selectAll" label="Select all" onPress={() => setSelected(entries.map(e => e.id))} />
            <IconButton
              icon="trash"
              label="Delete selected"
              onPress={() => askDelete(selected, () => setSelected([]))}
            />
          </View>
        ),
      });
      return;
    }
    nav.setOptions({
      headerBackVisible: undefined,
      headerLeft: undefined,
      headerTitle: undefined,
      headerRight: () =>
        entries.length > 0 ? <IconButton icon="more" label="Menu" onPress={() => setMenuOpen(true)} /> : null,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nav, selecting, selected, entries]);

  const openProfile = () => {
    if (group) {
      if (grp) {
        nav.navigate('GroupInfo', {groupId: grp.id});
      }
    } else {
      nav.navigate('Contact', {publicKey: peerKey});
    }
  };

  const renderEntry = (c: CallEntry, i: number) => {
    const on = selected.includes(c.id);
    const bad = callTone(c) === 'missed';
    return (
      <Reveal key={c.id} index={i}>
        <Pressable
          onPress={() => (selecting ? toggle(c.id) : undefined)}
          onLongPress={() => toggle(c.id)}
          delayLongPress={300}
          accessibilityRole="button"
          accessibilityLabel={`${callTitle(c)}, ${clockTime(c.at)}`}
          accessibilityState={{selected: on}}
        >
          <Card solid flat style={styles.entry}>
            {on ? <View style={styles.rowSelBg} pointerEvents="none" /> : null}
            <View style={styles.dirIcon}>
              {on ? (
                <Icon name="check" size={18} color={colors.primaryBright} strokeWidth={3} />
              ) : (
                <Icon
                  name={c.direction === 'incoming' ? 'arrowDownLeft' : 'arrowUpRight'}
                  size={18}
                  color={toneColor(c)}
                />
              )}
            </View>
            <View style={styles.entryText}>
              <Txt variant="bodyStrong" numberOfLines={1} style={bad ? {color: colors.dangerBright} : undefined}>
                {callTitle(c)}
              </Txt>
              <Txt variant="caption" tone="muted" numberOfLines={1}>
                {clockTime(c.at)} · {c.via === 'internet' ? 'Internet' : 'Mesh'}
              </Txt>
            </View>
            <Icon name={c.video ? 'video' : 'phone'} size={16} color={colors.textMuted} />
            {c.outcome === 'answered' ? (
              <Txt variant="caption" tone="secondary" style={styles.duration}>
                {formatDuration(c.durationMs)}
              </Txt>
            ) : null}
          </Card>
        </Pressable>
      </Reveal>
    );
  };

  let n = 0;
  return (
    <Screen scroll padded={false} edges={['left', 'right']} bottomClear={false}>
      <View style={styles.page}>
        <Reveal kind="fade">
          <Pressable
            style={styles.hero}
            onPress={openProfile}
            disabled={group && !grp}
            accessibilityRole="button"
            accessibilityLabel={`${name} profile`}
          >
            {group ? (
              <GroupAvatar pic={grp?.pic} size={96} />
            ) : (
              <Avatar name={name} uri={avatar} seed={peerKey} size={96} ring />
            )}
            <Txt variant="title" numberOfLines={2} center style={styles.name}>
              {name}
            </Txt>
            <Txt variant="caption" tone="muted">
              {group ? 'Group' : `ID ${shortId(peerKey)}`}
            </Txt>
          </Pressable>
        </Reveal>

        {!blocked ? (
          <Reveal index={1}>
            <View style={styles.tiles}>
              {canMessage ? (
                <ActionTile
                  icon="chat"
                  label="Message"
                  onPress={() =>
                    nav.navigate('Conversation', {
                      conversationId: peerKey,
                      kind: group ? 'group' : 'direct',
                      title: name,
                    })
                  }
                />
              ) : null}
              <ActionTile
                icon="phone"
                label="Call"
                disabled={callsOff || (group && !canGroupCall)}
                onPress={() => (group ? placeGroupCall(peerKey, false) : placeCall(peerKey, name, false))}
              />
              <ActionTile
                icon="video"
                label="Video"
                disabled={callsOff || (group && !canGroupCall)}
                onPress={() => (group ? placeGroupCall(peerKey, true) : placeCall(peerKey, name, true))}
              />
            </View>
          </Reveal>
        ) : null}

        {entries.length > 0 ? (
          <Reveal index={2}>
            <Txt variant="caption" tone="secondary" center style={styles.summary}>
              {summaryLine(entries)}
            </Txt>
          </Reveal>
        ) : null}

        {entries.length === 0 ? (
          <Reveal index={2}>
            <Card solid flat style={styles.empty}>
              <Icon name="phone" size={26} color={colors.textMuted} />
              <Txt variant="subtitle" center>
                No calls with {name}
              </Txt>
              <Txt variant="caption" tone="muted" center>
                Calls you make and get show up here.
              </Txt>
            </Card>
          </Reveal>
        ) : (
          days.map(d => (
            <View key={d.title}>
              <SettingLabel>{d.title}</SettingLabel>
              {d.entries.map(c => renderEntry(c, n++))}
            </View>
          ))
        )}
      </View>

      <Popover visible={menuOpen} onClose={() => setMenuOpen(false)} align="right">
        <PopoverItem
          icon="selectAll"
          label="Select calls"
          onPress={() => {
            setMenuOpen(false);
            setSelected(entries.map(e => e.id));
          }}
        />
        <PopoverDivider />
        <PopoverItem
          icon="trash"
          label="Clear history"
          danger
          onPress={() => {
            setMenuOpen(false);
            clearHistory();
          }}
        />
      </Popover>
    </Screen>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    page: {paddingHorizontal: spacing.lg},
    hero: {alignItems: 'center', gap: spacing.xs, paddingTop: spacing.xl, paddingBottom: spacing.md},
    name: {marginTop: spacing.md, maxWidth: '90%'},
    tiles: {flexDirection: 'row', justifyContent: 'center', gap: spacing.xl, marginTop: spacing.md},
    summary: {marginTop: spacing.lg},
    hdrRow: {flexDirection: 'row', alignItems: 'center', gap: spacing.sm},
    hdrCount: {marginLeft: spacing.md},
    entry: {flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: 12},
    rowSelBg: {
      position: 'absolute',
      left: -spacing.lg,
      right: -spacing.lg,
      top: 0,
      bottom: 0,
      backgroundColor: alpha(colors.primary, 0.14),
    },
    dirIcon: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: colors.surfaceRaised,
      alignItems: 'center',
      justifyContent: 'center',
    },
    entryText: {flex: 1, gap: 2},
    duration: {minWidth: 36, textAlign: 'right'},
    empty: {alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xl, marginTop: spacing.lg},
  }),
);
