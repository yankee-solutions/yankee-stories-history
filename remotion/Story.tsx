import React, { useMemo } from 'react';
import { AbsoluteFill, Audio, Img, interpolate, Sequence, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { flightBump, fly, MAX_TILT, project, stageSize, stageTransform, toScreen, unproject, warp } from './geo';
import { TileMap } from './TileMap';
import { FONT_BODY, FONT_CAPTION, FONT_SANS, FONT_TAG, loadFonts } from './fonts';
import type { Camera, CaptionMode, LngLat, Scene, Song, StoryProps, TagColor, Word } from './types';
import { LOOKS, lookOf, type Look } from './styles';

loadFonts();

import { COLORS } from './colors';
import { languageOf } from './languages';
import { Terrain3D, type Projector } from './Terrain3D';
import { Branding, ClipLayer, ExplainerCaption, GraphicLayer, HeadlineCard, headlineSeconds, phrases } from './Explainer';
export { COLORS };
export const OUTRO_SECONDS = 2.2;

/**
 * Keep text clear of TikTok/Reels/Shorts buttons: the app's tabs cover the top
 * ~150px, the caption and sound bar the bottom ~400px, and icons the right edge.
 */
const SAFE = { handleTop: 160, chipTop: 235, captionBottom: 470, creditsBottom: 410 };

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** Seconds of each scene used for the camera flight in: longer trips take longer. */
const flightSeconds = (len: number, bump = 0) => Math.min(len * 0.6, 1.6 + bump * 0.3);
const DRIFT = 0.22; // slow push-in during a scene, in zoom levels

function sceneSpans(props: StoryProps) {
  const { story, timing } = props;
  return story.scenes.map((s, i) => {
    const tm = timing.scenes.find((t) => t.id === s.id);
    const start = tm?.start ?? 0;
    const next = timing.scenes[i + 1];
    const end = next ? next.start : timing.duration;
    return { scene: s, start, end, words: tm?.words ?? [] };
  });
}

const ease = (p: number) => 0.5 - 0.5 * Math.cos(Math.PI * clamp01(p));

/** The scene's camera while it plays: p = 0 just after arriving, 1 at the end. */
export function holdCam(scene: Scene, p: number): Camera {
  const c = scene.camera;
  const a = scene.moveAmount ?? 1;
  const e = scene.move === 'still' ? 0 : ease(p);
  const shift = (dir: number) => {
    // a quarter of the screen width over the scene, centred on the framing
    const [x, y] = project(c.center);
    const dx = (dir * 0.25 * a * 1080 * (e - 0.5)) / Math.pow(2, c.zoom);
    return unproject([x + dx, y]);
  };
  switch (scene.move ?? 'push') {
    case 'still':
      return c;
    case 'pull':
      return { ...c, zoom: c.zoom - 0.35 * a * e };
    case 'pan-left':
      return { ...c, center: shift(-1) };
    case 'pan-right':
      return { ...c, center: shift(1) };
    case 'orbit':
      return { ...c, bearing: (c.bearing ?? 0) + 24 * a * (e - 0.5), zoom: c.zoom + 0.1 * a * e };
    case 'rise':
      return { ...c, tilt: Math.min(MAX_TILT, (c.tilt ?? 0) + 14 * a * e), zoom: c.zoom + 0.1 * a * e };
    default:
      return { ...c, zoom: c.zoom + DRIFT * a * e };
  }
}

/** Flight length into scene `idx` (0 for a cut). */
function flight(spans: ReturnType<typeof sceneSpans>, idx: number): { F: number; from: Camera | null; to: Camera } {
  const sp = spans[idx];
  const len = Math.max(0.5, sp.end - sp.start);
  const to = holdCam(sp.scene, 0);
  if (idx === 0) return { F: flightSeconds(len), from: { ...to, zoom: to.zoom - 1.2 }, to };
  if (sp.scene.transition === 'cut') return { F: 0, from: null, to };
  const from = holdCam(spans[idx - 1].scene, 1);
  return { F: flightSeconds(len, flightBump(from, to)), from, to };
}

/** Seconds into scene `idx` when the camera has landed. */
function arrival(spans: ReturnType<typeof sceneSpans>, idx: number): number {
  return flight(spans, idx).F;
}

/** Show the map arriving first; on short scenes bring the photo in early. */
const photoStart = (len: number, land: number) => (len - (land + 0.3) >= 3 ? land + 0.3 : 0.6);

function cameraAt(spans: ReturnType<typeof sceneSpans>, t: number): { cam: Camera; idx: number } {
  let idx = 0;
  for (let i = 0; i < spans.length; i++) if (t >= spans[i].start) idx = i;
  const sp = spans[idx];
  const len = Math.max(0.5, sp.end - sp.start);
  const local = t - sp.start;
  const { F, from, to } = flight(spans, idx);
  if (from && local < F) return { cam: fly(from, to, local / F), idx };
  return { cam: holdCam(sp.scene, (local - F) / Math.max(0.1, len - F)), idx };
}

// ---------- map ----------

/** The satellite map, rotated and tilted like the camera. */
const MapStage: React.FC<{ cam: Camera; W: number; H: number; tileUrl: string }> = ({ cam, W, H, tileUrl }) => {
  const [SW, SH] = stageSize(cam, W, H);
  if (SW === W && SH === H) return <TileMap cam={cam} W={W} H={H} tileUrl={tileUrl} />;
  return (
    <AbsoluteFill style={{ overflow: 'hidden', backgroundColor: '#0d2b2f' }}>
      <div
        style={{
          position: 'absolute',
          left: (W - SW) / 2,
          top: (H - SH) / 2,
          width: SW,
          height: SH,
          transform: stageTransform(cam),
          transformOrigin: '50% 50%',
        }}
      >
        <TileMap cam={{ center: cam.center, zoom: cam.zoom }} W={SW} H={SH} tileUrl={tileUrl} />
      </div>
      {/* a soft haze towards the horizon sells the 3D tilt */}
      {(cam.tilt ?? 0) > 1 && (
        <AbsoluteFill style={{ background: `linear-gradient(180deg, rgba(150,190,200,${Math.min(0.35, (cam.tilt ?? 0) / 90)}) 0%, rgba(0,0,0,0) 35%)` }} />
      )}
    </AbsoluteFill>
  );
};

// ---------- overlays ----------

const pathD = (pts: [number, number][], close: boolean) =>
  pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ') + (close ? ' Z' : '');

function pointAlong(pts: [number, number][], f: number): [number, number, number] {
  const seg: number[] = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    seg.push(d);
    total += d;
  }
  let target = f * total;
  for (let i = 1; i < pts.length; i++) {
    if (target <= seg[i - 1] || i === pts.length - 1) {
      const k = seg[i - 1] ? clamp01(target / seg[i - 1]) : 0;
      const a = pts[i - 1];
      const b = pts[i];
      return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, Math.atan2(b[1] - a[1], b[0] - a[0])];
    }
    target -= seg[i - 1];
  }
  return [pts[0][0], pts[0][1], 0];
}

const Overlays: React.FC<{ props: StoryProps; scene: Scene; cam: Camera; local: number; fps: number; proj?: Projector | null }> = ({
  props,
  scene,
  cam,
  local,
  fps,
  proj,
}) => {
  const { width: W, height: H } = useVideoConfig();
  const frame = Math.round(local * fps);
  const s = (p: LngLat): [number, number] => {
    if (proj) return proj(p);
    const [x, y] = warp(toScreen(p, cam, W, H), cam, W, H);
    return [x, y];
  };
  return (
    <AbsoluteFill>
      <svg width={W} height={H} style={{ position: 'absolute', overflow: 'visible' }}>
        {(scene.shapes ?? []).map((id, i) => {
          const sh = props.story.shapes[id];
          if (!sh) return null;
          const color = COLORS[sh.color ?? 'cyan'];
          const pts = sh.coords.map(s);
          const draw = clamp01((local - 0.5 - i * 0.3) / 1.1);
          const fill = clamp01((local - 1.3 - i * 0.3) / 0.6);
          const d = pathD(pts, sh.kind === 'area');
          const boat =
            sh.kind === 'route' && sh.vessel && draw >= 1
              ? pointAlong(pts, 0.5 - 0.5 * Math.cos(((local - 1.6) / 5) * Math.PI * 2))
              : null;
          return (
            <g key={id}>
              {sh.kind === 'area' && <path d={d} fill={color} fillOpacity={0.28 * fill} />}
              <path
                d={d}
                fill="none"
                stroke={color}
                strokeWidth={sh.kind === 'route' ? 9 : 6}
                strokeLinejoin="round"
                strokeLinecap="round"
                pathLength={1}
                strokeDasharray={`${draw} 1`}
                style={{ filter: `drop-shadow(0 0 10px ${color}) drop-shadow(0 0 3px ${color})` }}
              />
              {sh.kind === 'route' && sh.dashed && draw >= 1 && (
                <path
                  d={d}
                  fill="none"
                  stroke="#0b1b1d"
                  strokeWidth={4}
                  strokeDasharray="14 18"
                  strokeDashoffset={-frame * 1.5}
                />
              )}
              {boat && (
                <g transform={`translate(${boat[0]},${boat[1]})`}>
                  <circle r={26} fill="#fff" stroke={color} strokeWidth={6} />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={28}
                    style={{ fontFamily: 'Noto Color Emoji, sans-serif' }}
                  >
                    ⛴
                  </text>
                </g>
              )}
            </g>
          );
        })}
      </svg>
      {(scene.pins ?? []).map((id, i) => {
        const pl = props.story.places[id];
        if (!pl) return null;
        const [x, y] = s(pl.lngLat);
        const color = COLORS[pl.color ?? 'orange'];
        const pop = spring({ frame: frame - 8 - i * 7, fps, config: { damping: 12, stiffness: 160 } });
        const pulse = (frame % 45) / 45;
        return (
          <div key={id} style={{ position: 'absolute', left: x, top: y, transform: `scale(${pop})` }}>
            <div
              style={{
                position: 'absolute',
                left: -32 * (0.4 + pulse),
                top: -32 * (0.4 + pulse),
                width: 64 * (0.4 + pulse),
                height: 64 * (0.4 + pulse),
                borderRadius: '50%',
                border: `4px solid ${color}`,
                opacity: 1 - pulse,
              }}
            />
            <div
              style={{
                position: 'absolute',
                left: -11,
                top: -11,
                width: 22,
                height: 22,
                borderRadius: '50%',
                background: color,
                border: '4px solid #fff',
                boxShadow: '0 2px 8px rgba(0,0,0,.5)',
              }}
            />
            {props.story.style?.captions === 'explainer' ? (
              <div
                style={{
                  position: 'absolute',
                  bottom: 20,
                  left: 0,
                  transform: 'translateX(-50%)',
                  fontFamily: FONT_SANS,
                  fontWeight: 700,
                  fontSize: 36,
                  color: '#fff',
                  whiteSpace: 'nowrap',
                  textShadow: '0 2px 10px rgba(0,0,0,.7), 0 1px 2px rgba(0,0,0,.6)',
                }}
              >
                {pl.name}
              </div>
            ) : (
            <div
              style={{
                position: 'absolute',
                bottom: 22,
                left: 0,
                transform: 'translateX(-50%) rotate(-2deg)',
                background: color,
                color: '#111',
                fontFamily: lookOf(props.story.style?.text).chip.font,
                fontSize: 34,
                padding: '6px 14px 4px',
                whiteSpace: 'nowrap',
                textTransform: 'uppercase',
                border: '3px solid #111',
                boxShadow: '5px 5px 0 #111',
              }}
            >
              {pl.name}
            </div>
            )}
          </div>
        );
      })}
    </AbsoluteFill>
  );
};

// ---------- text layers ----------

const Chip: React.FC<{ text: string; color: string; size: number; delay: number; frame: number; fps: number; rot: number; look?: Look }> = ({
  text,
  color,
  size,
  delay,
  frame,
  fps,
  rot,
  look = LOOKS.poster,
}) => {
  const p = spring({ frame: frame - delay, fps, config: { damping: 13, stiffness: 170 } });
  return (
    <div
      style={{
        display: 'inline-block',
        fontFamily: look.chip.font,
        fontSize: size,
        lineHeight: 1.05,
        padding: `${size * 0.16}px ${size * 0.34}px ${size * 0.1}px`,
        textTransform: look.chip.upper ? 'uppercase' : 'none',
        maxWidth: 920,
        textAlign: 'center',
        ...look.chip.style(color),
        transform: `rotate(${rot * look.chip.tilt}deg) scale(${p})`,
      }}
    >
      {text}
    </div>
  );
};

const isKey = (w: string, prev?: string) => {
  const c = w.replace(/[^\p{L}\p{N}]/gu, '');
  if (/\d/.test(c)) return true;
  const sentenceStart = !prev || /[.!?:]$/.test(prev);
  return !sentenceStart && /^\p{Lu}/u.test(c) && c.length > 1;
};

const clean = (w: string) => w.replace(/[,.;:!?"“”]+$/g, '').replace(/^["“]/, '');

const Caption: React.FC<{ words: Word[]; t: number; fps: number; look: Look; mode: CaptionMode }> = ({ words, t, fps, look, mode }) => {
  let i = -1;
  for (let k = 0; k < words.length; k++) if (t >= words[k].start - 0.02) i = k;
  if (i < 0) return null;
  const w = words[i];
  if (t > w.end + 0.6) return null; // pause: clear the caption
  const c = look.caption;
  if (mode === 'phrase') {
    // groups of up to 4 words, broken at punctuation; the spoken word lights up
    const groups: number[][] = [];
    let cur: number[] = [];
    words.forEach((x, k) => {
      cur.push(k);
      if (cur.length >= 4 || /[.!?,:;]$/.test(x.text) || (words[k + 1] && words[k + 1].start - x.end > 0.35)) {
        groups.push(cur);
        cur = [];
      }
    });
    if (cur.length) groups.push(cur);
    const g = groups.find((gr) => gr.includes(i)) ?? [i];
    const since = (t - words[g[0]].start) * fps;
    const pop = spring({ frame: since, fps, config: { damping: 14, stiffness: 220 }, from: 0.85, to: 1 });
    const size = c.size * 0.62;
    return (
      <div style={{ position: 'absolute', bottom: SAFE.captionBottom, left: 70, right: 70, textAlign: 'center', transform: `scale(${pop})`, lineHeight: 1.1 }}>
        {g.map((k) => {
          const on = k === i;
          const said = k <= i;
          const key = isKey(words[k].text, words[k - 1]?.text);
          return (
            <span
              key={k}
              style={{
                fontFamily: c.font,
                fontSize: size,
                textTransform: c.upper ? 'uppercase' : 'none',
                color: on ? (key ? c.keyColor : COLORS.lime) : said ? '#fff' : 'rgba(255,255,255,.55)',
                display: 'inline-block',
                margin: `0 ${size * 0.12}px`,
                transform: on ? 'scale(1.08)' : 'none',
                ...c.style(on && key),
              }}
            >
              {clean(words[k].text)}
            </span>
          );
        })}
      </div>
    );
  }
  const since = (t - w.start) * fps;
  const pop = spring({ frame: since, fps, config: { damping: 11, stiffness: 260 }, from: 0.75, to: 1 });
  const key = isKey(w.text, words[i - 1]?.text);
  const text = clean(w.text);
  return (
    <div style={{ position: 'absolute', bottom: SAFE.captionBottom, width: '100%', textAlign: 'center', transform: `scale(${pop})` }}>
      <span
        style={{
          fontFamily: c.font,
          fontSize: text.length > 10 ? c.size * 0.8 : c.size,
          color: key ? c.keyColor : '#fff',
          textTransform: c.upper ? 'uppercase' : 'none',
          display: 'inline-block',
          ...c.style(key),
        }}
      >
        {text}
      </span>
    </div>
  );
};

const PhotoCard: React.FC<{ props: StoryProps; scene: Scene; local: number; len: number; fps: number; idx: number; land: number }> = ({
  props,
  scene,
  local,
  len,
  fps,
  idx,
  land,
}) => {
  if (!scene.photo) return null;
  const startAt = photoStart(len, land);
  const frame = (local - startAt) * fps;
  const p = spring({ frame, fps, config: { damping: 14, stiffness: 120 } });
  const out = interpolate(local, [len - 0.35, len - 0.05], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const src = /^https?:|^data:/.test(scene.photo.src) ? scene.photo.src : props.assetBase + scene.photo.src;
  const rot = idx % 2 ? 2.5 : -2.5;
  if (frame < 0) return null; // not its moment yet
  const fadeIn = interpolate(frame, [0, 6], [0, 1], { extrapolateRight: 'clamp' });
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', opacity: out * fadeIn }}>
      <AbsoluteFill style={{ background: `rgba(5,15,18,${0.45 * p})` }} />
      <div
        style={{
          transform: `translateY(${(1 - p) * 500 - 120}px) rotate(${rot * p}deg) scale(${0.8 + 0.2 * p})`,
          background: '#fff',
          padding: '16px 16px 18px',
          boxShadow: '0 30px 80px rgba(0,0,0,.6)',
          width: 860,
        }}
      >
        <Img src={src} style={{ width: '100%', height: 560, objectFit: 'cover', display: 'block' }} />
        {scene.photo.caption && (
          <div style={{ fontFamily: FONT_TAG, fontSize: 38, color: '#111', padding: '16px 6px 0', textTransform: 'uppercase' }}>
            {scene.photo.caption}
          </div>
        )}
        {scene.photo.credit && (
          <div style={{ fontFamily: FONT_BODY, fontWeight: 600, fontSize: 19, color: '#666', padding: '8px 6px 0' }}>
            {scene.photo.credit}
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};

const YEAR_H = 250;
const YEAR_SLOTS = [560, 1000, 380];
/** First year-stamp position whose box has no pin label in it. */
function yearTop(props: StoryProps, scene: Scene, W: number, H: number): number {
  const pins = (scene.pins ?? []).map((id) => props.story.places[id]).filter(Boolean);
  const halfW = 120 * (scene.year?.length ?? 4) * 0.5 + 60;
  for (const top of YEAR_SLOTS) {
    // a pin's label sits ~80px above its dot and is ~21px wide per letter
    const hit = pins.some((pl) => {
      const [x, y] = warp(toScreen(pl.lngLat, scene.camera, W, H), scene.camera, W, H);
      const labelHalf = pl.name.length * 11 + 30;
      return Math.abs(x - W / 2) < halfW + labelHalf && y > top - 40 && y - 80 < top + YEAR_H;
    });
    if (!hit) return top;
  }
  return YEAR_SLOTS[0];
}

const YearStamp: React.FC<{ year: string; local: number; fps: number; top: number; font?: string }> = ({ year, local, fps, top, font = FONT_CAPTION }) => {
  const p = spring({ frame: (local - 0.2) * fps, fps, config: { damping: 15, stiffness: 120 } });
  return (
    <div
      style={{
        position: 'absolute',
        top,
        width: '100%',
        textAlign: 'center',
        fontFamily: font,
        fontSize: YEAR_H,
        lineHeight: 1,
        color: 'rgba(200,245,58,0.14)',
        WebkitTextStroke: `6px ${COLORS.lime}`,
        opacity: p,
        transform: `translateY(${(1 - p) * 60}px)`,
        textShadow: '0 0 40px rgba(0,0,0,.35)',
      }}
    >
      {year}
    </div>
  );
};

// ---------- sound ----------

/** 0..1: how much the narrator is speaking at time t (smoothed, gaps < 0.6s bridged). */
function speaking(words: Word[], t: number): number {
  let v = 0;
  for (const w of words) {
    const a = w.start - 0.15;
    const b = w.end + 0.45;
    if (t < a - 0.25 || t > b + 0.3) continue;
    const up = clamp01((t - (a - 0.25)) / 0.25);
    const down = clamp01((b + 0.3 - t) / 0.3);
    v = Math.max(v, Math.min(up, down));
    if (v >= 1) break;
  }
  return v;
}

const SoundLayer: React.FC<{ props: StoryProps; spans: ReturnType<typeof sceneSpans>; words: Word[] }> = ({ props, spans, words }) => {
  const { fps, durationInFrames } = useVideoConfig();
  const m = props.story.music;
  const musicSrc = m?.src ? (/^https?:|^data:/.test(m.src) ? m.src : props.assetBase + m.src) : null;
  const end = durationInFrames / fps;
  const sfx = props.story.sfx !== false;
  const cues: { at: number; src: string; vol: number }[] = [];
  if (sfx) {
    spans.forEach((sp, i) => {
      if (i > 0) {
        const { F, from, to } = flight(spans, i);
        const far = !!from && F > 0 && (flightBump(from, to) > 0.3 || Math.abs(from.zoom - to.zoom) >= 2);
        if (far) cues.push({ at: sp.start, src: 'sfx/whoosh.wav', vol: 0.32 });
        if (F === 0) cues.push({ at: sp.start, src: 'sfx/thump.wav', vol: 0.25 });
      }
      if (sp.scene.year) cues.push({ at: sp.start + 0.2, src: 'sfx/thump.wav', vol: 0.45 });
      if (sp.scene.photo?.src || sp.scene.song) {
        cues.push({ at: sp.start + photoStart(Math.max(0.5, sp.end - sp.start), arrival(spans, i)), src: 'sfx/pop.wav', vol: 0.35 });
      }
    });
  }
  return (
    <>
      {musicSrc && m && (
        <Audio
          src={musicSrc}
          loop
          startFrom={Math.round((m.start || 0) * fps)}
          volume={(f) => {
            const t = f / fps;
            const sp = spans.find((x) => t >= x.start && t < x.end);
            const duck = sp?.scene.musicUp ? 1 : 1 - (1 - (m.duck ?? 0.3)) * speaking(words, t);
            const fadeIn = clamp01(t / 1.0);
            const fadeOut = clamp01((end - t) / 1.5);
            return (m.volume ?? 0.25) * duck * fadeIn * fadeOut;
          }}
        />
      )}
      {cues.map((c, i) => (
        <Sequence key={i} from={Math.round(c.at * fps)} durationInFrames={Math.round(1.5 * fps)} layout="none">
          <Audio src={staticFile(c.src)} volume={c.vol} />
        </Sequence>
      ))}
    </>
  );
};

/** "Now playing" card for a song the scene is about. */
const SongCard: React.FC<{ song: Song; local: number; len: number; fps: number; land: number; label: string }> = ({ song, local, len, fps, land, label }) => {
  const p = spring({ frame: (local - photoStart(len, land)) * fps, fps, config: { damping: 14, stiffness: 130 } });
  const out = interpolate(local, [len - 0.35, len - 0.05], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const frame = local * fps;
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', opacity: out }}>
      <div
        style={{
          transform: `translateY(${(1 - p) * 400 - 60}px) scale(${0.85 + 0.15 * p})`,
          width: 860,
          background: 'rgba(8,20,22,.92)',
          border: `5px solid ${COLORS.lime}`,
          boxShadow: '12px 12px 0 #111',
          padding: '34px 40px 38px',
          display: 'flex',
          gap: 34,
          alignItems: 'center',
        }}
      >
        <div
          style={{
            width: 170,
            height: 170,
            flex: 'none',
            borderRadius: '50%',
            background: `radial-gradient(circle, ${COLORS.lime} 0 15%, #111 16% 22%, #222 23% 100%)`,
            boxShadow: 'inset 0 0 0 10px #000',
            transform: `rotate(${frame * 6}deg)`,
          }}
        >
          <div style={{ width: '100%', height: '100%', borderRadius: '50%', background: 'repeating-radial-gradient(circle, rgba(255,255,255,.06) 0 2px, transparent 2px 7px)' }} />
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontFamily: FONT_BODY, fontWeight: 800, fontSize: 26, letterSpacing: 4, color: COLORS.lime, textTransform: 'uppercase' }}>
            ♪ {song.label || label}
          </div>
          <div style={{ fontFamily: FONT_TAG, fontSize: 58, lineHeight: 1.05, color: '#fff', textTransform: 'uppercase', marginTop: 10 }}>{song.title}</div>
          {(song.artist || song.year) && (
            <div style={{ fontFamily: FONT_BODY, fontWeight: 600, fontSize: 32, color: 'rgba(255,255,255,.8)', marginTop: 12 }}>
              {[song.artist, song.year].filter(Boolean).join(' · ')}
            </div>
          )}
          {/* little equaliser */}
          <div style={{ display: 'flex', gap: 8, marginTop: 20, height: 40, alignItems: 'flex-end' }}>
            {[0, 1, 2, 3, 4, 5, 6].map((k) => (
              <div key={k} style={{ width: 12, background: COLORS.lime, height: 10 + 30 * Math.abs(Math.sin(frame / (4 + k) + k * 1.7)) }} />
            ))}
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

/** Explainer-mode headline: one clean line, e.g. "■ 2013 · LAGOS → NAIROBI", with an optional smaller line. */
const Kicker: React.FC<{ year?: string; tag?: string; sub?: string; accent: string; local: number; fps: number; top: number }> = ({ year, tag, sub, accent, local, fps, top }) => {
  const p = spring({ frame: local * fps - 3, fps, config: { damping: 18, stiffness: 160 } });
  const line = [year, tag].filter(Boolean).join('  ·  ');
  return (
    <div style={{ position: 'absolute', top, left: 70, right: 70, opacity: p, transform: `translateY(${(1 - p) * -16}px)`, fontFamily: FONT_SANS, color: '#fff', textShadow: '0 2px 10px rgba(0,0,0,.6)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontWeight: 800, fontSize: 38, letterSpacing: 1.5, textTransform: 'uppercase' }}>
        <span style={{ width: 16, height: 16, background: accent, flex: 'none', boxShadow: '0 0 0 3px rgba(0,0,0,.25)' }} />
        <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{line}</span>
      </div>
      {sub && <div style={{ fontWeight: 500, fontSize: 30, marginTop: 6, marginLeft: 30, opacity: 0.9 }}>{sub}</div>}
    </div>
  );
};

// ---------- composition ----------

export const StoryVideo: React.FC<StoryProps> = (props) => {
  const frame = useCurrentFrame();
  const { fps, width: W, height: H, durationInFrames } = useVideoConfig();
  const t = frame / fps;
  const spans = useMemo(() => sceneSpans(props), [props]);
  const allWords = useMemo(() => spans.flatMap((s) => s.words), [spans]);
  const { cam, idx } = cameraAt(spans, Math.min(t, props.timing.duration));
  const sp = spans[idx];
  const local = t - sp.start;
  const len = sp.end - sp.start;
  const sceneFrame = local * fps;
  const outroStart = props.timing.duration;
  const inOutro = t >= outroStart;
  const tagColor = COLORS[sp.scene.tagColor ?? 'lime'];
  const look = lookOf(props.story.style?.text);
  const capMode = props.story.style?.captions ?? 'pop';
  const groups = useMemo(() => phrases(allWords), [allWords]);
  const asset = (src: string) => (/^https?:|^data:/.test(src) ? src : props.assetBase + src);
  const sc = sp.scene;
  // where the explainer caption sits, so it never covers a headline clipping or a graphic
  const g = sc.graphic;
  const explainer = capMode === 'explainer';
  // explainer mode: a small kicker line (year · headline) replaces the big stickers
  const base = explainer && (sc.tag || sc.year) ? 380 : 320;
  // while a headline clipping is up, the caption sits low (below where the map's pins are)
  const capPlace: { top: number; align: 'left' | 'right' } = sc.headline && local < headlineSeconds(len) + 0.3
    ? { top: 1180, align: 'left' }
    : g && (g.kind === 'counter' || g.kind === 'timer')
      ? { top: base + 10, align: 'right' }
      : g?.kind === 'stat'
        ? { top: base + 320, align: 'left' }
        : { top: base + (explainer ? 0 : 160), align: 'left' };
  const headlineTop = base - 20;
  const graphicTop = sc.headline && local < headlineSeconds(len) + 0.3 ? base + 680 : g?.kind === 'bars' ? (explainer ? base + 300 : 330) : base;

  return (
    <AbsoluteFill style={{ backgroundColor: '#0d2b2f' }}>
      {props.story.style?.map3d ? (
        <Terrain3D cam={cam} W={W} H={H} tileUrl={props.tileUrl}>
          {(proj) => proj && !inOutro && !sc.clip?.src && <Overlays props={props} scene={sp.scene} cam={cam} local={local} fps={fps} proj={proj} />}
        </Terrain3D>
      ) : (
        <MapStage cam={cam} W={W} H={H} tileUrl={props.tileUrl} />
      )}
      {!inOutro && sc.clip?.src && <ClipLayer key={'c' + idx} clip={sc.clip} src={asset(sc.clip.src)} local={local} len={len} fps={fps} />}
      {sp.scene.transition === 'cut' && idx > 0 && local < 0.2 && (
        <AbsoluteFill style={{ background: '#fff', opacity: 0.55 * (1 - local / 0.2) }} />
      )}
      {/* legibility gradients */}
      <AbsoluteFill
        style={{
          background:
            'linear-gradient(180deg, rgba(0,0,0,.55) 0%, rgba(0,0,0,0) 22%, rgba(0,0,0,0) 62%, rgba(0,0,0,.6) 100%)',
        }}
      />
      {!inOutro && !sc.clip?.src && !props.story.style?.map3d && <Overlays props={props} scene={sp.scene} cam={cam} local={local} fps={fps} />}
      {!inOutro && sc.headline && <HeadlineCard key={'h' + idx} h={sc.headline} local={local} len={len} fps={fps} top={headlineTop} />}
      {!inOutro && g && <GraphicLayer key={'g' + idx} g={g} local={local} len={len} fps={fps} accent={props.story.brand.accent || COLORS.lime} top={graphicTop} />}
      {!inOutro && explainer && (sc.tag || sc.year) && (
        <Kicker key={'k' + idx} year={sc.year} tag={sc.tag} sub={sc.subtag} accent={tagColor} local={local} fps={fps} top={SAFE.chipTop + 10} />
      )}
      {!inOutro && !explainer && sp.scene.year && !(sp.scene.song && !sp.scene.photo) && (
        <YearStamp key={'y' + idx} year={sp.scene.year} local={local} fps={fps} top={yearTop(props, sp.scene, W, H)} font={look.caption.font} />
      )}
      {!inOutro && <PhotoCard props={props} scene={sp.scene} local={local} len={len} fps={fps} idx={idx} land={arrival(spans, idx)} />}
      {!inOutro && sp.scene.song && !sp.scene.photo && (
        <SongCard key={'s' + idx} song={sp.scene.song} local={local} len={len} fps={fps} land={arrival(spans, idx)} label={languageOf(props.story.language).ui.nowPlaying} />
      )}

      {/* headline chips */}
      {!inOutro && !explainer && sp.scene.tag && !sc.headline && (
        <div style={{ position: 'absolute', top: SAFE.chipTop, width: '100%', textAlign: 'center' }}>
          <Chip text={sp.scene.tag} color={tagColor} size={70} delay={2} frame={sceneFrame} fps={fps} rot={-2} look={look} />
          {sp.scene.subtag && (
            <div style={{ marginTop: 26 }}>
              <Chip text={sp.scene.subtag} color={COLORS.pink} size={40} delay={8} frame={sceneFrame} fps={fps} rot={1.5} look={look} />
            </div>
          )}
        </div>
      )}

      {!inOutro &&
        (capMode === 'explainer' ? (
          <ExplainerCaption words={allWords} groups={groups} t={t} fps={fps} top={capPlace.top} align={capPlace.align} />
        ) : (
          <Caption words={allWords} t={t} fps={fps} look={look} mode={capMode} />
        ))}
      {!inOutro && sc.clip?.credit && (
        <div style={{ position: 'absolute', bottom: SAFE.creditsBottom + 30, width: '100%', textAlign: 'center', fontFamily: FONT_BODY, fontWeight: 600, fontSize: 18, color: 'rgba(255,255,255,.7)', textShadow: '0 1px 4px rgba(0,0,0,.8)' }}>
          Video: {sc.clip.credit}
        </div>
      )}

      {inOutro && (
        <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', background: 'rgba(5,15,18,.55)' }}>
          <Chip text={languageOf(props.story.language).ui.follow} color={COLORS.lime} size={72} delay={0} frame={(t - outroStart) * fps} fps={fps} rot={-2} look={look} />
          <div style={{ marginTop: 40 }}>
            <Chip text={props.story.brand.handle} color={COLORS.white} size={52} delay={8} frame={(t - outroStart) * fps} fps={fps} rot={1.5} look={look} />
          </div>
        </AbsoluteFill>
      )}

      {/* progress bar + handle + credits */}
      <div style={{ position: 'absolute', top: 0, left: 0, height: 10, width: (W * frame) / durationInFrames, background: props.story.brand.accent || COLORS.lime }} />
      <Branding
        logo={props.story.brand.logo ? asset(props.story.brand.logo) : undefined}
        handle={props.story.brand.handle}
        series={props.story.brand.series}
        top={SAFE.handleTop}
      />
      <div
        style={{
          position: 'absolute',
          bottom: SAFE.creditsBottom,
          width: '100%',
          textAlign: 'center',
          fontFamily: FONT_BODY,
          fontWeight: 600,
          // one line: shrink long credit lines instead of wrapping
          fontSize: Math.max(12, Math.min(18, 1650 / Math.max(1, props.story.credits.length))),
          whiteSpace: 'nowrap',
          letterSpacing: 0.3,
          textShadow: '0 1px 4px rgba(0,0,0,.8)',
          color: 'rgba(255,255,255,.6)',
          textTransform: 'uppercase',
        }}
      >
        {props.story.credits}
      </div>
      {props.audioSrc && <Audio src={props.audioSrc} />}
      {props.audioSrc && <SoundLayer props={props} spans={spans} words={allWords} />}
    </AbsoluteFill>
  );
};

// ---------- cover image ----------

/** Still cover for TikTok/Reels: the first scene's map, a big title and the handle. */
export const CoverStill: React.FC<StoryProps> = (props) => {
  const { width: W, height: H, fps } = useVideoConfig();
  const sc = props.story.scenes[0];
  const words = (props.story.coverText || props.story.title).toUpperCase();
  const size = words.length > 26 ? 110 : words.length > 16 ? 130 : 160;
  const look = lookOf(props.story.style?.text);
  return (
    <AbsoluteFill style={{ backgroundColor: '#0d2b2f' }}>
      {sc && <TileMap cam={{ center: sc.camera.center, zoom: sc.camera.zoom - 0.6 }} W={W} H={H} tileUrl={props.tileUrl} />}
      <AbsoluteFill style={{ background: 'linear-gradient(180deg, rgba(0,0,0,.35), rgba(0,0,0,.15) 40%, rgba(0,0,0,.7))' }} />
      {sc && <Overlays props={props} scene={{ ...sc, pins: [] }} cam={{ center: sc.camera.center, zoom: sc.camera.zoom - 0.6 }} local={6} fps={fps} />}
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', padding: '0 70px', top: -120 }}>
        <div
          style={{
            fontSize: size,
            lineHeight: 1.02,
            textAlign: 'center',
            color: '#fff',
            textTransform: 'uppercase',
            ...look.caption.style(false),
            fontFamily: look.caption.font,
            transform: 'none',
          }}
        >
          {words}
        </div>
        <div style={{ marginTop: 50 }}>
          <Chip text={props.story.brand.handle} color={COLORS.lime} size={54} delay={-30} frame={0} fps={fps} rot={-2} look={look} />
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
