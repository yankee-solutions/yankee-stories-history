// ElevenLabs narrator settings: pick a voice from the account, a quality level,
// and see how many credits the story will use.
import React, { useEffect, useMemo, useState } from 'react';
import type { Story } from '../../remotion/types';
import { languageOf, SWAHILI_MODELS } from '../../remotion/languages';

type Voice = { id: string; name: string; category: string; accent: string; gender: string; age: string; description: string; preview: string };
type Usage = { tier: string; used: number; limit: number; resets: number | null };

export const EL_MODELS = [
  { id: 'eleven_multilingual_v2', label: 'Lifelike', note: 'Rich, natural narration. About 1 credit per letter.', perChar: 1 },
  { id: 'eleven_v4', label: 'Most expressive', note: 'Their newest model, the most emotion. Check its credit rate on your plan.', perChar: 1 },
  { id: 'eleven_flash_v2_5', label: 'Economy', note: 'Half the credits, a little flatter.', perChar: 0.5 },
];

/** What the ▶ test buttons send so they speak with the story's ElevenLabs voice. */
export function elevenOf(story: Story) {
  return story.engine === 'elevenlabs' && story.elVoice
    ? { elVoice: story.elVoice, elModel: story.elModel, elSpeed: story.elSpeed }
    : undefined;
}

export function ElevenVoice({ story, update }: { story: Story; update: (fn: (s: Story) => void, voiceChanged?: boolean) => void }) {
  const [ready, setReady] = useState<boolean | null>(null);
  const [voices, setVoices] = useState<Voice[] | null>(null);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [playing, setPlaying] = useState<HTMLAudioElement | null>(null);

  useEffect(() => {
    fetch('/api/config')
      .then((r) => r.json())
      .then((c) => setReady(!!c.eleven))
      .catch(() => setReady(false));
  }, []);
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(async () => {
      try {
        const r = await fetch('/api/eleven/voices' + (q ? '?search=' + encodeURIComponent(q) : ''));
        const d = await r.json();
        if (!r.ok) throw new Error(d.error);
        setVoices(d);
        setErr('');
      } catch (e: any) {
        setErr(e.message);
      }
    }, q ? 400 : 0);
    return () => clearTimeout(t);
  }, [ready, q]);
  useEffect(() => {
    if (!ready) return;
    fetch('/api/eleven/usage')
      .then((r) => (r.ok ? r.json() : null))
      .then(setUsage)
      .catch(() => undefined);
  }, [ready]);

  const lang = languageOf(story.language);
  const models = lang.id === 'en' ? EL_MODELS : EL_MODELS.filter((m) => SWAHILI_MODELS.includes(m.id));
  const model = models.find((m) => m.id === (story.elModel ?? models[0].id)) ?? models[0];
  const chars = useMemo(() => story.scenes.reduce((n, s) => n + s.narration.trim().length, 0), [story.scenes]);
  const credits = Math.round(chars * model.perChar);
  const left = usage ? usage.limit - usage.used : null;

  function preview(v: Voice) {
    playing?.pause();
    if (!v.preview) return;
    const a = new Audio(v.preview);
    a.play();
    setPlaying(a);
  }

  if (ready === null) return <p className="muted small">Checking ElevenLabs…</p>;
  if (!ready)
    return (
      <div className="muted small elsetup">
        <b>ElevenLabs isn't connected yet.</b> In ElevenLabs, open your profile → <b>API keys</b> and create a key. Then in Cloudflare open{' '}
        <b>Workers &amp; Pages → storymaps → Settings → Variables and Secrets</b>, add a <b>Secret</b> named <code>ELEVENLABS_API_KEY</code>, and
        deploy. The free voice keeps working meanwhile.
      </div>
    );

  return (
    <div className="eleven">
      {usage && (
        <div className={'elcredits' + (left !== null && left < credits ? ' low' : '')}>
          <span>
            <b>{left?.toLocaleString()}</b> of {usage.limit.toLocaleString()} credits left
            {usage.resets ? ` · resets ${new Date(usage.resets * 1000).toLocaleDateString()}` : ''}
          </span>
          <span>
            This story: ~<b>{credits.toLocaleString()}</b>
          </span>
        </div>
      )}
      {left !== null && left < credits && (
        <p className="error small" style={{ margin: '4px 0' }}>
          {lang.needsEleven ? `Not enough credits for this story, and the free voice can't speak ${lang.label}.` : 'Not enough credits for this story: it will be voiced with the free voice instead.'}
        </p>
      )}
      <label>
        Quality
        <select value={model.id} onChange={(e) => update((s) => void (s.elModel = e.target.value), true)}>
          {models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      </label>
      <p className="muted small" style={{ margin: '-4px 0 8px' }}>
        {model.note}
        {lang.id !== 'en' && ` Only this model speaks Swahili, so ${lang.label} stories always use it.`}
      </p>
      <label>
        <span className="rangerow">
          Speed <b>{(story.elSpeed ?? 0.95).toFixed(2)}×</b>
        </span>
        <input type="range" min={0.7} max={1.2} step={0.05} value={story.elSpeed ?? 0.95} onChange={(e) => update((s) => void (s.elSpeed = Number(e.target.value)), true)} />
      </label>
      <label>
        Voice {story.elVoiceName && <span className="muted small">· now: {story.elVoiceName}</span>}
        <input placeholder="Search: african, kenyan, british, deep, female…" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      {err && <p className="error small">{err}</p>}
      <div className="elvoices">
        {voices === null && !err && <p className="muted small">Loading voices…</p>}
        {voices?.length === 0 && (
          <p className="muted small">
            No voices match. Add voices from ElevenLabs' Voice Library to your account (or clone one), and they show up here.
          </p>
        )}
        {voices?.map((v) => (
          <div key={v.id} className={'elvoice' + (story.elVoice === v.id ? ' on' : '')}>
            <button className="small ghost" onClick={() => preview(v)} disabled={!v.preview} title="Hear a sample (free)">
              ▶
            </button>
            <button className="elpick" onClick={() => update((s) => void ((s.elVoice = v.id), (s.elVoiceName = v.name)), true)}>
              <b>{v.name}</b>
              <span className="muted small">{[v.accent, v.gender, v.age, v.category === 'cloned' ? 'your clone' : ''].filter(Boolean).join(' · ')}</span>
            </button>
          </div>
        ))}
      </div>
      {!story.elVoice && <p className="muted small">Pick a voice to use ElevenLabs for this story.</p>}
    </div>
  );
}
