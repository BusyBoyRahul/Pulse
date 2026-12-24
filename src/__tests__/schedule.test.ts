import {quickChoices, timeOn, validTime, whenLabel, FURTHEST_MS} from '@/services/schedule';

const NOON = new Date(2026, 5, 10, 12, 0, 0).getTime(); // 10 June 2026, 12:00

describe('send later times', () => {
  it('timeOn gives a clock time on a later day', () => {
    const t = new Date(timeOn(1, 9, 30, NOON));
    expect([t.getDate(), t.getHours(), t.getMinutes()]).toEqual([11, 9, 30]);
  });

  it('quick choices are all ahead, soonest first, and skip an evening that is too close', () => {
    const early = quickChoices(NOON).map(c => c.key);
    expect(early).toEqual(['hour', 'evening', 'morning']);
    const late = quickChoices(new Date(2026, 5, 10, 19, 0, 0).getTime()).map(c => c.key);
    expect(late).toEqual(['hour', 'morning']);
    const all = quickChoices(NOON);
    expect(all.every(c => c.at > NOON)).toBe(true);
    expect([...all].sort((a, b) => a.at - b.at)).toEqual(all);
  });

  it('labels today, tomorrow, this week and later', () => {
    expect(whenLabel(timeOn(0, 20, 0, NOON), NOON)).toMatch(/^Today /);
    expect(whenLabel(timeOn(1, 9, 0, NOON), NOON)).toMatch(/^Tomorrow /);
    expect(whenLabel(timeOn(3, 9, 0, NOON), NOON)).not.toMatch(/^(Today|Tomorrow)/);
    expect(whenLabel(timeOn(20, 9, 0, NOON), NOON)).toMatch(/\d/);
  });

  it('only accepts times a little ahead and not too far away', () => {
    expect(validTime(NOON + 5 * 60_000, NOON)).toBe(true);
    expect(validTime(NOON, NOON)).toBe(false);
    expect(validTime(NOON - 1000, NOON)).toBe(false);
    expect(validTime(NOON + FURTHEST_MS + 1000, NOON)).toBe(false);
    expect(validTime(NaN, NOON)).toBe(false);
  });
});
