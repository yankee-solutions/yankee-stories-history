// The shared list of how the voice says local names. Captions always keep the real spelling.
import React, { useEffect, useState } from 'react';

type Pron = string | { ipa: string; hint?: string };
// `ipa` is set for entries made by the local pronunciation rules; typing in
// "Say it like" turns the row into a plain respelling.
type Row = { word: string; say: string; ipa?: string };

export function Pronunciations({ voice, eleven, onClose, onSaved }: { voice: string; eleven?: object; onClose: () => void; onSaved: () => void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [playing, setPlaying] = useState('');
  const [msg, setMsg] = useState('');

  useEffect(() => {
    fetch('/api/pronunciations')
      .then((r) => r.json())
      .then((p: Record<string, Pron>) =>
        setRows([
          ...Object.entries(p).map(([word, v]) => (typeof v === 'string' ? { word, say: v } : { word, say: v.hint ?? '', ipa: v.ipa })),
          { word: '', say: '' },
        ]),
      );
  }, []);

  const set = (i: number, k: keyof Row, v: string) =>
    setRows((rs) => {
      const next = rs.map((r, j) => (j === i ? { ...r, [k]: v, ...(k === 'say' ? { ipa: undefined } : {}) } : r));
      if (next[next.length - 1].word || next[next.length - 1].say) next.push({ word: '', say: '' });
      return next;
    });

  async function save() {
    const body = Object.fromEntries(
      rows
        .filter((r) => r.word.trim() && (r.ipa || r.say.trim()))
        .map((r) => [r.word.trim(), r.ipa ? { ipa: r.ipa, hint: r.say } : r.say.trim()]),
    );
    // a test needs the latest list on the server, so save first
    const r = await fetch('/api/pronunciations', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error('Could not save');
  }

  async function test(text: string) {
    setPlaying(text);
    setMsg('');
    try {
      await save();
      const r = await fetch('/api/say', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, voice, eleven }) });
      if (!r.ok) throw new Error((await r.json()).error ?? 'Voice test failed');
      const audio = new Audio(URL.createObjectURL(await r.blob()));
      await audio.play();
    } catch (e: any) {
      setMsg(e.message);
    }
    setPlaying('');
  }

  return (
    <div className="modal" onClick={onClose}>
      <div className="card pron" onClick={(e) => e.stopPropagation()}>
        <h2>Pronunciations</h2>
        <p className="muted small">
          How the voice should say names. Write the name as it appears in the script, then spell it the way it sounds. The captions keep the real
          spelling. This list is shared by every story. Press ▶ to hear it. Entries in green use local (Swahili) sound rules.
        </p>
        <div className="pron-head">
          <span>Name in script</span>
          <span>Say it like</span>
        </div>
        {rows.map((r, i) => (
          <div className="pron-row" key={i}>
            <input value={r.word} placeholder="e.g. Diani" onChange={(e) => set(i, 'word', e.target.value)} />
            <input
              value={r.say}
              placeholder="e.g. Diyani"
              className={r.ipa ? 'local' : ''}
              title={r.ipa ? 'Local pronunciation rules. Type to replace with your own spelling.' : ''}
              onChange={(e) => set(i, 'say', e.target.value)}
            />
            <button className="small ghost" disabled={!r.word || !!playing} onClick={() => test(`We are going to ${r.word}.`)} title="Hear it">
              {playing === `We are going to ${r.word}.` ? '…' : '▶'}
            </button>
            <button className="small ghost danger" disabled={!r.word && !r.say} onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))} title="Remove">
              ×
            </button>
          </div>
        ))}
        {msg && <p className="error">{msg}</p>}
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
          <button className="ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            onClick={async () => {
              try {
                await save();
                onSaved();
                onClose();
              } catch (e: any) {
                setMsg(e.message);
              }
            }}
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
