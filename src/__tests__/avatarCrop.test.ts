import {baseScale, cropRect, dragLimits} from '@/components/avatarCropMath';

describe('profile picture framing', () => {
  it('a wide photo, just fitted: the frame shows the middle square', () => {
    // 2000 x 1000 photo, frame 300 px: the frame covers 1000 x 1000 of it, centred.
    const r = cropRect(2000, 1000, 300, 1, 0, 0);
    expect(r.x).toBeCloseTo(0.25);
    expect(r.w).toBeCloseTo(0.5);
    expect(r.y).toBeCloseTo(0);
    expect(r.h).toBeCloseTo(1);
  });

  it('a tall photo, just fitted: the frame shows the middle square', () => {
    const r = cropRect(1000, 3000, 300, 1, 0, 0);
    expect(r.x).toBeCloseTo(0);
    expect(r.w).toBeCloseTo(1);
    expect(r.y).toBeCloseTo(1 / 3);
    expect(r.h).toBeCloseTo(1 / 3);
  });

  it('dragging the photo right shows more of its left side', () => {
    const k = baseScale(2000, 1000, 300);
    const {mx} = dragLimits(2000, 1000, 300, 1);
    expect(mx).toBeCloseTo((2000 * k - 300) / 2);
    // dragged to the limit: the frame shows the photo's left edge
    const r = cropRect(2000, 1000, 300, 1, mx, 0);
    expect(r.x).toBeCloseTo(0);
    expect(r.w).toBeCloseTo(0.5);
  });

  it('zooming in shows a smaller part, and the part stays square in picture pixels', () => {
    const r = cropRect(1200, 1200, 300, 2, 0, 0);
    expect(r.w).toBeCloseTo(0.5);
    expect(r.h).toBeCloseTo(0.5);
    expect(r.x).toBeCloseTo(0.25);
    // 1600 x 1200 photo at 3x: the crop is the same number of pixels wide and tall
    const q = cropRect(1600, 1200, 300, 3, 40, -25);
    expect(q.w * 1600).toBeCloseTo(q.h * 1200, 3);
  });

  it('cannot be dragged out of the photo, and never asks for outside of it', () => {
    expect(dragLimits(1000, 1000, 300, 1)).toEqual({mx: 0, my: 0}); // a square photo has no room to move when fitted
    const {mx, my} = dragLimits(1000, 1000, 300, 2);
    const r = cropRect(1000, 1000, 300, 2, mx + 500, my + 500); // far past the limit
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.y).toBeGreaterThanOrEqual(0);
    expect(r.x + r.w).toBeLessThanOrEqual(1);
    expect(r.y + r.h).toBeLessThanOrEqual(1);
  });
});
