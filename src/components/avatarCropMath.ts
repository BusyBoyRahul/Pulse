/**
 * The maths behind the profile-picture framing screen. The picture sits behind a square frame; `zoom` is how much it is
 * enlarged beyond "just fills the frame" (1 = the shorter side exactly fits), and (tx, ty) is how far it was dragged, in
 * screen pixels, from being centred. These functions are worklets so the gesture can clamp on the UI thread.
 */

/** Pixels on screen per picture pixel when the picture just fills a frame of `size`. */
export function baseScale(nw: number, nh: number, size: number): number {
  'worklet';
  return size / Math.min(nw, nh);
}

/** How far the picture may be dragged each way (screen pixels) before the frame would show empty space. */
export function dragLimits(nw: number, nh: number, size: number, zoom: number): {mx: number; my: number} {
  'worklet';
  const k = size / Math.min(nw, nh);
  return {mx: Math.max(0, (nw * k * zoom - size) / 2), my: Math.max(0, (nh * k * zoom - size) / 2)};
}

/** The part of the picture inside the frame, as fractions of the picture (what the native crop expects). */
export function cropRect(
  nw: number,
  nh: number,
  size: number,
  zoom: number,
  tx: number,
  ty: number,
): {x: number; y: number; w: number; h: number} {
  'worklet';
  const k = (size / Math.min(nw, nh)) * zoom;
  const side = size / k;
  const left = nw / 2 - (size / 2 + tx) / k;
  const top = nh / 2 - (size / 2 + ty) / k;
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  const x = clamp(left / nw);
  const y = clamp(top / nh);
  return {x, y, w: Math.min(1 - x, side / nw), h: Math.min(1 - y, side / nh)};
}
