/** Shapes for the dust animation. Plain numbers only, so they can be tested without the phone. */

export type Mote = {
  x: number;
  y: number;
  size: number;
  phase: number;
  speed: number;
  ax: number;
  ay: number;
  dx: number;
  rise: number;
};

/** Same dust every time for the same box (no flicker when the screen redraws). */
export function makeMotes(count: number, w: number, h: number, grain = 1): Mote[] {
  let seed = Math.round(w * 31 + h * 17 + count) || 1;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  return Array.from({length: count}, () => ({
    x: rnd() * w,
    y: rnd() * h,
    size: (1.5 + rnd() * 2.5) * grain,
    phase: rnd(),
    speed: 1 + Math.floor(rnd() * 3),
    ax: 3 + rnd() * 9,
    ay: 3 + rnd() * 9,
    dx: (rnd() - 0.5) * 90,
    rise: 20 + rnd() * 60,
  }));
}

export type Tile = {x: number; y: number; w: number; h: number; delay: number; dx: number; dy: number; spin: number};

/** Cuts a box into tiles (about 60 to 80) that start spread out, centre tiles first. The same box always gives the same tiles. */
export function makeTiles(W: number, H: number): Tile[] {
  const size = Math.min(64, Math.max(24, Math.sqrt((W * H) / 64)));
  const cols = Math.ceil(W / size);
  const rows = Math.ceil(H / size);
  const tw = W / cols;
  const th = H / rows;
  let seed = Math.round(W * 7 + H * 13) || 1;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const cx = W / 2;
  const cy = H / 2;
  const far = Math.hypot(cx, cy);
  const tiles: Tile[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * tw;
      const y = r * th;
      const away = Math.hypot(x + tw / 2 - cx, y + th / 2 - cy) / far;
      tiles.push({
        x,
        y,
        w: tw,
        h: th,
        delay: away * 0.4 + rnd() * 0.12,
        dx: (x + tw / 2 - cx) * 0.45 + (rnd() - 0.5) * 70,
        dy: (y + th / 2 - cy) * 0.45 + (rnd() - 0.5) * 70 - 30,
        spin: (rnd() - 0.5) * 80,
      });
    }
  }
  return tiles;
}
