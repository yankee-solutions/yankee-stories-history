import React, { useEffect, useState } from 'react';
import { api, Job, ProjectRow, waitJob } from './api';
import { go } from './main';

const COUNTRIES = ['Kenya', 'Tanzania', 'Uganda', 'Rwanda', 'Ethiopia', 'Nigeria', 'Ghana', 'South Africa', 'Egypt', 'Morocco', 'Other'];

export function Home() {
  const [rows, setRows] = useState<ProjectRow[]>([]);
  const [claude, setClaude] = useState(true);
  const [topic, setTopic] = useState('');
  const [country, setCountry] = useState('Kenya');
  const [notes, setNotes] = useState('');
  const [handle, setHandle] = useState(localStorage.getItem('handle') ?? '@yankeestories');
  const [job, setJob] = useState<Job | null>(null);
  const [err, setErr] = useState('');

  const load = () => api.list().then(setRows).catch((e) => setErr(e.message));
  useEffect(() => {
    load();
    api.config().then((c) => setClaude(c.claude));
  }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    localStorage.setItem('handle', handle);
    try {
      const r = await api.create({ topic, country, notes, handle });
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
      setErr('Could not import: ' + e.message);
    }
  }

  return (
    <main className="home">
      <section className="card new">
        <h1>New story</h1>
        <p className="muted">Give a topic. Claude researches it, writes the script, places it on the map and finds free-licence photos. You review everything before rendering.</p>
        {!claude && <p className="warn">Claude is not connected yet (set ANTHROPIC_API_KEY on the server). You can still import a story file below.</p>}
        <form onSubmit={create}>
          <label>
            Topic
            <input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="e.g. The first ferry in Mombasa" required />
          </label>
          <div className="row">
            <label>
              Country
              <select value={country} onChange={(e) => setCountry(e.target.value)}>
                {COUNTRIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label>
              Your page handle
              <input value={handle} onChange={(e) => setHandle(e.target.value)} />
            </label>
          </div>
          <label>
            Notes for the writer (optional)
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Angle, facts you know, places to include, sources to use…" rows={3} />
          </label>
          <button disabled={!!job || !claude}>{job ? 'Working…' : 'Write my story'}</button>
          {job && (
            <div className="joblog">
              {job.log.map((l, i) => (
                <div key={i}>{l}</div>
              ))}
            </div>
          )}
          {err && <p className="error">{err}</p>}
        </form>
        <label className="import">
          or import a story file (.json)
          <input type="file" accept="application/json" onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])} />
        </label>
      </section>

      <section className="card">
        <h2>Your stories</h2>
        {rows.length === 0 && <p className="muted">Nothing yet.</p>}
        <ul className="projects">
          {rows.map((r) => (
            <li key={r.id}>
              <a href={`/p/${r.id}`} onClick={(e) => (e.preventDefault(), go(`/p/${r.id}`))}>
                {r.title}
              </a>
              <span className="muted">{new Date(r.updated).toLocaleString()}</span>
              {r.hasVideo && (
                <a className="pill" href={`/files/${r.id}/video.mp4`} download>
                  MP4
                </a>
              )}
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
