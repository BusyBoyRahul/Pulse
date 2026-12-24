/** Times for "send later". Plain numbers and dates only, so it can be tested without the phone. */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export type LaterChoice = {key: string; label: string; at: number};

/** A time on `day` (0 = today, 1 = tomorrow…) at hour:minute, in the phone's own time zone. */
export function timeOn(day: number, hour: number, minute: number, now: number = Date.now()): number {
  const d = new Date(now);
  d.setDate(d.getDate() + day);
  d.setHours(hour, minute, 0, 0);
  return d.getTime();
}

const clock = (at: number) => new Date(at).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'});

/** "Today 8:00 pm", "Tomorrow 9:00 am", "Wed 9:00 am", "12 Jan 9:00 am". */
export function whenLabel(at: number, now: number = Date.now()): string {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const days = Math.round((new Date(at).setHours(0, 0, 0, 0) - start.getTime()) / (24 * HOUR));
  const time = clock(at);
  if (days <= 0) {
    return `Today ${time}`;
  }
  if (days === 1) {
    return `Tomorrow ${time}`;
  }
  if (days < 7) {
    return `${new Date(at).toLocaleDateString([], {weekday: 'short'})} ${time}`;
  }
  return `${new Date(at).toLocaleDateString([], {day: 'numeric', month: 'short'})} ${time}`;
}

/** The quick choices in the menu: only times that are still ahead, soonest first. */
export function quickChoices(now: number = Date.now()): LaterChoice[] {
  const out: LaterChoice[] = [{key: 'hour', label: 'In 1 hour', at: now + HOUR}];
  const evening = timeOn(0, 20, 0, now);
  if (evening > now + 2 * HOUR) {
    out.push({key: 'evening', label: 'This evening', at: evening});
  }
  out.push({key: 'morning', label: 'Tomorrow morning', at: timeOn(1, 9, 0, now)});
  return out;
}

/** The earliest a message can be scheduled for (a little ahead of now, so it is not "now"). */
export const soonest = (now: number = Date.now()): number => now + MINUTE;

/** Longest ahead a message can wait. */
export const FURTHEST_MS = 60 * 24 * HOUR;

/** Is this a time that can be chosen? */
export const validTime = (at: number, now: number = Date.now()): boolean =>
  Number.isFinite(at) && at >= soonest(now) - 1000 && at <= now + FURTHEST_MS;
