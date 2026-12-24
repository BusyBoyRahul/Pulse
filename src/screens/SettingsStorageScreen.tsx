import {themedStyles} from '@/theme/themed';
import React, {useCallback, useMemo, useState} from 'react';
import {Pressable, StyleSheet, ToastAndroid, View} from 'react-native';
import Animated, {useAnimatedStyle, useSharedValue, withTiming, Easing} from 'react-native-reanimated';
import {useFocusEffect} from '@react-navigation/native';

import {
  Screen,
  Txt,
  Button,
  Sheet,
  TextField,
  SettingRow,
  SettingGroup,
  SettingLabel,
  Reveal,
  Avatar,
  GroupAvatar,
} from '@/components';
import {colors, radius, spacing} from '@/theme/theme';
import {useChatStore, mediaUsage, mediaSizeById} from '@/store/chatStore';
import {useGroupsStore} from '@/store/groupsStore';
import {useSettingsStore} from '@/store/settingsStore';
import {usePairingStore} from '@/store/pairingStore';
import {usePrefsStore} from '@/store/prefsStore';
import {mediaFiles, formatBytes} from '@/services/mediaFiles';
import {exportBackup, openBackup, readBackupFile, applyBackup, OpenResult} from '@/services/backup';
import {alertDialog} from '@/components/Dialog';

type BackupFlow = null | {kind: 'create'} | {kind: 'restore'; text: string};

type ChatUsage = {id: string; kind: string; photos: number; files: number; photoBytes: number; fileBytes: number};

/** A thin bar that fills to `share` (0 to 1) of its track. */
function UsageBar({share}: {share: number}) {
  const w = useSharedValue(0);
  React.useEffect(() => {
    w.value = withTiming(Math.max(0.04, share), {duration: 700, easing: Easing.out(Easing.cubic)});
  }, [share, w]);
  const fill = useAnimatedStyle(() => ({width: `${w.value * 100}%`}));
  return (
    <View style={styles.track}>
      <Animated.View style={[styles.fill, fill]} />
    </View>
  );
}

export default function SettingsStorageScreen() {
  const byConversation = useChatStore(s => s.byConversation);
  const app = useSettingsStore(s => s.app);
  const setApp = useSettingsStore(s => s.setApp);
  const [, bump] = useState(0);
  const [files, setFiles] = useState({count: 0, bytes: 0});
  const [flow, setFlow] = useState<BackupFlow>(null);
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      void mediaFiles.usage().then(setFiles);
    }, []),
  );

  const chats = Object.values(byConversation).filter(l => l.length > 0).length;
  const messages = Object.values(byConversation).reduce((n, l) => n + l.length, 0);
  const photos = mediaUsage();
  const groups = useGroupsStore(s => s.groups);
  const paired = usePairingStore(s => s.paired);
  const prefs = usePrefsStore(s => s.prefs);

  // Which chats hold the most photos and files (largest first).
  const perChat = useMemo<ChatUsage[]>(() => {
    const sizes = mediaSizeById();
    return Object.entries(byConversation)
      .map(([id, list]) => {
        const u: ChatUsage = {
          id,
          kind: list[0]?.convKind ?? 'direct',
          photos: 0,
          files: 0,
          photoBytes: 0,
          fileBytes: 0,
        };
        for (const m of list) {
          if (m.type === 'image' && sizes[m.id]) {
            u.photos += 1;
            u.photoBytes += sizes[m.id];
          } else if (m.type === 'file' && m.file?.path && m.file.done) {
            u.files += 1;
            u.fileBytes += m.file.size;
          }
        }
        return u;
      })
      .filter(u => u.photoBytes + u.fileBytes > 0)
      .sort((a, b) => b.photoBytes + b.fileBytes - (a.photoBytes + a.fileBytes))
      .slice(0, 8);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [byConversation, files]);
  const biggest = perChat[0] ? perChat[0].photoBytes + perChat[0].fileBytes : 1;
  const nameOf = (u: ChatUsage) =>
    u.kind === 'group'
      ? (groups.find(g => g.id === u.id)?.name ?? 'Group')
      : prefs[u.id]?.nickname || paired.find(p => p.publicKey === u.id)?.name || 'Chat';
  const clearChat = (u: ChatUsage) => {
    const name = nameOf(u);
    alertDialog(
      `Delete media from ${name}?`,
      `${u.photos} photo${u.photos === 1 ? '' : 's'} and ${u.files} file${u.files === 1 ? '' : 's'} (${formatBytes(u.photoBytes + u.fileBytes)}) leave this phone. The messages stay.`,
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Delete media',
          style: 'destructive',
          onPress: () =>
            void useChatStore
              .getState()
              .clearChatMedia(u.id)
              .then(() => {
                refreshFiles();
                bump(n => n + 1);
              }),
        },
      ],
    );
  };

  const refreshFiles = () => void mediaFiles.usage().then(setFiles);

  const clearPhotos = () =>
    alertDialog(
      'Delete saved photos?',
      'Photos disappear from your chats on this phone. The text stays. This can’t be undone.',
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Delete photos',
          style: 'destructive',
          onPress: () =>
            void useChatStore
              .getState()
              .clearAllMedia()
              .then(() => bump(n => n + 1)),
        },
      ],
    );

  const clearFiles = () =>
    alertDialog(
      'Delete files and voice notes?',
      'They disappear from your chats on this phone. This can’t be undone.',
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Delete files',
          style: 'destructive',
          onPress: () =>
            void mediaFiles.clearAll().then(() => {
              refreshFiles();
              bump(n => n + 1);
            }),
        },
      ],
    );

  const clearChats = () =>
    alertDialog(
      'Delete every chat?',
      'All messages, photos, files and voice notes on this phone are erased. People you’re connected to stay connected. This can’t be undone.',
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Delete all chats',
          style: 'destructive',
          onPress: () =>
            void useChatStore
              .getState()
              .clearAllChats()
              .then(() => {
                refreshFiles();
                bump(n => n + 1);
              }),
        },
      ],
    );

  const closeFlow = () => {
    setFlow(null);
    setPass('');
    setPass2('');
    setProblem(null);
    setBusy(false);
  };

  const startRestore = async () => {
    const r = await mediaFiles.pick('*/*');
    if (!r.ok) {
      if (r.reason === 'too-large') {
        ToastAndroid.show('That file is too large to be a Pulse backup', ToastAndroid.SHORT);
      }
      return;
    }
    try {
      const text = await readBackupFile(r.file.path, r.file.size);
      void mediaFiles.remove(r.file.path);
      if (!text.startsWith('PULSEBAK1:')) {
        alertDialog('Not a Pulse backup', 'That file isn’t a Pulse backup (.pulsebak).');
        return;
      }
      setFlow({kind: 'restore', text});
    } catch {
      alertDialog('Couldn’t read that file');
    }
  };

  const runBackup = async () => {
    setProblem(null);
    if (pass.length < 8) {
      return setProblem('Use at least 8 characters.');
    }
    if (pass !== pass2) {
      return setProblem('The two passphrases don’t match.');
    }
    setBusy(true);
    // Let the spinner paint before the (CPU-heavy) encryption starts.
    await new Promise<void>(res => setTimeout(() => res(), 50));
    const ok = await exportBackup(pass);
    closeFlow();
    if (ok) {
      ToastAndroid.show('Backup saved', ToastAndroid.SHORT);
    }
  };

  const runRestore = async () => {
    if (!flow || flow.kind !== 'restore') {
      return;
    }
    setProblem(null);
    setBusy(true);
    await new Promise<void>(res => setTimeout(() => res(), 50));
    const r: OpenResult = openBackup(flow.text, pass);
    if (!r.ok) {
      setBusy(false);
      return setProblem(r.reason === 'wrong-passphrase' ? 'Wrong passphrase.' : 'This file is damaged.');
    }
    const when = new Date(r.at).toLocaleString();
    setFlow(null);
    setBusy(false);
    alertDialog(
      'Restore this backup?',
      `Made ${when}. It REPLACES your chats, connections, profile and settings on this phone, then Pulse restarts.`,
      [
        {text: 'Cancel', style: 'cancel', onPress: closeFlow},
        {text: 'Restore', style: 'destructive', onPress: () => void applyBackup(r.data)},
      ],
    );
  };

  return (
    <Screen scroll edges={['left', 'right']} bottomClear={false}>
      <SettingLabel>ON THIS PHONE</SettingLabel>
      <SettingGroup>
        <SettingRow icon="chat" title="Chats" value={`${chats}`} noChevron />
        <SettingRow icon="database" title="Messages" value={`${messages}`} noChevron />
        <SettingRow
          icon="image"
          title="Saved photos"
          value={photos.count ? `${photos.count} · ${formatBytes(photos.bytes)}` : 'None'}
          noChevron
        />
        <SettingRow
          icon="file"
          title="Files & voice notes"
          value={files.count ? `${files.count} · ${formatBytes(files.bytes)}` : 'None'}
          noChevron
        />
      </SettingGroup>

      <SettingLabel>HD PHOTOS</SettingLabel>
      <SettingGroup>
        <SettingRow
          icon="image"
          title="Download HD automatically"
          subtitle="Off: you tap to get the sharp copy"
          toggle={{value: app.hdAuto, onChange: v => setApp({hdAuto: v})}}
        />
      </SettingGroup>

      {perChat.length > 0 ? (
        <>
          <SettingLabel>BY CHAT</SettingLabel>
          <SettingGroup>
            {perChat.map((u, i) => (
              <Reveal key={u.id} index={i}>
                <Pressable
                  onPress={() => clearChat(u)}
                  accessibilityRole="button"
                  accessibilityLabel={`${nameOf(u)}, ${formatBytes(u.photoBytes + u.fileBytes)}. Tap to delete its media`}
                  style={({pressed}) => [styles.chatRow, pressed && {backgroundColor: colors.surfaceHover}]}
                >
                  {u.kind === 'group' ? (
                    <GroupAvatar pic={groups.find(g => g.id === u.id)?.pic} size={40} />
                  ) : (
                    <Avatar name={nameOf(u)} seed={u.id} size={40} />
                  )}
                  <View style={styles.chatText}>
                    <View style={styles.chatTop}>
                      <Txt variant="bodyStrong" numberOfLines={1} style={styles.chatName}>
                        {nameOf(u)}
                      </Txt>
                      <Txt variant="caption" tone="secondary">
                        {formatBytes(u.photoBytes + u.fileBytes)}
                      </Txt>
                    </View>
                    <UsageBar share={(u.photoBytes + u.fileBytes) / biggest} />
                    <Txt variant="caption" tone="muted">
                      {[
                        u.photos ? `${u.photos} photo${u.photos === 1 ? '' : 's'}` : '',
                        u.files ? `${u.files} file${u.files === 1 ? '' : 's'}` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Txt>
                  </View>
                </Pressable>
              </Reveal>
            ))}
          </SettingGroup>
          <Txt variant="caption" tone="muted" style={styles.note}>
            Tap a chat to delete just its photos and files.
          </Txt>
        </>
      ) : null}

      <SettingLabel>FREE UP SPACE</SettingLabel>
      <SettingGroup>
        <SettingRow
          icon="image"
          title="Delete saved photos"
          subtitle="Keeps the text of your chats"
          danger
          onPress={clearPhotos}
          disabled={photos.count === 0}
        />
        <SettingRow
          icon="file"
          title="Delete files and voice notes"
          subtitle="Keeps the text of your chats"
          danger
          onPress={clearFiles}
          disabled={files.count === 0}
        />
        <SettingRow
          icon="trash"
          title="Delete all chats"
          subtitle="Erases every message, photo and file"
          danger
          onPress={clearChats}
          disabled={messages === 0}
        />
      </SettingGroup>

      <SettingLabel>BACKUP</SettingLabel>
      <SettingGroup>
        <SettingRow
          icon="download"
          title="Back up chats & settings"
          subtitle="An encrypted file you keep. Needs a passphrase to open"
          onPress={() => setFlow({kind: 'create'})}
        />
        <SettingRow
          icon="database"
          title="Restore from a backup"
          subtitle="Pick a .pulsebak file"
          onPress={() => void startRestore()}
        />
      </SettingGroup>
      <Txt variant="caption" tone="muted" style={styles.note}>
        Photos and files aren’t included. Keep your passphrase safe — it can’t be recovered.
      </Txt>

      <Sheet visible={!!flow} onClose={closeFlow} title={flow?.kind === 'restore' ? 'Restore backup' : 'Back up'}>
        <Txt variant="caption" tone="secondary" style={styles.sheetNote}>
          {flow?.kind === 'restore'
            ? 'Enter the passphrase you chose when you made this backup.'
            : 'Choose a passphrase to lock the backup file. Pick something you will remember — it can’t be reset.'}
        </Txt>
        <TextField
          label="Passphrase"
          value={pass}
          onChangeText={setPass}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
        />
        {flow?.kind === 'create' ? (
          <TextField
            label="Repeat passphrase"
            value={pass2}
            onChangeText={setPass2}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
          />
        ) : null}
        {problem ? (
          <Txt variant="caption" tone="danger" style={styles.sheetNote}>
            {problem}
          </Txt>
        ) : null}
        <View>
          <Button
            label={flow?.kind === 'restore' ? 'Open backup' : 'Create backup'}
            loading={busy}
            disabled={!pass}
            onPress={() => void (flow?.kind === 'restore' ? runRestore() : runBackup())}
          />
        </View>
      </Sheet>
    </Screen>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    note: {marginTop: spacing.lg, paddingHorizontal: spacing.xs},
    chatRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
    },
    chatText: {flex: 1, gap: 6},
    chatTop: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm},
    chatName: {flex: 1},
    track: {height: 6, borderRadius: 3, backgroundColor: colors.surfaceHover, overflow: 'hidden'},
    fill: {height: 6, borderRadius: radius.pill, backgroundColor: colors.primary},
    sheetNote: {marginBottom: spacing.md},
  }),
);
