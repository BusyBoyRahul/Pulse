/** Two digits, e.g. 7 -> "07". */
export const pad2 = (n: number) => (n < 10 ? `0${n}` : `${n}`);

/** A running call timer: "03:07", or "3:07" when padMinutes is false. */
export function formatClock(ms: number, padMinutes = true): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  return `${padMinutes ? pad2(m) : m}:${pad2(s % 60)}`;
}
