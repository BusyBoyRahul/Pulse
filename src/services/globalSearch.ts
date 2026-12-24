import type {ChatMessage} from '@/types';
import {stripFormatting} from '@/services/richText';

/**
 * Search across every chat at once: chat names, message text, captions, file names, poll questions and shared
 * contacts. Pure functions only (no stores, no storage), so it is easy to test and cheap to run on every pause in
 * typing. Words are matched without caring about capitals or accents, and every word must be found (AND).
 */

/** A chat that can be searched. The screen passes the chats it is allowed to show (locked chats left out). */
export type SearchChat = {
  id: string;
  kind: 'direct' | 'group';
  title: string;
  avatar?: string;
  /** Secret chats: the name is searchable, what was said never is. */
  secret: boolean;
  self: boolean;
  /** When the chat last had something in it. */
  last: number;
};

export type SearchFilter = 'all' | 'chats' | 'messages' | 'files' | 'photos' | 'links' | 'starred';
export type SearchFrom = 'any' | 'me' | 'others';
/** Where a message result is listed. Photos include videos. */
export type HitKind = 'message' | 'file' | 'photo';

export type MessageHit = {
  kind: HitKind;
  chat: SearchChat;
  msg: ChatMessage;
  /** A short piece of the message around the first match, ready to show (marks removed, one line). */
  snippet: string;
};

export type GlobalSearchResult = {
  /** The words that were searched (folded), for highlighting. */
  terms: string[];
  chats: SearchChat[];
  messages: MessageHit[];
  files: MessageHit[];
  photos: MessageHit[];
  /** Which lists were cut short by the limit. */
  more: {chats: boolean; messages: boolean; files: boolean; photos: boolean};
};

export type Segment = {text: string; hit: boolean};

const MAX_TERMS = 6;
/** No field is read past this many characters, so one huge message cannot slow the search down. */
const MAX_FIELD = 2000;
const SNIPPET_LEN = 110;
export const DEFAULT_LIMIT = 100;

const NON_ASCII = /[^\x00-\x7f]/;
const ACCENTS = /[̀-ͯ]/g;
const URL_RE = /\bhttps?:\/\/[^\s<>"']+/i;
const MARKUP = /[*_~`|]/;

/** Lower case with accents removed ("Café" -> "cafe"). Plain English text skips the slower accent step. */
export function fold(s: string): string {
  const t = s.toLowerCase();
  if (!NON_ASCII.test(t)) {
    return t;
  }
  try {
    return t.normalize('NFD').replace(ACCENTS, '');
  } catch {
    return t;
  }
}

/** The words of a search box: folded, no repeats, at most six. */
export function searchTerms(query: string): string[] {
  const out: string[] = [];
  for (const w of fold(query).split(/\s+/)) {
    if (w && !out.includes(w)) {
      out.push(w);
    }
  }
  return out.slice(0, MAX_TERMS);
}

const cap = (s: string) => (s.length > MAX_FIELD ? s.slice(0, MAX_FIELD) : s);

/** Everything about a message that people can search for, as separate fields. Photos and thumbnails are never read. */
function fieldsOf(m: ChatMessage): string[] {
  const out: string[] = [];
  if (m.text) {
    const t = cap(m.text);
    // Spoilers are dots here, as in the chat, so hidden words cannot be found by searching.
    out.push(MARKUP.test(t) ? stripFormatting(t) : t);
  }
  if (m.caption) {
    out.push(cap(m.caption));
  }
  if (m.file && m.file.kind !== 'voice' && m.file.name) {
    out.push(cap(m.file.name));
  }
  if (m.poll) {
    out.push(cap(`${m.poll.question} · ${m.poll.options.join(' · ')}`));
  }
  if (m.contact?.name) {
    out.push(cap(m.contact.name));
  }
  return out;
}

// What was searched in each message, folded, kept so the next keystroke does not have to do it all again. A message
// that is edited is a new object, so it simply gets a new entry.
const haystacks = new WeakMap<ChatMessage, string>();

function haystackOf(m: ChatMessage): string {
  let h = haystacks.get(m);
  if (h === undefined) {
    h = fold(fieldsOf(m).join('\n'));
    haystacks.set(m, h);
  }
  return h;
}

const hasAll = (h: string, terms: string[]) => {
  for (let i = 0; i < terms.length; i++) {
    if (h.indexOf(terms[i]) === -1) {
      return false;
    }
  }
  return true;
};

const hasLink = (m: ChatMessage) => (!!m.text && URL_RE.test(m.text)) || (!!m.caption && URL_RE.test(m.caption));

function categoryOf(m: ChatMessage): HitKind {
  if (m.type === 'image') {
    return m.media === 'sticker' ? 'message' : 'photo'; // a sticker is not a photo
  }
  if (m.type === 'file') {
    return m.file?.kind === 'video' ? 'photo' : 'file';
  }
  return 'message';
}

function passes(m: ChatMessage, cat: HitKind, filter: SearchFilter): boolean {
  switch (filter) {
    case 'files':
      return cat === 'file';
    case 'photos':
      return cat === 'photo';
    case 'messages':
      return cat === 'message' || !!m.caption;
    case 'links':
      return hasLink(m);
    case 'starred':
      return !!m.starred;
    default:
      return true;
  }
}

/** Files, photos, links and starred messages can be listed without typing anything; the rest need a word. */
export const canBrowse = (filter: SearchFilter) =>
  filter === 'files' || filter === 'photos' || filter === 'links' || filter === 'starred';

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

/** The piece of a message to show: the field the words were found in, cut to a short line around the first match. */
function snippetOf(m: ChatMessage, terms: string[]): string {
  const fields = fieldsOf(m).map(oneLine).filter(Boolean);
  if (fields.length === 0) {
    return '';
  }
  let text = fields[0];
  let at = -1;
  if (terms.length > 0) {
    for (const f of fields) {
      const folded = fold(f);
      if (folded.length !== f.length) {
        continue; // positions would not line up with the shown text
      }
      const i = firstIndex(folded, terms);
      if (i >= 0) {
        text = f;
        at = i;
        break;
      }
    }
  }
  if (text.length <= SNIPPET_LEN) {
    return text;
  }
  const start = at > 30 ? at - 30 : 0;
  const end = start + SNIPPET_LEN;
  return (start > 0 ? '…' : '') + text.slice(start, end).trim() + (end < text.length ? '…' : '');
}

function firstIndex(folded: string, terms: string[]): number {
  let best = -1;
  for (const t of terms) {
    const i = folded.indexOf(t);
    if (i >= 0 && (best < 0 || i < best)) {
      best = i;
    }
  }
  return best;
}

/** Split a line into plain and matched parts, so the matched words can be drawn bold. */
export function highlight(text: string, terms: string[]): Segment[] {
  const folded = fold(text);
  if (terms.length === 0 || folded.length !== text.length) {
    return [{text, hit: false}];
  }
  const ranges: [number, number][] = [];
  for (const t of terms) {
    let i = folded.indexOf(t);
    while (i >= 0) {
      ranges.push([i, i + t.length]);
      i = folded.indexOf(t, i + t.length);
    }
  }
  if (ranges.length === 0) {
    return [{text, hit: false}];
  }
  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged: [number, number][] = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) {
      last[1] = Math.max(last[1], r[1]);
    } else {
      merged.push([r[0], r[1]]);
    }
  }
  const out: Segment[] = [];
  let pos = 0;
  for (const [a, b] of merged) {
    if (a > pos) {
      out.push({text: text.slice(pos, a), hit: false});
    }
    out.push({text: text.slice(a, b), hit: true});
    pos = b;
  }
  if (pos < text.length) {
    out.push({text: text.slice(pos), hit: false});
  }
  return out;
}

const EMPTY: GlobalSearchResult = {
  terms: [],
  chats: [],
  messages: [],
  files: [],
  photos: [],
  more: {chats: false, messages: false, files: false, photos: false},
};

export function globalSearch(input: {
  query: string;
  filter: SearchFilter;
  from?: SearchFrom;
  chats: SearchChat[];
  byConversation: Record<string, ChatMessage[]>;
  /** The most results listed in each group. */
  limit?: number;
  now?: number;
}): GlobalSearchResult {
  const {filter, chats, byConversation} = input;
  const from = input.from ?? 'any';
  const limit = input.limit ?? DEFAULT_LIMIT;
  const now = input.now ?? Date.now();
  const terms = searchTerms(input.query);
  if (terms.length === 0 && !canBrowse(filter)) {
    return EMPTY;
  }

  // Chat names. They have no sender, so "from me / from others" leaves them out.
  let chatHits: SearchChat[] = [];
  if ((filter === 'all' || filter === 'chats') && from === 'any') {
    chatHits = chats.filter(c => hasAll(fold(c.title), terms)).sort((a, b) => b.last - a.last);
  }

  const lists: Record<HitKind, MessageHit[]> = {message: [], file: [], photo: []};
  const counts: Record<HitKind, number> = {message: 0, file: 0, photo: 0};
  if (filter !== 'chats') {
    for (const chat of chats) {
      // Secret chats never show what was said, not even here.
      const list = chat.secret ? undefined : byConversation[chat.id];
      if (!list) {
        continue;
      }
      // Newest first: only the newest `limit` of each group in one chat can ever reach the top of the final list.
      const kept: Record<HitKind, number> = {message: 0, file: 0, photo: 0};
      for (let i = list.length - 1; i >= 0; i--) {
        const m = list[i];
        // Gone already (disappearing), or a view-once photo (it is not meant to be kept or listed).
        if ((m.expiresAt && m.expiresAt <= now && !m.starred) || m.viewOnce) {
          continue;
        }
        if (from !== 'any' && m.mine !== (from === 'me')) {
          continue;
        }
        const cat = categoryOf(m);
        if (!passes(m, cat, filter)) {
          continue;
        }
        if (terms.length > 0 && !hasAll(haystackOf(m), terms)) {
          continue;
        }
        const section: HitKind = filter === 'all' || filter === 'files' || filter === 'photos' ? cat : 'message';
        counts[section]++;
        if (kept[section] < limit) {
          kept[section]++;
          lists[section].push({kind: section, chat, msg: m, snippet: snippetOf(m, terms)});
        }
      }
    }
  }
  const newest = (a: MessageHit, b: MessageHit) => b.msg.timestamp - a.msg.timestamp;
  const top = (k: HitKind) => lists[k].sort(newest).slice(0, limit);
  return {
    terms,
    chats: chatHits.slice(0, limit),
    messages: top('message'),
    files: top('file'),
    photos: top('photo'),
    more: {
      chats: chatHits.length > limit,
      messages: counts.message > limit,
      files: counts.file > limit,
      photos: counts.photo > limit,
    },
  };
}

/**
 * Prepares the search for every message ahead of time, a little at a time, so the first word typed is as quick as the
 * rest. Call `step` until it returns true.
 */
export function createIndexWarmer(chats: SearchChat[], byConversation: Record<string, ChatMessage[]>) {
  let c = 0;
  let i = 0;
  return {
    step(count: number): boolean {
      let left = count;
      while (c < chats.length && left > 0) {
        const chat = chats[c];
        const list = chat.secret ? undefined : byConversation[chat.id];
        if (!list || i >= list.length) {
          c++;
          i = 0;
          continue;
        }
        haystackOf(list[i++]);
        left--;
      }
      return c >= chats.length;
    },
  };
}

export const RECENT_MAX = 10;

/** A new search goes to the top of the recent list (a repeat just moves up). */
export function addRecent(list: string[], q: string): string[] {
  const text = q.trim().replace(/\s+/g, ' ');
  if (!text) {
    return list;
  }
  const key = fold(text);
  return [text, ...list.filter(x => fold(x) !== key)].slice(0, RECENT_MAX);
}

export const removeRecent = (list: string[], q: string): string[] => list.filter(x => x !== q);
