import React, { useEffect, useRef, useState } from 'react';
import { api, Job, ProjectRow, waitJob } from './api';
import { go } from './main';
import { LANGUAGES, languageOf } from '../../remotion/languages';

const COUNTRIES = ['Kenya', 'Tanzania', 'Uganda', 'Rwanda', 'Ethiopia', 'Nigeria', 'Ghana', 'South Africa', 'Egypt', 'Morocco', 'Other'];
const IDEAS = ['The first ferry in Mombasa', 'How Nairobi got its name', 'The Lunatic Express railway', 'Fort Jesus, 1593', 'The story of Lamu Old Town'];

const ago = (t: number) => {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  const d = Math.round(s / 86400);
  return d < 30 ? `${d} day${d > 1 ? 's' : ''} ago` : new Date(t).toLocaleDateString();
};
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

export function Home() {
  const [rows, setRows] = useState<ProjectRow[] | null>(null);
  const [claude, setClaude] = useState(true);
  const [topic, setTopic] = useState('');
  const [country, setCountry] = useState('Kenya');
  const [language, setLanguage] = useState(localStorage.getItem('language') ?? 'en');
  const [eleven, setEleven] = useState(true);
  const [notes, setNotes] = useState('');
  const [showNotes, setShowNotes] = useState(false);
  const [handle, setHandle] = useState(localStorage.getItem('handle') ?? '@yankeestories');
  const [job, setJob] = useState<Job | null>(null);
  const [err, setErr] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const load = () => api.list().then(setRows).catch((e) => (setErr(e.message), setRows([])));
  useEffect(() => {
    load();
    api.config().then((c) => (setClaude(c.claude), setEleven(!!c.eleven)));
  }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    localStorage.setItem('handle', handle);
    localStorage.setItem('language', language);
    try {
      const r = await api.create({ topic, country, notes, handle, language });
      const done = await waitJob(r.job, setJob);
      if (done.status === 'error') throw new Error(done.error);
      go(`/p/${r.id}`);
    } catch (e: any) {
      setErr(e.message);
      setJob(null);
    }
  }

  async function importFile(f: File) {
    try {
      const r = await api.import(JSON.parse(await f.text()));
      go(`/p/${r.id}`);
    } catch (e: any) {
      setErr('Could not import that file: ' + e.message);
    }
  }

  async function remove(r: ProjectRow) {
    if (!confirm(`Delete "${r.title}"? This removes its video and photos too.`)) return;
    await api.remove(r.id).catch((e) => setErr(e.message));
    load();
  }

  return (
    <main className="home">
      <section className="card hero">
        <div>
          <h1>
            Turn a piece of history into a <em>map story</em>
          </h1>
          <p className="lead">Type a topic. The writer researches it, scripts it, places it on the map and finds free-licence photos. You check every scene before the video is made.</p>
          {!claude && (
            <p className="warn">
              AI writing is switched off on this server for now (it needs a Claude API key). You can still open and edit stories, or import a story file.
            </p>
          )}
          <form onSubmit={create}>
            <div className="topic">
              <input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="What's the story? e.g. The first ferry in Mombasa" required disabled={!!job} />
              <button disabled={!!job || !claude || !topic.trim()}>{job ? 'Writing…' : 'Write my story →'}</button>
            </div>
            <div className="opts">
              <label>
                Country
                <select value={country} onChange={(e) => setCountry(e.target.value)}>
                  {COUNTRIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label>
                Language
                <select value={language} onChange={(e) => setLanguage(e.target.value)}>
                  {LANGUAGES.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.label} · {l.blurb}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Page handle
                <input value={handle} onChange={(e) => setHandle(e.target.value)} />
              </label>
              <div className="row" style={{ alignItems: 'end' }}>
                {!showNotes && (
                  <button type="button" className="quiet small" onClick={() => setShowNotes(true)}>
                    + Add notes for the writer
                  </button>
                )}
              </div>
            </div>
            {languageOf(language).needsEleven && (
              <p className="muted small" style={{ margin: '10px 0 0' }}>
                {eleven
                  ? `${languageOf(language).label} is voiced with ElevenLabs (the free voice speaks English only). You pick the ElevenLabs voice in the editor.`
                  : `${languageOf(language).label} needs the ElevenLabs voice, which isn't connected on this server yet.`}
              </p>
            )}
            {showNotes && (
              <label style={{ marginTop: 12 }}>
                Notes for the writer
                <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Angle, facts you know, places to include, sources to use…" rows={3} />
              </label>
            )}
            {!topic && claude && (
              <div className="alt">
                Try:
                {IDEAS.slice(0, 3).map((i) => (
                  <button key={i} type="button" className="link" onClick={() => setTopic(i)}>
                    {i}
                  </button>
                ))}
              </div>
            )}
            {job && (
              <div className="joblog">
                {job.log.map((l, i) => (
                  <div key={i}>{l}</div>
                ))}
              </div>
            )}
            {err && <p className="error">{err}</p>}
          </form>
          <div className="alt">
            Have a story file?
            <button type="button" className="link" onClick={() => fileRef.current?.click()}>
              Import .json
            </button>
            <input ref={fileRef} type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])} />
          </div>
        </div>
        <ol className="steps">
          <li>
            <span>
              <b>Write</b>Research, script and map, with sources.
            </span>
          </li>
          <li>
            <span>
              <b>Check</b>Edit words, framing, pins and photos.
            </span>
          </li>
          <li>
            <span>
              <b>Voice</b>AI narration with local pronunciations.
            </span>
          </li>
          <li>
            <span>
              <b>Render & post</b>Vertical MP4, cover and caption.
            </span>
          </li>
        </ol>
      </section>

      <div className="section-head">
        <h2>Your stories</h2>
        {rows && rows.length > 0 && <span className="muted small">{rows.length} stories</span>}
      </div>
      {rows === null ? (
        <p className="muted">Loading…</p>
      ) : rows.length === 0 ? (
        <div className="empty">No stories yet. Write your first one above.</div>
      ) : (
        <div className="grid">
          {rows.map((r) => {
            const img = r.hasCover ? `/files/${r.id}/cover.jpg?v=${Math.round(r.updated)}` : r.thumb ? `/files/${r.id}/${r.thumb}` : '';
            return (
              <a key={r.id} className="story-card" href={`/p/${r.id}`} onClick={(e) => (e.preventDefault(), go(`/p/${r.id}`))}>
                <div className="thumb">
                  {img ? <img src={img} alt="" loading="lazy" /> : <div className="ph-title">{r.title}</div>}
                  <div className="badges">{r.hasVideo ? <span className="chip ok">● Ready</span> : <span className="chip">Draft</span>}
                    {r.language && r.language !== 'en' && <span className="chip">{languageOf(r.language).label}</span>}</div>
                </div>
                <div className="body">
                  <div className="title">{r.title}</div>
                  <div className="meta">
                    {r.scenes} scenes{r.duration ? ` · ${mmss(r.duration)}` : ''} · {ago(r.updated)}
                  </div>
                </div>
                <div className="actions" onClick={(e) => e.stopPropagation()}>
                  {r.hasVideo && (
                    <a className="btn" href={`/files/${r.id}/video.mp4`} download={`${r.id}.mp4`} onClick={(e) => e.stopPropagation()}>
                      ↓ MP4
                    </a>
                  )}
                  <button onClick={(e) => (e.preventDefault(), e.stopPropagation(), remove(r))}>Delete</button>
                </div>
              </a>
            );
          })}
        </div>
      )}
    </main>
  );
}
