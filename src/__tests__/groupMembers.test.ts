import {
  agoText,
  buildMemberRows,
  filterMembers,
  memberStatus,
  membersLine,
  onlineCount,
  type MemberInfo,
} from '@/services/groupMembers';

const NOW = 1_000_000_000;
const MIN = 60_000;

const m = (key: string, name: string, o: Partial<MemberInfo> = {}): MemberInfo => ({
  key,
  name,
  isMe: false,
  isAdmin: false,
  isOwner: false,
  joined: true,
  hops: null,
  ...o,
});

describe('agoText', () => {
  it('says minutes, hours and days', () => {
    expect(agoText(NOW - 10_000, NOW)).toBe('just now');
    expect(agoText(NOW - 5 * MIN, NOW)).toBe('5 min ago');
    expect(agoText(NOW - 3 * 60 * MIN, NOW)).toBe('3 h ago');
    expect(agoText(NOW - 48 * 60 * MIN, NOW)).toBe('2 days ago');
  });
});

describe('memberStatus', () => {
  it('uses real presence only', () => {
    expect(memberStatus(m('a', 'A', {hops: 0}), NOW)).toBe('Online · in range');
    expect(memberStatus(m('a', 'A', {hops: 1}), NOW)).toBe('Online · via 1 relay');
    expect(memberStatus(m('a', 'A', {hops: 3}), NOW)).toBe('Online · via 3 relays');
    expect(memberStatus(m('a', 'A', {seenAt: NOW - 12 * MIN}), NOW)).toBe('Last seen 12 min ago');
    expect(memberStatus(m('a', 'A'), NOW)).toBe('Not seen yet');
    expect(memberStatus(m('a', 'A', {joined: false, hops: 0}), NOW)).toBe('Invited · hasn’t accepted yet');
    expect(memberStatus(m('me', 'Me', {isMe: true}), NOW)).toBe('Online now');
  });
});

describe('buildMemberRows', () => {
  const rows = buildMemberRows(
    [
      m('z', 'Zed', {hops: 0}),
      m('b', 'bella'),
      m('adm', 'Mallory', {isAdmin: true}),
      m('own', 'Owen', {isOwner: true, isAdmin: true}),
      m('inv', 'Aaron', {joined: false}),
      m('a', 'Anna', {hops: 2}),
      m('me', 'Me', {isMe: true, isAdmin: true}),
    ],
    NOW,
  );

  it('puts me first, then people online, then admins, then joined people, then A to Z', () => {
    expect(rows.map(r => r.key)).toEqual(['me', 'a', 'z', 'adm', 'own', 'b', 'inv']);
  });

  it('gives each person a role and counts who is online (me included)', () => {
    expect(rows.find(r => r.key === 'own')?.role).toBe('owner');
    expect(rows.find(r => r.key === 'adm')?.role).toBe('admin');
    expect(rows.find(r => r.key === 'b')?.role).toBe('member');
    expect(onlineCount(rows)).toBe(3);
  });

  it('does not change the order of the list it was given', () => {
    const input = [m('y', 'Y'), m('x', 'X', {hops: 0})];
    buildMemberRows(input, NOW);
    expect(input.map(r => r.key)).toEqual(['y', 'x']);
  });
});

describe('filterMembers', () => {
  const rows = buildMemberRows([m('1', 'Anna'), m('2', 'Hannah'), m('3', 'Bob')], NOW);
  it('matches part of a name, ignoring case and spaces around it', () => {
    expect(filterMembers(rows, ' ANN ').map(r => r.name)).toEqual(['Anna', 'Hannah']);
    expect(filterMembers(rows, 'zzz')).toEqual([]);
    expect(filterMembers(rows, '  ')).toBe(rows);
  });
});

describe('membersLine', () => {
  it('reads like the header of the group', () => {
    expect(membersLine(12, 3, 0)).toBe('12 members · 3 online');
    expect(membersLine(1, 1, 0)).toBe('1 member · 1 online');
    expect(membersLine(5, 2, 2)).toBe('5 members · 2 online · 2 not joined yet');
  });
});
