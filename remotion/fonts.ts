import { continueRender, delayRender, staticFile } from 'remotion';

export const FONT_CAPTION = 'SM Anton';
export const FONT_TAG = 'SM Archivo Black';
export const FONT_BODY = 'SM Inter';

const faces: [string, string, string][] = [
  [FONT_CAPTION, 'fonts/anton-latin-400-normal.woff2', '400'],
  [FONT_TAG, 'fonts/archivo-black-latin-400-normal.woff2', '400'],
  [FONT_BODY, 'fonts/inter-latin-600-normal.woff2', '600'],
  [FONT_BODY, 'fonts/inter-latin-800-normal.woff2', '800'],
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
