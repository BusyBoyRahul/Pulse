import {themedStyles} from '@/theme/themed';
import React, {useEffect, useRef, useState} from 'react';
import {Animated, Easing, Pressable, StatusBar, StyleSheet, View, useWindowDimensions} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';

import {Avatar, CallButton, GroupAvatar, Icon, Txt} from '@/components';
import {colors, radius, spacing, themeInfo} from '@/theme/theme';
import {useGroupCallStore, groupCallMax} from '@/net/groupCall';
import {useGroupsStore} from '@/store/groupsStore';
import {usePeersStore} from '@/store/peersStore';
import {usePrefsStore} from '@/store/prefsStore';
import {getIdentity} from '@/services/identity';
import {displayName} from '@/services/names';

const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
};

// The video view comes from the WebRTC engine; loaded only when a call screen opens.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function useRtcView(): any {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  return require('react-native-webrtc').RTCView;
}

const ENDED: Record<string, string> = {
  declined: 'Declined',
  'no answer': 'Nobody joined',
  ended: 'Call ended',
  'everyone left': 'Everyone left',
  'the call is full': 'The call is full',
  'the call has ended': 'The call has ended',
};

/** A voice or video call with the whole group: one tile per person, and a Join or Decline page while it rings. */
export default function GroupCallScreen() {
  const nav = useNavigation();
  const insets = useSafeAreaInsets();
  const {width: winW, height: winH} = useWindowDimensions();
  const c = useGroupCallStore();
  const group = useGroupsStore(s => (c.gid ? s.groups.find(g => g.id === c.gid) : undefined));
  const peers = usePeersStore(s => s.peers);
  const profiles = usePrefsStore(s => s.profiles);
  const [now, setNow] = useState(Date.now());
  const RTCView = c.video ? useRtcView() : null;
  const me = getIdentity().publicKey;

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (c.phase === 'idle' && nav.canGoBack()) {
      nav.goBack();
    }
  }, [c.phase, nav]);

  // Rings that pulse out from the picture while it rings.
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(pulse, {toValue: 1, duration: 2400, easing: Easing.out(Easing.ease), useNativeDriver: true}),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  const ringing = c.phase === 'incoming';
  const people = c.order.length + 1;
  const title = c.groupName || group?.name || 'Group call';
  const who = c.starter ? displayName(c.starter) : '';
  const status =
    c.phase === 'ended'
      ? (ENDED[c.endedReason ?? ''] ?? c.endedReason ?? 'Call ended')
      : c.phase === 'incoming'
        ? `${who || 'Someone'} is calling the group`
        : c.phase === 'outgoing'
          ? 'Ringing the group…'
          : c.startedAt
            ? `${clock(now - c.startedAt)} · ${people} ${people === 1 ? 'person' : 'people'}`
            : 'Connecting…';

  const grid = c.phase === 'outgoing' || c.phase === 'active';
  const dark = c.video && grid;
  const textColor = dark ? '#FFFFFF' : colors.text;
  const softColor = dark ? 'rgba(255,255,255,0.78)' : colors.textSecondary;

  // The tiles: me first, then everybody who has joined, filling the space between the title and the buttons.
  const tileKeys = [me, ...c.order];
  const n = tileKeys.length;
  const cols = n <= 2 ? 1 : 2;
  const rows = Math.ceil(n / cols);
  const areaH = Math.max(160, winH - (insets.top + 118) - (insets.bottom + (c.video ? 250 : 220)));
  const gap = spacing.sm;
  const tileH = Math.min(areaH / rows - gap, cols === 1 ? 260 : 320);
  const tileW = (winW - spacing.lg * 2 - gap * (cols - 1)) / cols;

  const tile = (key: string, i: number) => {
    const mine = key === me;
    const t = mine ? null : c.tiles[key];
    const name = mine ? 'You' : displayName(key);
    const media = mine ? c.local : (t?.media ?? null);
    const showVideo = !!(RTCView && media && c.video && media.hasVideo && !(mine && c.cameraOff));
    const uri = mine ? undefined : (peers[key]?.avatar ?? profiles[key]?.avatar);
    const wide = n % 2 === 1 && cols === 2 && i === n - 1; // an odd one out takes the whole row
    return (
      <View
        key={key}
        style={[
          styles.tile,
          {width: wide ? winW - spacing.lg * 2 : tileW, height: tileH},
          dark && styles.tileVideo,
          t?.state === 'connecting' && styles.tileDim,
        ]}
      >
        {showVideo ? (
          <RTCView
            streamURL={media!.toURL()}
            style={StyleSheet.absoluteFill}
            objectFit="cover"
            mirror={mine}
            zOrder={mine ? 1 : 0}
          />
        ) : (
          <View style={styles.tileCenter}>
            <Avatar name={name} seed={mine ? me : key} uri={uri} size={Math.max(48, Math.min(96, tileH * 0.42))} />
          </View>
        )}
        <View style={styles.label}>
          {mine && c.muted ? <Icon name="micOff" size={12} color="#FFFFFF" /> : null}
          <Txt variant="label" style={styles.labelText} numberOfLines={1}>
            {t?.state === 'connecting' ? `${name} · connecting…` : name}
          </Txt>
        </View>
      </View>
    );
  };

  return (
    <View style={[styles.flex, dark && {backgroundColor: '#000'}]}>
      <StatusBar
        barStyle={dark || themeInfo.isDark ? 'light-content' : 'dark-content'}
        backgroundColor="transparent"
        translucent
      />

      <View style={[styles.top, {paddingTop: insets.top + spacing.sm}]} pointerEvents="box-none">
        {/* Leaves this screen but keeps the call going; the call bar brings you back. */}
        <Pressable
          onPress={() => nav.canGoBack() && nav.goBack()}
          hitSlop={14}
          accessibilityRole="button"
          accessibilityLabel="Minimise the call"
          style={[styles.minimise, dark && styles.minimiseVideo]}
        >
          <Icon name="chevronDown" size={18} color={textColor} />
          <Txt variant="label" style={{color: textColor}}>
            Minimise
          </Txt>
        </Pressable>
        <View style={[styles.badge, dark ? styles.badgeVideo : {backgroundColor: colors.primaryDim}]}>
          <Icon name="lock" size={12} color={dark ? '#FFFFFF' : colors.primaryBright} />
          <Txt variant="label" style={{color: dark ? '#FFFFFF' : colors.primaryBright}}>
            END-TO-END ENCRYPTED
          </Txt>
        </View>
      </View>

      {grid ? (
        <>
          <View style={styles.head}>
            <Txt variant="subtitle" center numberOfLines={1} style={{color: textColor}}>
              {title}
            </Txt>
            <Txt variant="caption" center style={{color: softColor, fontVariant: ['tabular-nums']}}>
              {status}
            </Txt>
          </View>
          <View style={styles.grid}>{tileKeys.map(tile)}</View>
        </>
      ) : (
        <View style={styles.center}>
          <View style={styles.stage}>
            {ringing
              ? [0, 1].map(i => (
                  <Animated.View
                    key={i}
                    style={[
                      styles.ring,
                      {
                        opacity: pulse.interpolate({inputRange: [0, 0.2, 1], outputRange: [0, 0.5, 0]}),
                        transform: [
                          {scale: pulse.interpolate({inputRange: [0, 1], outputRange: [1 + i * 0.25, 1.9 + i * 0.25]})},
                        ],
                      },
                    ]}
                  />
                ))
              : null}
            <GroupAvatar pic={group?.pic} size={148} />
          </View>
          <Txt variant="title" center numberOfLines={1} style={styles.name}>
            {title}
          </Txt>
          <Txt variant="subtitle" tone={c.phase === 'ended' ? 'muted' : 'secondary'} center>
            {status}
          </Txt>
          {ringing ? (
            <Txt variant="caption" tone="muted" center style={styles.sub}>
              {c.video
                ? `Group video call · up to ${groupCallMax(true)} people`
                : `Group voice call · up to ${groupCallMax(false)} people`}
            </Txt>
          ) : null}
        </View>
      )}

      <View style={[styles.controls, {paddingBottom: insets.bottom + spacing.xl}]}>
        {c.phase === 'incoming' ? (
          <View style={styles.pair}>
            <CallButton icon="phoneOff" label="Decline" tone="danger" size={76} onPress={() => c.decline()} />
            <CallButton icon="phone" label="Join" tone="success" size={76} onPress={() => void c.join()} />
          </View>
        ) : c.phase === 'ended' ? null : (
          <>
            <View style={styles.row}>
              <CallButton
                icon={c.muted ? 'micOff' : 'mic'}
                label={c.muted ? 'Unmute' : 'Mute'}
                on={c.muted}
                overVideo={dark}
                onPress={() => c.toggleMute()}
              />
              <CallButton
                icon="speaker"
                label="Speaker"
                on={c.speaker}
                overVideo={dark}
                onPress={() => c.toggleSpeaker()}
              />
              {c.video ? (
                <CallButton
                  icon="video"
                  label={c.cameraOff ? 'Camera off' : 'Camera'}
                  on={c.cameraOff}
                  overVideo={dark}
                  onPress={() => c.toggleCamera()}
                />
              ) : null}
              {c.video ? <CallButton icon="swap" label="Flip" overVideo={dark} onPress={() => c.flipCamera()} /> : null}
            </View>
            <View style={styles.endRow}>
              <CallButton
                icon="phoneOff"
                label={c.phase === 'active' ? 'Leave' : 'Cancel'}
                tone="danger"
                size={76}
                overVideo={dark}
                onPress={() => c.end()}
              />
            </View>
          </>
        )}
      </View>
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    flex: {flex: 1, backgroundColor: colors.bg},
    top: {alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg},
    minimise: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      height: 36,
      paddingHorizontal: spacing.md,
      borderRadius: 18,
      backgroundColor: colors.surfaceRaised,
      borderWidth: 1,
      borderColor: colors.border,
    },
    minimiseVideo: {backgroundColor: 'rgba(0,0,0,0.45)', borderColor: 'transparent'},
    badge: {flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 28, borderRadius: 14},
    badgeVideo: {backgroundColor: 'rgba(0,0,0,0.45)'},
    head: {
      alignItems: 'center',
      gap: 2,
      paddingHorizontal: spacing.xl,
      paddingTop: spacing.md,
      paddingBottom: spacing.sm,
    },
    grid: {
      flex: 1,
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'center',
      alignContent: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.lg,
    },
    tile: {
      borderRadius: radius.lg,
      backgroundColor: colors.surfaceRaised,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
    },
    tileVideo: {backgroundColor: '#15151C', borderColor: 'rgba(255,255,255,0.18)'},
    tileDim: {opacity: 0.6},
    tileCenter: {flex: 1, alignItems: 'center', justifyContent: 'center'},
    label: {
      position: 'absolute',
      left: spacing.sm,
      bottom: spacing.sm,
      maxWidth: '90%',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 10,
      height: 24,
      borderRadius: 12,
      backgroundColor: 'rgba(0,0,0,0.5)',
    },
    labelText: {color: '#FFFFFF'},
    center: {flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.xl, gap: spacing.xs},
    stage: {width: 230, height: 230, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.lg},
    ring: {
      position: 'absolute',
      width: 148,
      height: 148,
      borderRadius: 74,
      borderWidth: 1.5,
      borderColor: colors.primary,
    },
    name: {maxWidth: '90%'},
    sub: {marginTop: spacing.sm, maxWidth: 280},
    controls: {alignItems: 'center', gap: spacing.lg, paddingTop: spacing.lg},
    row: {flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'center', gap: spacing.md},
    endRow: {alignItems: 'center'},
    pair: {flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'center', gap: 64},
  }),
);
