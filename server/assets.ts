// Map tiles (cached on disk) and free-licence photos from Wikimedia Commons.
import fs from 'node:fs';
import path from 'node:path';
import { DATA } from './paths.js';

const PROVIDERS: Record<string, { url: string; credit: string }> = {
  esri: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    credit: 'Imagery © Esri, Maxar, Earthstar Geographics',
  },
  mapbox: {
    url: 'https://api.mapbox.com/v4/mapbox.satellite/{z}/{x}/{y}.jpg90?access_token={token}',
    credit: 'Imagery © Mapbox © Maxar',
  },
};

export const mapProvider = () => PROVIDERS[process.env.MAP_PROVIDER ?? 'esri'] ?? PROVIDERS.esri;

const inflight = new Map<string, Promise<Buffer | null>>();

export async function getTile(z: number, x: number, y: number): Promise<Buffer | null> {
  const file = path.join(DATA, 'tiles', process.env.MAP_PROVIDER ?? 'esri', String(z), String(x), `${y}.jpg`);
  if (fs.existsSync(file)) return fs.readFileSync(file);
  const key = file;
  if (!inflight.has(key)) {
    const url = mapProvider()
      .url.replace('{z}', String(z))
      .replace('{x}', String(x))
      .replace('{y}', String(y))
      .replace('{token}', process.env.MAPBOX_TOKEN ?? '');
    inflight.set(
      key,
      (async () => {
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const r = await fetch(url, { headers: { 'User-Agent': 'storymaps/1.0' }, signal: AbortSignal.timeout(10000) });
            if (!r.ok) return null;
            const buf = Buffer.from(await r.arrayBuffer());
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, buf);
            return buf;
          } catch {
            await new Promise((res) => setTimeout(res, 500 * (attempt + 1)));
          }
        }
        return null;
      })().finally(() => inflight.delete(key)),
    );
  }
  return inflight.get(key)!;
}

export type PhotoHit = { url: string; thumb: string; title: string; credit: string; license: string; page: string };

const FREE = /^(cc0|cc[ -]by|cc[ -]by-sa|public domain|pd)/i;

const strip = (s: string) => s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

export async function searchPhotos(q: string, limit = 12): Promise<PhotoHit[]> {
  const u = new URL('https://commons.wikimedia.org/w/api.php');
  Object.entries({
    action: 'query',
    format: 'json',
    generator: 'search',
    gsrnamespace: '6',
    gsrsearch: `${q} filetype:bitmap`,
    gsrlimit: String(limit * 2),
    prop: 'imageinfo',
    iiprop: 'url|extmetadata',
    iiurlwidth: '960', // Wikimedia only serves its standard thumbnail sizes to tools
  }).forEach(([k, v]) => u.searchParams.set(k, v));
  let j: any = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    const r = await fetch(u, { headers: { 'User-Agent': 'storymaps/1.0 (history video tool)' } });
    // Commons answers "too busy" with an empty body now and then: wait and retry
    const text = r.ok ? await r.text() : '';
    if (text) {
      j = JSON.parse(text);
      if (!j.error) break;
    }
    await new Promise((res) => setTimeout(res, 1500 * (attempt + 1)));
  }
  if (!j || j.error) throw new Error('Wikimedia photo search is busy, try again');
  const pages = Object.values(j?.query?.pages ?? {}) as any[];
  pages.sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  const hits: PhotoHit[] = [];
  for (const p of pages) {
    const ii = p.imageinfo?.[0];
    // keep only real thumbnails: originals are rate-limited, and tiny images look bad
    if (!ii?.thumburl || !String(ii.thumburl).includes('/thumb/')) continue;
    ii.thumburl = String(ii.thumburl).split('?')[0].replace('//thumb.wikimedia.org/', '//upload.wikimedia.org/');
    const m = ii.extmetadata ?? {};
    const license = strip(m.LicenseShortName?.value ?? '');
    if (!FREE.test(license)) continue;
    const artist = strip(m.Artist?.value ?? 'Unknown');
    hits.push({
      url: ii.thumburl,
      thumb: ii.thumburl,
      title: String(p.title).replace(/^File:/, ''),
      credit: `Photo: ${artist} / Wikimedia Commons, ${license}`,
      license,
      page: ii.descriptionurl,
    });
    if (hits.length >= limit) break;
  }
  return hits;
}

/** Download a photo into the project so renders never depend on the network. */
export async function savePhoto(projectDir: string, url: string): Promise<string> {
  let r!: Response;
  // Wikimedia rate-limits bursts (429): wait and try again, honouring Retry-After
  for (let i = 0; i < 8; i++) {
    r = await fetch(url, { headers: { 'User-Agent': 'storymaps/1.0 (history video tool)' } });
    if (r.status !== 429 && r.status < 500) break;
    const wait = Number(r.headers.get('retry-after')) || 5 * (i + 1);
    await new Promise((ok) => setTimeout(ok, Math.min(wait, 60) * 1000));
  }
  if (!r.ok) throw new Error(`Photo download failed (${r.status})`);
  const ext = (r.headers.get('content-type') ?? '').includes('png') ? 'png' : 'jpg';
  const name = `photos/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.${ext}`;
  fs.mkdirSync(path.join(projectDir, 'photos'), { recursive: true });
  fs.writeFileSync(path.join(projectDir, name), Buffer.from(await r.arrayBuffer()));
  return name;
}
