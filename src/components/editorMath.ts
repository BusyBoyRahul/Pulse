/** Pure geometry for the photo editor (crop with a locked shape, eraser hit-testing, text box size). Kept apart so it can be tested. */

export type Rect4 = {x: number; y: number; w: number; h: number};
export type Corner = 'tl' | 'tr' | 'bl' | 'br';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Drag one corner of the crop frame. `dx`/`dy` are the finger's movement as fractions of the picture.
 * `lock` is the wanted shape as width / height in PIXELS (0 = free). `natRatio` is the picture's pixel width / height.
 * With a lock, the opposite corner stays put and the frame keeps its shape while it grows or shrinks.
 */
export function dragCorner(
  start: Rect4,
  corner: Corner,
  dx: number,
  dy: number,
  lock: number,
  natRatio: number,
  min: number,
): Rect4 {
  const left = corner === 'tl' || corner === 'bl';
  const top = corner === 'tl' || corner === 'tr';
  if (!(lock > 0)) {
    let {x, y, w, h} = start;
    if (left) {
      x = clamp(start.x + dx, 0, start.x + start.w - min);
      w = start.x + start.w - x;
    } else {
      w = clamp(start.w + dx, min, 1 - start.x);
    }
    if (top) {
      y = clamp(start.y + dy, 0, start.y + start.h - min);
      h = start.y + start.h - y;
    } else {
      h = clamp(start.h + dy, min, 1 - start.y);
    }
    return {x, y, w, h};
  }
  // height (as a fraction) that goes with a width (as a fraction) for the locked shape
  const hOf = (w: number) => (w * natRatio) / lock;
  const wOf = (h: number) => (h * lock) / natRatio;
  const ax = left ? start.x + start.w : start.x; // the corner that stays put
  const ay = top ? start.y + start.h : start.y;
  const px = (left ? start.x : start.x + start.w) + dx; // where the finger has taken the moving corner
  const py = (top ? start.y : start.y + start.h) + dy;
  const rawW = left ? ax - px : px - ax;
  const rawH = top ? ay - py : py - ay;
  let w = Math.max(rawW, wOf(rawH));
  const maxW = Math.min(left ? ax : 1 - ax, wOf(top ? ay : 1 - ay));
  const minW = Math.max(min, wOf(min));
  w = clamp(w, Math.min(minW, maxW), maxW);
  const h = hOf(w);
  return {x: left ? ax - w : ax, y: top ? ay - h : ay, w, h};
}

/** The largest centred frame of shape `lock` (pixel width / height) that fits a picture of pixel shape `natRatio`. */
export function snapFrame(lock: number, natRatio: number): Rect4 {
  if (!(lock > 0)) {
    return {x: 0, y: 0, w: 1, h: 1};
  }
  let w = 1;
  let h = natRatio / lock;
  if (h > 1) {
    h = 1;
    w = lock / natRatio;
  }
  return {x: (1 - w) / 2, y: (1 - h) / 2, w, h};
}

/** Distance from point (px,py) to the segment (ax,ay)-(bx,by). */
export function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const len2 = vx * vx + vy * vy;
  const t = len2 === 0 ? 0 : clamp(((px - ax) * vx + (py - ay) * vy) / len2, 0, 1);
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

/**
 * Does a finger at (x,y) (fractions of the picture) touch this stroke? `p` is [x0,y0,x1,y1,...] in fractions and `w` is the
 * brush width as a fraction of the picture's width. `dw`/`dh` are the picture's size on screen, `radius` the eraser's reach in pixels.
 */
export function touchesStroke(
  p: number[],
  w: number,
  x: number,
  y: number,
  dw: number,
  dh: number,
  radius: number,
): boolean {
  const reach = radius + (w * dw) / 2;
  if (p.length === 2) {
    return Math.hypot(p[0] * dw - x * dw, p[1] * dh - y * dh) <= reach;
  }
  for (let i = 0; i + 3 < p.length; i += 2) {
    if (distToSegment(x * dw, y * dh, p[i] * dw, p[i + 1] * dh, p[i + 2] * dw, p[i + 3] * dh) <= reach) {
      return true;
    }
  }
  return false;
}

/** On-screen size of a text block: the box drawn around it and used to find it under a finger. */
export function textBox(t: {t: string; s: number}, dw: number): {w: number; h: number} {
  const size = t.s * dw;
  const lines = t.t.split('\n');
  return {w: Math.max(...lines.map(l => l.length), 1) * size * 0.6 + 24, h: lines.length * size * 1.2 + 16};
}
