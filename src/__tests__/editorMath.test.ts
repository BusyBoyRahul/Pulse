import {dragCorner, snapFrame, touchesStroke, textBox, Rect4} from '../components/editorMath';

const FULL: Rect4 = {x: 0, y: 0, w: 1, h: 1};
const MIN = 0.12;
// pixel shape of a frame
const shape = (r: Rect4, nat: number) => (r.w * nat) / r.h;

describe('dragCorner (free)', () => {
  it('moves one corner and keeps the opposite one', () => {
    const r = dragCorner(FULL, 'br', -0.3, -0.2, 0, 1.5, MIN);
    expect(r).toEqual({x: 0, y: 0, w: 0.7, h: 0.8});
  });
  it('never goes below the minimum or outside the picture', () => {
    const r = dragCorner(FULL, 'tl', 5, 5, 0, 1.5, MIN);
    expect(r.w).toBeCloseTo(MIN);
    expect(r.h).toBeCloseTo(MIN);
    expect(dragCorner(FULL, 'br', 5, 5, 0, 1.5, MIN)).toEqual(FULL);
  });
});

describe('dragCorner (locked shape)', () => {
  const nat = 4 / 3;
  it('keeps the shape for every corner and any drag', () => {
    const start = {x: 0.1, y: 0.1, w: 0.6, h: 0.6 * nat}; // a 1:1 frame inside a 4:3 picture
    for (const c of ['tl', 'tr', 'bl', 'br'] as const) {
      for (const [dx, dy] of [
        [0.1, 0.02],
        [-0.2, 0.15],
        [0.3, -0.3],
        [-0.05, -0.4],
      ]) {
        const r = dragCorner(start, c, dx, dy, 1, nat, MIN);
        expect(shape(r, nat)).toBeCloseTo(1, 5);
        expect(r.x).toBeGreaterThanOrEqual(-1e-9);
        expect(r.y).toBeGreaterThanOrEqual(-1e-9);
        expect(r.x + r.w).toBeLessThanOrEqual(1 + 1e-9);
        expect(r.y + r.h).toBeLessThanOrEqual(1 + 1e-9);
      }
    }
  });
  it('keeps the opposite corner fixed', () => {
    const start = snapFrame(1, nat);
    const r = dragCorner(start, 'br', -0.1, -0.1, 1, nat, MIN);
    expect(r.x).toBeCloseTo(start.x);
    expect(r.y).toBeCloseTo(start.y);
  });
  it('stops at the minimum size and keeps the shape', () => {
    const r = dragCorner(snapFrame(16 / 9, nat), 'br', -5, -5, 16 / 9, nat, MIN);
    expect(shape(r, nat)).toBeCloseTo(16 / 9, 5);
    expect(r.w).toBeGreaterThanOrEqual(MIN - 1e-9);
    expect(r.h).toBeGreaterThanOrEqual(MIN - 1e-9);
  });
});

describe('snapFrame', () => {
  it('is the whole picture when free', () => {
    expect(snapFrame(0, 1.5)).toEqual(FULL);
  });
  it('fits the largest centred frame of the shape', () => {
    const wide = snapFrame(1, 2); // 2:1 picture -> square uses full height
    expect(wide.h).toBeCloseTo(1);
    expect(shape(wide, 2)).toBeCloseTo(1);
    const tall = snapFrame(16 / 9, 0.5);
    expect(tall.w).toBeCloseTo(1);
    expect(shape(tall, 0.5)).toBeCloseTo(16 / 9);
  });
});

describe('touchesStroke (eraser)', () => {
  const line = [0.1, 0.5, 0.9, 0.5];
  it('hits near the middle of a long segment, not only at its points', () => {
    expect(touchesStroke(line, 0.01, 0.5, 0.51, 300, 300, 18)).toBe(true);
  });
  it('misses when far away', () => {
    expect(touchesStroke(line, 0.01, 0.5, 0.9, 300, 300, 18)).toBe(false);
  });
  it('handles a single dot', () => {
    expect(touchesStroke([0.5, 0.5], 0.01, 0.51, 0.5, 300, 300, 18)).toBe(true);
    expect(touchesStroke([0.5, 0.5], 0.01, 0.9, 0.9, 300, 300, 18)).toBe(false);
  });
});

describe('textBox', () => {
  it('grows with the longest line and the number of lines', () => {
    const a = textBox({t: 'hi', s: 0.08}, 300);
    const b = textBox({t: 'hello world\nsecond', s: 0.08}, 300);
    expect(b.w).toBeGreaterThan(a.w);
    expect(b.h).toBeGreaterThan(a.h);
  });
});
