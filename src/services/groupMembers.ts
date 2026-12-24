/**
 * What the Group info screen needs to know about each member: a role, whether they are reachable right now, a plain
 * status line, and the order to show them in. Pure, so it is easy to test.
 *
 * "Online" means this phone hears them on the radio (Bluetooth / Wi-Fi, directly or through other phones). Presence is
 * never sent over the internet, so someone who is far away shows their last-seen time instead of a false "offline".
 */

export type MemberInfo = {
  key: string;
  name: string;
  isMe: boolean;
  isAdmin: boolean;
  /** The person who made the group. */
  isOwner: boolean;
  joined: boolean;
  /** Relays between this phone and them while they are in reach, or null when they are not. */
  hops: number | null;
  /** When this phone last heard from them (ms), if ever. */
  seenAt?: number;
};

export type MemberRole = 'owner' | 'admin' | 'member';

export type MemberRow = MemberInfo & {
  role: MemberRole;
  online: boolean;
  status: string;
};

/** "just now", "5 min ago", "3 h ago", "2 days ago". */
export function agoText(ts: number, now: number): string {
  const mins = Math.max(0, Math.round((now - ts) / 60000));
  if (mins < 1) {
    return 'just now';
  }
  if (mins < 60) {
    return `${mins} min ago`;
  }
  const hrs = Math.round(mins / 60);
  if (hrs < 24) {
    return `${hrs} h ago`;
  }
  return `${Math.round(hrs / 24)} days ago`;
}

export function roleOf(m: Pick<MemberInfo, 'isAdmin' | 'isOwner'>): MemberRole {
  return m.isOwner ? 'owner' : m.isAdmin ? 'admin' : 'member';
}

export function memberStatus(m: MemberInfo, now: number): string {
  if (m.isMe) {
    return 'Online now';
  }
  if (!m.joined) {
    return 'Invited · hasn’t accepted yet';
  }
  if (m.hops !== null) {
    return m.hops > 0 ? `Online · via ${m.hops} relay${m.hops === 1 ? '' : 's'}` : 'Online · in range';
  }
  return m.seenAt ? `Last seen ${agoText(m.seenAt, now)}` : 'Not seen yet';
}

/** Me first, then people online, then admins, then people who joined, then A to Z. */
export function sortMembers(rows: MemberRow[]): MemberRow[] {
  const rank = (r: MemberRow) => [r.isMe ? 0 : 1, r.online ? 0 : 1, r.role === 'member' ? 1 : 0, r.joined ? 0 : 1];
  return [...rows].sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    for (let i = 0; i < ra.length; i++) {
      if (ra[i] !== rb[i]) {
        return ra[i] - rb[i];
      }
    }
    return a.name.localeCompare(b.name, undefined, {sensitivity: 'base'});
  });
}

export function buildMemberRows(infos: MemberInfo[], now: number): MemberRow[] {
  return sortMembers(
    infos.map(m => ({
      ...m,
      role: roleOf(m),
      online: m.isMe || m.hops !== null,
      status: memberStatus(m, now),
    })),
  );
}

export function onlineCount(rows: MemberRow[]): number {
  return rows.filter(r => r.online).length;
}

/** Keeps the people whose name contains what was typed, ignoring case. */
export function filterMembers(rows: MemberRow[], query: string): MemberRow[] {
  const q = query.trim().toLowerCase();
  return q ? rows.filter(r => r.name.toLowerCase().includes(q)) : rows;
}

/** "12 members · 3 online · 2 not joined yet". */
export function membersLine(total: number, online: number, notJoined: number): string {
  return `${total} member${total === 1 ? '' : 's'} · ${online} online${notJoined > 0 ? ` · ${notJoined} not joined yet` : ''}`;
}
