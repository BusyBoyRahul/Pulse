/**
 * Group chats: the sender's picture stays in view while a run of their messages (or one very long message) is on
 * screen. Here is the part that can be worked out without a screen: which messages belong to one run, and where the
 * picture sits.
 */

/** Width and height of the picture. */
export const AVATAR_SIZE = 32;

/** What a chat row must tell us to find the runs. Structural, so the chat screen's own rows fit as they are. */
export type RunRow = {
  kind: string;
  id: string;
  msg?: {mine: boolean; from: string; fromName: string};
  grouped?: boolean;
  showSender?: boolean;
};

/** One person's messages in a row, with no one else's (and no date or call line) in between. */
export type Run = {
  /** The oldest message's row id; it stays the same while the run grows, so the picture is not re-created. */
  id: string;
  from: string;
  name: string;
  /** Row ids of the run, newest first. */
  ids: string[];
};

/** The runs of other people's messages. `rows` are oldest first, as the chat screen builds them. */
export function buildRuns(rows: RunRow[]): Run[] {
  const runs: Run[] = [];
  let open: Run | null = null;
  for (const r of rows) {
    const m = r.kind === 'msg' ? r.msg : undefined;
    if (!m || m.mine) {
      open = null;
      continue;
    }
    if (open && r.grouped && open.from === m.from) {
      open.ids.unshift(r.id);
      continue;
    }
    open = {id: r.id, from: m.from, name: m.fromName, ids: [r.id]};
    runs.push(open);
  }
  return runs;
}

/**
 * Where the picture's lower edge sits, measured along the list from its newest end.
 *  - `scroll`: how far the list is scrolled.
 *  - `dock`: the height of the message box floating over the bottom of the list.
 *  - `lo`, `hi`: the run's lower and upper edge (its newest message's bottom, its oldest message's top).
 *  - `size`: the picture's size. It is passed in, not read from a constant here: this runs on the animation thread, where
 *    a value from outside the function is not there unless the caller hands it over.
 * The picture rests on the newest message's bottom. When that is out of view (below the screen or under the message
 * box) it rides up to the lowest visible spot, and it never leaves the run.
 */
export function stickyBottom(scroll: number, dock: number, lo: number, hi: number, size: number): number {
  'worklet';
  const highest = Math.max(lo, hi - size);
  return Math.min(Math.max(lo, scroll + dock), highest);
}
