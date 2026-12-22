// 3D map: satellite photos draped over real elevation (AWS Terrain Tiles), with sky and haze.
// Drawn with MapLibre; every video frame waits until the map has fully drawn that camera.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AbsoluteFill, continueRender, delayRender, useCurrentFrame } from 'remotion';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { Camera, LngLat } from './types';

/** The map is drawn a little smaller and scaled up: much faster without a graphics card, hardly softer. */
const RATIO = 0.75;
/** Extra map drawn around the frame so tilted views never show missing corners. */
const OVER = 0.12;

export type Projector = (p: LngLat) => [number, number];

/** How far the 3D camera leans: flat scenes still get a view of the land, tilted ones look out to the horizon. */
export const pitchOf = (cam: Camera) => {
  // whole countries and continents stay almost flat (a tilted world map shows its stretched poles);
  // from region level down the camera leans in to show the hills
  const k = Math.max(0, Math.min(1, (cam.zoom - 5.5) / 4));
  return Math.min(76, (8 + (cam.tilt ?? 0) * 0.5) * (1 - k) + (42 + (cam.tilt ?? 0)) * k);
};

const abs = (u: string) => (/^https?:/.test(u) ? u : `${typeof window !== 'undefined' ? window.location.origin : ''}${u.startsWith('/') ? '' : '/'}${u}`);

export const Terrain3D: React.FC<{
  cam: Camera;
  W: number;
  H: number;
  tileUrl: string;
  exaggeration?: number;
  children?: (project: Projector | null) => React.ReactNode;
}> = ({ cam, W, H, tileUrl, exaggeration = 1.6, children }) => {
  const frame = useCurrentFrame();
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<maplibregl.Map | null>(null);
  const [, setDrawn] = useState(-1);

  useEffect(() => {
    if (!box.current) return;
    const handle = delayRender('Loading the 3D map', { timeoutInMilliseconds: 110000 });
    const sat = abs(tileUrl);
    const dem = sat.replace('/tiles/', '/dem/');
    const m = new maplibregl.Map({
      container: box.current,
      style: {
        version: 8,
        sources: {
          sat: { type: 'raster', tiles: [sat], tileSize: 256, maxzoom: 18 },
          dem: { type: 'raster-dem', tiles: [dem], tileSize: 256, encoding: 'terrarium', maxzoom: 14 },
        },
        layers: [
          { id: 'sat', type: 'raster', source: 'sat', paint: { 'raster-fade-duration': 0 } },
        ],
        terrain: { source: 'dem', exaggeration },
        sky: {
          'sky-color': '#7fb4d8',
          'horizon-color': '#e6eef2',
          'fog-color': '#c9d8de',
          'sky-horizon-blend': 0.6,
          'horizon-fog-blend': 0.7,
          'fog-ground-blend': 0.75,
          'atmosphere-blend': 0.6,
        },
      },
      center: cam.center as [number, number],
      zoom: cam.zoom - 1,
      bearing: cam.bearing ?? 0,
      pitch: pitchOf(cam),
      maxPitch: 85,
      interactive: false,
      attributionControl: false,
      fadeDuration: 0,
      pixelRatio: RATIO,
      canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true },
    });
    let done = false;
    const ready = () => {
      if (done) return;
      done = true;
      setMap(m);
      continueRender(handle);
    };
    m.once('load', ready);
    m.once('error', ready);
    return () => {
      if (!done) continueRender(handle);
      m.remove();
    };
    // the map is made once; the camera moves it every frame below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const key = `${cam.center[0]},${cam.center[1]},${cam.zoom},${cam.bearing ?? 0},${cam.tilt ?? 0}`;
  useLayoutEffect(() => {
    if (!map) return;
    const handle = delayRender(`3D map frame ${frame}`, { timeoutInMilliseconds: 110000 });
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      setDrawn(frame);
      continueRender(handle);
    };
    // a tile that never arrives must not stall the whole video
    const timer = setTimeout(finish, 45000);
    map.jumpTo({ center: cam.center as [number, number], zoom: cam.zoom - 1, bearing: cam.bearing ?? 0, pitch: pitchOf(cam) });
    map.once('idle', finish);
    map.triggerRepaint();
    return () => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        continueRender(handle);
      }
    };
  }, [map, key, frame]);

  const project: Projector | null = map
    ? (p) => {
        const pt = map.project(p as [number, number]);
        return [pt.x - W * OVER, pt.y - H * OVER];
      }
    : null;

  return (
    <AbsoluteFill style={{ background: 'linear-gradient(180deg, #7fb4d8 0%, #dfe9ee 40%, #c9d8de 100%)', overflow: 'hidden' }}>
      <div ref={box} style={{ position: 'absolute', left: -W * OVER, top: -H * OVER, width: W * (1 + 2 * OVER), height: H * (1 + 2 * OVER) }} />
      {children?.(project)}
    </AbsoluteFill>
  );
};
