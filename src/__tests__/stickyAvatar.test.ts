import {AVATAR_SIZE, buildRuns, stickyBottom, RunRow} from '@/services/stickyAvatar';
import {clipSpans, parseRichText, CLIP_CHARS, CLIP_LINES} from '@/services/richText';

const msg = (id: string, from: string, grouped: boolean, mine = false): RunRow => ({
  kind: 'msg',
  id,
  msg: {mine, from, fromName: from.toUpperCase()},
  grouped,
  showSender: !mine && !grouped,
});

describe('runs of one person’s messages', () => {
  it('puts follow-on messages in the run of the one that started it, newest first', () => {
    const runs = buildRuns([msg('1', 'a', false), msg('2', 'a', true), msg('3', 'a', true)]);
    expect(runs).toEqual([{id: '1', from: 'a', name: 'A', ids: ['3', '2', '1']}]);
  });

  it('starts a new run when somebody else speaks, when I speak, or at a date or call line', () => {
    const runs = buildRuns([
      msg('1', 'a', false),
      msg('2', 'b', false),
      msg('3', 'b', true),
      msg('4', 'me', false, true),
      msg('5', 'b', false),
      {kind: 'date', id: 'd'},
      msg('6', 'b', false),
      msg('7', 'b', true),
    ]);
    expect(runs.map(r => r.ids)).toEqual([['1'], ['3', '2'], ['5'], ['7', '6']]);
  });

  it('ignores my own messages', () => {
    expect(buildRuns([msg('1', 'me', false, true), msg('2', 'me', true, true)])).toEqual([]);
  });

  it('keeps the same run id while the run grows, so the picture is not re-created', () => {
    const before = buildRuns([msg('1', 'a', false), msg('2', 'a', true)]);
    const after = buildRuns([msg('1', 'a', false), msg('2', 'a', true), msg('3', 'a', true)]);
    expect(after[0].id).toBe(before[0].id);
  });
});

describe('where the sender’s picture sits', () => {
  // A run from 100 to 1000 along the list; the message box covers the first 80 of the screen.
  const lo = 100;
  const hi = 1000;

  it('rests on the newest message when that is on screen', () => {
    expect(stickyBottom(0, 80, lo, hi, AVATAR_SIZE)).toBe(lo);
    expect(stickyBottom(20, 80, lo, hi, AVATAR_SIZE)).toBe(lo);
  });

  it('rides up to stay above the message box when the newest message has scrolled below the screen', () => {
    expect(stickyBottom(300, 80, lo, hi, AVATAR_SIZE)).toBe(380);
  });

  it('never leaves the run: it stops at the oldest message’s top', () => {
    expect(stickyBottom(2000, 80, lo, hi, AVATAR_SIZE)).toBe(hi - AVATAR_SIZE);
  });

  it('does not read anything from outside itself (it runs on the animation thread, where that crashes the app)', () => {
    expect(stickyBottom.toString()).not.toContain('AVATAR_SIZE');
  });

  it('copes with a run shorter than the picture', () => {
    expect(stickyBottom(0, 80, lo, lo + 10, AVATAR_SIZE)).toBe(lo);
    expect(stickyBottom(500, 80, lo, lo + 10, AVATAR_SIZE)).toBe(lo);
  });
});

describe('Read more', () => {
  const text = (s: ReturnType<typeof clipSpans>['spans']) => s.map(x => x.text).join('');

  it('leaves a short message alone', () => {
    const spans = parseRichText('hello there');
    expect(clipSpans(spans)).toEqual({spans, clipped: false});
  });

  it('cuts a long message at a word, shorter than the limit', () => {
    const long = Array.from({length: 200}, (_, i) => `word${i}`).join(' ');
    const r = clipSpans(parseRichText(long));
    expect(r.clipped).toBe(true);
    expect(text(r.spans).length).toBeLessThanOrEqual(CLIP_CHARS);
    expect(long.startsWith(text(r.spans))).toBe(true);
    expect(long[text(r.spans).length]).toBe(' ');
  });

  it('cuts a message with many lines', () => {
    const lines = Array.from({length: 40}, (_, i) => `line ${i}`).join('\n');
    const r = clipSpans(parseRichText(lines));
    expect(r.clipped).toBe(true);
    expect(text(r.spans).split('\n').length).toBe(CLIP_LINES);
  });

  it('does not clip a message of exactly the allowed lines', () => {
    const ok = Array.from({length: CLIP_LINES}, (_, i) => `l${i}`).join('\n');
    expect(clipSpans(parseRichText(ok)).clipped).toBe(false);
  });

  it('keeps bold and other formatting on what is shown', () => {
    const long = `*${'bold '.repeat(150).trim()}*`;
    const r = clipSpans(parseRichText(long));
    expect(r.clipped).toBe(true);
    expect(r.spans.every(s => s.bold)).toBe(true);
  });
});
