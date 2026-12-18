import { Player, PlayerRef } from '@remotion/player';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { OUTRO_SECONDS, StoryVideo } from '../../remotion/Story';
import type { LngLat, Scene, Shape, Story, StoryProps, TagColor } from '../../remotion/types';
import { api, Job, PhotoHit, waitJob } from './api';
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

export function Editor({ id }: { id: string }) {
  const [story, setStory] = useState<Story | null>(null);
  const [preview, setPreview] = useState<(StoryProps & { voiced: boolean }) | null>(null);
  const [sel, setSel] = useState(0);
  const [job, setJob] = useState<Job | null>(null);
  const [msg, setMsg] = useState('');
  const [videoV, setVideoV] = useState(0);
  const [voiceStale, setVoiceStale] = useState(false);
  const [showPron, setShowPron] = useState(false);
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
      saveTimer.current = window.setTimeout(() => api.save(id, next).catch((e) => setMsg(e.message)), 700);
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

  if (!story || !inputProps) return <main className="loading">Loading…</main>;
  const scene = story.scenes[sel];

  return (
    <main className="editor">
      <div className="toolbar">
        <input className="title" value={story.title} onChange={(e) => update((s) => void (s.title = e.target.value))} />
        <label>
          Voice
          <select value={story.voice} onChange={(e) => update((s) => void (s.voice = e.target.value), true)}>
            {VOICES.map(([v, n]) => (
              <option key={v} value={v}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label>
          Speed
          <input type="number" step={0.05} min={0.7} max={1.4} value={story.speed} onChange={(e) => update((s) => void (s.speed = Number(e.target.value)), true)} style={{ width: 64 }} />
          </label>
          <label title="How long the voice pauses between sentences (1.3 = relaxed storyteller)">
            Pauses
            <input type="number" step={0.1} min={0.6} max={2} value={story.pauses ?? 1.3} onChange={(e) => update((s) => void (s.pauses = Number(e.target.value)), true)} style={{ width: 64 }} />
        </label>
        <label>
          Handle
          <input value={story.brand.handle} onChange={(e) => update((s) => void (s.brand.handle = e.target.value))} style={{ width: 130 }} />
        </label>
        <button className="ghost" onClick={() => setShowPron(true)}>
          Pronunciations
        </button>
        <span className="spacer" />
        <button disabled={!!job} onClick={() => checkThen(() => runJob(() => api.voice(id), () => (reloadPreview(), setVoiceStale(false))))}>
          {preview?.voiced && !voiceStale ? 'Re-make voice' : 'Make voice'}
        </button>
        <button className="primary" disabled={!!job} onClick={() => checkThen(() => runJob(() => api.render(id), () => (setVideoV(Date.now()), reloadPreview(), setVoiceStale(false))))}>
          Render MP4
        </button>
        {videoV > 0 && (
          <a className="pill" href={`/files/${id}/video.mp4?v=${videoV}`} download={`${id}.mp4`}>
            Download MP4
          </a>
        )}
        <button className="ghost" onClick={async () => (story && (await api.save(id, story)), setShowKit(true))}>
          Post kit
        </button>
        <a className="pill ghost" href={`/api/projects/${id}`} download={`${id}.json`}>
          Export JSON
        </a>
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
      {(job || msg || voiceStale) && (
        <div className="status">
          {job && (
            <>
              <b>{job.log[job.log.length - 1]}</b> {job.progress > 0 && job.progress < 1 && `${Math.round(job.progress * 100)}%`}
              <div className="bar">
                <div style={{ width: `${Math.round(job.progress * 100)}%` }} />
              </div>
            </>
          )}
          {msg && <span className="error">{msg}</span>}
          {!job && voiceStale && <span className="muted">Narration or pronunciations changed. Make the voice again to hear it in the preview (rendering does it for you).</span>}
        </div>
      )}

      <div className="cols">
        <aside className="scenes">
          {story.scenes.map((s, i) => (
            <div key={s.id} className={'scene' + (i === sel ? ' on' : '')} onClick={() => seekScene(i)}>
              <div className="num">{i + 1}</div>
              <div>
                <div className="tag">{s.year ? `${s.year} · ` : ''}{s.tag || '—'}</div>
                <div className="narr">{s.narration}</div>
              </div>
            </div>
          ))}
          <button
            className="ghost"
            onClick={() =>
              update((s) => {
                const last = s.scenes[s.scenes.length - 1];
                s.scenes.push({ id: uid('s'), narration: 'New scene.', camera: structuredClone(last.camera), pins: [], shapes: [] });
              }, true)
            }
          >
            + Add scene
          </button>
          {story.sources && story.sources.length > 0 && (
            <div className="sources">
              <h4>Sources</h4>
              {story.sources.map((s) => (
                <a key={s.url} href={s.url} target="_blank" rel="noreferrer">
                  {s.title}
                </a>
              ))}
            </div>
          )}
        </aside>

        <section className="scene-edit">
          <SceneEditor id={id} story={story} scene={scene} index={sel} update={update} updateScene={updateScene} onSelect={seekScene} />
        </section>

        <section className="preview">
          <Player
            ref={player}
            component={StoryVideo}
            inputProps={inputProps}
            durationInFrames={duration}
            fps={FPS}
            compositionWidth={1080}
            compositionHeight={1920}
            style={{ width: 324, height: 576, borderRadius: 12, overflow: 'hidden', background: '#0d2b2f' }}
            controls
            acknowledgeRemotionLicense
          />
          {!preview?.voiced && <p className="muted small">Preview uses estimated timing until you make the voice.</p>}
          <MusicPanel id={id} story={story} update={update} />
          {videoV > 0 && (
            <details>
              <summary>Last rendered video</summary>
              <video src={`/files/${id}/video.mp4?v=${videoV}`} controls width={324} />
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

  return (
    <div className="scene-form">
      <div className="row between">
        <h3>Scene {index + 1}</h3>
        <div className="row">
          <button className="ghost small" disabled={index === 0} onClick={() => (update((s) => s.scenes.splice(index - 1, 0, ...s.scenes.splice(index, 1)), true), props.onSelect(index - 1))}>
            ↑
          </button>
          <button className="ghost small" disabled={index === story.scenes.length - 1} onClick={() => (update((s) => s.scenes.splice(index + 1, 0, ...s.scenes.splice(index, 1)), true), props.onSelect(index + 1))}>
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
      </div>

      <label>
        Narration
        <textarea rows={4} value={scene.narration} onChange={(e) => updateScene((s) => void (s.narration = e.target.value), true)} />
      </label>
      <div className="row">
        <label className="grow">
          Headline
          <input value={scene.tag ?? ''} onChange={(e) => updateScene((s) => void (s.tag = e.target.value || undefined))} />
        </label>
        <label>
          Colour
          <select value={scene.tagColor ?? 'lime'} onChange={(e) => updateScene((s) => void (s.tagColor = e.target.value as TagColor))}>
            {TAG_COLORS.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label style={{ width: 90 }}>
          Year
          <input value={scene.year ?? ''} onChange={(e) => updateScene((s) => void (s.year = e.target.value || undefined))} />
        </label>
      </div>
      <label>
        Second line
        <input value={scene.subtag ?? ''} onChange={(e) => updateScene((s) => void (s.subtag = e.target.value || undefined))} />
      </label>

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
          <p className="muted small">Drag the map to frame this scene. Scroll or +/− to zoom. The camera flies here from the previous scene.</p>
          <h4>Pins</h4>
          {Object.entries(story.places).map(([k, p]) => (
            <label key={k} className="check">
              <input type="checkbox" checked={(scene.pins ?? []).includes(k)} onChange={() => toggle('pins', k)} />
              <input className="inline" value={p.name} onChange={(e) => update((s) => void (s.places[k].name = e.target.value))} />
              <select value={p.color ?? 'orange'} onChange={(e) => update((s) => void (s.places[k].color = e.target.value as TagColor))}>
                {TAG_COLORS.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
          ))}
          <div className="row">
            <button className={'small' + (tool === 'pin' ? ' primary' : ' ghost')} onClick={() => setTool(tool === 'pin' ? '' : 'pin')}>
              {tool === 'pin' ? 'Click the map…' : '+ Pin by clicking'}
            </button>
          </div>
          <form
            className="row"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                setPlaceHits(await api.geocode(placeQ));
              } catch (er: any) {
                alert(er.message);
              }
            }}
          >
            <input placeholder="Find a place…" value={placeQ} onChange={(e) => setPlaceQ(e.target.value)} />
            <button className="small ghost">Search</button>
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
          {Object.entries(story.shapes).map(([k, sh]) => (
            <div key={k} className="check">
              <input type="checkbox" checked={(scene.shapes ?? []).includes(k)} onChange={() => toggle('shapes', k)} />
              <input className="inline" value={sh.name ?? ''} onChange={(e) => update((s) => void (s.shapes[k].name = e.target.value))} />
              <select value={sh.color ?? 'cyan'} onChange={(e) => update((s) => void (s.shapes[k].color = e.target.value as TagColor))}>
                {TAG_COLORS.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
              {sh.kind === 'route' && (
                <label className="tiny">
                  <input type="checkbox" checked={!!sh.vessel} onChange={(e) => update((s) => void (s.shapes[k].vessel = e.target.checked))} /> boat
                </label>
              )}
              <button className={'small' + (tool === 'shape' && activeShape === k ? ' primary' : ' ghost')} onClick={() => (tool === 'shape' && activeShape === k ? setTool('') : (setActiveShape(k), setTool('shape')))}>
                {tool === 'shape' && activeShape === k ? 'Done' : 'Draw'}
              </button>
              {tool === 'shape' && activeShape === k && (
                <button className="small ghost" onClick={() => update((s) => void (s.shapes[k].coords = []))}>
                  Clear
                </button>
              )}
            </div>
          ))}
          <div className="row">
            <button className="small ghost" onClick={() => newShape('area')}>
              + Area
            </button>
            <button className="small ghost" onClick={() => newShape('route')}>
              + Route
            </button>
          </div>
          {tool === 'shape' && <p className="muted small">Click the map to add points to the outline.</p>}
        </div>
      </div>

      <h4>Song</h4>
      {scene.song ? (
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <label className="grow">
            Song title
            <input value={scene.song.title} onChange={(e) => updateScene((s) => void (s.song!.title = e.target.value))} />
          </label>
          <label className="grow">
            Artist
            <input value={scene.song.artist ?? ''} onChange={(e) => updateScene((s) => void (s.song!.artist = e.target.value || undefined))} />
          </label>
          <label className="grow">
            Card label
            <input value={scene.song.label ?? ''} placeholder="Now playing" onChange={(e) => updateScene((s) => void (s.song!.label = e.target.value || undefined))} />
          </label>
          <label style={{ width: 90 }}>
            Year
            <input value={scene.song.year ?? ''} onChange={(e) => updateScene((s) => void (s.song!.year = e.target.value || undefined))} />
          </label>
          <label className="check">
            <input type="checkbox" checked={!!scene.musicUp} onChange={(e) => updateScene((s) => void (s.musicUp = e.target.checked || undefined))} />
            Music full volume in this scene
          </label>
          <button className="small ghost danger" onClick={() => updateScene((s) => void (delete s.song, delete s.musicUp))}>
            Remove
          </button>
        </div>
      ) : (
        <button className="small ghost" onClick={() => updateScene((s) => void (s.song = { title: 'Song title' }))}>
          + "Now playing" card
        </button>
      )}
      <p className="muted small">Shows a "Now playing" card when the scene has no photo.</p>

      <h4>Photo</h4>
      {scene.photo?.src ? (
        <div className="photo">
          <img src={`/files/${props.id}/${scene.photo.src}`} />
          <div className="grow">
            <label>
              Caption
              <input value={scene.photo.caption ?? ''} onChange={(e) => updateScene((s) => void (s.photo!.caption = e.target.value))} />
            </label>
            <label>
              Credit (keep this for licensed photos)
              <input value={scene.photo.credit ?? ''} onChange={(e) => updateScene((s) => void (s.photo!.credit = e.target.value))} />
            </label>
            <button className="small ghost danger" onClick={() => updateScene((s) => void delete s.photo)}>
              Remove photo
            </button>
          </div>
        </div>
      ) : (
        <p className="muted small">No photo in this scene.</p>
      )}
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
        <input placeholder="Search free-licence photos (Wikimedia Commons)" value={photoQ} onChange={(e) => setPhotoQ(e.target.value)} />
        <button className="small ghost">Search</button>
        <label className="small ghost upload">
          Upload your own
          <input
            type="file"
            accept="image/*"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const r = await api.uploadPhoto(props.id, f);
              updateScene((s) => void (s.photo = { src: r.src, caption: s.photo?.caption ?? '', credit: '' }));
            }}
          />
        </label>
      </form>
      {busy && <p className="muted small">{busy}</p>}
      {photos && (
        <div className="photogrid">
          {photos.length === 0 && <p className="muted small">No free-licence photos found.</p>}
          {photos.map((h) => (
            <button key={h.url} className="ph" onClick={() => choosePhoto(h)} title={`${h.title}\n${h.credit}`}>
              <img src={h.thumb} loading="lazy" />
              <span>{h.license}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
