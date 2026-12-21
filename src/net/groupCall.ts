import {create} from 'zustand';
import {Signaling, randomId} from './signaling';
import type {CallPeer, IceServer, Media, Rtc} from './rtcLinks';

/**
 * Voice and video calls inside a group, over the internet (WebRTC).
 *
 * Everybody in the call is connected straight to everybody else (a mesh), so there is no server in the middle and the sound and
 * pictures are encrypted end to end by WebRTC itself. The set-up notes (ring, join, offer, answer, leave) travel as private
 * notes through the public relays, exactly like a one-to-one call, and only members of the group can send or take them.
 *
 * How it goes:
 *  - Someone starts the call: the other members get a ring (`gc-ring`), and the starter keeps telling the group the call is
 *    still going (`gc-beat`, every 20 s), so a member who was offline or missed the ring still sees "Join call" in the chat.
 *  - Someone joins: they tell everyone (`gc-join`); each person already in the call answers "I am here" (`gc-here`), and the
 *    NEWCOMER opens a connection to each of them (`gc-offer` / `gc-answer`). So every pair connects exactly once.
 *  - Someone leaves (`gc-leave`): the others close that connection. When the last other person is gone, the call ends.
 *
 * A mesh sends everybody's sound and pictures to everybody, so the size is limited: 6 people for voice, 4 for video.
 */
export type GroupCallPhase = 'idle' | 'incoming' | 'outgoing' | 'active' | 'ended';

export const GROUP_VOICE_MAX = 6;
export const GROUP_VIDEO_MAX = 4;
export const groupCallMax = (video: boolean): number => (video ? GROUP_VIDEO_MAX : GROUP_VOICE_MAX);

/** One other person in the call: connecting, or connected (with their picture and sound once it arrives). */
export type Tile = {state: 'connecting' | 'connected'; media: Media | null};

/** A call that is going on in a group right now, as far as this phone has heard. */
export type OpenCall = {cid: string; video: boolean; starter: string; startedAt: number; seenAt: number; who: string[]};

type State = {
  phase: GroupCallPhase;
  gid: string | null;
  groupName: string;
  cid: string | null;
  video: boolean;
  /** Who rang (while it rings). */
  starter: string | null;
  muted: boolean;
  cameraOff: boolean;
  speaker: boolean;
  startedAt: number | null;
  local: Media | null;
  /** The other people in the call, in the order they connected. */
  order: string[];
  tiles: Record<string, Tile>;
  endedReason: string | null;
  /** Calls going on in my groups (also the ones I am not in): the chat shows "Join call". */
  open: Record<string, OpenCall>;

  start: (gid: string, video: boolean) => Promise<boolean>;
  /** Answer the ring, or join the call that is going on in this group. */
  join: (gid?: string) => Promise<boolean>;
  decline: () => void;
  end: () => void;
  toggleMute: () => void;
  toggleCamera: () => void;
  flipCamera: () => void;
  toggleSpeaker: () => void;
  reset: () => void;
};

export type GroupCallDeps = {
  sig: Signaling;
  rtc: Rtc;
  me: () => string;
  iceServers: () => IceServer[];
  /** The people who have joined this group (null if I am not in it). */
  membersOf: (gid: string) => string[] | null;
  groupName: (gid: string) => string;
  nameOf: (key: string) => string;
  /** Another call (one-to-one or nearby) is going on, so I cannot be rung. */
  busy: () => boolean;
  /** Only people I have not blocked may ring me. */
  blocked?: (key: string) => boolean;
  onIncoming?: (gid: string, groupName: string, video: boolean) => void;
  onRingStop?: () => void;
  setSpeaker?: (on: boolean) => void;
  audioOn?: (speaker: boolean) => void;
  audioOff?: () => void;
};

const RING_MS = 45_000;
const BEAT_MS = 20_000;
/** A call that nobody has said a word about for this long is taken to be over. */
const OPEN_TTL_MS = 60_000;
const CONNECT_MS = 25_000;
const FRESH_MS = 40_000;

let deps: GroupCallDeps | null = null;
let offSignal: (() => void) | null = null;
let ringTimer: ReturnType<typeof setTimeout> | null = null;
let beatTimer: ReturnType<typeof setInterval> | null = null;
const peers = new Map<string, {peer: CallPeer; initiator: boolean; timer: ReturnType<typeof setTimeout> | null}>();
let everConnected = false;

const idle = {
  phase: 'idle' as GroupCallPhase,
  gid: null,
  groupName: '',
  cid: null,
  video: false,
  starter: null,
  muted: false,
  cameraOff: false,
  startedAt: null,
  local: null,
  order: [] as string[],
  tiles: {} as Record<string, Tile>,
  endedReason: null,
};

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export const useGroupCallStore = create<State>((set, get) => {
  const others = (gid: string): string[] => {
    const d = deps;
    const all = d?.membersOf(gid);
    return d && all ? all.filter(k => k !== d.me()) : [];
  };
  const sendAll = (gid: string, payload: Record<string, unknown>) => {
    others(gid).forEach(k => deps?.sig.send(k, {gid, ...payload}));
  };

  const stopTimers = () => {
    if (ringTimer) {
      clearTimeout(ringTimer);
      ringTimer = null;
    }
    if (beatTimer) {
      clearInterval(beatTimer);
      beatTimer = null;
    }
  };

  const closePeer = (key: string) => {
    const p = peers.get(key);
    if (!p) {
      return;
    }
    if (p.timer) {
      clearTimeout(p.timer);
    }
    peers.delete(key);
    try {
      p.peer.close();
    } catch {
      /* closing */
    }
  };

  const setOpen = (gid: string, fn: (cur: OpenCall | undefined) => OpenCall | null) => {
    const open = {...get().open};
    const next = fn(open[gid]);
    if (next) {
      open[gid] = next;
    } else {
      delete open[gid];
    }
    set({open});
  };

  /** Remember that this call is (still) going on in the group, and who is in it. */
  const noteOpen = (gid: string, cid: string, who: string, video: boolean, startedAt: number, starter: string) => {
    setOpen(gid, cur => {
      const base: OpenCall = cur && cur.cid === cid ? cur : {cid, video, starter, startedAt, seenAt: 0, who: []};
      return {...base, seenAt: Date.now(), who: base.who.includes(who) ? base.who : [...base.who, who]};
    });
  };

  const forget = (gid: string, cid: string, who: string) => {
    setOpen(gid, cur => {
      if (!cur || cur.cid !== cid) {
        return cur ?? null;
      }
      const left = cur.who.filter(k => k !== who);
      return left.length ? {...cur, who: left} : null;
    });
  };

  /** Everything torn down; shows why for a moment. */
  const finish = (reason: string | null, sendLeave: boolean) => {
    const d = deps;
    const s = get();
    stopTimers();
    if (sendLeave && d && s.gid && s.cid && (s.phase === 'outgoing' || s.phase === 'active')) {
      sendAll(s.gid, {t: 'gc-leave', cid: s.cid});
      forget(s.gid, s.cid, d.me());
    }
    for (const k of [...peers.keys()]) {
      closePeer(k);
    }
    s.local?.stop();
    d?.onRingStop?.();
    d?.audioOff?.();
    everConnected = false;
    if (s.phase === 'idle') {
      return;
    }
    set({phase: 'ended', endedReason: reason, local: null, tiles: {}, order: []});
    setTimeout(() => {
      if (get().phase === 'ended') {
        set({...idle, speaker: get().speaker});
      }
    }, 1800);
  };

  const startBeat = () => {
    if (beatTimer) {
      clearInterval(beatTimer);
    }
    const beat = () => {
      const s = get();
      if (s.gid && s.cid && (s.phase === 'outgoing' || s.phase === 'active')) {
        // The time the call BEGAN (not now), so somebody who hears about a long-running call just sees "Join call" instead of a ring.
        const began = s.open[s.gid]?.startedAt ?? Date.now();
        sendAll(s.gid, {t: 'gc-beat', cid: s.cid, video: s.video, st: began, by: s.starter ?? deps?.me()});
        if (deps) {
          noteOpen(s.gid, s.cid, deps.me(), s.video, began, s.starter ?? deps.me());
        }
      }
    };
    beatTimer = setInterval(beat, BEAT_MS);
  };

  /** I am in: set up the microphone (and camera), then tell the group. */
  const enter = async (
    gid: string,
    cid: string,
    video: boolean,
    mode: 'outgoing' | 'active',
    starter: string,
  ): Promise<boolean> => {
    const d = deps;
    if (!d || !d.rtc.getMedia || !d.rtc.createCallPeer) {
      return false;
    }
    everConnected = false;
    set({
      ...idle,
      phase: mode,
      gid,
      cid,
      video,
      starter,
      groupName: d.groupName(gid),
      speaker: video,
      startedAt: mode === 'active' ? Date.now() : null,
      endedReason: null,
    });
    try {
      const local = await d.rtc.getMedia(video);
      if (get().cid !== cid || (get().phase !== 'outgoing' && get().phase !== 'active')) {
        local.stop();
        return false;
      }
      set({local});
      d.audioOn?.(video);
      d.setSpeaker?.(video);
      return true;
    } catch (e) {
      finish(
        e instanceof Error && e.message === 'permission' ? 'microphone not allowed' : 'could not start the call',
        false,
      );
      return false;
    }
  };

  return {
    ...idle,
    speaker: false,
    open: {},

    start: async (gid, video) => {
      const d = deps;
      if (!d || get().phase !== 'idle' || d.busy() || others(gid).length === 0) {
        return false;
      }
      const cid = randomId();
      const ok = await enter(gid, cid, video, 'outgoing', d.me());
      if (!ok) {
        return false;
      }
      const st = Date.now();
      noteOpen(gid, cid, d.me(), video, st, d.me());
      sendAll(gid, {t: 'gc-ring', cid, video, st});
      ringTimer = setTimeout(() => {
        if (get().phase === 'outgoing') {
          finish('no answer', true);
        }
      }, RING_MS);
      startBeat();
      return true;
    },

    join: async gidArg => {
      const d = deps;
      const s = get();
      if (!d) {
        return false;
      }
      let gid: string;
      let cid: string;
      let video: boolean;
      let starter: string;
      if (s.phase === 'incoming' && s.gid && s.cid) {
        gid = s.gid;
        cid = s.cid;
        video = s.video;
        starter = s.starter ?? '';
        d.onRingStop?.();
        if (ringTimer) {
          clearTimeout(ringTimer);
          ringTimer = null;
        }
      } else {
        const oc = gidArg ? s.open[gidArg] : undefined;
        if (s.phase !== 'idle' || !gidArg || !oc || Date.now() - oc.seenAt > OPEN_TTL_MS || d.busy()) {
          return false;
        }
        gid = gidArg;
        cid = oc.cid;
        video = oc.video;
        starter = oc.starter;
      }
      const oc = get().open[gid];
      if (oc && oc.who.filter(k => k !== d.me()).length >= groupCallMax(video)) {
        set({...idle, phase: 'active', gid, cid, video, groupName: d.groupName(gid)});
        finish('the call is full', false);
        return false;
      }
      const ok = await enter(gid, cid, video, 'active', starter);
      if (!ok) {
        return false;
      }
      noteOpen(gid, cid, d.me(), video, oc?.startedAt ?? Date.now(), starter);
      sendAll(gid, {t: 'gc-join', cid});
      startBeat();
      // Nobody answered "I am here": the call is already over.
      ringTimer = setTimeout(() => {
        if (get().phase === 'active' && get().order.length === 0) {
          finish('the call has ended', true);
        }
      }, CONNECT_MS);
      return true;
    },

    decline: () => {
      if (get().phase === 'incoming') {
        finish('declined', false);
      }
    },

    end: () => {
      const s = get();
      if (s.phase === 'idle' || s.phase === 'ended') {
        return;
      }
      finish('ended', true);
    },

    toggleMute: () => {
      const muted = !get().muted;
      get().local?.setMuted(muted);
      set({muted});
    },
    toggleCamera: () => {
      const cameraOff = !get().cameraOff;
      get().local?.setCamera(!cameraOff);
      set({cameraOff});
    },
    flipCamera: () => get().local?.flipCamera(),
    toggleSpeaker: () => {
      const speaker = !get().speaker;
      deps?.setSpeaker?.(speaker);
      set({speaker});
    },
    reset: () => {
      stopTimers();
      for (const k of [...peers.keys()]) {
        closePeer(k);
      }
      set({...idle, speaker: false, open: {}});
    },
  };
});

/** Is this phone in, or being rung for, a group call? (Used so other calls know it is busy.) */
export const groupCallBusy = (): boolean => {
  const p = useGroupCallStore.getState().phase;
  return p === 'incoming' || p === 'outgoing' || p === 'active';
};

function onSignal(from: string, p: Record<string, unknown>) {
  const d = deps;
  const t = str(p.t);
  if (!d || !t.startsWith('gc-')) {
    return;
  }
  const gid = str(p.gid);
  const cid = str(p.cid);
  const members = gid ? d.membersOf(gid) : null;
  // Only members of a group I am in, and not somebody I blocked.
  if (!gid || !cid || !members || !members.includes(from) || from === d.me() || d.blocked?.(from)) {
    return;
  }
  const store = useGroupCallStore;
  const st = store.getState();
  const video = p.video === true;
  const startedAt = typeof p.st === 'number' ? p.st : Date.now();
  const inThis = st.gid === gid && st.cid === cid && (st.phase === 'outgoing' || st.phase === 'active');
  const known = st.open[gid]?.cid === cid;
  const setOpen = (fn: (o: Record<string, OpenCall>) => Record<string, OpenCall>) =>
    store.setState({open: fn(store.getState().open)});
  const note = (who: string, starter: string) =>
    setOpen(o => {
      const cur =
        o[gid] && o[gid].cid === cid ? o[gid] : {cid, video, starter, startedAt, seenAt: 0, who: [] as string[]};
      return {...o, [gid]: {...cur, seenAt: Date.now(), who: cur.who.includes(who) ? cur.who : [...cur.who, who]}};
    });
  const forgetSender = () =>
    setOpen(o => {
      const cur = o[gid];
      if (!cur || cur.cid !== cid) {
        return o;
      }
      const left = cur.who.filter(k => k !== from);
      const next = {...o};
      if (left.length) {
        next[gid] = {...cur, who: left};
      } else {
        delete next[gid];
      }
      return next;
    });

  if (t === 'gc-ring' || t === 'gc-beat') {
    const starter = str(p.by) || from;
    // A beat is about a call that is still going on; a ring about one that has just begun. Either way remember it.
    note(from, t === 'gc-ring' ? from : starter);
    const fresh = Date.now() - startedAt < FRESH_MS;
    if (!known && st.phase === 'idle' && !d.busy() && fresh) {
      // Rings only for a call that has just begun (a beat I hear much later just puts "Join call" in the chat).
      ringFor(gid, cid, from, video);
    }
    return;
  }

  if (t === 'gc-join') {
    note(from, st.open[gid]?.starter ?? from);
    if (inThis) {
      const inCall = st.order.length + 1; // the others I am connected to or connecting to, and me
      if (inCall >= groupCallMax(st.video) && !st.tiles[from]) {
        d.sig.send(from, {t: 'gc-full', gid, cid});
      } else {
        d.sig.send(from, {t: 'gc-here', gid, cid, video: st.video});
      }
    }
    return;
  }

  if (!inThis) {
    if (t === 'gc-leave') {
      forgetSender();
      // Ringing for a call whose starter has hung up already: stop ringing.
      if (st.phase === 'incoming' && st.gid === gid && st.cid === cid && st.starter === from) {
        store.getState().decline();
      }
    }
    return;
  }

  if (t === 'gc-here') {
    note(from, st.starter ?? from);
    void offerFrom(from);
  } else if (t === 'gc-offer' && typeof p.sdp === 'string') {
    note(from, st.starter ?? from);
    void answerOffer(from, p.sdp);
  } else if (t === 'gc-answer' && typeof p.sdp === 'string') {
    const entry = peers.get(from);
    if (entry && entry.initiator) {
      void entry.peer.acceptAnswer(p.sdp).catch(() => dropOne(from));
    }
  } else if (t === 'gc-full') {
    if (store.getState().order.length === 0 && !peers.size) {
      store.getState().end();
      store.setState({endedReason: 'the call is full'});
    }
  } else if (t === 'gc-leave') {
    forgetSender();
    dropOne(from);
    const now = store.getState();
    if (everConnected && now.order.length === 0 && (now.phase === 'active' || now.phase === 'outgoing')) {
      now.end();
      store.setState({endedReason: 'everyone left'});
    }
  }
}

/** Ring for a call (only when nothing else is going on). */
function ringFor(gid: string, cid: string, from: string, video: boolean) {
  const d = deps;
  if (!d) {
    return;
  }
  const name = d.groupName(gid);
  useGroupCallStore.setState({
    ...idle,
    phase: 'incoming',
    gid,
    cid,
    video,
    starter: from,
    groupName: name,
    speaker: video,
    endedReason: null,
  });
  if (ringTimer) {
    clearTimeout(ringTimer);
  }
  ringTimer = setTimeout(() => {
    if (useGroupCallStore.getState().phase === 'incoming') {
      useGroupCallStore.getState().decline();
    }
  }, RING_MS);
  d.onIncoming?.(gid, name, video);
}

function dropOne(key: string) {
  const entry = peers.get(key);
  if (entry?.timer) {
    clearTimeout(entry.timer);
  }
  if (entry) {
    peers.delete(key);
    try {
      entry.peer.close();
    } catch {
      /* closing */
    }
  }
  const s = useGroupCallStore.getState();
  if (s.tiles[key]) {
    const tiles = {...s.tiles};
    delete tiles[key];
    useGroupCallStore.setState({tiles, order: s.order.filter(k => k !== key)});
  }
}

/** Somebody already in the call said "I am here" to my join: I open the connection to them. */
async function offerFrom(key: string) {
  const d = deps;
  const s = useGroupCallStore.getState();
  if (!d || !s.gid || !s.cid || peers.has(key) || !d.rtc.createCallPeer) {
    return;
  }
  const local = s.local;
  if (!local) {
    return;
  }
  const gid = s.gid;
  const cid = s.cid;
  const peer = d.rtc.createCallPeer(d.iceServers());
  registerPeer(key, peer, true);
  peer.attach(local);
  try {
    const sdp = await peer.makeOffer();
    if (peers.get(key)?.peer !== peer) {
      return;
    }
    d.sig.send(key, {t: 'gc-offer', gid, cid, sdp});
  } catch {
    dropOne(key);
  }
}

/** Somebody who has just joined sent me an offer: answer it (when two people join at once, the lower key opens). */
async function answerOffer(key: string, sdp: string) {
  const d = deps;
  const s = useGroupCallStore.getState();
  if (!d || !s.gid || !s.cid || !d.rtc.createCallPeer) {
    return;
  }
  const mine = peers.get(key);
  if (mine) {
    if (mine.initiator && d.me() < key) {
      return; // both of us opened one: mine wins, they will take mine
    }
    dropOne(key);
  }
  const local = s.local;
  if (!local) {
    return;
  }
  const peer = d.rtc.createCallPeer(d.iceServers());
  registerPeer(key, peer, false);
  peer.attach(local);
  try {
    const answer = await peer.acceptOffer(sdp);
    if (peers.get(key)?.peer !== peer) {
      return;
    }
    d.sig.send(key, {t: 'gc-answer', gid: s.gid, cid: s.cid, sdp: answer});
  } catch {
    dropOne(key);
  }
}

/** Keep a new connection to one person, show their tile, and follow it as it connects. */
function registerPeer(key: string, peer: CallPeer, initiator: boolean) {
  const store = useGroupCallStore;
  const timer = setTimeout(() => {
    if (peers.get(key)?.peer === peer && store.getState().tiles[key]?.state === 'connecting') {
      dropOne(key);
      const now = store.getState();
      if (everConnected && now.order.length === 0) {
        now.end();
        store.setState({endedReason: 'everyone left'});
      }
    }
  }, CONNECT_MS);
  peers.set(key, {peer, initiator, timer});
  const s = store.getState();
  store.setState({
    tiles: {...s.tiles, [key]: {state: 'connecting', media: null}},
    order: s.order.includes(key) ? s.order : [...s.order, key],
  });
  peer.onRemote(m => {
    const cur = store.getState();
    if (cur.tiles[key]) {
      store.setState({tiles: {...cur.tiles, [key]: {...cur.tiles[key], media: m}}});
    }
  });
  peer.onState(state => {
    const cur = store.getState();
    if (peers.get(key)?.peer !== peer || (cur.phase !== 'outgoing' && cur.phase !== 'active')) {
      return;
    }
    if (state === 'connected') {
      const entry = peers.get(key);
      if (entry?.timer) {
        clearTimeout(entry.timer);
        entry.timer = null;
      }
      everConnected = true;
      const tile = cur.tiles[key];
      store.setState({
        tiles: {...cur.tiles, [key]: {state: 'connected', media: tile?.media ?? null}},
        ...(cur.phase === 'outgoing' ? {phase: 'active' as GroupCallPhase, startedAt: Date.now()} : {}),
      });
      if (ringTimer) {
        clearTimeout(ringTimer);
        ringTimer = null;
      }
    } else {
      dropOne(key);
      const now = store.getState();
      if (everConnected && now.order.length === 0) {
        now.end();
        store.setState({endedReason: 'everyone left'});
      }
    }
  });
}

/** Connect the group-call engine to the relays and WebRTC. Returns a function that disconnects it. */
export function attachGroupCalls(d: GroupCallDeps): () => void {
  deps = d;
  offSignal?.();
  offSignal = d.sig.onSignal(onSignal);
  return () => {
    offSignal?.();
    offSignal = null;
    deps = null;
  };
}
