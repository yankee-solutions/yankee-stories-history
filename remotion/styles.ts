// Text looks for the video. Each one sets the caption and headline-chip design.
import type { CSSProperties } from 'react';
import { COLORS } from './colors';
import { FONT_BEBAS, FONT_BUNGEE, FONT_CAPTION, FONT_MARKER, FONT_PLAYFAIR, FONT_TAG, FONT_TYPEWRITER } from './fonts';
import type { TextStyle } from './types';

export type Look = {
  label: string;
  blurb: string;
  caption: {
    font: string;
    upper: boolean;
    size: number; // px for short words
    keyColor: string; // names and numbers
    style: (key: boolean) => CSSProperties;
  };
  chip: {
    font: string;
    upper: boolean;
    style: (bg: string) => CSSProperties;
    tilt: number; // rotation multiplier
  };
};

const hard = '0 8px 0 #111, 0 12px 30px rgba(0,0,0,.6)';

export const LOOKS: Record<TextStyle, Look> = {
  poster: {
    label: 'Poster',
    blurb: 'Bold stickers, big outlined words',
    caption: {
      font: FONT_CAPTION,
      upper: true,
      size: 150,
      keyColor: COLORS.lime,
      style: () => ({ WebkitTextStroke: '10px #111', paintOrder: 'stroke fill', textShadow: hard, letterSpacing: 2 }),
    },
    chip: {
      font: FONT_TAG,
      upper: true,
      tilt: 1,
      style: (bg) => ({ background: bg, color: '#111', border: '5px solid #111', boxShadow: '9px 9px 0 #111' }),
    },
  },
  documentary: {
    label: 'Documentary',
    blurb: 'Classic serif, calm and premium',
    caption: {
      font: FONT_PLAYFAIR,
      upper: false,
      size: 118,
      keyColor: '#f3d58a',
      style: () => ({ fontWeight: 900, textShadow: '0 4px 18px rgba(0,0,0,.85), 0 2px 2px rgba(0,0,0,.6)', letterSpacing: 0 }),
    },
    chip: {
      font: FONT_PLAYFAIR,
      upper: false,
      tilt: 0,
      style: (bg) => ({
        background: 'rgba(8,14,16,.78)',
        color: '#fff',
        fontWeight: 900,
        fontStyle: 'italic',
        borderLeft: `12px solid ${bg}`,
        padding: '14px 30px 16px',
        boxShadow: '0 10px 30px rgba(0,0,0,.45)',
      }),
    },
  },
  archive: {
    label: 'Archive',
    blurb: 'Typewriter on old paper',
    caption: {
      font: FONT_TYPEWRITER,
      upper: false,
      size: 120,
      keyColor: '#ffd36b',
      style: () => ({ color: '#fbf3dc', textShadow: '0 3px 0 #2a2116, 0 8px 22px rgba(0,0,0,.75)' }),
    },
    chip: {
      font: FONT_TYPEWRITER,
      upper: true,
      tilt: 1.2,
      style: () => ({
        background: '#efe3c2',
        color: '#2a2116',
        border: '3px solid #2a2116',
        boxShadow: '6px 8px 0 rgba(0,0,0,.35)',
        backgroundImage: 'repeating-linear-gradient(0deg, rgba(0,0,0,.035) 0 3px, transparent 3px 6px)',
      }),
    },
  },
  street: {
    label: 'Street',
    blurb: 'Hand-painted marker, playful',
    caption: {
      font: FONT_MARKER,
      upper: true,
      size: 132,
      keyColor: COLORS.cyan,
      style: () => ({ WebkitTextStroke: '8px #111', paintOrder: 'stroke fill', textShadow: '6px 8px 0 #111', transform: 'rotate(-3deg)' }),
    },
    chip: {
      font: FONT_BUNGEE,
      upper: true,
      tilt: 2.2,
      style: (bg) => ({ background: bg, color: '#111', borderRadius: 18, border: '5px solid #111', boxShadow: '8px 10px 0 #111' }),
    },
  },
  neon: {
    label: 'Neon',
    blurb: 'Glowing signs, night-time energy',
    caption: {
      font: FONT_BEBAS,
      upper: true,
      size: 170,
      keyColor: COLORS.pink,
      style: (key) => {
        const g = key ? COLORS.pink : COLORS.cyan;
        return { color: '#fff', letterSpacing: 4, textShadow: `0 0 8px ${g}, 0 0 22px ${g}, 0 0 48px ${g}, 0 4px 10px rgba(0,0,0,.8)` };
      },
    },
    chip: {
      font: FONT_BEBAS,
      upper: true,
      tilt: 0,
      style: (bg) => ({
        background: 'rgba(5,8,12,.7)',
        color: '#fff',
        letterSpacing: 4,
        border: `4px solid ${bg}`,
        borderRadius: 14,
        boxShadow: `0 0 18px ${bg}, inset 0 0 14px ${bg}`,
        textShadow: `0 0 12px ${bg}`,
      }),
    },
  },
  bold: {
    label: 'Bold',
    blurb: 'Tall clean letters, news-style',
    caption: {
      font: FONT_BEBAS,
      upper: true,
      size: 180,
      keyColor: COLORS.orange,
      style: () => ({ letterSpacing: 3, textShadow: '0 6px 0 rgba(0,0,0,.9), 0 10px 30px rgba(0,0,0,.6)' }),
    },
    chip: {
      font: FONT_BEBAS,
      upper: true,
      tilt: 0,
      style: (bg) => ({ background: bg, color: '#111', letterSpacing: 3, padding: '10px 26px 4px', boxShadow: '0 10px 28px rgba(0,0,0,.45)' }),
    },
  },
};

export const lookOf = (s?: TextStyle) => LOOKS[s ?? 'poster'] ?? LOOKS.poster;
