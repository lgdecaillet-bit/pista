import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { KeyResult, Line, OverlayApi, OverlayState, ShownAnswer } from '../../shared/ipc';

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
  brain: 'skipped',
  brainProblem: null,
};

function clock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return (h ? `${h}:${String(m).padStart(2, '0')}` : String(m)) + ':' + String(r).padStart(2, '0');
}

export function App() {
  const [state, setState] = useState(INITIAL);
  const [lines, setLines] = useState<Line[]>([]);
  const [answer, setAnswer] = useState<ShownAnswer | null>(null);
  const [now, setNow] = useState(Date.now());
  const root = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api.onEvent((e) => {
      if (e.type === 'state') setState(e.state);
      else if (e.type === 'remove') setLines((ls) => ls.filter((l) => !e.ids.includes(l.id)));
      else if (e.type === 'answer') setAnswer(e.answer);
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
        <KeyCard
          title="Conecta la transcripción"
          tag="Groq"
          problem={state.problem}
          placeholder="gsk_…"
          save={(k) => api.setKey(k)}
          steps={[
            <>
              Abre{' '}
              <a href="#" onClick={(e) => (e.preventDefault(), api.openKeys())}>
                console.groq.com/keys
              </a>{' '}
              y entra con tu cuenta de Google. Es gratis.
            </>,
            <>Toca «Create API Key» y copia la clave.</>,
            <>Pégala aquí. Queda cifrada en este computador.</>,
          ]}
        />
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
        <>
          {state.brain === 'needs-key' ? (
            <KeyCard
              title="Conecta las respuestas"
              tag="Claude"
              problem={state.brainProblem}
              placeholder="sk-ant-…"
              save={(k) => api.setBrainKey(k)}
              skip={() => api.skipBrain()}
              steps={[
                <>
                  Abre{' '}
                  <a href="#" onClick={(e) => (e.preventDefault(), api.openBrainKeys())}>
                    console.anthropic.com
                  </a>{' '}
                  y crea una clave en «API Keys». Una hora de reunión cuesta unos centavos de dólar.
                </>,
                <>Pégala aquí. Queda cifrada en este computador.</>,
              ]}
            />
          ) : (
            state.brain === 'ready' && <AnswerCard answer={answer} problem={state.brainProblem} />
          )}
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
        </>
      )}
    </div>
  );
}

/** What to say: the first line, to read at a glance and say out loud; below it, up to two supports. */
function AnswerCard({ answer, problem }: { answer: ShownAnswer | null; problem: string | null }) {
  const [main, ...rest] = (answer?.text ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  const supports = rest.map((l) => l.replace(/^[-•]\s*/, ''));
  return (
    <div className={'ov answer' + (answer && !answer.settled ? ' draft' : '')}>
      <div className="hd">
        Qué decir<em>{answer && !answer.settled ? 'Puede cambiar' : 'Claude'}</em>
      </div>
      {problem && <div className="warn">{problem}</div>}
      <div className="bd">
        {main ? (
          <>
            <p className="say">
              {main}
              {answer?.writing && <span className="caret" />}
            </p>
            {supports.length > 0 && (
              <ul className="supports">
                {supports.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <p className="muted">Cuando Ellos pregunten algo, aquí aparece qué responder.</p>
        )}
      </div>
    </div>
  );
}

function KeyCard(props: {
  title: string;
  tag: string;
  problem: string | null;
  placeholder: string;
  steps: ReactNode[];
  save: (key: string) => Promise<KeyResult>;
  skip?: () => void;
}) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(props.problem);
  const save = async () => {
    setBusy(true);
    const r = await props.save(value);
    setBusy(false);
    if (r.ok) setValue('');
    else setMsg(r.message ?? 'No funcionó.');
  };
  return (
    <div className="ov">
      <div className="hd">
        {props.title}
        <em>{props.tag}</em>
      </div>
      <div className="bd">
        <ol className="steps">
          {props.steps.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ol>
        <form
          className="keyform"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <input type="password" placeholder={props.placeholder} value={value} onChange={(e) => setValue(e.target.value)} autoFocus spellCheck={false} />
          <button disabled={busy || !value.trim()}>{busy ? 'Probando…' : 'Guardar'}</button>
        </form>
        {msg && <p className="err">{msg}</p>}
        {props.skip && (
          <button className="link" onClick={props.skip}>
            Ahora no: solo transcribir
          </button>
        )}
      </div>
    </div>
  );
}
