import type { Camera, LngLat } from './types';

export const TILE = 256;

/** Longitude/latitude -> world pixel coordinates at zoom 0 (0..256). */
export function project([lng, lat]: LngLat): [number, number] {
  const x = ((lng + 180) / 360) * TILE;
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * TILE;
  return [x, y];
}

export function unproject([x, y]: [number, number]): LngLat {
  const lng = (x / TILE) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / TILE;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return [lng, lat];
}

/** Screen position of a coordinate for a camera on a W x H canvas. */
export function toScreen(p: LngLat, cam: Camera, W: number, H: number): [number, number] {
  const k = Math.pow(2, cam.zoom);
  const [x, y] = project(p);
  const [cx, cy] = project(cam.center);
  return [(x - cx) * k + W / 2, (y - cy) * k + H / 2];
}

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/**
 * How far a flight between two cameras zooms out (in zoom levels) so that both
 * ends fit on screen at the peak. Short hops barely zoom out; continents zoom out a lot.
 */
export function flightBump(a: Camera, b: Camera): number {
  const pa = project(a.center);
  const pb = project(b.center);
  const dist0 = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]); // world pixels at zoom 0
  if (dist0 < 1e-9) return 0;
  const zFit = Math.log2((0.75 * 1080) / dist0);
  return Math.max(0, Math.min(a.zoom, b.zoom) - zFit);
}

/** Smooth camera flight: zooms out while travelling, then back in. t in 0..1. */
export function fly(a: Camera, b: Camera, t: number): Camera {
  const e = easeInOut(Math.max(0, Math.min(1, t)));
  const pa = project(a.center);
  const pb = project(b.center);
  const bump = flightBump(a, b);
  const zoomAt = (u: number) => a.zoom + (b.zoom - a.zoom) * u - bump * Math.sin(Math.PI * u);
  // Pan so the ground moves at a steady speed on screen: when zoomed in, the
  // centre moves slowly in world terms; when zoomed out, quickly. This makes a
  // big zoom-out lift off first and then travel, instead of smearing the map.
  const N = 48;
  let total = 0;
  let done = 0;
  for (let i = 0; i < N; i++) {
    const u = (i + 0.5) / N;
    const w = Math.pow(2, -zoomAt(u));
    total += w;
    if (u < e) done += w * Math.min(1, (e - i / N) * N);
  }
  const s = total > 0 ? done / total : e;
  const center = unproject([pa[0] + (pb[0] - pa[0]) * s, pa[1] + (pb[1] - pa[1]) * s]);
  const lerp = (x = 0, y = 0) => x + (y - x) * e;
  return { center, zoom: zoomAt(e), bearing: lerp(a.bearing, b.bearing), tilt: lerp(a.tilt, b.tilt) };
}

/** Perspective distance for the 3D tilt, in output pixels. */
export const PERSPECTIVE = 1800;
export const MAX_TILT = 32;

/** CSS transform that turns the flat map stage into the camera's view (rotate, then tilt). */
export const stageTransform = (cam: Camera) =>
  `perspective(${PERSPECTIVE}px) rotateX(${Math.min(MAX_TILT, cam.tilt ?? 0)}deg) rotate(${cam.bearing ?? 0}deg)`;

/**
 * Where a point of the flat W x H map ends up on screen after the same
 * rotation and tilt, so pins and labels stay upright and sharp.
 * Returns [x, y, scale] (scale < 1 further away).
 */
export function warp(p: [number, number], cam: Camera, W: number, H: number): [number, number, number] {
  const b = ((cam.bearing ?? 0) * Math.PI) / 180;
  const t = (Math.min(MAX_TILT, cam.tilt ?? 0) * Math.PI) / 180;
  let x = p[0] - W / 2;
  let y = p[1] - H / 2;
  if (b) [x, y] = [x * Math.cos(b) - y * Math.sin(b), x * Math.sin(b) + y * Math.cos(b)];
  if (!t) return [x + W / 2, y + H / 2, 1];
  const z = y * Math.sin(t);
  const k = PERSPECTIVE / (PERSPECTIVE - z);
  return [x * k + W / 2, y * Math.cos(t) * k + H / 2, k];
}

/** How big the flat map must be so a rotated/tilted view never shows its edges. */
export function stageSize(cam: Camera, W: number, H: number): [number, number] {
  const b = Math.abs(cam.bearing ?? 0);
  const t = Math.min(MAX_TILT, cam.tilt ?? 0);
  if (b < 0.01 && t < 0.01) return [W, H];
  const rad = (t * Math.PI) / 180;
  // distance up the flat map that reaches the top edge of the screen
  const top = t > 0 ? ((H / 2) * PERSPECTIVE) / (PERSPECTIVE * Math.cos(rad) - (H / 2) * Math.sin(rad)) : H / 2;
  const far = PERSPECTIVE / (PERSPECTIVE + top * Math.sin(rad)); // how small the far edge is drawn
  const half = Math.hypot(W / 2 / far, top) * (b > 0.01 ? 1.05 : 1);
  const w = b > 0.01 ? 2 * half : W / far + 40;
  const h = b > 0.01 ? 2 * half : 2 * top + 40;
  return [Math.ceil(w), Math.ceil(h)];
}
