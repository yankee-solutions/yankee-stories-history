import React from 'react';
import { AbsoluteFill, Img } from 'remotion';
import { project, TILE } from './geo';
import type { Camera } from './types';

const MAX_Z = 18;

export const TileMap: React.FC<{ cam: Camera; W: number; H: number; tileUrl: string }> = ({ cam, W, H, tileUrl }) => {
  // Use the next zoom level up so tiles are drawn at <= 100% size (sharp).
  const z = Math.max(1, Math.min(MAX_Z, Math.ceil(cam.zoom - 0.05)));
  const scale = Math.pow(2, cam.zoom - z); // 0.5..1 (or more when capped)
  const size = TILE * scale;
  const [cx, cy] = project(cam.center).map((v) => v * Math.pow(2, z)) as [number, number];
  // top-left world pixel (at zoom z) of the screen
  const left = cx - W / 2 / scale;
  const top = cy - H / 2 / scale;
  const x0 = Math.floor(left / TILE);
  const y0 = Math.floor(top / TILE);
  const x1 = Math.floor((cx + W / 2 / scale) / TILE);
  const y1 = Math.floor((cy + H / 2 / scale) / TILE);
  const n = Math.pow(2, z);
  const tiles: React.ReactNode[] = [];
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      if (y < 0 || y >= n) continue;
      const wx = ((x % n) + n) % n;
      const src = tileUrl.replace('{z}', String(z)).replace('{x}', String(wx)).replace('{y}', String(y));
      tiles.push(
        <Img
          key={`${z}/${x}/${y}`}
          src={src}
          onError={() => undefined}
          maxRetries={4}
          style={{
            position: 'absolute',
            left: Math.round((x * TILE - left) * scale),
            top: Math.round((y * TILE - top) * scale),
            width: Math.ceil(size) + 1,
            height: Math.ceil(size) + 1,
          }}
        />,
      );
    }
  }
  return (
    <AbsoluteFill style={{ backgroundColor: '#0d2b2f', overflow: 'hidden' }}>
      <AbsoluteFill style={{ filter: 'saturate(0.85) contrast(1.08) brightness(0.82)' }}>{tiles}</AbsoluteFill>
    </AbsoluteFill>
  );
};
