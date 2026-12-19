/**
 * Keeps the data folder safe when the app runs in a throwaway container.
 *
 * When STORE_URL is set (the hosted version), every file in DATA except the
 * map-tile cache is mirrored to Cloudflare R2 through the front Worker:
 * pulled down at start, pushed up every few seconds when it changes, and
 * flushed once more on shutdown. Locally, with no STORE_URL, it does nothing.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DATA } from './paths.js';

const STORE = process.env.STORE_URL; // e.g. https://storymaps.example.workers.dev/__store
const SECRET = process.env.STORE_SECRET ?? '';
const SKIP = [/^tiles\//, /^say-test\./, /^pron-check-/, /\.tmp$/, /^projects\/[^/]+\/_/];

type Entry = { size: number; mtime: number };
let known = new Map<string, Entry>();
/** Big files left in storage until something asks for them (videos, narration). */
const remote = new Set<string>();
const LAZY = (key: string, size: number) => size > 4_000_000 && /\.(mp4|wav|mp3|m4a)$/.test(key);
let busy = false;

const enabled = () => Boolean(STORE);
const headers = () => ({ 'x-store-secret': SECRET });
const keep = (rel: string) => !SKIP.some((r) => r.test(rel));

function walk(dir: string, base = DATA, out = new Map<string, Entry>()) {
  if (!fs.existsSync(dir)) return out;
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, d.name);
    const rel = path.relative(base, full).split(path.sep).join('/');
    if (d.isDirectory()) {
      if (keep(rel + '/')) walk(full, base, out);
    } else if (d.isFile() && keep(rel)) {
      const st = fs.statSync(full);
      out.set(rel, { size: st.size, mtime: st.mtimeMs });
    }
  }
  return out;
}

const keyUrl = (key: string) => key.split('/').map(encodeURIComponent).join('/');

async function call(method: string, key: string, body?: Buffer | string, query = '') {
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(`${STORE}/${key.startsWith('?') ? key : keyUrl(key)}${query}`, {
        method,
        headers: headers(),
        body: body === undefined ? undefined : typeof body === 'string' ? body : new Uint8Array(body),
      });
      if (r.ok || r.status === 404) return r;
      throw new Error(`${method} ${key}: ${r.status}`);
    } catch (e) {
      if (i === 3) throw e;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
    }
  }
  throw new Error('unreachable');
}

/** Cloudflare refuses requests over 100 MB, so bigger files go up in 50 MB parts. */
const PART = 50 * 1024 * 1024;
async function upload(rel: string) {
  const file = path.join(DATA, rel);
  const size = fs.statSync(file).size;
  if (size <= PART) return void (await call('PUT', rel, fs.readFileSync(file)));
  const { uploadId } = (await (await call('POST', rel, undefined, '?mpu=create')).json()) as { uploadId: string };
  const q = (what: string, extra = '') => `?mpu=${what}&uploadId=${encodeURIComponent(uploadId)}${extra}`;
  try {
    const parts: unknown[] = [];
    const fd = fs.openSync(file, 'r');
    try {
      for (let n = 1, off = 0; off < size; n++, off += PART) {
        const buf = Buffer.alloc(Math.min(PART, size - off));
        fs.readSync(fd, buf, 0, buf.length, off);
        parts.push(await (await call('PUT', rel, buf, q('part', `&part=${n}`))).json());
      }
    } finally {
      fs.closeSync(fd);
    }
    await call('POST', rel, JSON.stringify(parts), q('complete'));
  } catch (e) {
    await call('DELETE', rel, undefined, q('abort')).catch(() => undefined);
    throw e;
  }
}

/** Files that failed to save, with why: shown by /api/sync-status. */
export const syncProblems = new Map<string, string>();

/** Download everything from R2 into DATA. Run once before the server starts. */
export async function restore() {
  if (!enabled()) return;
  const r = await call('GET', '?list');
  const items = (await r.json()) as { key: string; size: number }[];
  let n = 0;
  for (const { key, size } of items) {
    if (!keep(key)) continue;
    if (LAZY(key, size)) {
      remote.add(key);
      continue;
    }
    const res = await call('GET', key);
    if (!res.ok) continue;
    const file = path.join(DATA, key);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    n++;
  }
  known = walk(DATA);
  console.log(`Restored ${n} files from storage, ${remote.size} large files on demand`);
}

/** Whether a file exists locally or is waiting in storage. */
export function hasFile(rel: string) {
  rel = rel.split(path.sep).join('/');
  return fs.existsSync(path.join(DATA, rel)) || remote.has(rel);
}

/** Make sure a file under DATA is on disk, fetching it from storage if it was left there. */
export async function ensureLocal(rel: string): Promise<boolean> {
  rel = rel.split(path.sep).join('/').replace(/^\/+/, '');
  const file = path.join(DATA, rel);
  if (fs.existsSync(file)) return true;
  if (!enabled() || !remote.has(rel)) return false;
  const res = await call('GET', rel);
  if (!res.ok) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, Buffer.from(await res.arrayBuffer()));
  fs.renameSync(tmp, file);
  remote.delete(rel);
  const st = fs.statSync(file);
  known.set(rel, { size: st.size, mtime: st.mtimeMs });
  return true;
}

/** Fetch every file left in storage under a folder (e.g. a project before rendering). */
export async function ensureDir(relDir: string) {
  const prefix = relDir.replace(/\/?$/, '/');
  for (const k of [...remote]) if (k.startsWith(prefix)) await ensureLocal(k);
}

/** Push changed files up and remove deleted ones. */
export async function flush() {
  if (!enabled() || busy) return;
  busy = true;
  try {
    const now = walk(DATA);
    for (const [rel, e] of now) {
      const old = known.get(rel);
      if (old && old.size === e.size && old.mtime === e.mtime) continue;
      // skip files still being written (changed in the last 2 s)
      if (Date.now() - e.mtime < 2000) {
        now.delete(rel);
        if (old) now.set(rel, old);
        continue;
      }
      // one file failing must not stop the others from being saved: it is tried again next round
      try {
        await upload(rel);
        syncProblems.delete(rel);
      } catch (err) {
        syncProblems.set(rel, (err as Error).message);
        console.error('Sync failed for', rel, (err as Error).message);
        if (old) now.set(rel, old);
        else now.delete(rel);
      }
    }
    for (const rel of known.keys()) if (!now.has(rel) && !fs.existsSync(path.join(DATA, rel))) await call('DELETE', rel);
    // a large file still in storage goes when it is replaced or its folder is deleted
    for (const rel of [...remote]) {
      if (now.has(rel) || !fs.existsSync(path.join(DATA, path.dirname(rel)))) {
        if (!now.has(rel)) await call('DELETE', rel);
        remote.delete(rel);
      }
    }
    known = now;
  } catch (e) {
    console.error('Sync failed:', (e as Error).message);
  } finally {
    busy = false;
  }
}

export function startSync() {
  if (!enabled()) return;
  setInterval(flush, 5000).unref();
  const stop = async () => {
    while (busy) await new Promise((r) => setTimeout(r, 200));
    await flush();
    process.exit(0);
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
