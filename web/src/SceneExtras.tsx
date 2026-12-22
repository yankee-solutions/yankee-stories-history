// Scene extras for the explainer look: newspaper headline, infographic and video clip.
import React, { useState } from 'react';
import type { Graphic, Scene } from '../../remotion/types';

type VideoHit = { url: string; thumb: string; title: string; credit: string; license: string; page: string; duration: number };

const GRAPHICS: { kind: Graphic['kind'] | 'none'; label: string }[] = [
  { kind: 'none', label: 'None' },
  { kind: 'stat', label: 'Big number' },
  { kind: 'counter', label: 'List counter' },
  { kind: 'bars', label: 'Bars' },
  { kind: 'timer', label: 'Stopwatch' },
];

const blank = (kind: Graphic['kind']): Graphic =>
  kind === 'stat'
    ? { kind, value: '100', label: '' }
    : kind === 'counter'
      ? { kind, n: 1, total: 5 }
      : kind === 'timer'
        ? { kind, value: 10, unit: 'min', label: '' }
        : { kind: 'bars', items: [{ label: 'A', value: 10 }, { label: 'B', value: 20 }], unit: '' };

export function SceneExtras({ id, scene, updateScene }: { id: string; scene: Scene; updateScene: (fn: (s: Scene) => void) => void }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<VideoHit[] | null>(null);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const g = scene.graphic;
  const h = scene.headline;

  async function search(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    setBusy('Searching…');
    try {
      const r = await fetch('/api/videos?q=' + encodeURIComponent(q));
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      setHits(d);
    } catch (e: any) {
      setErr(e.message);
    }
    setBusy('');
  }
  async function use(hit: VideoHit) {
    setErr('');
    setBusy('Saving the clip…');
    try {
      const r = await fetch(`/api/projects/${id}/clips`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: hit.url }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      updateScene((s) => void (s.clip = { src: d.src, duration: d.duration, credit: hit.credit }));
      setHits(null);
    } catch (e: any) {
      setErr(e.message);
    }
    setBusy('');
  }
  async function upload(f: File) {
    setErr('');
    setBusy('Uploading and converting…');
    try {
      const fd = new FormData();
      fd.append('file', f);
      const r = await fetch(`/api/projects/${id}/clips/upload`, { method: 'POST', body: fd });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      updateScene((s) => void (s.clip = { src: d.src, duration: d.duration, credit: '' }));
    } catch (e: any) {
      setErr(e.message);
    }
    setBusy('');
  }

  return (
    <>
      <h4>Video clip</h4>
      <p className="muted small" style={{ marginTop: -4 }}>Plays full screen instead of the map for this scene. Your own footage, or free clips from Wikimedia Commons.</p>
      {scene.clip?.src ? (
        <div className="photo">
          <video src={`/files/${id}/${scene.clip.src}`} muted loop autoPlay playsInline style={{ width: 120, borderRadius: 8 }} />
          <div className="grow">
            <label>
              Credit
              <input value={scene.clip.credit ?? ''} onChange={(e) => updateScene((s) => void (s.clip!.credit = e.target.value))} placeholder="e.g. Filmed by @yankeestories" />
            </label>
            <label>
              Start at (seconds)
              <input type="number" min={0} step={0.5} value={scene.clip.start ?? 0} onChange={(e) => updateScene((s) => void (s.clip!.start = Math.max(0, Number(e.target.value) || 0)))} />
            </label>
            <button className="small ghost" style={{ color: 'var(--pink)' }} onClick={() => updateScene((s) => void delete s.clip)}>
              Remove clip
            </button>
          </div>
        </div>
      ) : (
        <>
          <form className="row wrap" style={{ gap: 6 }} onSubmit={search}>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search free clips, e.g. Likoni ferry" style={{ flex: 1, minWidth: 160 }} />
            <button className="small" disabled={!q.trim() || !!busy}>
              Search
            </button>
            <label className="btn small ghost" style={{ margin: 0 }}>
              Upload video
              <input type="file" accept="video/*" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
            </label>
          </form>
          {hits && hits.length === 0 && <p className="muted small">No free clips found. Try other words, or upload your own.</p>}
          {hits && hits.length > 0 && (
            <div className="cliphits">
              {hits.map((v) => (
                <button key={v.url} className="cliphit" onClick={() => use(v)} disabled={!!busy} title={v.credit}>
                  {v.thumb ? <img src={v.thumb} alt="" /> : <div className="ph" />}
                  <span>{v.title.replace(/\.[a-z0-9]+$/i, '')}</span>
                  <small>
                    {Math.round(v.duration)}s · {v.license}
                  </small>
                </button>
              ))}
            </div>
          )}
        </>
      )}
      {busy && <p className="muted small">{busy}</p>}
      {err && <p className="error small">{err}</p>}

      <h4>Infographic</h4>
      <div className="segmented wrap" style={{ marginBottom: 8 }}>
        {GRAPHICS.map((x) => (
          <button
            key={x.kind}
            className={(g?.kind ?? 'none') === x.kind ? 'on' : ''}
            onClick={() => updateScene((s) => (x.kind === 'none' ? void delete s.graphic : void (s.graphic = s.graphic?.kind === x.kind ? s.graphic : blank(x.kind as Graphic['kind']))))}
          >
            {x.label}
          </button>
        ))}
      </div>
      {g?.kind === 'stat' && (
        <div className="row wrap" style={{ gap: 8 }}>
          <label style={{ flex: 1 }}>
            Number
            <input value={g.value} onChange={(e) => updateScene((s) => void ((s.graphic as any).value = e.target.value))} placeholder="$14.50" />
          </label>
          <label style={{ flex: 2 }}>
            Label
            <input value={g.label ?? ''} onChange={(e) => updateScene((s) => void ((s.graphic as any).label = e.target.value))} placeholder="first share price" />
          </label>
        </div>
      )}
      {g?.kind === 'counter' && (
        <div className="row wrap" style={{ gap: 8 }}>
          <label>
            Item number
            <input type="number" min={1} value={g.n} onChange={(e) => updateScene((s) => void ((s.graphic as any).n = Math.max(1, Number(e.target.value) || 1)))} />
          </label>
          <label>
            Out of (0 = no dashes)
            <input type="number" min={0} value={g.total ?? 0} onChange={(e) => updateScene((s) => void ((s.graphic as any).total = Math.max(0, Number(e.target.value) || 0)))} />
          </label>
        </div>
      )}
      {g?.kind === 'timer' && (
        <div className="row wrap" style={{ gap: 8 }}>
          <label>
            Runs up to
            <input type="number" min={0} value={g.value} onChange={(e) => updateScene((s) => void ((s.graphic as any).value = Number(e.target.value) || 0))} />
          </label>
          <label>
            Unit
            <input value={g.unit ?? ''} onChange={(e) => updateScene((s) => void ((s.graphic as any).unit = e.target.value))} placeholder="min" />
          </label>
          <label style={{ flex: 1 }}>
            Label
            <input value={g.label ?? ''} onChange={(e) => updateScene((s) => void ((s.graphic as any).label = e.target.value))} placeholder="before your car moves" />
          </label>
        </div>
      )}
      {g?.kind === 'bars' && (
        <>
          {g.items.map((it, k) => (
            <div key={k} className="row" style={{ gap: 6, marginBottom: 6 }}>
              <input value={it.label} onChange={(e) => updateScene((s) => void ((s.graphic as any).items[k].label = e.target.value))} placeholder="Label" style={{ flex: 2 }} />
              <input type="number" value={it.value} onChange={(e) => updateScene((s) => void ((s.graphic as any).items[k].value = Number(e.target.value) || 0))} style={{ flex: 1 }} />
              <button className="small ghost" disabled={g.items.length <= 2} onClick={() => updateScene((s) => void (s.graphic as any).items.splice(k, 1))}>
                ✕
              </button>
            </div>
          ))}
          <div className="row" style={{ gap: 8 }}>
            <button className="small ghost" disabled={g.items.length >= 5} onClick={() => updateScene((s) => void (s.graphic as any).items.push({ label: '', value: 0 }))}>
              + Add bar
            </button>
            <label style={{ flex: 1, margin: 0 }}>
              <input value={g.unit ?? ''} onChange={(e) => updateScene((s) => void ((s.graphic as any).unit = e.target.value))} placeholder="Unit, e.g. km" />
            </label>
          </div>
        </>
      )}

      <h4>Newspaper headline</h4>
      <p className="muted small" style={{ marginTop: -4 }}>A real published headline, shown as a clipping. Copy it exactly and keep the link, so viewers can check it.</p>
      {h ? (
        <>
          <div className="row wrap" style={{ gap: 8 }}>
            <label style={{ flex: 2 }}>
              Outlet
              <input value={h.outlet} onChange={(e) => updateScene((s) => void (s.headline!.outlet = e.target.value))} placeholder="The Standard" />
            </label>
            <label style={{ flex: 1 }}>
              Date
              <input value={h.date ?? ''} onChange={(e) => updateScene((s) => void (s.headline!.date = e.target.value))} placeholder="19 Dec 2026" />
            </label>
          </div>
          <label>
            Headline (exact)
            <textarea rows={2} value={h.text} onChange={(e) => updateScene((s) => void (s.headline!.text = e.target.value))} />
          </label>
          <label>
            Highlight (comma-separated words)
            <input
              value={(h.highlight ?? []).join(', ')}
              onChange={(e) => updateScene((s) => void (s.headline!.highlight = e.target.value.split(',').map((x) => x.trim()).filter(Boolean)))}
            />
          </label>
          <label>
            Link to the article
            <input value={h.url ?? ''} onChange={(e) => updateScene((s) => void (s.headline!.url = e.target.value))} placeholder="https://…" />
          </label>
          <button className="small ghost" style={{ color: 'var(--pink)' }} onClick={() => updateScene((s) => void delete s.headline)}>
            Remove headline
          </button>
        </>
      ) : (
        <button className="small ghost" onClick={() => updateScene((s) => void (s.headline = { outlet: '', date: '', text: '', highlight: [], url: '' }))}>
          + Add a headline
        </button>
      )}
    </>
  );
}
