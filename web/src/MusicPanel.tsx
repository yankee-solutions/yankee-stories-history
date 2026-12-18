// Story-level sound: background music (auto-lowered under the voice) and effects.
import React, { useEffect, useRef, useState } from 'react';

type LibTrack = { id: string; title: string; mood: string; preview: string };
import type { Story } from '../../remotion/types';

export function MusicPanel({ id, story, update }: { id: string; story: Story; update: (f: (s: Story) => void, structural?: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [lib, setLib] = useState<LibTrack[]>([]);
  const [playing, setPlaying] = useState('');
  const audio = useRef<HTMLAudioElement | null>(null);
  const m = story.music;
  useEffect(() => {
    fetch('/api/music/library')
      .then((r) => r.json())
      .then(setLib)
      .catch(() => undefined);
    return () => audio.current?.pause();
  }, []);

  function preview(t: LibTrack) {
    audio.current?.pause();
    if (playing === t.id) return setPlaying('');
    audio.current = new Audio(t.preview);
    audio.current.volume = 0.6;
    audio.current.play();
    audio.current.onended = () => setPlaying('');
    setPlaying(t.id);
  }

  async function useTrack(t: LibTrack) {
    setBusy(true);
    setMsg('');
    audio.current?.pause();
    setPlaying('');
    try {
      const r = await fetch(`/api/projects/${id}/music/library`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: t.id }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? 'Could not add the track');
      update((s) => void (s.music = { volume: 0.22, duck: 0.35, start: 0, ...(s.music ?? {}), src: j.src, title: j.title, credit: j.credit, artist: undefined }), true);
    } catch (e: any) {
      setMsg(e.message);
    }
    setBusy(false);
  }

  const library = (
    <div className="lib">
      {lib.map((t) => {
        const on = m?.src === `music-${t.id}.mp3`;
        return (
          <div key={t.id} className={'libtrack' + (on ? ' on' : '')}>
            <button className="ghost icon small" onClick={() => preview(t)} title="Listen">
              {playing === t.id ? '❚❚' : '▶'}
            </button>
            <div className="grow">
              <div className="lt-title">{t.title}</div>
              <div className="lt-mood">{t.mood}</div>
            </div>
            {on ? <span className="chip ok">In use</span> : (
              <button className="small" disabled={busy} onClick={() => useTrack(t)}>
                Use
              </button>
            )}
          </div>
        );
      })}
    </div>
  );

  async function upload(file: File) {
    setBusy(true);
    setMsg('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const r = await fetch(`/api/projects/${id}/music`, { method: 'POST', body: fd });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? 'Upload failed');
      update((s) => void (s.music = { volume: 0.25, duck: 0.3, start: 0, ...(s.music ?? {}), src: j.src, title: s.music?.title || file.name.replace(/\.[^.]+$/, '') }), true);
    } catch (e: any) {
      setMsg(e.message);
    }
    setBusy(false);
  }

  const set = (k: 'volume' | 'duck' | 'start', v: number) => update((s) => void (s.music && (s.music[k] = v)));

  return (
    <div className="card music">
      <h4>Music & sound</h4>
      <div className="hint" style={{ marginBottom: 8 }}>Library: original tracks made for this app, free to use on any post.</div>
      {library}
      {m?.src ? (
        <>
          <h4>Current track</h4>
          <audio src={`/files/${id}/${m.src}`} controls style={{ width: '100%' }} />
          <label>
            Track name
            <input value={m.title ?? ''} onChange={(e) => update((s) => void (s.music!.title = e.target.value))} />
          </label>
          <label>
            Licence / source (goes in the post caption)
            <input value={m.credit ?? ''} placeholder="e.g. Public domain, Internet Archive" onChange={(e) => update((s) => void (s.music!.credit = e.target.value))} />
          </label>
          <label>
            Volume {Math.round(m.volume * 100)}%
            <input type="range" min={0} max={1} step={0.05} value={m.volume} onChange={(e) => set('volume', Number(e.target.value))} />
          </label>
          <label>
            Under the voice {Math.round(m.duck * 100)}% of that
            <input type="range" min={0} max={1} step={0.05} value={m.duck} onChange={(e) => set('duck', Number(e.target.value))} />
          </label>
          <label>
            Start the track at (seconds)
            <input type="number" min={0} step={1} value={m.start} onChange={(e) => set('start', Math.max(0, Number(e.target.value)))} />
          </label>
          <div className="row">
            <label className="upload small">
              {busy ? 'Uploading…' : '⤒ Upload instead'}
              <input type="file" accept="audio/*" disabled={busy} onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
            </label>
            <button className="small ghost danger" onClick={() => update((s) => void delete s.music, true)}>
              Remove music
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="hint" style={{ marginTop: 12 }}>
            Or upload your own. Use only music you have the rights to. For popular songs, post without music and add the song from TikTok's sound library.
          </p>
          <label className="upload">
            {busy ? 'Uploading…' : '⤒ Upload a track'}
            <input type="file" accept="audio/*" disabled={busy} onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
          </label>
        </>
      )}
      <label className="check" style={{ marginTop: 10 }}>
        <input type="checkbox" checked={story.sfx !== false} onChange={(e) => update((s) => void (s.sfx = e.target.checked), true)} />
        Sound effects (whoosh, pop, thump)
      </label>
      {msg && <p className="error">{msg}</p>}
    </div>
  );
}
