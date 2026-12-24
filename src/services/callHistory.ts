import type {CallEntry} from '@/store/callLogStore';
import {formatDuration} from '@/services/mediaFiles';
import {colors} from '@/theme/theme';

/** Pure helpers for the Calls tab and the Call details page: filtering, searching, grouping and wording. */
export type CallFilter = 'all' | 'missed' | 'incoming' | 'outgoing' | 'video' | 'group';

export const isMissed = (c: CallEntry): boolean => c.direction === 'incoming' && c.outcome === 'missed';

export function matchesFilter(c: CallEntry, f: CallFilter): boolean {
  switch (f) {
    case 'missed':
      return isMissed(c);
    case 'incoming':
      return c.direction === 'incoming';
    case 'outgoing':
      return c.direction === 'outgoing';
    case 'video':
      return c.video;
    case 'group':
      return !!c.group;
    default:
      return true;
  }
}

export const filterCalls = (calls: CallEntry[], f: CallFilter): CallEntry[] =>
  f === 'all' ? calls : calls.filter(c => matchesFilter(c, f));

/** The words a call can be found by, besides the person's name: "missed", "video", "group", "internet"... */
export function typeWords(c: CallEntry): string {
  const outcome = c.outcome === 'no-answer' ? 'no answer' : c.outcome;
  return [
    c.direction,
    outcome,
    c.video ? 'video' : 'voice',
    c.group ? 'group' : '',
    c.via === 'internet' ? 'internet' : 'mesh',
  ]
    .filter(Boolean)
    .join(' ');
}

/** Every word typed must be found in the person's text or the call's type words ("missed video" = missed AND video). */
export function searchCalls(calls: CallEntry[], query: string, textOf: (c: CallEntry) => string): CallEntry[] {
  const words = query
    .toLowerCase()
    .split(/\s+/)
    .map(w => w.replace(/^[@#]+/, ''))
    .filter(Boolean);
  if (words.length === 0) {
    return calls;
  }
  return calls.filter(c => {
    const hay = `${textOf(c)} ${typeWords(c)}`.toLowerCase();
    return words.every(w => hay.includes(w));
  });
}

/** One row of the Calls list: a run of calls with the same person that went the same way, newest first. */
export type CallRow = {id: string; latest: CallEntry; entries: CallEntry[]};

const sameRun = (a: CallEntry, b: CallEntry): boolean =>
  a.peerKey === b.peerKey && !!a.group === !!b.group && a.direction === b.direction && isMissed(a) === isMissed(b);

/** Repeated calls in a row with the same person become one row ("Anna (3)"). Expects newest first. */
export function groupConsecutive(calls: CallEntry[]): CallRow[] {
  const rows: CallRow[] = [];
  for (const c of calls) {
    const last = rows[rows.length - 1];
    if (last && sameRun(last.latest, c)) {
      last.entries.push(c);
    } else {
      rows.push({id: c.id, latest: c, entries: [c]});
    }
  }
  return rows;
}

/** Every call with one person (or one group), newest first. */
export const callsWith = (calls: CallEntry[], peerKey: string, group: boolean): CallEntry[] =>
  calls.filter(c => c.peerKey === peerKey && !!c.group === group);

const pad2 = (n: number) => String(n).padStart(2, '0');
const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const daysBetween = (a: Date, b: Date) => Math.round((startOfDay(b) - startOfDay(a)) / 86_400_000);

export const clockTime = (at: number): string => {
  const d = new Date(at);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

/** When, for a list row: the time today, "Yesterday", the weekday this week, otherwise the date. */
export function rowTime(at: number, now: number): string {
  const d = new Date(at);
  const n = new Date(now);
  if (now - at < 60_000 && now >= at) {
    return 'Just now';
  }
  const diff = daysBetween(d, n);
  if (diff <= 0) {
    return clockTime(at);
  }
  if (diff === 1) {
    return 'Yesterday';
  }
  if (diff < 7) {
    return d.toLocaleDateString(undefined, {weekday: 'long'});
  }
  return d.toLocaleDateString(
    undefined,
    d.getFullYear() === n.getFullYear()
      ? {day: 'numeric', month: 'short'}
      : {day: 'numeric', month: 'short', year: 'numeric'},
  );
}

/** A day's heading on the details page. */
export function dayTitle(at: number, now: number): string {
  const d = new Date(at);
  const n = new Date(now);
  const diff = daysBetween(d, n);
  if (diff <= 0) {
    return 'Today';
  }
  if (diff === 1) {
    return 'Yesterday';
  }
  return d.toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...(d.getFullYear() === n.getFullYear() ? {} : {year: 'numeric'}),
  });
}

export type CallDay = {title: string; entries: CallEntry[]};

/** Splits a newest-first list into days, keeping the order. */
export function groupByDay(entries: CallEntry[], now: number): CallDay[] {
  const days: CallDay[] = [];
  let lastAt: Date | null = null;
  for (const c of entries) {
    const d = new Date(c.at);
    if (lastAt && sameDay(lastAt, d)) {
      days[days.length - 1].entries.push(c);
    } else {
      days.push({title: dayTitle(c.at, now), entries: [c]});
      lastAt = d;
    }
  }
  return days;
}

/** Total time spent talking in answered calls. */
export const talkTime = (entries: CallEntry[]): number =>
  entries.reduce((sum, c) => (c.outcome === 'answered' ? sum + Math.max(0, c.durationMs) : sum), 0);

export function formatTalk(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) {
    return `${s} sec`;
  }
  const m = Math.floor(s / 60);
  if (m < 60) {
    return s % 60 ? `${m} min ${s % 60} sec` : `${m} min`;
  }
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}

/** "5 calls · 12 min talk time" */
export function summaryLine(entries: CallEntry[]): string {
  const n = `${entries.length} ${entries.length === 1 ? 'call' : 'calls'}`;
  const talk = talkTime(entries);
  return talk > 0 ? `${n} · ${formatTalk(talk)} talk time` : n;
}

/** The short line under a name in the Calls list. */
export function callSummary(c: CallEntry): string {
  switch (c.outcome) {
    case 'answered':
      return `${c.direction === 'incoming' ? 'Incoming' : 'Outgoing'} · ${formatDuration(c.durationMs)}`;
    case 'missed':
      return 'Missed';
    case 'declined':
      return c.direction === 'incoming' ? 'You declined' : 'Declined';
    case 'no-answer':
      return 'No answer';
    case 'busy':
      return 'Busy';
    default:
      return `${c.video ? 'Video' : 'Voice'} call failed`;
  }
}

/** The title of one call on the details page: "Missed video call", "Outgoing group voice call". */
export function callTitle(c: CallEntry): string {
  const kind = `${c.group ? 'group ' : ''}${c.video ? 'video' : 'voice'} call`;
  switch (c.outcome) {
    case 'answered':
      return `${c.direction === 'incoming' ? 'Incoming' : 'Outgoing'} ${kind}`;
    case 'missed':
      return `Missed ${kind}`;
    case 'declined':
      return `Declined ${kind}`;
    case 'no-answer':
      return `Unanswered ${kind}`;
    case 'busy':
      return `Busy ${kind}`;
    default:
      return `Failed ${kind}`;
  }
}

/** How a call looks: missed (red), incoming, outgoing, or one that never connected (grey). */
export function callTone(c: CallEntry): 'missed' | 'incoming' | 'outgoing' | 'failed' {
  if (isMissed(c)) {
    return 'missed';
  }
  if (c.outcome !== 'answered') {
    return 'failed';
  }
  return c.direction;
}

/** The theme colour of a call's arrow and title: red for missed, green incoming, accent outgoing, grey if it never connected. */
export function toneColor(c: CallEntry): string {
  switch (callTone(c)) {
    case 'missed':
      return colors.dangerBright;
    case 'incoming':
      return colors.success;
    case 'outgoing':
      return colors.primaryBright;
    default:
      return colors.textMuted;
  }
}
