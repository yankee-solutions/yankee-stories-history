import { continueRender, delayRender, staticFile } from 'remotion';

export const FONT_CAPTION = 'SM Anton';
export const FONT_TAG = 'SM Archivo Black';
export const FONT_BODY = 'SM Inter';
export const FONT_BEBAS = 'SM Bebas Neue';
export const FONT_PLAYFAIR = 'SM Playfair';
export const FONT_TYPEWRITER = 'SM Special Elite';
export const FONT_MARKER = 'SM Permanent Marker';
export const FONT_BUNGEE = 'SM Bungee';
export const FONT_NEWS = 'SM Fraunces';
export const FONT_SANS = 'SM Jakarta';
export const FONT_MONOTON = 'SM Monoton';

const faces: [string, string, string][] = [
  [FONT_CAPTION, 'fonts/anton-latin-400-normal.woff2', '400'],
  [FONT_TAG, 'fonts/archivo-black-latin-400-normal.woff2', '400'],
  [FONT_BODY, 'fonts/inter-latin-600-normal.woff2', '600'],
  [FONT_BODY, 'fonts/inter-latin-800-normal.woff2', '800'],
  [FONT_BEBAS, 'fonts/bebas-neue-latin-400-normal.woff2', '400'],
  [FONT_PLAYFAIR, 'fonts/playfair-display-latin-900-normal.woff2', '900'],
  [FONT_TYPEWRITER, 'fonts/special-elite-latin-400-normal.woff2', '400'],
  [FONT_MARKER, 'fonts/permanent-marker-latin-400-normal.woff2', '400'],
  [FONT_BUNGEE, 'fonts/bungee-latin-400-normal.woff2', '400'],
  [FONT_MONOTON, 'fonts/monoton-latin-400-normal.woff2', '400'],
  [FONT_NEWS, 'fonts/fraunces-latin-600-normal.woff2', '600'],
  [FONT_SANS, 'fonts/plus-jakarta-sans-latin-500-normal.woff2', '500'],
  [FONT_SANS, 'fonts/plus-jakarta-sans-latin-700-normal.woff2', '700'],
  [FONT_SANS, 'fonts/plus-jakarta-sans-latin-800-normal.woff2', '800'],
];

let started = false;
export function loadFonts() {
  if (started || typeof document === 'undefined') return;
  started = true;
  const handle = delayRender('fonts');
  Promise.all(
    faces.map(([family, file, weight]) => {
      const f = new FontFace(family, `url(${staticFile(file)}) format('woff2')`, { weight });
      document.fonts.add(f);
      return f.load();
    }),
  )
    .then(() => continueRender(handle))
    .catch((e) => {
      console.error('font load failed', e);
      continueRender(handle);
    });
}
