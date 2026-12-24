/**
 * Putting an emoji into the message being typed and taking it out again with one delete press.
 * An emoji can be several characters (a family, a flag, a thumbs-up with a skin tone), so the delete button removes a whole
 * emoji, not half of one.
 */

const ZWJ = '‍';
// Parts that belong to the character before them: variation selector, keycap, skin tones, tag characters.
const JOINED = /^(?:️|⃣|[\u{1F3FB}-\u{1F3FF}]|[\u{E0020}-\u{E007F}])$/u;
const FLAG_PART = /^[\u{1F1E6}-\u{1F1FF}]$/u;

/** Put `insert` where the cursor is (replacing a selection). Returns the new text and where the cursor goes, or null if it does not fit. */
export function insertAt(
  text: string,
  start: number,
  end: number,
  insert: string,
  max: number,
): {text: string; cursor: number} | null {
  const a = Math.max(0, Math.min(start, end, text.length));
  const b = Math.min(text.length, Math.max(start, end));
  const next = text.slice(0, a) + insert + text.slice(b);
  return next.length > max ? null : {text: next, cursor: a + insert.length};
}

/** Remove the selection, or the one emoji / letter just before the cursor. */
export function deleteBefore(text: string, start: number, end: number): {text: string; cursor: number} {
  const a = Math.max(0, Math.min(start, end, text.length));
  const b = Math.min(text.length, Math.max(start, end));
  if (a !== b) {
    return {text: text.slice(0, a) + text.slice(b), cursor: a};
  }
  const head = Array.from(text.slice(0, a));
  if (head.length === 0) {
    return {text, cursor: a};
  }
  const popOne = () => {
    while (head.length > 0 && JOINED.test(head[head.length - 1])) {
      head.pop();
    }
    const base = head.pop();
    // A flag is two regional-indicator letters: take the pair, not half.
    if (base && FLAG_PART.test(base)) {
      let run = 1;
      for (let i = head.length - 1; i >= 0 && FLAG_PART.test(head[i]); i--) {
        run += 1;
      }
      if (run % 2 === 0) {
        head.pop();
      }
    }
  };
  popOne();
  // Pieces joined with a zero-width joiner (a family, a person with a job) go together.
  while (head.length > 0 && head[head.length - 1] === ZWJ) {
    head.pop();
    popOne();
  }
  const left = head.join('');
  return {text: left + text.slice(a), cursor: left.length};
}
