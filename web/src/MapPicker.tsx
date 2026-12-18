// A small interactive copy of the video frame: drag to move the camera, scroll to zoom,
// click to drop a point when a tool is active.
import React, { useRef } from 'react';
import { project, TILE, toScreen, unproject } from '../../remotion/geo';
import type { Camera, LngLat, Story } from '../../remotion/types';
import { COLORS } from '../../remotion/colors';

const W = 270;
const H = 480;
const K = Math.log2(W / 1080); // the picker is a 1/4-size copy of the 1080x1920 frame

export function MapPicker(props: {
  story: Story;
  cam: Camera;
  onCam: (c: Camera) => void;
  pins: string[];
  shapes: string[];
  activeShape?: string;
  onClickMap?: (p: LngLat) => void;
  tool?: string;
}) {
  const { cam } = props;
  const view: Camera = { center: cam.center, zoom: cam.zoom + K };
  const drag = useRef<{ x: number; y: number; c: LngLat; moved: boolean } | null>(null);

  // tiles
  const z = Math.max(1, Math.min(18, Math.ceil(view.zoom - 0.05)));
  const scale = Math.pow(2, view.zoom - z);
  const [cx, cy] = project(view.center).map((v) => v * Math.pow(2, z));
  const left = cx - W / 2 / scale;
  const top = cy - H / 2 / scale;
  const tiles: React.ReactNode[] = [];
  for (let x = Math.floor(left / TILE); x <= Math.floor((cx + W / 2 / scale) / TILE); x++)
    for (let y = Math.floor(top / TILE); y <= Math.floor((cy + H / 2 / scale) / TILE); y++) {
      if (y < 0 || y >= 2 ** z) continue;
      tiles.push(
        <img
          key={`${z}/${x}/${y}`}
          src={`/tiles/${z}/${((x % 2 ** z) + 2 ** z) % 2 ** z}/${y}`}
          draggable={false}
          onError={(e) => ((e.target as HTMLImageElement).style.visibility = 'hidden')}
          style={{ position: 'absolute', left: (x * TILE - left) * scale, top: (y * TILE - top) * scale, width: TILE * scale + 0.5, height: TILE * scale + 0.5 }}
        />,
      );
    }

  const toLngLat = (px: number, py: number): LngLat => {
    const k = 2 ** view.zoom;
    const [ccx, ccy] = project(view.center);
    return unproject([ccx + (px - W / 2) / k, ccy + (py - H / 2) / k]);
  };
  const s = (p: LngLat) => toScreen(p, view, W, H);

  return (
    <div
      className={'picker' + (props.tool ? ' tool' : '')}
      style={{ width: W, height: H }}
      onPointerDown={(e) => {
        (e.target as Element).setPointerCapture?.(e.pointerId);
        drag.current = { x: e.clientX, y: e.clientY, c: cam.center, moved: false };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const dx = e.clientX - d.x;
        const dy = e.clientY - d.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
        if (!d.moved) return;
        const k = 2 ** view.zoom;
        const [px, py] = project(d.c);
        props.onCam({ center: unproject([px - dx / k, py - dy / k]), zoom: cam.zoom });
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        drag.current = null;
        if (d && !d.moved && props.onClickMap) {
          const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
          props.onClickMap(toLngLat(e.clientX - r.left, e.clientY - r.top));
        }
      }}
      onWheel={(e) => props.onCam({ center: cam.center, zoom: Math.max(3, Math.min(18.5, cam.zoom - e.deltaY / 400)) })}
    >
      <div className="tiles">{tiles}</div>
      <svg width={W} height={H} style={{ position: 'absolute', inset: 0 }}>
        {props.shapes.map((id) => {
          const sh = props.story.shapes[id];
          if (!sh) return null;
          const pts = sh.coords.map(s);
          const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0]},${p[1]}`).join(' ') + (sh.kind === 'area' ? 'Z' : '');
          const c = COLORS[sh.color ?? 'cyan'];
          return (
            <g key={id}>
              <path d={d} fill={sh.kind === 'area' ? c : 'none'} fillOpacity={0.25} stroke={c} strokeWidth={id === props.activeShape ? 3 : 2} />
              {id === props.activeShape && pts.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={3.5} fill="#fff" />)}
            </g>
          );
        })}
        {props.pins.map((id) => {
          const pl = props.story.places[id];
          if (!pl) return null;
          const [x, y] = s(pl.lngLat);
          return (
            <g key={id}>
              <circle cx={x} cy={y} r={5} fill={COLORS[pl.color ?? 'orange']} stroke="#fff" strokeWidth={2} />
              <text x={x + 8} y={y + 4} fontSize={11} fill="#fff" stroke="#000" strokeWidth={3} paintOrder="stroke" fontWeight={700}>
                {pl.name}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="zoomctl">
        <button type="button" onClick={() => props.onCam({ ...cam, zoom: Math.min(18.5, cam.zoom + 0.5) })}>+</button>
        <button type="button" onClick={() => props.onCam({ ...cam, zoom: Math.max(3, cam.zoom - 0.5) })}>−</button>
      </div>
      <div className="zoomlabel">zoom {cam.zoom.toFixed(1)}</div>
    </div>
  );
}
