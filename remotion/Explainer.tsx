// News-explainer pieces: newspaper-clipping headlines, explainer captions,
// small infographics, full-screen video clips and the logo / series label.
import React from 'react';
import { AbsoluteFill, Img, interpolate, Loop, OffthreadVideo, spring } from 'remotion';
import { COLORS } from './colors';
import { FONT_NEWS, FONT_SANS } from './fonts';
import type { Clip, Graphic, Headline, Word } from './types';

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const fadeOut = (local: number, len: number) =>
  interpolate(local, [len - 0.35, len - 0.05], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

/** Small deterministic random numbers, so torn edges look the same in every frame. */
function rand(seed: number) {
  let s = seed % 2147483647 || 1;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}
/** A clip-path with ragged top and bottom edges, like paper torn out of a newspaper. */
function torn(seed: number, depth = 2.2) {
  const r = rand(seed);
  const top: string[] = [];
  const bottom: string[] = [];
  for (let x = 0; x <= 100; x += 2.5) top.push(`${x}% ${(r() * depth).toFixed(2)}%`);
  for (let x = 100; x >= 0; x -= 2.5) bottom.push(`${x}% ${(100 - r() * depth).toFixed(2)}%`);
  return `polygon(${[...top, ...bottom].join(',')})`;
}
const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);

// ---------- headline clipping ----------

/** How long a headline clipping stays up in a scene. */
export const headlineSeconds = (len: number) => Math.min(len - 0.2, 5.5);

export const HeadlineCard: React.FC<{ h: Headline; local: number; len: number; fps: number; top: number }> = ({ h, local, len, fps, top }) => {
  const p = spring({ frame: (local - 0.15) * fps, fps, config: { damping: 15, stiffness: 120 } });
  const stay = headlineSeconds(len);
  const away = spring({ frame: (local - stay) * fps, fps, config: { damping: 18, stiffness: 140 } });
  if (local < 0.15 || (local > stay && away > 0.99)) return null;
  const marks = (h.highlight ?? []).flatMap((x) => x.toLowerCase().split(/\s+/)).filter(Boolean);
  const words = h.text.split(/\s+/);
  const seed = hash(h.text);
  return (
    <div
      style={{
        position: 'absolute',
        top,
        left: 0,
        width: '100%',
        opacity: fadeOut(local, len),
        transform: `translateX(${(1 - p) * -1100 + (local > stay ? away * -1200 : 0)}px) rotate(${-3 + p}deg)`,
      }}
    >
      {/* torn coloured strip behind the clipping */}
      <div style={{ position: 'absolute', top: 30, left: 660, width: 380, height: '86%', background: '#e8642c', clipPath: torn(seed + 1, 3), transform: 'rotate(4deg)' }} />
      <div
        style={{
          position: 'relative',
          marginLeft: 60,
          width: 880,
          padding: '40px 46px 44px',
          background: 'linear-gradient(180deg, #f4efe3 0%, #ebe4d4 100%)',
          clipPath: torn(seed),
          filter: 'drop-shadow(0 18px 30px rgba(0,0,0,.45))',
          color: '#1b1b1b',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', fontFamily: FONT_SANS, fontWeight: 700, fontSize: 25, letterSpacing: 0.5 }}>
          <span>{h.outlet}</span>
          {h.date && <span style={{ fontWeight: 500 }}>{h.date}</span>}
        </div>
        <div style={{ height: 3, background: '#1b1b1b', margin: '12px 0 18px' }} />
        <div style={{ fontFamily: FONT_NEWS, fontWeight: 600, fontSize: h.text.length > 70 ? 54 : 64, lineHeight: 1.1 }}>
          {words.map((w, i) => {
            const on = marks.includes(w.toLowerCase().replace(/[^\p{L}\p{N}-]/gu, ''));
            return (
              <span
                key={i}
                style={
                  on
                    ? { background: 'linear-gradient(180deg, transparent 18%, #f5d330 18%, #f5d330 92%, transparent 92%)', padding: '0 4px', margin: '0 -4px' }
                    : undefined
                }
              >
                {w}{' '}
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
};

// ---------- explainer captions ----------

const STOP = new Set(
  'the a an and or but of to in on at for with from by as is are was were be been it its this that these those you your we our they their he she his her i my me not no so than then there here have has had do does did will would can could just very also into onto about over under after before when while what which who whom how why where yes ya na wa la kwa ni katika ili hii hiyo huo hao'.split(' '),
);
const bare = (w: string) => w.replace(/[^\p{L}\p{N}'-]/gu, '');

/** The word in a phrase to make big: a number or name if there is one, else the longest real word. */
function emphasis(words: Word[], idx: number[]): number {
  let best = -1;
  let score = 0;
  for (const k of idx) {
    const w = bare(words[k].text);
    if (!w || STOP.has(w.toLowerCase())) continue;
    let sc = w.length;
    if (/\d/.test(w)) sc += 20;
    else if (/^\p{Lu}/u.test(w) && k > idx[0]) sc += 6;
    if (sc > score) (score = sc), (best = k);
  }
  return score >= 5 ? best : -1;
}

/** Phrases of up to 5 words, broken at punctuation or a pause. */
export function phrases(words: Word[]): number[][] {
  const out: number[][] = [];
  let cur: number[] = [];
  words.forEach((x, k) => {
    cur.push(k);
    const next = words[k + 1];
    if (cur.length >= 5 || /[.!?,:;]$/.test(x.text) || !next || next.start - x.end > 0.35) {
      out.push(cur);
      cur = [];
    }
  });
  return out;
}

export const ExplainerCaption: React.FC<{
  words: Word[];
  groups: number[][];
  t: number;
  fps: number;
  top: number;
  align: 'left' | 'right';
}> = ({ words, groups, t, fps, top, align }) => {
  let i = -1;
  for (let k = 0; k < words.length; k++) if (t >= words[k].start - 0.02) i = k;
  if (i < 0 || t > words[i].end + 0.7) return null;
  const g = groups.find((gr) => gr.includes(i));
  if (!g) return null;
  const big = emphasis(words, g);
  // lines: small words before the big one, the big one, small words after
  const before = g.filter((k) => big < 0 || k < big);
  const after = big < 0 ? [] : g.filter((k) => k > big);
  const word = (k: number, size: number, weight: number) => {
    if (k > i) return null; // not said yet
    const since = (t - words[k].start) * fps;
    const p = spring({ frame: since, fps, config: { damping: 16, stiffness: 240 } });
    return (
      <span
        key={k}
        style={{
          display: 'inline-block',
          marginRight: size * 0.22,
          fontFamily: FONT_SANS,
          fontWeight: weight,
          fontSize: size,
          lineHeight: 1.05,
          color: '#fff',
          opacity: clamp01(p * 1.4),
          transform: `translateY(${(1 - p) * size * 0.35}px)`,
          textShadow: '0 2px 14px rgba(0,0,0,.55), 0 1px 3px rgba(0,0,0,.4)',
        }}
      >
        {words[k].text.replace(/[“”"]/g, '')}
      </span>
    );
  };
  return (
    <div
      style={{
        position: 'absolute',
        top,
        [align]: 70,
        maxWidth: align === 'right' ? 620 : 900,
        textAlign: align,
      }}
    >
      {before.length > 0 && <div>{before.map((k) => word(k, 46, 500))}</div>}
      {big >= 0 && <div style={{ marginTop: 4 }}>{word(big, 104, 800)}</div>}
      {after.length > 0 && <div style={{ marginTop: 2 }}>{after.map((k) => word(k, 46, 500))}</div>}
    </div>
  );
};

// ---------- infographics ----------

const panel: React.CSSProperties = { textShadow: '0 2px 12px rgba(0,0,0,.5)', color: '#fff', fontFamily: FONT_SANS };

export const GraphicLayer: React.FC<{ g: Graphic; local: number; len: number; fps: number; accent: string; top: number }> = ({ g, local, len, fps, accent, top }) => {
  const start = 0.35;
  if (local < start) return null;
  const f = (local - start) * fps;
  const p = spring({ frame: f, fps, config: { damping: 14, stiffness: 150 } });
  const out = fadeOut(local, len);
  const red = '#ff4d3d';
  if (g.kind === 'counter') {
    const total = Math.max(g.total ?? 0, g.n);
    return (
      <div style={{ ...panel, position: 'absolute', top, left: 70, opacity: out }}>
        <div style={{ fontWeight: 800, fontSize: 190, lineHeight: 1, transform: `scale(${0.6 + 0.4 * p})`, transformOrigin: 'left bottom' }}>{g.n}</div>
        {total > 1 && (
          <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
            {Array.from({ length: total }, (_, k) => (
              <div key={k} style={{ width: 30, height: 7, borderRadius: 4, background: k < g.n ? red : 'rgba(255,255,255,.35)', opacity: k < g.n ? clamp01(p * 2 - k * 0.1) : 1 }} />
            ))}
          </div>
        )}
      </div>
    );
  }
  if (g.kind === 'stat') {
    return (
      <div style={{ ...panel, position: 'absolute', top, left: 70, right: 70, opacity: out }}>
        <div style={{ fontWeight: 800, fontSize: g.value.length > 6 ? 130 : 170, lineHeight: 1, color: accent, transform: `scale(${0.6 + 0.4 * p})`, transformOrigin: 'left bottom' }}>
          {g.value}
        </div>
        {g.label && <div style={{ fontWeight: 600, fontSize: 44, marginTop: 10, opacity: clamp01(p * 1.5 - 0.3) }}>{g.label}</div>}
      </div>
    );
  }
  if (g.kind === 'timer') {
    const run = clamp01((local - start) / Math.max(1, Math.min(3, len - start - 0.5)));
    const e = 1 - Math.pow(1 - run, 3);
    const v = g.value * e;
    const shown = g.value >= 10 ? Math.round(v) : v.toFixed(1);
    const angle = e * 360 * Math.max(1, Math.min(3, g.value / 10));
    return (
      <div style={{ ...panel, position: 'absolute', top, left: 70, opacity: out * clamp01(p * 2) }}>
        <div style={{ position: 'relative', width: 210, height: 210, borderRadius: '50%', background: 'radial-gradient(circle, #fff 0 64%, #e9eef0 65% 100%)', boxShadow: '0 10px 30px rgba(0,0,0,.45), inset 0 0 0 9px #c9d2d6' }}>
          {Array.from({ length: 12 }, (_, k) => (
            <div key={k} style={{ position: 'absolute', left: 103, top: 18, width: 4, height: 16, background: '#333', transformOrigin: '2px 87px', transform: `rotate(${k * 30}deg)` }} />
          ))}
          <div style={{ position: 'absolute', left: 102, top: 30, width: 6, height: 76, background: red, borderRadius: 3, transformOrigin: '3px 75px', transform: `rotate(${angle}deg)` }} />
          <div style={{ position: 'absolute', left: 93, top: 93, width: 24, height: 24, borderRadius: '50%', background: '#222' }} />
          <div style={{ position: 'absolute', left: 88, top: -26, width: 34, height: 22, borderRadius: 6, background: '#c9d2d6' }} />
        </div>
        <div style={{ fontWeight: 800, fontSize: 64, marginTop: 14 }}>
          {shown}
          <span style={{ fontSize: 32, fontWeight: 600, marginLeft: 8 }}>{g.unit ?? 'min'}</span>
        </div>
        {g.label && <div style={{ fontWeight: 600, fontSize: 32, maxWidth: 420 }}>{g.label}</div>}
      </div>
    );
  }
  // bars
  const items = g.items.slice(0, 6);
  const max = Math.max(...items.map((x) => Math.abs(x.value)), 1);
  return (
    <div style={{ ...panel, position: 'absolute', top: top - 30, left: 40, right: 40, padding: '30px 30px 8px', borderRadius: 24, background: 'rgba(6,14,18,.55)', backdropFilter: 'blur(6px)', opacity: out * clamp01(p * 2) }}>
      {items.map((it, k) => {
        const q = spring({ frame: f - k * 8, fps, config: { damping: 18, stiffness: 90 } });
        return (
          <div key={k} style={{ marginBottom: 26, opacity: clamp01(q * 2) }}>
            <div style={{ fontWeight: 700, fontSize: 36, marginBottom: 8 }}>
              {it.label}
              <span style={{ fontWeight: 800, color: accent, marginLeft: 14 }}>
                {Number.isInteger(it.value) ? Math.round(it.value * q) : (it.value * q).toFixed(1)}
                {g.unit ? ` ${g.unit}` : ''}
              </span>
            </div>
            <div style={{ height: 26, borderRadius: 13, background: 'rgba(255,255,255,.18)', width: 720 }}>
              <div style={{ height: '100%', borderRadius: 13, width: (720 * Math.abs(it.value) * q) / max, background: `linear-gradient(90deg, ${red}, #ff8a3d)`, boxShadow: `0 0 18px ${red}88` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
};

// ---------- video clips ----------

export const ClipLayer: React.FC<{ clip: Clip; src: string; local: number; len: number; fps: number }> = ({ clip, src, local, len, fps }) => {
  const fade = interpolate(local, [0, 0.25], [0, 1], { extrapolateRight: 'clamp' });
  const startFrom = Math.round((clip.start ?? 0) * fps);
  const loopFrames = clip.duration ? Math.max(fps, Math.round((clip.duration - (clip.start ?? 0)) * fps)) : 0;
  const video = <OffthreadVideo src={src} startFrom={startFrom} muted style={{ width: '100%', height: '100%', objectFit: 'cover' }} />;
  return (
    <AbsoluteFill style={{ opacity: fade * fadeOut(local, len + 0.3), backgroundColor: '#000' }}>
      {loopFrames > 0 && loopFrames < len * fps ? <Loop durationInFrames={loopFrames}>{video}</Loop> : video}
    </AbsoluteFill>
  );
};

// ---------- logo + series label ----------

export const Branding: React.FC<{ logo?: string; handle: string; series?: string; top: number }> = ({ logo, handle, series, top }) => (
  <>
    <div style={{ position: 'absolute', top: top - 8, left: 70, display: 'flex', alignItems: 'center', gap: 14 }}>
      {logo && <Img src={logo} style={{ height: 54, maxWidth: 220, objectFit: 'contain', filter: 'drop-shadow(0 2px 6px rgba(0,0,0,.5))' }} />}
      <span style={{ fontFamily: FONT_SANS, fontWeight: 800, fontSize: 28, color: 'rgba(255,255,255,.9)', textShadow: '0 2px 8px rgba(0,0,0,.6)' }}>{handle}</span>
    </div>
    {series && (
      <div
        style={{
          position: 'absolute',
          top,
          right: 70,
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          fontFamily: FONT_SANS,
          fontWeight: 700,
          fontSize: 24,
          letterSpacing: 3,
          color: 'rgba(255,255,255,.9)',
          textTransform: 'uppercase',
          textShadow: '0 2px 8px rgba(0,0,0,.6)',
        }}
      >
        <span style={{ width: 22, height: 22, border: '3px solid rgba(255,255,255,.9)', borderRadius: 4, boxShadow: `inset 0 0 0 4px transparent, inset 0 0 0 9px ${COLORS.lime}` }} />
        {series}
      </div>
    )}
  </>
);
