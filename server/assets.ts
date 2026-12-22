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

// ---------- video clips (Wikimedia Commons) ----------

export type VideoHit = { url: string; thumb: string; title: string; credit: string; license: string; page: string; duration: number };

/** Free-licence video clips on Wikimedia Commons, with a playable 480p-720p version of each. */
export async function searchVideos(q: string, limit = 10): Promise<VideoHit[]> {
  const u = new URL('https://commons.wikimedia.org/w/api.php');
  Object.entries({
    action: 'query',
    format: 'json',
    generator: 'search',
    gsrnamespace: '6',
    gsrsearch: `${q} filetype:video`,
    gsrlimit: String(Math.min(50, limit * 5)),
    prop: 'videoinfo',
    viprop: 'url|extmetadata|derivatives|size',
    viurlwidth: '480',
  }).forEach(([k, v]) => u.searchParams.set(k, v));
  let j: any = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    const r = await fetch(u, { headers: { 'User-Agent': 'storymaps/1.0 (history video tool)' } });
    const text = r.ok ? await r.text() : '';
    if (text) {
      j = JSON.parse(text);
      if (!j.error) break;
    }
    await new Promise((res) => setTimeout(res, 1500 * (attempt + 1)));
  }
  if (!j || j.error) throw new Error('Wikimedia video search is busy, try again');
  const pages = Object.values(j?.query?.pages ?? {}) as any[];
  pages.sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  const hits: VideoHit[] = [];
  for (const p of pages) {
    const vi = p.videoinfo?.[0];
    if (!vi) continue;
    const m = vi.extmetadata ?? {};
    const license = strip(m.LicenseShortName?.value ?? '');
    if (!FREE.test(license)) continue;
    // short clips only: long recordings (talks, documentaries) are huge downloads
    if (!(Number(vi.duration) > 0 && Number(vi.duration) <= 300)) continue;
    // a transcoded copy between 360p and 720p: small and quick to download
    const ders = ((vi.derivatives ?? []) as { src: string; type: string; height?: number }[])
      .filter((d) => /webm|mp4/.test(d.type) && (d.height ?? 0) >= 360 && (d.height ?? 0) <= 720)
      .sort((a, b) => (b.height ?? 0) - (a.height ?? 0));
    const src = ders[0]?.src;
    if (!src) continue;
    hits.push({
      url: src,
      thumb: vi.thumburl ?? '',
      title: String(p.title).replace(/^File:/, ''),
      credit: `${strip(m.Artist?.value ?? 'Unknown')} / Wikimedia Commons, ${license}`,
      license,
      page: vi.descriptionurl ?? '',
      duration: Number(vi.duration) || 0,
    });
    if (hits.length >= limit) break;
  }
  return hits;
}

/**
 * Download a clip (Commons link or an uploaded file) and turn it into a short silent
 * H.264 MP4 the renderer reads quickly. Returns its project path and length.
 */
export async function saveVideo(projectDir: string, input: string, maxSeconds = 30): Promise<{ src: string; duration: number }> {
  const { spawn } = await import('node:child_process');
  fs.mkdirSync(path.join(projectDir, 'clips'), { recursive: true });
  let from = input;
  let tmp = '';
  if (/^https?:/.test(input)) {
    const r = await fetch(input, { headers: { 'User-Agent': 'storymaps/1.0 (history video tool)' } });
    if (!r.ok) throw new Error(`Video download failed (${r.status})`);
    tmp = path.join(projectDir, 'clips', `dl-${Date.now()}.tmp`);
    fs.writeFileSync(tmp, Buffer.from(await r.arrayBuffer()));
    from = tmp;
  }
  const name = `clips/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.mp4`;
  const out = path.join(projectDir, name);
  const run = (cmd: string, args: string[]) =>
    new Promise<string>((ok, bad) => {
      const p = spawn(cmd, args);
      let o = '';
      let e = '';
      p.stdout.on('data', (d) => (o += d));
      p.stderr.on('data', (d) => (e += d));
      p.on('close', (c) => (c === 0 ? ok(o) : bad(new Error(`${cmd} failed: ${e.slice(-300)}`))));
    });
  try {
    await run('ffmpeg', [
      '-y', '-i', from, '-t', String(maxSeconds), '-an',
      '-vf', "scale='if(gt(iw,ih),-2,720)':'if(gt(iw,ih),720,-2)',fps=30",
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out,
    ]);
  } finally {
    if (tmp) fs.rmSync(tmp, { force: true });
  }
  const dur = Number((await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', out])).trim()) || 0;
  return { src: name, duration: Math.round(dur * 100) / 100 };
}

// ---------- elevation (AWS Terrain Tiles, free, terrarium encoding) ----------
const demInflight = new Map<string, Promise<Buffer | null>>();
export async function getDem(z: number, x: number, y: number): Promise<Buffer | null> {
  if (!(z >= 0 && z <= 15)) return null;
  const file = path.join(DATA, 'dem', String(z), String(x), `${y}.png`);
  if (fs.existsSync(file)) return fs.readFileSync(file);
  if (!demInflight.has(file)) {
    demInflight.set(
      file,
      (async () => {
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const r = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`, { signal: AbortSignal.timeout(15000) });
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
      })().finally(() => demInflight.delete(file)),
    );
  }
  return demInflight.get(file)!;
}
