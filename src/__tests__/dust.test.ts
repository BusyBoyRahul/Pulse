import {makeMotes, makeTiles} from '@/components/dustMath';

describe('dust animation geometry', () => {
  it('cuts a photo box into a modest number of tiles that cover it exactly', () => {
    for (const [w, h] of [
      [240, 240],
      [380, 520],
      [120, 90],
      [720, 400],
    ]) {
      const tiles = makeTiles(w, h);
      expect(tiles.length).toBeGreaterThanOrEqual(12);
      expect(tiles.length).toBeLessThanOrEqual(110);
      const area = tiles.reduce((n, t) => n + t.w * t.h, 0);
      expect(Math.round(area)).toBe(w * h);
      for (const t of tiles) {
        expect(t.delay).toBeGreaterThanOrEqual(0);
        expect(t.delay).toBeLessThan(0.6);
      }
    }
  });

  it('gives the same tiles and specks every time for the same box (no flicker on redraw)', () => {
    expect(makeTiles(240, 240)).toEqual(makeTiles(240, 240));
    expect(makeMotes(40, 240, 240)).toEqual(makeMotes(40, 240, 240));
  });

  it('keeps every speck inside the box', () => {
    for (const m of makeMotes(80, 200, 150)) {
      expect(m.x).toBeGreaterThanOrEqual(0);
      expect(m.x).toBeLessThanOrEqual(200);
      expect(m.y).toBeGreaterThanOrEqual(0);
      expect(m.y).toBeLessThanOrEqual(150);
    }
  });
});
