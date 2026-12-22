import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import type { Story } from '../remotion/types.js';
import { LANGUAGES, type Language } from '../remotion/languages.js';
import { getDem, getTile, mapProvider, savePhoto, saveVideo, searchPhotos, searchVideos } from './assets.js';
import { PORT, PROJECTS, ROOT } from './paths.js';
import { ensureDir, ensureLocal, hasFile, restore, startSync, syncProblems } from './sync.js';
import {
  addPronOk,
  checkPronunciations,
  cleanPron,
  makeVoice,
  postKit,
  readPronunciations,
  readPronOk,
  renderVideo,
  sayTest,
  storyProps,
  writePronunciations,
  type Pron,
} from './render.js';
import { translateStory, writeStory } from './script.js';

fs.mkdirSync(PROJECTS, { recursive: true });
const app = express();
app.use(express.json({ limit: '5mb' }));

// ---------- storage ----------
type Meta = { id: string; title: string; created: number; updated: number; status: string };
const dirOf = (id: string) => {
  if (!/^[a-z0-9-]+$/.test(id)) throw Object.assign(new Error('bad id'), { status: 400 });
  return path.join(PROJECTS, id);
};
const readStory = (id: string): Story => JSON.parse(fs.readFileSync(path.join(dirOf(id), 'story.json'), 'utf8'));
const writeStoryFile = (id: string, s: Story) => {
  fs.mkdirSync(dirOf(id), { recursive: true });
  fs.writeFileSync(path.join(dirOf(id), 'story.json'), JSON.stringify(s, null, 2));
};
const slug = (t: string) =>
  (t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'story') +
  '-' +
  Date.now().toString(36).slice(-4);

// ---------- jobs ----------
type Job = { id: string; project: string; kind: string; status: 'running' | 'done' | 'error'; log: string[]; progress: number; error?: string };
const jobs = new Map<string, Job>();
function startJob(project: string, kind: string, fn: (log: (m: string, p?: number) => void) => Promise<void>): Job {
  const job: Job = { id: Math.random().toString(36).slice(2, 10), project, kind, status: 'running', log: [], progress: 0 };
  jobs.set(job.id, job);
  const log = (m: string, p?: number) => {
    if (job.log[job.log.length - 1] !== m) job.log.push(m);
    if (p !== undefined) job.progress = p;
  };
  fn(log)
    .then(() => {
      job.status = 'done';
      job.progress = 1;
    })
    .catch((e) => {
      console.error(e);
      job.status = 'error';
      job.error = String(e?.message ?? e);
    });
  return job;
}
// one render at a time keeps the machine responsive
let queue: Promise<unknown> = Promise.resolve();
const serial = <T>(fn: () => Promise<T>) => {
  const p = queue.then(fn, fn);
  queue = p.catch(() => undefined);
  return p;
};

// ---------- API ----------
const wrap =
  (fn: (req: express.Request, res: express.Response) => Promise<unknown> | unknown) =>
  (req: express.Request, res: express.Response) =>
    Promise.resolve()
      .then(() => fn(req, res))
      .then((out) => {
        if (!res.headersSent && out !== undefined) res.json(out);
      })
      .catch((e) => res.status(e.status ?? 500).json({ error: String(e.message ?? e) }));

app.get('/api/sync-status', (_req, res) => res.json([...syncProblems].map(([file, error]) => ({ file, error }))));
app.get('/api/config', (_req, res) =>
  res.json({
    claude: !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN),
    eleven: !!process.env.ELEVENLABS_API_KEY,
    mapCredit: mapProvider().credit,
  }),
);

// ElevenLabs: the account's voices and credits left (the key stays on the server)
async function eleven(pathAndQuery: string) {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw Object.assign(new Error('ElevenLabs is not set up: add the ELEVENLABS_API_KEY secret in Cloudflare.'), { status: 400 });
  const r = await fetch('https://api.elevenlabs.io' + pathAndQuery, { headers: { 'xi-api-key': key }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw Object.assign(new Error(`ElevenLabs said ${r.status}: ${(await r.text()).slice(0, 200)}`), { status: 502 });
  return r.json() as Promise<any>;
}
app.get(
  '/api/eleven/voices',
  wrap(async (req) => {
    const q = new URLSearchParams({ page_size: '100', sort: 'name', sort_direction: 'asc' });
    if (req.query.search) q.set('search', String(req.query.search).slice(0, 60));
    const d = await eleven('/v2/voices?' + q);
    return (d.voices ?? []).map((v: any) => ({
      id: v.voice_id,
      name: v.name,
      category: v.category,
      accent: v.labels?.accent ?? '',
      gender: v.labels?.gender ?? '',
      age: v.labels?.age ?? '',
      description: v.labels?.description ?? v.description ?? '',
      preview: v.preview_url ?? '',
    }));
  }),
);
app.get(
  '/api/eleven/usage',
  wrap(async () => {
    const d = await eleven('/v1/user/subscription');
    return { tier: d.tier, used: d.character_count, limit: d.character_limit, resets: d.next_character_count_reset_unix ?? null };
  }),
);

app.get(
  '/api/projects',
  wrap(() => {
    const list = fs
      .readdirSync(PROJECTS)
      .filter((d) => fs.existsSync(path.join(PROJECTS, d, 'story.json')) && !trashedAt(d))
      .map((d) => {
        const st = fs.statSync(path.join(PROJECTS, d, 'story.json'));
        const s = readStory(d);
        let duration = 0;
        try {
          duration = JSON.parse(fs.readFileSync(path.join(PROJECTS, d, 'timing.json'), 'utf8')).duration ?? 0;
        } catch {
          /* not voiced yet */
        }
        return {
          id: d,
          title: s.title,
          country: s.country,
          language: s.language ?? 'en',
          updated: st.mtimeMs,
          scenes: s.scenes.length,
          duration,
          hasVideo: hasFile(`projects/${d}/video.mp4`),
          hasCover: hasFile(`projects/${d}/cover.jpg`),
          thumb: s.scenes.find((x) => x.photo?.src)?.photo?.src,
        };
      })
      .sort((a, b) => b.updated - a.updated);
    return list;
  }),
);

// new project: Claude researches + writes the script
app.post(
  '/api/projects',
  wrap((req, res) => {
    const { topic, country = 'Kenya', notes = '', handle = '@yankeestories' } = req.body ?? {};
    const language = LANGUAGES.some((l) => l.id === req.body?.language) ? (req.body.language as Language) : 'en';
    if (!topic) return res.status(400).json({ error: 'Give a topic' });
    // the same topic again (e.g. after a failed write) goes to the same folder and reuses its research
    const prev = fs
      .readdirSync(PROJECTS)
      .find((d) => d.startsWith(slug(topic).replace(/-[a-z0-9]{4}$/, '') + '-') && fs.existsSync(path.join(PROJECTS, d, 'research.md')) && !fs.existsSync(path.join(PROJECTS, d, 'story.json')));
    const id = prev ?? slug(topic);
    fs.mkdirSync(dirOf(id), { recursive: true });
    const job = startJob(id, 'script', async (log) => {
      const story = await writeStory({ topic, country, notes, handle, language, researchFile: path.join(dirOf(id), 'research.md') }, log);
      // find a free-licence photo for every scene that asks for one
      const queries = story._photoQueries;
      const vqueries = story._videoQueries;
      delete (story as Partial<typeof story>)._photoQueries;
      delete (story as Partial<typeof story>)._videoQueries;
      // free video clips the writer asked for
      for (const sc of story.scenes) {
        const q = vqueries[sc.id];
        if (!q) continue;
        log(`Finding a video clip: ${q}`);
        try {
          const hit = (await searchVideos(q, 1))[0];
          if (hit) sc.clip = { ...(await saveVideo(dirOf(id), hit.url)), credit: hit.credit };
        } catch {
          /* the map stays */
        }
      }
      for (const sc of story.scenes) {
        const q = queries[sc.id];
        if (!q || !sc.photo) continue;
        log(`Finding a photo: ${q}`);
        try {
          const hit = (await searchPhotos(q, 1))[0];
          if (hit) {
            sc.photo.src = await savePhoto(dirOf(id), hit.url);
            sc.photo.credit = hit.credit;
          } else delete sc.photo;
        } catch {
          delete sc.photo;
        }
      }
      writeStoryFile(id, story);
    });
    res.json({ id, job: job.id });
  }),
);

// import a ready-made story JSON
app.post(
  '/api/projects/import',
  wrap((req, res) => {
    const story = req.body as Story;
    if (!story?.scenes?.length) return res.status(400).json({ error: 'Not a story file' });
    const id = slug(story.title ?? 'story');
    writeStoryFile(id, story);
    res.json({ id });
  }),
);

app.get('/api/projects/:id', wrap((req) => readStory(String(req.params.id))));
app.put(
  '/api/projects/:id',
  wrap((req) => {
    writeStoryFile(String(req.params.id), req.body as Story);
    return { ok: true };
  }),
);
// ---------- trash: a deleted story keeps its files for 7 days, marked with trashed.json ----------
const TRASH_DAYS = 7;
const trashFile = (id: string) => path.join(dirOf(id), 'trashed.json');
function trashedAt(id: string): number | null {
  try {
    return JSON.parse(fs.readFileSync(trashFile(id), 'utf8')).at ?? null;
  } catch {
    return null;
  }
}
function emptyOldTrash() {
  if (!fs.existsSync(PROJECTS)) return;
  for (const d of fs.readdirSync(PROJECTS)) {
    const at = /^[a-z0-9-]+$/.test(d) ? trashedAt(d) : null;
    if (at && Date.now() - at > TRASH_DAYS * 86400_000) fs.rmSync(dirOf(d), { recursive: true, force: true });
  }
}
setInterval(emptyOldTrash, 3600_000).unref();

app.delete(
  '/api/projects/:id',
  wrap((req) => {
    const id = String(req.params.id);
    if (!fs.existsSync(path.join(dirOf(id), 'story.json'))) throw Object.assign(new Error('No such story'), { status: 404 });
    fs.writeFileSync(trashFile(id), JSON.stringify({ at: Date.now() }));
    return { ok: true, trash: true };
  }),
);
app.get(
  '/api/trash',
  wrap(() =>
    fs
      .readdirSync(PROJECTS)
      .map((d) => ({ d, at: trashedAt(d) }))
      .filter((x): x is { d: string; at: number } => !!x.at)
      .map(({ d, at }) => {
        let title = d;
        try {
          title = readStory(d).title;
        } catch {
          /* keep the folder name */
        }
        return { id: d, title, deleted: at, expires: at + TRASH_DAYS * 86400_000, hasVideo: hasFile(`projects/${d}/video.mp4`) };
      })
      .sort((a, b) => b.deleted - a.deleted),
  ),
);
app.post(
  '/api/trash/:id/restore',
  wrap((req) => {
    fs.rmSync(trashFile(String(req.params.id)), { force: true });
    return { ok: true };
  }),
);
app.delete(
  '/api/trash/:id',
  wrap((req) => {
    const id = String(req.params.id);
    if (!trashedAt(id)) throw Object.assign(new Error('Only stories in the Trash can be deleted forever'), { status: 400 });
    fs.rmSync(dirOf(id), { recursive: true, force: true });
    return { ok: true };
  }),
);

// a copy of a story in another language (same map, photos and music)
app.post(
  '/api/projects/:id/translate',
  wrap(async (req, res) => {
    const from = String(req.params.id);
    const language = req.body?.language as Language;
    if (!LANGUAGES.some((l) => l.id === language)) return res.status(400).json({ error: 'Pick a language' });
    if (!process.env.ANTHROPIC_API_KEY) return res.status(400).json({ error: 'Rewriting needs the Claude API key.' });
    const src = readStory(from);
    const id = slug(src.title + '-' + language);
    await ensureDir(`projects/${from}`);
    fs.mkdirSync(dirOf(id), { recursive: true });
    // photos and uploaded music come along; voice, video and cover belong to the old language
    const skip = new Set(['story.json', 'narration.wav', 'timing.json', 'voice.key', 'voice-input.json', 'video.mp4', 'cover.jpg', 'post.txt']);
    for (const f of fs.readdirSync(dirOf(from))) {
      if (!skip.has(f) && !f.startsWith('.') && !f.endsWith('.part.mp4')) fs.cpSync(path.join(dirOf(from), f), path.join(dirOf(id), f), { recursive: true });
    }
    const job = startJob(id, 'script', async (log) => {
      const story = await translateStory(src, language, log);
      writeStoryFile(id, story);
    });
    res.json({ id, job: job.id });
  }),
);

// timing for the live preview (makes the voice if needed)
app.post(
  '/api/projects/:id/voice',
  wrap((req, res) => {
    const id = String(req.params.id);
    const job = startJob(id, 'voice', (log) => serial(() => makeVoice(id, readStory(id), log)).then(() => undefined));
    res.json({ job: job.id });
  }),
);
app.get(
  '/api/projects/:id/preview-props',
  wrap((req) => {
    const id = String(req.params.id);
    const story = readStory(id);
    const tf = path.join(dirOf(id), 'timing.json');
    const has = fs.existsSync(tf);
    // without a voice yet, estimate ~2.6 words/second so the preview still plays
    let t = 0;
    const timing = has
      ? JSON.parse(fs.readFileSync(tf, 'utf8'))
      : {
          duration: 0,
          scenes: story.scenes.map((s) => {
            const words = s.narration.split(/\s+/).filter(Boolean);
            const start = t;
            const ws = words.map((w, i) => ({ text: w, start: start + i / 2.6, end: start + (i + 1) / 2.6 }));
            t += Math.max(2, words.length / 2.6) + 0.25;
            return { id: s.id, start, end: t - 0.25, words: ws };
          }),
        };
    if (!has) timing.duration = t;
    const props = storyProps(id, story, timing, has);
    // the browser preview loads files relative to this page
    return { ...props, audioSrc: has ? `/files/${id}/narration.wav?k=${Date.now()}` : null, tileUrl: '/tiles/{z}/{x}/{y}', assetBase: `/files/${id}/`, voiced: has };
  }),
);

app.post(
  '/api/projects/:id/render',
  wrap((req, res) => {
    const id = String(req.params.id);
    const job = startJob(id, 'render', (log) =>
      serial(() => {
        log('Waiting for render slot');
        return renderVideo(id, readStory(id), log);
      }).then(() => undefined),
    );
    res.json({ job: job.id });
  }),
);

// pronunciations shared by every story
app.get('/api/pronunciations', (_req, res) => res.json(readPronunciations()));
app.put(
  '/api/pronunciations',
  wrap((req) => {
    const clean: Record<string, Pron> = {};
    for (const [k, v] of Object.entries(req.body ?? {})) {
      const p = cleanPron(v);
      if (k.trim() && p) clean[k.trim().slice(0, 60)] = p;
    }
    writePronunciations(clean);
    return clean;
  }),
);
// words someone checked and said already sound right
app.get('/api/pronunciations/ok', (_req, res) => res.json(readPronOk()));
app.post(
  '/api/pronunciations/ok',
  wrap((req) => {
    addPronOk(Array.isArray(req.body?.words) ? req.body.words : []);
    return { ok: true };
  }),
);
// words in this story the voice will probably say wrong
app.get('/api/projects/:id/pron-check', wrap((req) => checkPronunciations(readStory(String(req.params.id)))));

let sayBusy: Promise<unknown> = Promise.resolve();
app.post(
  '/api/say',
  wrap(async (req, res) => {
    const text = String(req.body?.text ?? '').slice(0, 300);
    const voice = String(req.body?.voice ?? 'am_michael');
    if (!/^[a-z]{2}_[a-z]+$/.test(voice)) throw Object.assign(new Error('bad voice'), { status: 400 });
    const el = req.body?.eleven;
    const elevenOpts =
      el && typeof el.elVoice === 'string' && /^[A-Za-z0-9]{8,40}$/.test(el.elVoice)
        ? { elVoice: el.elVoice, elModel: /^eleven_[a-z0-9_]+$/.test(el.elModel ?? '') ? el.elModel : undefined, elSpeed: Number(el.elSpeed) || undefined }
        : undefined;
    const use: Record<string, Pron> = {};
    for (const [k, v] of Object.entries(req.body?.use ?? {})) {
      const p = cleanPron(v);
      if (p) use[k] = p;
    }
    const run = sayBusy.then(() => sayTest(text, voice, use, !!req.body?.raw, elevenOpts, typeof req.body?.language === 'string' ? req.body.language : undefined));
    sayBusy = run.catch(() => undefined);
    const file = await run;
    res.type('audio/wav').send(fs.readFileSync(file));
  }),
);

app.get('/api/jobs/:id', (req, res) => {
  const j = jobs.get(req.params.id);
  if (!j) return res.status(404).json({ error: 'No such job' });
  res.json(j);
});

// photos
app.get(
  '/api/photos/search',
  wrap((req) => searchPhotos(String(req.query.q ?? ''), 12)),
);
app.post(
  '/api/projects/:id/photos/fetch',
  wrap(async (req) => ({ src: await savePhoto(dirOf(String(req.params.id)), String(req.body.url)) })),
);
const upload = multer({ limits: { fileSize: 20 * 1024 * 1024 } });
app.post(
  '/api/projects/:id/photos/upload',
  upload.single('file'),
  wrap((req) => {
    const f = req.file;
    if (!f || !/^image\//.test(f.mimetype)) throw Object.assign(new Error('Upload an image'), { status: 400 });
    const ext = f.mimetype.includes('png') ? 'png' : 'jpg';
    const name = `photos/up-${Date.now().toString(36)}.${ext}`;
    fs.mkdirSync(path.join(dirOf(String(req.params.id)), 'photos'), { recursive: true });
    fs.writeFileSync(path.join(dirOf(String(req.params.id)), name), f.buffer);
    return { src: name };
  }),
);

// video clips: Wikimedia Commons search, or your own footage
app.get('/api/videos', wrap((req) => searchVideos(String(req.query.q ?? '').slice(0, 120))));
app.post(
  '/api/projects/:id/clips',
  wrap(async (req) => {
    const url = String(req.body?.url ?? '');
    if (!/^https:\/\/upload\.wikimedia\.org\//.test(url)) throw Object.assign(new Error('Pick a clip from the search'), { status: 400 });
    return saveVideo(dirOf(String(req.params.id)), url);
  }),
);
const clipUpload = multer({ storage: multer.diskStorage({}), limits: { fileSize: 200 * 1024 * 1024 } });
app.post(
  '/api/projects/:id/clips/upload',
  clipUpload.single('file'),
  wrap(async (req) => {
    const f = req.file;
    if (!f || !/^video\//.test(f.mimetype)) throw Object.assign(new Error('Upload a video file'), { status: 400 });
    try {
      return await saveVideo(dirOf(String(req.params.id)), f.path);
    } finally {
      fs.rmSync(f.path, { force: true });
    }
  }),
);
// logo shown top left in the video
app.post(
  '/api/projects/:id/logo',
  upload.single('file'),
  wrap((req) => {
    const f = req.file;
    if (!f || !/^image\/(png|jpeg|webp|svg)/.test(f.mimetype)) throw Object.assign(new Error('Upload a PNG, JPG or SVG logo'), { status: 400 });
    const ext = f.mimetype.includes('svg') ? 'svg' : f.mimetype.includes('png') ? 'png' : f.mimetype.includes('webp') ? 'webp' : 'jpg';
    const name = `logo-${Date.now().toString(36)}.${ext}`;
    fs.writeFileSync(path.join(dirOf(String(req.params.id)), name), f.buffer);
    return { src: name };
  }),
);

// cover image + post caption
let kitBusy: Promise<unknown> = Promise.resolve();
app.post(
  '/api/projects/:id/postkit',
  wrap(async (req) => {
    const id = String(req.params.id);
    const run = kitBusy.then(() => postKit(id, readStory(id)));
    kitBusy = run.catch(() => undefined);
    return run;
  }),
);

// background music for a story (the user must have the rights to use it)
const musicUpload = multer({ limits: { fileSize: 40 * 1024 * 1024 } });
app.post(
  '/api/projects/:id/music',
  musicUpload.single('file'),
  wrap((req) => {
    const f = req.file;
    const ext = (f?.originalname.match(/\.(mp3|m4a|aac|wav|ogg)$/i)?.[1] ?? '').toLowerCase();
    if (!f || !(/^audio\//.test(f.mimetype) || ext)) throw Object.assign(new Error('Upload an audio file (mp3, m4a, wav, ogg)'), { status: 400 });
    const dir = dirOf(String(req.params.id));
    for (const old of fs.readdirSync(dir).filter((n) => /^music-.*\.(mp3|m4a|aac|wav|ogg)$/.test(n))) fs.rmSync(path.join(dir, old));
    const name = `music-${Date.now().toString(36)}.${ext || (f.mimetype.includes('wav') ? 'wav' : f.mimetype.includes('ogg') ? 'ogg' : 'mp3')}`;
    fs.writeFileSync(path.join(dir, name), f.buffer);
    return { src: name };
  }),
);

// built-in music: original tracks made for this app, free to use
const LIBRARY = [
  { id: 'documentary-calm', title: 'Documentary Calm', mood: 'Warm piano and strings, thoughtful', file: 'documentary-calm.mp3' },
  { id: 'coastal-taarab', title: 'Coastal Taarab', mood: 'Oud, qanun and frame drum, Swahili coast', file: 'coastal-taarab.mp3' },
  { id: 'savanna-groove', title: 'Savanna Groove', mood: 'Kalimba and hand drums, upbeat African', file: 'savanna-groove.mp3' },
  { id: 'mystery-pulse', title: 'Mystery Pulse', mood: 'Low drone and ticking clock, suspense', file: 'mystery-pulse.mp3' },
  { id: 'uplift', title: 'Uplift', mood: 'Bright plucks and claps, positive', file: 'uplift.mp3' },
];
app.get('/api/music/library', (_req, res) => res.json(LIBRARY.map(({ file, ...t }) => ({ ...t, preview: `/music/${file}` }))));
app.post(
  '/api/projects/:id/music/library',
  wrap((req) => {
    const t = LIBRARY.find((x) => x.id === req.body?.id);
    if (!t) throw Object.assign(new Error('Unknown track'), { status: 400 });
    const dir = dirOf(String(req.params.id));
    for (const old of fs.readdirSync(dir).filter((n) => /^music-.*\.(mp3|m4a|aac|wav|ogg)$/.test(n))) fs.rmSync(path.join(dir, old));
    const name = `music-${t.id}.mp3`;
    fs.copyFileSync(path.join(ROOT, 'public', 'music', t.file), path.join(dir, name));
    return { src: name, title: t.title, credit: 'Original music made for StoryMaps, free to use' };
  }),
);

// place search for the editor (OpenStreetMap Nominatim)
app.get(
  '/api/geocode',
  wrap(async (req) => {
    const u = new URL('https://nominatim.openstreetmap.org/search');
    u.searchParams.set('q', String(req.query.q ?? ''));
    u.searchParams.set('format', 'json');
    u.searchParams.set('limit', '6');
    const r = await fetch(u, { headers: { 'User-Agent': 'storymaps/1.0 (history video tool)' } });
    if (!r.ok) throw new Error('Place search failed');
    return ((await r.json()) as any[]).map((p) => ({ name: p.display_name, lngLat: [Number(p.lon), Number(p.lat)] }));
  }),
);

// ---------- files, tiles, app ----------
app.get('/tiles/:z/:x/:y', async (req, res) => {
  const [z, x, y] = [req.params.z, req.params.x, req.params.y].map(Number);
  const buf = await getTile(z, x, y);
  if (!buf) return res.status(404).end();
  res.set({ 'Cache-Control': 'public, max-age=604800', 'Access-Control-Allow-Origin': '*' }).type('image/jpeg').send(buf);
});
app.get('/dem/:z/:x/:y', async (req, res) => {
  const [z, x, y] = [req.params.z, req.params.x, req.params.y].map(Number);
  const buf = await getDem(z, x, y);
  if (!buf) return res.status(404).end();
  res.set({ 'Cache-Control': 'public, max-age=604800', 'Access-Control-Allow-Origin': '*' }).type('image/png').send(buf);
});
app.use('/files', async (req, _res, next) => {
  await ensureLocal(path.join('projects', decodeURIComponent(req.path))).catch(() => false);
  next();
});
app.use('/files', express.static(PROJECTS), (_req, res) => res.status(404).end());
/** First start of a fresh server: bring in the example stories built into the image. */
function seedStories() {
  const seed = process.env.STORYMAPS_SEED;
  if (!seed || !fs.existsSync(seed)) return;
  fs.mkdirSync(PROJECTS, { recursive: true });
  if (fs.readdirSync(PROJECTS).length > 0) return; // already has stories (restored or made here)
  for (const id of fs.readdirSync(seed)) {
    fs.cpSync(path.join(seed, id), path.join(PROJECTS, id), { recursive: true });
    console.log('seeded story', id);
  }
}

app.use('/fonts', express.static(path.join(ROOT, 'public', 'fonts')));
app.use('/music', express.static(path.join(ROOT, 'public', 'music')));
const web = path.join(ROOT, 'web', 'dist');
app.use(express.static(web));
app.get(/^\/(?!api|files|tiles).*/, (_req, res) => res.sendFile(path.join(web, 'index.html')));

await restore();
seedStories();
startSync();
emptyOldTrash();
app.listen(PORT, () => console.log(`StoryMaps running on http://localhost:${PORT}`));
