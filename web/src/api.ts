import type { Story, StoryProps } from '../../remotion/types';

async function j<T>(r: Promise<Response>): Promise<T> {
  const res = await r;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
  return body as T;
}
const json = (method: string, body?: unknown) => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: body === undefined ? undefined : JSON.stringify(body),
});

export type ProjectRow = { id: string; title: string; country?: string; language?: string; updated: number; scenes: number; duration: number; hasVideo: boolean; hasCover: boolean; thumb?: string };
export type Job = { id: string; status: 'running' | 'done' | 'error'; log: string[]; progress: number; error?: string };
export type PhotoHit = { url: string; thumb: string; title: string; credit: string; license: string; page: string };

export const api = {
  config: () => j<{ claude: boolean; eleven?: boolean; mapCredit: string }>(fetch('/api/config')),
  list: () => j<ProjectRow[]>(fetch('/api/projects')),
  create: (b: { topic: string; country: string; notes: string; handle: string; language: string }) =>
    j<{ id: string; job: string }>(fetch('/api/projects', json('POST', b))),
  import: (s: Story) => j<{ id: string }>(fetch('/api/projects/import', json('POST', s))),
  translate: (id: string, language: string) => j<{ id: string; job: string }>(fetch(`/api/projects/${id}/translate`, json('POST', { language }))),
  get: (id: string) => j<Story>(fetch(`/api/projects/${id}`)),
  save: (id: string, s: Story) => j<{ ok: true }>(fetch(`/api/projects/${id}`, json('PUT', s))),
  remove: (id: string) => j<{ ok: true }>(fetch(`/api/projects/${id}`, json('DELETE'))),
  voice: (id: string) => j<{ job: string }>(fetch(`/api/projects/${id}/voice`, json('POST'))),
  render: (id: string) => j<{ job: string }>(fetch(`/api/projects/${id}/render`, json('POST'))),
  previewProps: (id: string) => j<StoryProps & { voiced: boolean }>(fetch(`/api/projects/${id}/preview-props`)),
  job: (id: string) => j<Job>(fetch(`/api/jobs/${id}`)),
  searchPhotos: (q: string) => j<PhotoHit[]>(fetch(`/api/photos/search?q=${encodeURIComponent(q)}`)),
  fetchPhoto: (id: string, url: string) => j<{ src: string }>(fetch(`/api/projects/${id}/photos/fetch`, json('POST', { url }))),
  uploadPhoto: (id: string, file: File) => {
    const f = new FormData();
    f.append('file', file);
    return j<{ src: string }>(fetch(`/api/projects/${id}/photos/upload`, { method: 'POST', body: f }));
  },
  geocode: (q: string) => j<{ name: string; lngLat: [number, number] }[]>(fetch(`/api/geocode?q=${encodeURIComponent(q)}`)),
};

/** Poll a job until it finishes. */
export async function waitJob(id: string, onUpdate: (j: Job) => void): Promise<Job> {
  for (;;) {
    const job = await api.job(id);
    onUpdate(job);
    if (job.status !== 'running') return job;
    await new Promise((r) => setTimeout(r, 1200));
  }
}
