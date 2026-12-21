import {themedStyles} from '@/theme/themed';
import React, {useEffect, useLayoutEffect, useMemo, useState} from 'react';
import {BackHandler, FlatList, Platform, Pressable, StyleSheet, ToastAndroid, Vibration, View} from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import {RouteProp, useNavigation, useRoute} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';

import {Screen, Txt, Icon, IconTile, Wallpaper} from '@/components';
import {colors, radius, spacing} from '@/theme/theme';
import type {RootStackParamList} from '@/navigation/types';
import type {ChatMessage} from '@/types';
import {useChatStore} from '@/store/chatStore';
import {useGroupsStore, canEditInfoOf, pinsOf} from '@/store/groupsStore';
import {usePrefsStore} from '@/store/prefsStore';
import {useSecretStore} from '@/store/secretStore';
import {useSettingsStore} from '@/store/settingsStore';
import {loadBlob} from '@/services/storage';
import {getIdentity} from '@/services/identity';
import {dayLabel, previewOf, MessageBubble} from './ConversationScreen';

type R = RouteProp<RootStackParamList, 'PinnedMessages'>;
type Nav = NativeStackNavigationProp<RootStackParamList>;
type Row = {kind: 'date'; id: string; label: string} | {kind: 'msg'; id: string; msg: ChatMessage};

const none = () => {};

/**
 * Every pinned message of a chat, drawn as real bubbles (oldest at the top) on its own screen.
 * Tap one to jump to it in the chat; hold to select it, then Copy or Unpin from the top bar.
 */
export default function PinnedMessagesScreen() {
  const nav = useNavigation<Nav>();
  const {conversationId, kind, title} = useRoute<R>().params;
  const messages = useChatStore(s => s.byConversation[conversationId]);
  const group = useGroupsStore(s => (kind === 'group' ? s.groups.find(g => g.id === conversationId) : undefined));
  const prefs = usePrefsStore(s => s.prefs[conversationId]);
  const secret = useSecretStore(s => s.chats[conversationId]);
  const myKey = getIdentity().publicKey;
  // Same wallpaper as the chat.
  const wallpaper = useSettingsStore(s => s.app.wallpaper);
  const wpOpacity = useSettingsStore(s => s.app.wallpaperOpacity);
  const wpBlur = useSettingsStore(s => s.app.wallpaperBlur);
  const [wpPhoto, setWpPhoto] = useState<string | null>(null);
  useEffect(() => {
    if (wallpaper === 'photo') {
      void loadBlob('wallpaper').then(setWpPhoto);
    }
  }, [wallpaper]);
  const [selected, setSelected] = useState<string[]>([]);
  const selecting = selected.length > 0;

  const {rows, count} = useMemo(() => {
    const base: {mid: string; from: string; name: string; text: string}[] =
      kind === 'group' && group
        ? pinsOf(group).map(p => ({mid: p.mid, from: p.from, name: p.fromName, text: p.text}))
        : kind === 'direct' && !secret
          ? (prefs?.pinMsgs ?? []).map(p => ({mid: p.mid, from: p.from, name: title, text: p.t}))
          : [];
    const byId = new Map((messages ?? []).map(m => [m.id, m]));
    // The real message when this phone still has it; otherwise the short copy that was pinned, shown as a plain text message.
    const list: ChatMessage[] = base.map((p, i) => {
      const m = byId.get(p.mid);
      if (m) {
        return m;
      }
      return {
        id: p.mid,
        conversationId,
        convKind: kind,
        type: 'text',
        from: p.from,
        fromName: p.name,
        text: p.text,
        timestamp: i,
        mine: p.from === myKey,
      };
    });
    list.sort((a, b) => a.timestamp - b.timestamp);
    const out: Row[] = [];
    let day = '';
    for (const m of list) {
      const d = m.timestamp > 100000 ? dayLabel(m.timestamp) : '';
      if (d && d !== day) {
        day = d;
        out.push({kind: 'date', id: `d-${m.id}`, label: d});
      }
      out.push({kind: 'msg', id: m.id, msg: m});
    }
    // The list is upside down (like the chat): the newest is at the bottom and is where it opens.
    return {rows: out.reverse(), count: list.length};
  }, [kind, group, prefs?.pinMsgs, secret, messages, myKey, title, conversationId]);

  const canPin =
    kind === 'group' ? !!group && canEditInfoOf(group, myKey) : kind === 'direct' && !secret && !prefs?.disappear;
  const unpin = (mid: string) =>
    kind === 'group'
      ? void useGroupsStore.getState().removePin(conversationId, mid)
      : void useChatStore.getState().unpinMessage(conversationId, kind, mid);
  const toggle = (id: string) => setSelected(cur => (cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id]));
  const exitSelecting = () => setSelected([]);
  const chosen = rows.flatMap(r => (r.kind === 'msg' && selected.includes(r.msg.id) ? [r.msg] : []));
  const copyChosen = () => {
    const list = [...chosen].reverse(); // oldest first
    Clipboard.setString(
      list.length === 1
        ? list[0].type === 'text'
          ? (list[0].text ?? '')
          : previewOf(list[0])
        : list.map(m => `${m.mine ? 'You' : m.fromName}: ${previewOf(m)}`).join('\n'),
    );
    if (Platform.OS === 'android') {
      ToastAndroid.show(list.length === 1 ? 'Message copied' : `${list.length} messages copied`, ToastAndroid.SHORT);
    }
    exitSelecting();
  };
  const unpinChosen = () => {
    const all = chosen.length === count;
    chosen.forEach(m => unpin(m.id));
    exitSelecting();
    if (all) {
      nav.goBack();
    }
  };

  // Back closes the selection first (like in the chat).
  useEffect(() => {
    if (!selecting) {
      return;
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      exitSelecting();
      return true;
    });
    return () => sub.remove();
  }, [selecting]);

  // Top bar: the pinned count, or the selected count with Copy and Unpin while selecting.
  useLayoutEffect(() => {
    if (selecting) {
      nav.setOptions({
        headerBackVisible: false,
        headerLeft: () => (
          <Pressable onPress={exitSelecting} hitSlop={10} style={styles.hdrBtn} accessibilityLabel="Cancel selection">
            <Icon name="x" size={20} color={colors.text} />
          </Pressable>
        ),
        headerTitle: () => (
          <View style={{marginLeft: spacing.md}}>
            <Txt variant="title">{String(selected.length)}</Txt>
          </View>
        ),
        headerRight: () => (
          <View style={styles.hdrRow}>
            <Pressable onPress={copyChosen} hitSlop={8} style={styles.hdrBtn} accessibilityLabel="Copy">
              <Icon name="copy" size={19} color={colors.text} />
            </Pressable>
            {canPin ? (
              <Pressable onPress={unpinChosen} hitSlop={8} style={styles.hdrBtn} accessibilityLabel="Unpin">
                <Icon name="pin" size={19} color={colors.text} />
              </Pressable>
            ) : null}
          </View>
        ),
      });
      return;
    }
    nav.setOptions({
      headerBackVisible: undefined,
      headerLeft: undefined,
      headerRight: undefined,
      headerTitle: undefined,
      title: count === 1 ? '1 pinned message' : `${count} pinned messages`,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nav, count, selecting, selected, canPin, chosen.length]);

  if (count === 0) {
    return (
      <Screen edges={['left', 'right']} bottomClear={false}>
        <View style={styles.empty}>
          <IconTile icon="pin" size={56} color={colors.primary} />
          <Txt variant="subtitle" center>
            No pinned messages
          </Txt>
        </View>
      </Screen>
    );
  }

  return (
    <Screen padded={false} edges={['left', 'right']} bottomClear={false} aurora={false}>
      <Wallpaper kind={wallpaper} photo={wpPhoto} opacity={wpOpacity} blur={wpBlur} />
      <FlatList
        data={rows}
        inverted
        keyExtractor={r => r.id}
        initialNumToRender={12}
        windowSize={9}
        contentContainerStyle={styles.list}
        ListHeaderComponent={<View style={{height: spacing.md}} />}
        renderItem={({item}) => {
          if (item.kind === 'date') {
            return (
              <View style={styles.dateWrap}>
                <View style={styles.datePill}>
                  <Txt variant="label" tone="secondary">
                    {item.label}
                  </Txt>
                </View>
              </View>
            );
          }
          const m = item.msg;
          return (
            <View>
              <MessageBubble
                msg={m}
                grouped={false}
                showSender={kind === 'group' && !m.mine}
                selecting={selecting}
                selected={selected.includes(m.id)}
                reactions={[]}
                votes={{}}
                onVote={none}
                onLongPress={none}
                onToggle={none}
                onReply={none}
                onOpenImage={none}
                onJump={none}
                onShowReactions={none}
                revealed={false}
                onReveal={none}
                onOpenAlbum={none}
              />
              {/* The whole message is one button: tap goes to it in the chat (or, while selecting, adds/removes it); hold selects it. */}
              <Pressable
                style={StyleSheet.absoluteFill}
                onPress={() =>
                  selecting ? toggle(m.id) : nav.navigate('Conversation', {conversationId, kind, title, jumpTo: m.id})
                }
                onLongPress={() => {
                  Vibration.vibrate(15);
                  toggle(m.id);
                }}
                delayLongPress={220}
                accessibilityRole="button"
                accessibilityLabel={`Pinned message: ${m.text ?? ''}. Tap to see it in the chat, hold to select`}
              />
            </View>
          );
        }}
      />
    </Screen>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    empty: {alignItems: 'center', gap: spacing.md, paddingTop: spacing.xxl},
    list: {padding: spacing.lg, flexGrow: 1},
    dateWrap: {alignItems: 'center', marginVertical: spacing.md},
    datePill: {
      backgroundColor: colors.surfaceRaised,
      borderRadius: radius.pill,
      paddingHorizontal: spacing.md,
      paddingVertical: 4,
    },
    hdrRow: {flexDirection: 'row', alignItems: 'center', gap: 6},
    hdrBtn: {
      width: 38,
      height: 38,
      borderRadius: 19,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
  }),
);
