import {navigationRef} from '@/navigation/ref';
import {useCallStore} from '@/store/callStore';
import {usePeersStore} from '@/store/peersStore';
import {useSettingsStore} from '@/store/settingsStore';
import {useNetStore} from './netStore';
import {useInternetCallStore} from './internetCall';
import {groupCallBusy, useGroupCallStore, groupCallMax} from './groupCall';
import {alertDialog} from '@/components/Dialog';

/**
 * One "call" button for everything. With the internet available, every call (voice or video, near or far) is a proper
 * internet call: clear sound, and it can ring a phone that has Pulse closed. With no internet, a voice call to someone in
 * Bluetooth/Wi-Fi range uses the offline call. Video always needs the internet.
 */
export function placeCall(peerKey: string, name: string, video = false): void {
  if (groupCallBusy()) {
    alertDialog('You are in a call', 'Leave the group call first to start another one.');
    return;
  }
  const nearby = usePeersStore.getState().isOnline(peerKey);
  const mode = useSettingsStore.getState().app.internetMode;
  const internetReady = mode !== 'off' && useNetStore.getState().relays > 0;
  if (!video && nearby && !internetReady) {
    void useCallStore.getState().start(peerKey, name);
    return;
  }
  if (mode === 'off') {
    alertDialog(
      'Internet is off',
      nearby
        ? 'Video calls need the internet. Turn it on in Settings → Internet.'
        : `${name} is not nearby. Turn the internet on in Settings → Internet to call them from anywhere.`,
    );
    return;
  }
  if (!internetReady) {
    alertDialog('Not connected yet', 'Pulse is still connecting to the internet. Try again in a moment.');
    return;
  }
  void useInternetCallStore.getState().start(peerKey, name, video);
  if (navigationRef.isReady()) {
    navigationRef.navigate('InternetCall');
  }
}

/**
 * Start a call with the whole group (voice or video), or join the one that is already going on in it. Group calls always use
 * the internet (everybody connects straight to everybody else).
 */
export function placeGroupCall(gid: string, video = false): void {
  if (groupCallBusy()) {
    if (navigationRef.isReady()) {
      navigationRef.navigate('GroupCall');
    }
    return;
  }
  if (useInternetCallStore.getState().phase !== 'idle' || useCallStore.getState().phase !== 'idle') {
    alertDialog('You are in a call', 'Finish your current call first.');
    return;
  }
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const group = require('@/store/groupsStore').useGroupsStore.getState().get(gid);
  const me = require('@/services/identity').getIdentity().publicKey;
  if (!group || !group.joined.some((k: string) => k !== me)) {
    alertDialog('Nobody to call yet', 'The other members have not joined this group yet.');
    return;
  }
  const mode = useSettingsStore.getState().app.internetMode;
  if (mode === 'off') {
    alertDialog('Internet is off', 'Group calls need the internet. Turn it on in Settings → Internet.');
    return;
  }
  if (useNetStore.getState().relays <= 0) {
    alertDialog('Not connected yet', 'Pulse is still connecting to the internet. Try again in a moment.');
    return;
  }
  const open = useGroupCallStore.getState().open[gid];
  const live = open && Date.now() - open.seenAt < 60_000;
  void (live ? useGroupCallStore.getState().join(gid) : useGroupCallStore.getState().start(gid, video)).then(ok => {
    if (!ok && live && open) {
      alertDialog('Can’t join', `This call already has ${groupCallMax(open.video)} people.`);
    }
  });
  if (navigationRef.isReady()) {
    navigationRef.navigate('GroupCall');
  }
}
