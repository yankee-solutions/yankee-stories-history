// Before the voice is made: list words the voice will probably say wrong,
// let the user hear both versions and pick one. Answers are remembered.
import React, { useState } from 'react';

export type PronIssue = { word: string; count: number; now: string; suggest: string; hint: string; local: boolean };
type Choice = 'local' | 'keep';
type Row = PronIssue & { choice: Choice; spelled: string };

async function play(body: object, setMsg: (m: string) => void) {
  const r = await fetch('/api/say', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) return setMsg((await r.json().catch(() => ({}))).error ?? 'Voice test failed');
  await new Audio(URL.createObjectURL(await r.blob())).play();
}

export function PronCheck(props: { issues: PronIssue[]; voice: string; onDone: (saved: boolean) => void; onCancel: () => void }) {
  const [rows, setRows] = useState<Row[]>(() =>
    props.issues.map((i) => ({ ...i, choice: i.local ? 'local' : 'keep', spelled: '' })),
  );
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const line = (w: string) => `We are going to ${w}.`;
  const set = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  // what the "local" choice means for a row: the user's own spelling, or the rules' phonemes
  const localEntry = (r: Row) => (r.spelled.trim() ? r.spelled.trim() : { ipa: r.suggest, hint: r.hint });

  async function hear(key: string, body: object) {
    setBusy(key);
    setMsg('');
    try {
      await play({ voice: props.voice, ...body }, setMsg);
    } catch (e: any) {
      setMsg(e.message);
    }
    setBusy('');
  }

  async function save() {
    setBusy('save');
    try {
      const cur = await (await fetch('/api/pronunciations')).json();
      for (const r of rows) if (r.choice === 'local') cur[r.word] = localEntry(r);
      const a = await fetch('/api/pronunciations', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cur) });
      const keep = rows.filter((r) => r.choice === 'keep').map((r) => r.word);
      const b = await fetch('/api/pronunciations/ok', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ words: keep }) });
      if (!a.ok || !b.ok) throw new Error('Could not save');
      props.onDone(true);
    } catch (e: any) {
      setMsg(e.message);
      setBusy('');
    }
  }

  return (
    <div className="modal">
      <div className="card pron pron-check">
        <h2>Check names before voicing</h2>
        <p className="muted small">
          The voice is American English, so it can get local names wrong. These words may sound off. Press ▶ to hear how it says them now and how
          they sound with local pronunciation, then pick one. You only need to do this once per word; it's remembered for every story.
        </p>
        <div className="check-head">
          <span>Word</span>
          <span>Now</span>
          <span>Local pronunciation</span>
          <span>Use</span>
        </div>
        {rows.map((r, i) => (
          <div className="check-row" key={r.word}>
            <div>
              <b>{r.word}</b>
              {r.count > 1 && <span className="muted small"> ×{r.count}</span>}
              {!r.local && <div className="muted small">not a Swahili-style word, so the suggestion is a guess</div>}
            </div>
            <button className="small ghost" disabled={!!busy} onClick={() => hear(r.word + ':now', { text: line(r.word), raw: true })} title="How the voice says it now">
              {busy === r.word + ':now' ? '…' : '▶'}
            </button>
            <div className="sugg">
              <input
                value={r.spelled || r.hint}
                onChange={(e) => set(i, { spelled: e.target.value, choice: 'local' })}
                title="Shown as a guide. Type your own spelling of how it sounds to change it, e.g. Diyani."
              />
              <button
                className="small ghost"
                disabled={!!busy}
                onClick={() => hear(r.word + ':local', { text: line(r.word), use: { [r.word]: localEntry(r) } })}
                title="Hear the local pronunciation"
              >
                {busy === r.word + ':local' ? '…' : '▶'}
              </button>
            </div>
            <div className="seg">
              <button className={'small' + (r.choice === 'local' ? ' primary' : ' ghost')} onClick={() => set(i, { choice: 'local' })}>
                Local
              </button>
              <button className={'small' + (r.choice === 'keep' ? ' primary' : ' ghost')} onClick={() => set(i, { choice: 'keep' })}>
                Sounds fine
              </button>
            </div>
          </div>
        ))}
        {msg && <p className="error">{msg}</p>}
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 14, gap: 8 }}>
          <button className="ghost" disabled={busy === 'save'} onClick={props.onCancel}>
            Cancel
          </button>
          <button className="ghost" disabled={busy === 'save'} onClick={() => props.onDone(false)}>
            Skip for now
          </button>
          <button className="primary" disabled={busy === 'save'} onClick={save}>
            {busy === 'save' ? 'Saving…' : 'Save & continue'}
          </button>
        </div>
      </div>
    </div>
  );
}
