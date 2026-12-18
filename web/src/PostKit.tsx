// Everything needed to post: cover image and ready-to-paste caption.
import React, { useEffect, useState } from 'react';

export function PostKit({ id, onClose }: { id: string; onClose: () => void }) {
  const [kit, setKit] = useState<{ caption: string; cover: string } | null>(null);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState(false);
  const [v] = useState(Date.now());

  useEffect(() => {
    fetch(`/api/projects/${id}/postkit`, { method: 'POST' })
      .then(async (r) => (r.ok ? r.json() : Promise.reject(new Error((await r.json()).error ?? 'Failed'))))
      .then(setKit)
      .catch((e) => setErr(e.message));
  }, [id]);

  return (
    <div className="modal" onClick={onClose}>
      <div className="card pron postkit" onClick={(e) => e.stopPropagation()}>
        <h2>Post kit</h2>
        {!kit && !err && <p className="muted">Making the cover and caption…</p>}
        {err && <p className="error">{err}</p>}
        {kit && (
          <div className="kit">
            <div>
              <img src={`/files/${id}/${kit.cover}?v=${v}`} width={216} height={384} />
              <a className="pill" href={`/files/${id}/${kit.cover}?v=${v}`} download={`${id}-cover.jpg`}>
                Download cover
              </a>
            </div>
            <div className="grow">
              <textarea rows={16} value={kit.caption} onChange={(e) => setKit({ ...kit, caption: e.target.value })} />
              <div className="row" style={{ marginTop: 8 }}>
                <button
                  onClick={async () => {
                    await navigator.clipboard.writeText(kit.caption);
                    setCopied(true);
                  }}
                >
                  {copied ? 'Copied' : 'Copy caption'}
                </button>
              </div>
              <ul className="muted small">
                <li>Upload the MP4, pick this cover, paste the caption.</li>
                <li>Turn on "AI-generated content" in the post settings (the voice is AI).</li>
                <li>To use a popular song, add it from the app's sound library and keep the video's own sound up so the narration stays clear.</li>
              </ul>
            </div>
          </div>
        )}
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
          <button className="ghost" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
