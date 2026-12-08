import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Line, OverlayApi, OverlayState } from '../../shared/ipc';

declare global {
  interface Window {
    merlin: OverlayApi;
  }
}
const api = window.merlin;

const INITIAL: OverlayState = {
  needsKey: false,
  paused: false,
  startedAt: Date.now(),
  speaking: { yo: false, ellos: false },
  problem: null,
  engine: null,
};

function clock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return (h ? `${h}:${String(m).padStart(2, '0')}` : String(m)) + ':' + String(r).padStart(2, '0');
}

export function App() {
  const [state, setState] = useState(INITIAL);
  const [lines, setLines] = useState<Line[]>([]);
  const [now, setNow] = useState(Date.now());
  const root = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api.onEvent((e) => {
      if (e.type === 'state') setState(e.state);
      else if (e.type === 'remove') setLines((ls) => ls.filter((l) => !e.ids.includes(l.id)));
      else setLines((ls) => [...ls, e.line].sort((a, b) => a.start - b.start).slice(-60));
    });
    api.ready();
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // The window follows the height of its content.
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const ro = new ResizeObserver(() => api.resize(el.getBoundingClientRect().height + 2));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    body.current?.scrollTo({ top: body.current.scrollHeight, behavior: 'smooth' });
  }, [lines, state.speaking]);

  const live = !state.paused && !state.needsKey;
  return (
    <div className="stack" ref={root}>
      <div className="bar">
        <span className={'dot' + (live ? '' : ' off')} />
        <span>{state.needsKey ? 'Falta la clave' : state.paused ? 'En pausa' : 'Escuchando'}</span>
        <span className="t">{clock(now - state.startedAt)}</span>
        <button className="key" onClick={() => api.togglePause()} title="Pausar o seguir">
          <kbd>Ctrl Alt M</kbd>
          {state.paused ? 'Seguir' : 'Pausa'}
        </button>
        <button className="key" onClick={() => api.hide()} title="Ocultar">
          <kbd>Ctrl Alt H</kbd>Ocultar
        </button>
      </div>

      {state.needsKey ? (
        <KeyCard problem={state.problem} />
      ) : state.paused ? (
        <div className="ov">
          <div className="hd">
            En pausa<em className="g">No escucha</em>
          </div>
          <div className="bd muted">
            Nada se transcribe ni se envía. Vuelve con <b>Ctrl Alt M</b>.
          </div>
        </div>
      ) : (
        <div className="ov">
          <div className="hd">
            En vivo<em className="g">Transcripción</em>
          </div>
          {state.problem && <div className="warn">{state.problem} Las frases quedan guardadas y se transcriben al volver.</div>}
          <div className="bd lines" ref={body}>
            {lines.length === 0 && !state.speaking.yo && !state.speaking.ellos && (
              <p className="muted">{state.engine ? 'Cuando alguien hable, aparece aquí.' : 'Preparando el audio…'}</p>
            )}
            {lines.map((l) => (
              <div className="ln" key={l.id}>
                <b className={l.speaker === 'yo' ? 'me' : ''}>{l.speaker === 'yo' ? 'Yo' : 'Ellos'}</b>
                <span>{l.text}</span>
              </div>
            ))}
            {(['ellos', 'yo'] as const).map(
              (s) =>
                state.speaking[s] && (
                  <div className="ln" key={'pv-' + s}>
                    <b className={s === 'yo' ? 'me' : ''}>{s === 'yo' ? 'Yo' : 'Ellos'}</b>
                    <span className="pv">…</span>
                  </div>
                ),
            )}
          </div>
          {state.engine && <div className="ft">{state.engine}</div>}
        </div>
      )}
    </div>
  );
}

function KeyCard({ problem }: { problem: string | null }) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(problem);
  const save = async () => {
    setBusy(true);
    const r = await api.setKey(value);
    setBusy(false);
    if (r.ok) setValue('');
    else setMsg(r.message ?? 'No funcionó.');
  };
  return (
    <div className="ov">
      <div className="hd">
        Conecta la transcripción<em>Groq</em>
      </div>
      <div className="bd">
        <ol className="steps">
          <li>
            Abre{' '}
            <a href="#" onClick={(e) => (e.preventDefault(), api.openKeys())}>
              console.groq.com/keys
            </a>{' '}
            y entra con tu cuenta de Google. Es gratis.
          </li>
          <li>Toca «Create API Key» y copia la clave.</li>
          <li>Pégala aquí. Queda cifrada en este computador.</li>
        </ol>
        <form
          className="keyform"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <input type="password" placeholder="gsk_…" value={value} onChange={(e) => setValue(e.target.value)} autoFocus spellCheck={false} />
          <button disabled={busy || !value.trim()}>{busy ? 'Probando…' : 'Guardar'}</button>
        </form>
        {msg && <p className="err">{msg}</p>}
      </div>
    </div>
  );
}
