import { Player, PlayerRef } from '@remotion/player';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { OUTRO_SECONDS, StoryVideo } from '../../remotion/Story';
import type { LngLat, Scene, Shape, Story, StoryProps, TagColor } from '../../remotion/types';
import { api, Job, PhotoHit, waitJob } from './api';
import { go } from './main';
import { MapPicker } from './MapPicker';
import { MusicPanel } from './MusicPanel';
import { PostKit } from './PostKit';
import { PronCheck, PronIssue } from './PronCheck';
import { Pronunciations } from './Pronunciations';

const FPS = 30;
const TAG_COLORS: TagColor[] = ['lime', 'orange', 'pink', 'cyan', 'white'];
const VOICES: [string, string][] = [
  ['am_michael', 'Michael (US, male)'],
  ['am_adam', 'Adam (US, male)'],
  ['am_fenrir', 'Fenrir (US, male, deep)'],
  ['bm_george', 'George (UK, male)'],
  ['bm_lewis', 'Lewis (UK, male)'],
  ['af_heart', 'Heart (US, female)'],
  ['af_bella', 'Bella (US, female)'],
  ['bf_emma', 'Emma (UK, female)'],
];

const uid = (p: string) => p + Math.random().toString(36).slice(2, 7);
const COLOR: Record<TagColor, string> = { lime: '#c8f53a', orange: '#ff9b2f', pink: '#ff3d7f', cyan: '#3ef0e0', white: '#f4f4f4' };
const PACES = [
  { id: 'brisk', label: 'Brisk', speed: 1.0, pauses: 1.0 },
  { id: 'natural', label: 'Natural', speed: 0.9, pauses: 1.0 },
  { id: 'relaxed', label: 'Storyteller', speed: 0.85, pauses: 1.3 },
];
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

function Swatches({ value, onChange, small }: { value: TagColor; onChange: (c: TagColor) => void; small?: boolean }) {
  return (
    <div className={'swatches' + (small ? ' sm' : '')} role="radiogroup">
      {TAG_COLORS.map((c) => (
        <button key={c} type="button" title={c} aria-label={c} className={'swatch' + (c === value ? ' on' : '')} style={{ background: COLOR[c] }} onClick={() => onChange(c)} />
      ))}
    </div>
  );
}

export function Editor({ id }: { id: string }) {
  const [story, setStory] = useState<Story | null>(null);
  const [preview, setPreview] = useState<(StoryProps & { voiced: boolean }) | null>(null);
  const [sel, setSel] = useState(0);
  const [job, setJob] = useState<Job | null>(null);
  const [msg, setMsg] = useState('');
  const [videoV, setVideoV] = useState(0);
  const [voiceStale, setVoiceStale] = useState(false);
  const [showPron, setShowPron] = useState(false);
  const [saving, setSaving] = useState(false);
  const [menu, setMenu] = useState(false);
  const player = useRef<PlayerRef>(null);
  const saveTimer = useRef<number>();

  const reloadPreview = () => api.previewProps(id).then(setPreview);
  useEffect(() => {
    api.get(id).then(setStory);
    reloadPreview();
    fetch(`/files/${id}/video.mp4`, { method: 'HEAD' }).then((r) => r.ok && setVideoV(Date.now()));
  }, [id]);

  const update = (fn: (s: Story) => void, narrationChanged = false) => {
    setStory((prev) => {
      if (!prev) return prev;
      const next: Story = structuredClone(prev);
      fn(next);
      window.clearTimeout(saveTimer.current);
      setSaving(true);
      saveTimer.current = window.setTimeout(
        () =>
          api
            .save(id, next)
            .catch((e) => setMsg(e.message))
            .finally(() => setSaving(false)),
        700,
      );
      return next;
    });
    if (narrationChanged) setVoiceStale(true);
  };
  const updateScene = (fn: (s: Scene) => void, narrationChanged = false) => update((s) => fn(s.scenes[sel]), narrationChanged);

  const inputProps = useMemo(() => (preview && story ? { ...preview, story } : null), [preview, story]);
  const duration = inputProps ? Math.ceil((inputProps.timing.duration + OUTRO_SECONDS) * FPS) : 90;

  const seekScene = (i: number) => {
    setSel(i);
    const t = preview?.timing.scenes.find((x) => x.id === story?.scenes[i]?.id);
    if (t) player.current?.seekTo(Math.round(t.start * FPS));
  };

  const [showKit, setShowKit] = useState(false);
  const [check, setCheck] = useState<{ issues: PronIssue[]; go: () => void } | null>(null);
  // Before making the voice, look for words it will probably say wrong.
  async function checkThen(go: () => void) {
    setMsg('');
    try {
      if (story) await api.save(id, story);
      const r = await fetch(`/api/projects/${id}/pron-check`);
      const issues: PronIssue[] = r.ok ? await r.json() : [];
      if (issues.length) return setCheck({ issues, go });
    } catch {
      // the check is a helper: never block voicing on it
    }
    go();
  }

  async function runJob(start: () => Promise<{ job: string }>, after: () => void) {
    setMsg('');
    if (story) await api.save(id, story);
    try {
      const r = await start();
      const done = await waitJob(r.job, setJob);
      if (done.status === 'error') setMsg(done.error ?? 'Failed');
      else after();
    } catch (e: any) {
      setMsg(e.message);
    }
    setJob(null);
  }

  if (!story || !inputProps) return <main className="loading">Loading story…</main>;
  const scene = story.scenes[sel];
  const sceneTime = (sid: string) => {
    const t = preview?.timing.scenes.find((x) => x.id === sid);
    return t ? t.end - t.start : 0;
  };
  const total = preview ? preview.timing.duration + OUTRO_SECONDS : 0;
  const pace = PACES.find((p) => Math.abs(p.speed - story.speed) < 0.001 && Math.abs(p.pauses - (story.pauses ?? 1.3)) < 0.001)?.id ?? 'custom';
  const makeVoice = () => checkThen(() => runJob(() => api.voice(id), () => (reloadPreview(), setVoiceStale(false))));
  const render = () => checkThen(() => runJob(() => api.render(id), () => (setVideoV(Date.now()), reloadPreview(), setVoiceStale(false))));

  return (
    <main className="editor">
      <div className="ebar">
        <button className="quiet small" onClick={() => go('/')} title="All stories">
          ← Stories
        </button>
        <input className="title grow" value={story.title} onChange={(e) => update((s) => void (s.title = e.target.value))} aria-label="Story title" />
        <span className="saved">{saving ? 'Saving…' : 'All changes saved'}</span>
        <span className="spacer" />
        <button className="ghost" disabled={!!job} onClick={makeVoice} title="Make the narration so the preview plays with sound">
          {preview?.voiced && !voiceStale ? '↻ Re-make voice' : '🎙 Make voice'}
        </button>
        <button className="primary" disabled={!!job} onClick={render}>
          {videoV > 0 ? '↻ Render again' : '▶ Render video'}
        </button>
        {videoV > 0 && (
          <a className="btn cyan" href={`/files/${id}/video.mp4?v=${videoV}`} download={`${id}.mp4`}>
            ↓ Download
          </a>
        )}
        <button className="ghost" onClick={async () => (story && (await api.save(id, story)), setShowKit(true))}>
          Post kit
        </button>
        <div className="menu">
          <button className="ghost icon" onClick={() => setMenu(!menu)} aria-label="More">
            ⋯
          </button>
          {menu && (
            <div className="menu-pop" onClick={() => setMenu(false)}>
              <button onClick={() => setShowPron(true)}>Pronunciation list</button>
              <a href={`/api/projects/${id}`} download={`${id}.json`}>
                Export story file (.json)
              </a>
              <button style={{ color: 'var(--pink)' }} onClick={async () => confirm(`Delete "${story.title}"? This removes its video and photos too.`) && (await api.remove(id), go('/'))}>
                Delete story
              </button>
            </div>
          )}
        </div>
      </div>
      {check && (
        <PronCheck
          issues={check.issues}
          voice={story.voice}
          onCancel={() => setCheck(null)}
          onDone={() => {
            const go = check.go;
            setCheck(null);
            go();
          }}
        />
      )}
      {showKit && <PostKit id={id} onClose={() => setShowKit(false)} />}
      {showPron && <Pronunciations voice={story.voice} onClose={() => setShowPron(false)} onSaved={() => setVoiceStale(true)} />}
      {(job || msg) && (
        <div className={'status' + (msg ? ' err' : '')}>
          {job && (
            <>
              <span className="spinner" />
              <b>{job.log[job.log.length - 1] ?? 'Starting…'}</b>
              <div className="bar">
                <div style={{ width: `${Math.round(job.progress * 100)}%` }} />
              </div>
              <span className="muted small">{job.progress > 0 && job.progress < 1 ? `${Math.round(job.progress * 100)}%` : ''}</span>
            </>
          )}
          {msg && <span className="error">{msg}</span>}
          {msg && (
            <button className="quiet small" onClick={() => setMsg('')}>
              Dismiss
            </button>
          )}
        </div>
      )}

      <div className="cols">
        <aside className="rail">
          <div className="rail-head">
            <h4 style={{ margin: 0 }}>Scenes · {story.scenes.length}</h4>
            {total > 0 && <span className="muted small">{fmt(total)} total</span>}
          </div>
          <div className="scenes">
            {story.scenes.map((s, i) => (
              <button key={s.id} className={'scene' + (i === sel ? ' on' : '')} onClick={() => seekScene(i)}>
                <div className="num">{i + 1}</div>
                <div style={{ minWidth: 0 }}>
                  <div className="tagline">
                    <span className="dot" style={{ background: COLOR[s.tagColor ?? 'lime'] }} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {s.year ? `${s.year} · ` : ''}
                      {s.tag || 'No headline'}
                    </span>
                  </div>
                  <div className="narr">{s.narration}</div>
                  <div className="dur">
                    {sceneTime(s.id) > 0 && <span>{sceneTime(s.id).toFixed(1)} s</span>}
                    {s.photo?.src && <span>▣ photo</span>}
                    {s.song && <span>♪ song</span>}
                  </div>
                </div>
              </button>
            ))}
          </div>
          <button
            className="ghost"
            onClick={() => {
              update((s) => {
                const cur = s.scenes[sel];
                s.scenes.splice(sel + 1, 0, { id: uid('s'), narration: 'New scene.', camera: structuredClone(cur.camera), pins: [...(cur.pins ?? [])], shapes: [] });
              }, true);
              setSel(sel + 1);
            }}
          >
            + Add scene after {sel + 1}
          </button>
          {story.sources && story.sources.length > 0 && (
            <details className="sources">
              <summary>Sources ({story.sources.length})</summary>
              {story.sources.map((s) => (
                <a key={s.url} href={s.url} target="_blank" rel="noreferrer">
                  {s.title}
                </a>
              ))}
            </details>
          )}
        </aside>

        <section className="scene-edit">
          <SceneEditor id={id} story={story} scene={scene} index={sel} duration={sceneTime(scene.id)} update={update} updateScene={updateScene} onSelect={seekScene} />
        </section>

        <section className="preview">
          <div className="player-wrap">
            <Player
              ref={player}
              component={StoryVideo}
              inputProps={inputProps}
              durationInFrames={duration}
              fps={FPS}
              compositionWidth={1080}
              compositionHeight={1920}
              style={{ width: '100%', height: '100%', background: '#0d2b2f' }}
              controls
              acknowledgeRemotionLicense
            />
          </div>
          {(!preview?.voiced || voiceStale) && (
            <p className="muted small" style={{ margin: 0 }}>
              {voiceStale ? 'Words or voice settings changed. ' : 'No voice yet: the preview uses estimated timing. '}
              <button className="link quiet small" style={{ minHeight: 0, padding: 0, color: 'var(--cyan)' }} onClick={makeVoice} disabled={!!job}>
                Make voice
              </button>
            </p>
          )}

          <details className="panel" open>
            <summary>
              🎙 Voice <span className="sub">{VOICES.find(([v]) => v === story.voice)?.[1] ?? story.voice}</span>
            </summary>
            <div className="pbody">
              <label>
                Narrator
                <select value={story.voice} onChange={(e) => update((s) => void (s.voice = e.target.value), true)}>
                  {VOICES.map(([v, n]) => (
                    <option key={v} value={v}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
              <label style={{ marginBottom: 6 }}>Pace</label>
              <div className="segmented">
                {PACES.map((p) => (
                  <button key={p.id} className={pace === p.id ? 'on' : ''} onClick={() => update((s) => void ((s.speed = p.speed), (s.pauses = p.pauses)), true)}>
                    {p.label}
                  </button>
                ))}
              </div>
              <details>
                <summary className="muted small" style={{ cursor: 'pointer', marginBottom: 8 }}>
                  Fine-tune
                </summary>
                <label>
                  <span className="rangerow">
                    Speed <b>{story.speed.toFixed(2)}×</b>
                  </span>
                  <input type="range" min={0.7} max={1.2} step={0.05} value={story.speed} onChange={(e) => update((s) => void (s.speed = Number(e.target.value)), true)} />
                </label>
                <label>
                  <span className="rangerow">
                    Pauses <b>{(story.pauses ?? 1.3).toFixed(1)}×</b>
                  </span>
                  <input type="range" min={0.6} max={2} step={0.1} value={story.pauses ?? 1.3} onChange={(e) => update((s) => void (s.pauses = Number(e.target.value)), true)} />
                </label>
              </details>
              <div className="row">
                <button className="ghost small grow" onClick={() => setShowPron(true)}>
                  Pronunciations
                </button>
                <button className="ghost small grow" disabled={!!job} onClick={makeVoice}>
                  {preview?.voiced && !voiceStale ? 'Re-make voice' : 'Make voice'}
                </button>
              </div>
            </div>
          </details>

          <details className="panel">
            <summary>
              ♪ Music <span className="sub">{story.music?.src ? story.music.title || 'Track added' : 'None'}</span>
            </summary>
            <div className="pbody">
              <MusicPanel id={id} story={story} update={update} />
            </div>
          </details>

          <details className="panel">
            <summary>
              ⚙ Branding <span className="sub">{story.brand.handle}</span>
            </summary>
            <div className="pbody">
              <label>
                Page handle (shown on the video)
                <input value={story.brand.handle} onChange={(e) => update((s) => void (s.brand.handle = e.target.value))} />
              </label>
            </div>
          </details>

          {videoV > 0 && (
            <details className="panel">
              <summary>
                ▶ Last rendered video <span className="sub">MP4</span>
              </summary>
              <div className="pbody">
                <video src={`/files/${id}/video.mp4?v=${videoV}`} controls style={{ width: '100%', borderRadius: 10 }} />
              </div>
            </details>
          )}
        </section>
      </div>
    </main>
  );
}

function SceneEditor(props: {
  id: string;
  story: Story;
  scene: Scene;
  index: number;
  duration: number;
  update: (fn: (s: Story) => void, narr?: boolean) => void;
  updateScene: (fn: (s: Scene) => void, narr?: boolean) => void;
  onSelect: (i: number) => void;
}) {
  const { story, scene, index, update, updateScene } = props;
  const [tool, setTool] = useState<'' | 'pin' | 'shape'>('');
  const [activeShape, setActiveShape] = useState<string>('');
  const [placeQ, setPlaceQ] = useState('');
  const [placeHits, setPlaceHits] = useState<{ name: string; lngLat: LngLat }[]>([]);
  const [photoQ, setPhotoQ] = useState('');
  const [photos, setPhotos] = useState<PhotoHit[] | null>(null);
  const [busy, setBusy] = useState('');
  const [tab, setTab] = useState<'words' | 'map' | 'media'>('words');

  const toggle = (list: 'pins' | 'shapes', key: string) =>
    updateScene((s) => {
      const arr = (s[list] ??= []);
      const i = arr.indexOf(key);
      if (i >= 0) arr.splice(i, 1);
      else arr.push(key);
    });

  const addPlace = (name: string, lngLat: LngLat) => {
    const key = uid('p');
    update((s) => {
      s.places[key] = { name, lngLat, color: 'orange' };
      (s.scenes[index].pins ??= []).push(key);
    });
  };

  const onClickMap = (p: LngLat) => {
    if (tool === 'pin') {
      const name = prompt('Label for this pin?');
      if (name) addPlace(name, p);
      setTool('');
    } else if (tool === 'shape' && activeShape) {
      update((s) => void s.shapes[activeShape].coords.push(p));
    }
  };

  const newShape = (kind: Shape['kind']) => {
    const key = uid(kind === 'area' ? 'a' : 'r');
    update((s) => {
      s.shapes[key] = { name: kind === 'area' ? 'New area' : 'New route', kind, coords: [], color: kind === 'area' ? 'cyan' : 'lime', vessel: false };
      (s.scenes[index].shapes ??= []).push(key);
    });
    setActiveShape(key);
    setTool('shape');
  };

  async function choosePhoto(h: PhotoHit) {
    setBusy('Saving photo…');
    try {
      const r = await api.fetchPhoto(props.id, h.url);
      updateScene((s) => void (s.photo = { src: r.src, caption: s.photo?.caption ?? '', credit: h.credit }));
      setPhotos(null);
    } catch (e: any) {
      alert(e.message);
    }
    setBusy('');
  }

  const words = scene.narration.trim().split(/\s+/).filter(Boolean).length;
  const estimate = words / 2.1; // relaxed storyteller pace, about 125 words a minute
  const pinCount = (scene.pins ?? []).length + (scene.shapes ?? []).length;
  const mediaCount = (scene.photo?.src ? 1 : 0) + (scene.song ? 1 : 0);
  const move = (d: number) => (update((s) => s.scenes.splice(index + d, 0, ...s.scenes.splice(index, 1)), true), props.onSelect(index + d));

  return (
    <div className="scene-form">
      <div className="se-head">
        <h3>Scene {index + 1}</h3>
        <span className="muted small">
          of {story.scenes.length} · {props.duration > 0 ? `${props.duration.toFixed(1)} s` : `~${estimate.toFixed(0)} s`}
        </span>
        <span className="grow" />
        <button className="ghost icon small" title="Move up" disabled={index === 0} onClick={() => move(-1)}>
          ↑
        </button>
        <button className="ghost icon small" title="Move down" disabled={index === story.scenes.length - 1} onClick={() => move(1)}>
          ↓
        </button>
        <button
          className="ghost small danger"
          disabled={story.scenes.length < 2}
          onClick={() => confirm('Delete this scene?') && (update((s) => void s.scenes.splice(index, 1), true), props.onSelect(Math.max(0, index - 1)))}
        >
          Delete
        </button>
      </div>
      <div className="tabs" role="tablist">
        <button className={tab === 'words' ? 'on' : ''} onClick={() => setTab('words')}>
          Words & titles
        </button>
        <button className={tab === 'map' ? 'on' : ''} onClick={() => setTab('map')}>
          Map <span className="count">{pinCount}</span>
        </button>
        <button className={tab === 'media' ? 'on' : ''} onClick={() => setTab('media')}>
          Photo & song <span className="count">{mediaCount}</span>
        </button>
      </div>

      <div className="se-body">
        {tab === 'words' && (
          <>
            <label>
              Narration
              <textarea rows={5} value={scene.narration} onChange={(e) => updateScene((s) => void (s.narration = e.target.value), true)} />
            </label>
            <div className="counter">
              {words} words · about {estimate.toFixed(0)} s spoken
            </div>
            <div className="row" style={{ alignItems: 'start' }}>
              <label className="grow">
                Headline on screen
                <input value={scene.tag ?? ''} placeholder="e.g. The first ferry" onChange={(e) => updateScene((s) => void (s.tag = e.target.value || undefined))} />
              </label>
              <label style={{ width: 110 }}>
                Year stamp
                <input value={scene.year ?? ''} placeholder="e.g. 1937" onChange={(e) => updateScene((s) => void (s.year = e.target.value || undefined))} />
              </label>
            </div>
            <label>
              Headline colour
              <Swatches value={scene.tagColor ?? 'lime'} onChange={(c) => updateScene((s) => void (s.tagColor = c))} />
            </label>
            <label>
              Second line (smaller, optional)
              <input value={scene.subtag ?? ''} placeholder="e.g. The date most books use" onChange={(e) => updateScene((s) => void (s.subtag = e.target.value || undefined))} />
            </label>
          </>
        )}

        {tab === 'map' && (
          <div className="mapblock">
            <MapPicker
              story={story}
              cam={scene.camera}
              onCam={(c) => updateScene((s) => void (s.camera = c))}
              pins={scene.pins ?? []}
              shapes={scene.shapes ?? []}
              activeShape={tool === 'shape' ? activeShape : undefined}
              tool={tool}
              onClickMap={tool ? onClickMap : undefined}
            />
            <div className="maptools">
              <p className="hint" style={{ marginTop: 0 }}>
                Drag to frame the shot, scroll to zoom. The camera flies here from the previous scene.
              </p>
              <h4>Pins in this scene</h4>
              <div className="items">
                {Object.entries(story.places).map(([k, p]) => {
                  const on = (scene.pins ?? []).includes(k);
                  return (
                    <div key={k} className={'item' + (on ? '' : ' off')}>
                      <input type="checkbox" checked={on} onChange={() => toggle('pins', k)} title="Show in this scene" />
                      <input className="inline grow" value={p.name} onChange={(e) => update((s) => void (s.places[k].name = e.target.value))} />
                      <Swatches small value={p.color ?? 'orange'} onChange={(c) => update((s) => void (s.places[k].color = c))} />
                    </div>
                  );
                })}
              </div>
              <form
                className="row"
                style={{ marginTop: 8 }}
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    setPlaceHits(await api.geocode(placeQ));
                  } catch (er: any) {
                    alert(er.message);
                  }
                }}
              >
                <input placeholder="Find a place to pin…" value={placeQ} onChange={(e) => setPlaceQ(e.target.value)} />
                <button className="ghost small">Find</button>
                <button type="button" className={'small' + (tool === 'pin' ? ' primary' : ' ghost')} onClick={() => setTool(tool === 'pin' ? '' : 'pin')}>
                  {tool === 'pin' ? 'Click map…' : 'Drop pin'}
                </button>
              </form>
              {placeHits.map((h) => (
                <div key={h.name} className="hit">
                  <span>{h.name}</span>
                  <button className="small ghost" onClick={() => (addPlace(h.name.split(',')[0], h.lngLat), updateScene((s) => void (s.camera.center = h.lngLat)), setPlaceHits([]))}>
                    Add pin
                  </button>
                </div>
              ))}

              <h4>Outlines & routes</h4>
              <div className="items">
                {Object.entries(story.shapes).map(([k, sh]) => {
                  const on = (scene.shapes ?? []).includes(k);
                  const drawing = tool === 'shape' && activeShape === k;
                  return (
                    <div key={k} className={'item' + (on ? '' : ' off')}>
                      <input type="checkbox" checked={on} onChange={() => toggle('shapes', k)} />
                      <input className="inline grow" value={sh.name ?? ''} onChange={(e) => update((s) => void (s.shapes[k].name = e.target.value))} />
                      <Swatches small value={sh.color ?? 'cyan'} onChange={(c) => update((s) => void (s.shapes[k].color = c))} />
                      {sh.kind === 'route' && (
                        <label className="tiny" title="Animate a boat along this route">
                          <input type="checkbox" checked={!!sh.vessel} onChange={(e) => update((s) => void (s.shapes[k].vessel = e.target.checked))} /> boat
                        </label>
                      )}
                      <button className={'small' + (drawing ? ' primary' : ' ghost')} onClick={() => (drawing ? setTool('') : (setActiveShape(k), setTool('shape')))}>
                        {drawing ? 'Done' : 'Draw'}
                      </button>
                      {drawing && (
                        <button className="small quiet" onClick={() => update((s) => void (s.shapes[k].coords = []))}>
                          Clear
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="row" style={{ marginTop: 8 }}>
                <button className="small ghost" onClick={() => newShape('area')}>
                  + Area
                </button>
                <button className="small ghost" onClick={() => newShape('route')}>
                  + Route
                </button>
              </div>
              {tool === 'shape' && <p className="hint">Click the map to add points to the outline.</p>}
            </div>
          </div>
        )}

        {tab === 'media' && (
          <>
            <h4 style={{ marginTop: 0 }}>Photo</h4>
            {scene.photo?.src ? (
              <div className="photo">
                <img src={`/files/${props.id}/${scene.photo.src}`} />
                <div className="grow">
                  <label>
                    Caption
                    <input value={scene.photo.caption ?? ''} onChange={(e) => updateScene((s) => void (s.photo!.caption = e.target.value))} />
                  </label>
                  <label>
                    Credit (keep it for licensed photos)
                    <input value={scene.photo.credit ?? ''} onChange={(e) => updateScene((s) => void (s.photo!.credit = e.target.value))} />
                  </label>
                  <button className="small ghost danger" onClick={() => updateScene((s) => void delete s.photo)}>
                    Remove photo
                  </button>
                </div>
              </div>
            ) : null}
            <div className="dropzone" style={{ marginTop: scene.photo?.src ? 10 : 0 }}>
              <form
                className="row"
                onSubmit={async (e) => {
                  e.preventDefault();
                  setBusy('Searching…');
                  try {
                    setPhotos(await api.searchPhotos(photoQ));
                  } catch (er: any) {
                    alert(er.message);
                  }
                  setBusy('');
                }}
              >
                <input placeholder={scene.photo?.src ? 'Find a different photo…' : 'Search free-licence photos (Wikimedia Commons)…'} value={photoQ} onChange={(e) => setPhotoQ(e.target.value)} />
                <button className="ghost">Search</button>
                <label className="upload">
                  Upload
                  <input
                    type="file"
                    accept="image/*"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      setBusy('Uploading…');
                      const r = await api.uploadPhoto(props.id, f);
                      updateScene((s) => void (s.photo = { src: r.src, caption: s.photo?.caption ?? '', credit: '' }));
                      setBusy('');
                    }}
                  />
                </label>
              </form>
              {busy && <p className="muted small" style={{ margin: 0 }}>{busy}</p>}
              {photos && (
                <div className="photogrid">
                  {photos.length === 0 && <p className="muted small">No free-licence photos found. Try a shorter search.</p>}
                  {photos.map((h) => (
                    <button key={h.url} className="ph" onClick={() => choosePhoto(h)} title={`${h.title}\n${h.credit}`}>
                      <img src={h.thumb} loading="lazy" />
                      <span>{h.license}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <h4>“Now playing” song card</h4>
            {scene.song ? (
              <div className="songbox">
                <div className="fields">
                  <label>
                    Song title
                    <input value={scene.song.title} onChange={(e) => updateScene((s) => void (s.song!.title = e.target.value))} />
                  </label>
                  <label>
                    Artist
                    <input value={scene.song.artist ?? ''} onChange={(e) => updateScene((s) => void (s.song!.artist = e.target.value || undefined))} />
                  </label>
                  <label>
                    Card label
                    <input value={scene.song.label ?? ''} placeholder="Now playing" onChange={(e) => updateScene((s) => void (s.song!.label = e.target.value || undefined))} />
                  </label>
                  <label>
                    Year
                    <input value={scene.song.year ?? ''} onChange={(e) => updateScene((s) => void (s.song!.year = e.target.value || undefined))} />
                  </label>
                </div>
                <div className="row between">
                  <label className="check" style={{ margin: 0 }}>
                    <input type="checkbox" checked={!!scene.musicUp} onChange={(e) => updateScene((s) => void (s.musicUp = e.target.checked || undefined))} />
                    Music at full volume in this scene
                  </label>
                  <button className="small ghost danger" onClick={() => updateScene((s) => void (delete s.song, delete s.musicUp))}>
                    Remove card
                  </button>
                </div>
              </div>
            ) : (
              <div className="row">
                <button className="small ghost" onClick={() => updateScene((s) => void (s.song = { title: 'Song title' }))}>
                  + Add song card
                </button>
                <span className="hint">Shows when the scene has no photo. Add the real song later from TikTok's sound library.</span>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
