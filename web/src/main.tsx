import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Editor } from './Editor';
import { Home } from './Home';
import './style.css';

function useRoute() {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const f = () => setPath(location.pathname);
    addEventListener('popstate', f);
    return () => removeEventListener('popstate', f);
  }, []);
  return path;
}

export const go = (p: string) => {
  history.pushState(null, '', p);
  dispatchEvent(new PopStateEvent('popstate'));
};

function App() {
  const path = useRoute();
  const m = path.match(/^\/p\/([a-z0-9-]+)/);
  return (
    <>
      <header className="top">
        <a href="/" onClick={(e) => (e.preventDefault(), go('/'))} className="logo">
          <span className="mark">◆</span>
          Story<span>Maps</span>
        </a>
        <span className="tagline">History videos on the map</span>
      </header>
      {m ? <Editor id={m[1]} key={m[1]} /> : <Home />}
    </>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
