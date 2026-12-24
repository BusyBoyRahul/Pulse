import type {CallEntry} from '@/store/callLogStore';
import {
  callsWith,
  callSummary,
  callTitle,
  callTone,
  filterCalls,
  formatTalk,
  groupByDay,
  groupConsecutive,
  rowTime,
  searchCalls,
  summaryLine,
  talkTime,
} from '@/services/callHistory';

const NOW = new Date(2026, 5, 15, 12, 0, 0).getTime(); // 15 June 2026, noon
const at = (daysAgo: number, h = 10, m = 0) => new Date(2026, 5, 15 - daysAgo, h, m, 0).getTime();

let n = 0;
const call = (over: Partial<CallEntry>): CallEntry => ({
  id: `c${++n}`,
  peerKey: 'anna',
  name: 'Anna',
  direction: 'incoming',
  outcome: 'answered',
  video: false,
  via: 'mesh',
  at: NOW - 1000,
  durationMs: 0,
  ...over,
});

describe('call history helpers', () => {
  const missed = call({outcome: 'missed'});
  const incoming = call({durationMs: 65_000});
  const outgoing = call({direction: 'outgoing', video: true, via: 'internet', durationMs: 120_000});
  const group = call({peerKey: 'g1', name: 'Team', group: true, direction: 'outgoing', video: true});
  const all = [missed, incoming, outgoing, group];

  it('filters by type', () => {
    expect(filterCalls(all, 'all')).toHaveLength(4);
    expect(filterCalls(all, 'missed')).toEqual([missed]);
    expect(filterCalls(all, 'incoming')).toEqual([missed, incoming]);
    expect(filterCalls(all, 'outgoing')).toEqual([outgoing, group]);
    expect(filterCalls(all, 'video')).toEqual([outgoing, group]);
    expect(filterCalls(all, 'group')).toEqual([group]);
  });

  it('an outgoing call nobody answered is not "missed"', () => {
    expect(filterCalls([call({direction: 'outgoing', outcome: 'no-answer'})], 'missed')).toHaveLength(0);
  });

  it('searches by name, id and type words; every word must match', () => {
    const textOf = (c: CallEntry) => `${c.name} ${c.peerKey}`;
    expect(searchCalls(all, 'team', textOf)).toEqual([group]);
    expect(searchCalls(all, 'MISSED', textOf)).toEqual([missed]);
    expect(searchCalls(all, 'voice', textOf)).toEqual([missed, incoming]);
    expect(searchCalls(all, 'video', textOf)).toEqual([outgoing, group]);
    expect(searchCalls(all, 'group', textOf)).toEqual([group]);
    expect(searchCalls(all, 'anna video', textOf)).toEqual([outgoing]);
    expect(searchCalls(all, '@anna internet', textOf)).toEqual([outgoing]);
    expect(searchCalls(all, 'nobody', textOf)).toEqual([]);
    expect(searchCalls(all, '   ', textOf)).toBe(all);
  });

  it('turns repeated calls in a row with the same person into one row', () => {
    const a1 = call({peerKey: 'a', outcome: 'missed'});
    const a2 = call({peerKey: 'a', outcome: 'missed'});
    const a3 = call({peerKey: 'a', outcome: 'missed'});
    const b = call({peerKey: 'b'});
    const a4 = call({peerKey: 'a', outcome: 'missed'});
    const rows = groupConsecutive([a1, a2, a3, b, a4]);
    expect(rows.map(r => r.entries.length)).toEqual([3, 1, 1]);
    expect(rows[0].id).toBe(a1.id);
    expect(rows[0].latest).toBe(a1);
  });

  it('keeps a missed call apart from an answered one, and a person apart from a group with the same key', () => {
    const rows = groupConsecutive([
      call({peerKey: 'a', outcome: 'missed'}),
      call({peerKey: 'a', outcome: 'answered'}),
      call({peerKey: 'a', outcome: 'answered', direction: 'outgoing'}),
      call({peerKey: 'a', outcome: 'answered', direction: 'outgoing', group: true}),
    ]);
    expect(rows).toHaveLength(4);
    expect(groupConsecutive([])).toEqual([]);
  });

  it('picks the calls of one person or group', () => {
    expect(callsWith(all, 'anna', false)).toEqual([missed, incoming, outgoing]);
    expect(callsWith(all, 'g1', true)).toEqual([group]);
    expect(callsWith(all, 'g1', false)).toEqual([]);
  });

  it('splits a list into days', () => {
    const e = [call({at: at(0, 11)}), call({at: at(0, 9)}), call({at: at(1, 22)}), call({at: at(3, 8)})];
    const days = groupByDay(e, NOW);
    expect(days.map(d => d.title).slice(0, 2)).toEqual(['Today', 'Yesterday']);
    expect(days.map(d => d.entries.length)).toEqual([2, 1, 1]);
    expect(days[2].title).not.toMatch(/Today|Yesterday/);
    expect(groupByDay([], NOW)).toEqual([]);
  });

  it('writes the time for a list row', () => {
    expect(rowTime(NOW - 5000, NOW)).toBe('Just now');
    expect(rowTime(at(0, 9, 5), NOW)).toBe('09:05');
    expect(rowTime(at(1, 23), NOW)).toBe('Yesterday');
    expect(rowTime(at(40), NOW)).not.toMatch(/Yesterday|:/);
  });

  it('adds up talk time from answered calls only', () => {
    expect(talkTime(all)).toBe(185_000);
    expect(talkTime([])).toBe(0);
    expect(formatTalk(45_000)).toBe('45 sec');
    expect(formatTalk(185_000)).toBe('3 min 5 sec');
    expect(formatTalk(600_000)).toBe('10 min');
    expect(formatTalk(3_900_000)).toBe('1 h 5 min');
    expect(formatTalk(7_200_000)).toBe('2 h');
    expect(summaryLine([incoming, outgoing])).toBe('2 calls · 3 min 5 sec talk time');
    expect(summaryLine([missed])).toBe('1 call');
  });

  it('words each call clearly', () => {
    expect(callSummary(incoming)).toBe('Incoming · 1:05');
    expect(callSummary(missed)).toBe('Missed');
    expect(callTitle(missed)).toBe('Missed voice call');
    expect(callTitle(outgoing)).toBe('Outgoing video call');
    expect(callTitle(group)).toBe('Outgoing group video call');
    expect(callTone(missed)).toBe('missed');
    expect(callTone(incoming)).toBe('incoming');
    expect(callTone(outgoing)).toBe('outgoing');
    expect(callTone(call({outcome: 'declined'}))).toBe('failed');
  });
});
