/**
 * Front door for the hosted StoryMaps app.
 * - Asks for a password (HTTP basic auth) before anything else.
 * - Starts the app container on demand and forwards requests to it.
 * - /__store/* is the container's own storage line to R2 (shared secret).
 */
import { Container, getContainer } from '@cloudflare/containers';

interface Env {
  APP: DurableObjectNamespace<App>;
  STORE?: R2Bucket;
  APP_USER: string;
  APP_PASSWORD: string;
  STORE_SECRET: string;
  PUBLIC_URL: string;
  ANTHROPIC_API_KEY?: string;
  ELEVENLABS_API_KEY?: string;
}

export class App extends Container<Env> {
  defaultPort = 8080;
  sleepAfter = '30m';
  constructor(ctx: DurableObjectState<{}>, env: Env) {
    super(ctx, env);
    this.envVars = {
      // without the R2 bucket the app still runs, but stories live only until it sleeps
      ...(env.STORE ? { STORE_URL: `${env.PUBLIC_URL}/__store`, STORE_SECRET: env.STORE_SECRET } : {}),
      SELF_URL: 'http://localhost:8080',
      ...(env.ANTHROPIC_API_KEY ? { ANTHROPIC_API_KEY: env.ANTHROPIC_API_KEY } : {}),
      ...(env.ELEVENLABS_API_KEY ? { ELEVENLABS_API_KEY: env.ELEVENLABS_API_KEY } : {}),
    };
  }
}

function same(a: string, b: string) {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}

function authorised(req: Request, env: Env) {
  const h = req.headers.get('authorization') ?? '';
  if (!h.startsWith('Basic ')) return false;
  const [u, ...p] = atob(h.slice(6)).split(':');
  return same(u, env.APP_USER) && same(p.join(':'), env.APP_PASSWORD);
}

async function store(req: Request, env: Env, key: string) {
  if (!env.STORE) return new Response('storage not set up', { status: 503 });
  if (!same(req.headers.get('x-store-secret') ?? '', env.STORE_SECRET)) return new Response('no', { status: 403 });
  const url = new URL(req.url);
  if (req.method === 'GET' && url.searchParams.has('list')) {
    const out: { key: string; size: number }[] = [];
    let cursor: string | undefined;
    do {
      const page = await env.STORE!.list({ cursor, limit: 1000 });
      for (const o of page.objects) out.push({ key: o.key, size: o.size });
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    return Response.json(out);
  }
  if (!key) return new Response('key needed', { status: 400 });
  if (req.method === 'GET') {
    const o = await env.STORE!.get(key);
    return o ? new Response(o.body, { headers: { 'content-length': String(o.size) } }) : new Response('missing', { status: 404 });
  }
  // files over Cloudflare's 100 MB request limit (long videos) arrive in parts
  const mpu = url.searchParams.get('mpu');
  if (mpu === 'create' && req.method === 'POST') {
    const up = await env.STORE!.createMultipartUpload(key);
    return Response.json({ uploadId: up.uploadId });
  }
  if (mpu && url.searchParams.get('uploadId')) {
    const up = env.STORE!.resumeMultipartUpload(key, url.searchParams.get('uploadId')!);
    if (mpu === 'part' && req.method === 'PUT') {
      const part = await up.uploadPart(Number(url.searchParams.get('part')), await req.arrayBuffer());
      return Response.json(part);
    }
    if (mpu === 'complete' && req.method === 'POST') {
      await up.complete((await req.json()) as R2UploadedPart[]);
      return new Response('ok');
    }
    if (mpu === 'abort' && req.method === 'DELETE') {
      await up.abort();
      return new Response('ok');
    }
  }
  if (req.method === 'PUT') {
    await env.STORE!.put(key, req.body);
    return new Response('ok');
  }
  if (req.method === 'DELETE') {
    await env.STORE!.delete(key);
    return new Response('ok');
  }
  return new Response('method', { status: 405 });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/__store')) {
      return store(req, env, decodeURIComponent(url.pathname.slice('/__store/'.length)));
    }
    if (!authorised(req, env)) {
      return new Response('StoryMaps: please sign in', {
        status: 401,
        headers: { 'www-authenticate': 'Basic realm="StoryMaps", charset="UTF-8"' },
      });
    }
    try {
      const res = await getContainer(env.APP, 'main').fetch(req);
      if (res.status !== 503 || req.method !== 'GET' || url.pathname.startsWith('/api')) return res;
    } catch {
      /* fall through to the waking-up page */
    }
    {
      return new Response(
        '<meta http-equiv="refresh" content="8"><body style="font-family:sans-serif;background:#111;color:#eee;padding:40px">StoryMaps is waking up&hellip; this page refreshes by itself.</body>',
        { status: 503, headers: { 'content-type': 'text/html' } },
      );
    }
  },
};
