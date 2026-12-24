import {create} from 'zustand';
import naclUtil from 'tweetnacl-util';
import nacl from 'tweetnacl';
import {getJSON, setJSON} from '@/services/storage';
import {validTime} from '@/services/schedule';
import {canSendTo, useChatStore} from './chatStore';
import type {ConversationKind, ReplyPreview} from '@/types';

/**
 * Messages written now and sent later. They wait here, on this phone, and go out while Pulse is running:
 * one that came due while Pulse was closed goes out as soon as it opens again.
 */
export type Scheduled = {
  id: string;
  conversationId: string;
  kind: ConversationKind;
  text: string;
  reply?: ReplyPreview;
  at: number;
  /** It came due but could not go (the chat is not connected any more): it waits for the person to decide. */
  stuck?: boolean;
};

const KEY = 'chat.scheduled'; // "chat." prefix => encrypted at rest
export const MAX_SCHEDULED = 30;
const CHECK_EVERY_MS = 15_000;

type State = {
  items: Scheduled[];
  hydrated: boolean;
  init: () => void;
  add: (item: Omit<Scheduled, 'id' | 'stuck'>) => Scheduled | null;
  remove: (id: string) => void;
  retime: (id: string, at: number) => boolean;
  sendNow: (id: string) => void;
  /** Send everything that is due. */
  runDue: () => void;
};

const newId = () => naclUtil.encodeBase64(nacl.randomBytes(8)).replace(/[+/=]/g, 'x');
let timer: ReturnType<typeof setInterval> | null = null;

export const useScheduleStore = create<State>((set, get) => {
  const save = (items: Scheduled[]) => {
    set({items});
    setJSON(KEY, items);
  };

  const dispatch = (item: Scheduled): boolean => {
    if (!canSendTo(item.conversationId, item.kind)) {
      return false;
    }
    void useChatStore.getState().sendText(item.conversationId, item.kind, item.text, item.reply);
    return true;
  };

  return {
    items: [],
    hydrated: false,

    init: () => {
      if (!get().hydrated) {
        set({items: getJSON<Scheduled[]>(KEY, []), hydrated: true});
      }
      if (!timer) {
        timer = setInterval(() => get().runDue(), CHECK_EVERY_MS);
      }
      get().runDue();
    },

    add: item => {
      const items = get().items;
      if (items.length >= MAX_SCHEDULED || !item.text.trim() || !validTime(item.at)) {
        return null;
      }
      const made: Scheduled = {...item, id: newId()};
      save([...items, made].sort((a, b) => a.at - b.at));
      return made;
    },

    remove: id => save(get().items.filter(x => x.id !== id)),

    retime: (id, at) => {
      if (!validTime(at)) {
        return false;
      }
      save(
        get()
          .items.map(x => (x.id === id ? {...x, at, stuck: undefined} : x))
          .sort((a, b) => a.at - b.at),
      );
      return true;
    },

    sendNow: id => {
      const item = get().items.find(x => x.id === id);
      if (!item) {
        return;
      }
      if (dispatch(item)) {
        save(get().items.filter(x => x.id !== id));
      } else {
        save(get().items.map(x => (x.id === id ? {...x, stuck: true} : x)));
      }
    },

    runDue: () => {
      const now = Date.now();
      const due = get().items.filter(x => x.at <= now && !x.stuck);
      if (due.length === 0) {
        return;
      }
      const sent = new Set<string>();
      const stuck = new Set<string>();
      for (const item of due) {
        (dispatch(item) ? sent : stuck).add(item.id);
      }
      save(
        get()
          .items.filter(x => !sent.has(x.id))
          .map(x => (stuck.has(x.id) ? {...x, stuck: true} : x)),
      );
    },
  };
});

/** The waiting messages of one chat, soonest first. */
export const scheduledFor = (items: Scheduled[], conversationId: string): Scheduled[] =>
  items.filter(x => x.conversationId === conversationId);
