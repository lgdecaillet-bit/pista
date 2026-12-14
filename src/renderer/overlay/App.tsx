// The overlay, on the design of docs/diseno/pista.html (entries 61 and 62 of the bitácora): a bar with the sphere,
// the clock, Pause and Hide; under it, what to say and the transcript. The sphere opens a small settings view.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { KeyResult, Line, OverlayApi, OverlayState, ShownAnswer, Speaker } from '../../shared/ipc';

declare global {
  interface Window {
    overlay: OverlayApi;
  }
}
const api = window.overlay;

const INITIAL: OverlayState = {
  needsKey: false,
  paused: false,
  startedAt: Date.now(),
  speaking: { yo: false, ellos: false },
  problem: null,
  engine: null,
  brain: 'skipped',
  brainProblem: null,
  answers: true,
};

function clock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return (h ? `${h}:${String(m).padStart(2, '0')}` : String(m)) + ':' + String(r).padStart(2, '0');
}
const who = (s: Speaker) => (s === 'yo' ? 'Yo' : 'Ellos');

export function App() {
  const [state, setState] = useState(INITIAL);
  const [lines, setLines] = useState<Line[]>([]);
  const [answer, setAnswer] = useState<ShownAnswer | null>(null);
  const [hiddenAnswer, setHiddenAnswer] = useState<number | null>(null);
  const [settings, setSettings] = useState(false);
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
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setSettings(false);
    window.addEventListener('keydown', esc);
    return () => (clearInterval(t), window.removeEventListener('keydown', esc));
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
  const status = state.needsKey ? 'Falta la clave' : state.paused ? 'En pausa' : 'Escuchando';
  const talking: Speaker | null = state.speaking.ellos ? 'ellos' : state.speaking.yo ? 'yo' : null;
  const showAnswer = state.answers && state.brain === 'ready' && !(answer && answer.id === hiddenAnswer);

  return (
    <div className={'stack' + (live ? ' live' : '') + (state.paused ? ' is-paused' : '')} ref={root}>
      <div className="bar glass" role="toolbar" aria-label="Pista">
        <button
          className="sphere-btn"
          aria-label="Ajustes"
          aria-expanded={settings}
          title="Ajustes"
          onClick={() => setSettings((v) => !v)}
        >
          <span className="sphere" />
        </button>
        <span className="status">{settings ? 'Ajustes' : status}</span>
        <span className="grow" />
        <span className="rec" title={status}>
          <i />
          {clock(now - state.startedAt)}
        </span>
        <button
          className="icon-btn pause-btn"
          aria-pressed={state.paused}
          aria-label={state.paused ? 'Seguir' : 'Pausar'}
          title={(state.paused ? 'Seguir' : 'Pausar') + ' · Ctrl Alt M'}
          onClick={() => api.togglePause()}
        >
          {state.paused ? <PlayIcon /> : <PauseIcon />}
        </button>
        <button className="icon-btn ghost" aria-label="Ocultar" title="Ocultar · Ctrl Alt H" onClick={() => api.hide()}>
          <HideIcon />
        </button>
      </div>

      <section className="panel glass">
        {settings ? (
          <Settings state={state} close={() => setSettings(false)} />
        ) : state.needsKey ? (
          <KeyCard
            title="Conecta la transcripción"
            lead="Groq pasa la voz a texto. Es gratis y no pide tarjeta."
            problem={state.problem}
            placeholder="gsk_…"
            save={(k) => api.setKey(k)}
            steps={[
              <>
                Abre <Link onClick={() => api.openKeys()}>console.groq.com/keys</Link> y entra con tu cuenta de Google.
              </>,
              <>Toca «Create API Key» y copia la clave.</>,
              <>Pégala aquí.</>,
            ]}
          />
        ) : (
          <>
            {state.paused && (
              <p className="notice">
                <b>En pausa.</b> Pista no escucha ni envía nada. Vuelve con <kbd>Ctrl</kbd>
                <kbd>Alt</kbd>
                <kbd>M</kbd> o con ▶.
              </p>
            )}
            {state.problem && (
              <div className="notice warn">
                <b>{state.problem}</b> Las frases quedan guardadas y se transcriben al volver.
              </div>
            )}
            {!state.paused && state.answers && state.brain === 'needs-key' && (
              <KeyCard
                title="Conecta las respuestas"
                lead="Claude escribe qué responder. Se paga por uso: menos de medio dólar por hora."
                problem={state.brainProblem}
                placeholder="sk-ant-…"
                save={(k) => api.setBrainKey(k)}
                skip={() => api.skipBrain()}
                steps={[
                  <>
                    Abre <Link onClick={() => api.openBrainKeys()}>console.anthropic.com</Link>, carga saldo y crea una clave en «API
                    Keys».
                  </>,
                  <>Pégala aquí.</>,
                ]}
              />
            )}
            {!state.paused && showAnswer && (
              <AnswerCard answer={answer} problem={state.brainProblem} onHide={(id) => setHiddenAnswer(id)} />
            )}
            <div className="lines" ref={body} aria-live="polite">
              {lines.length === 0 && !talking && (
                <div className="empty-state">
                  {state.engine ? (
                    'Cuando alguien hable, aparece aquí.'
                  ) : (
                    <>
                      <div className="eq" aria-hidden="true">
                        <i />
                        <i />
                        <i />
                        <i />
                      </div>
                      Preparando el audio…
                    </>
                  )}
                </div>
              )}
              {lines.map((l) => (
                <div className={'ln ' + l.speaker} key={l.id}>
                  <span className={'who ' + l.speaker}>{who(l.speaker)}</span>
                  <p>{l.text}</p>
                  <time>{clock(l.start * 1000)}</time>
                </div>
              ))}
              {(['ellos', 'yo'] as const).map(
                (s) =>
                  state.speaking[s] && (
                    <div className={'ln partial ' + s} key={'pv-' + s}>
                      <span className={'who ' + s}>{who(s)}</span>
                      <p>
                        <Dots />
                      </p>
                      <time />
                    </div>
                  ),
              )}
            </div>
          </>
        )}

        {!settings && (
          <div className="foot">
            <span className={'speaking' + (talking ? ' on' : '') + (talking === 'yo' ? ' me' : '')}>
              <i />
              {state.needsKey
                ? 'Sin transcripción'
                : state.paused
                  ? 'En pausa'
                  : talking === 'yo'
                    ? 'Hablas tú'
                    : talking === 'ellos'
                      ? 'Hablan ellos'
                      : 'Escuchando'}
            </span>
            <span className="grow" />
            <span className="private" title="La ventanita no aparece al compartir pantalla ni en grabaciones">
              <LockIcon />
              Solo tú la ves
            </span>
            <label className="switch" title="Encender o apagar las respuestas">
              <span>Respuestas</span>
              <input type="checkbox" checked={state.answers} onChange={(e) => api.setAnswers(e.target.checked)} />
              <span className="track" aria-hidden="true" />
            </label>
          </div>
        )}
      </section>
    </div>
  );
}

/** What to say: the first line, big, to say out loud; below it, up to two supports. "___" is a fact Pista does not know. */
function AnswerCard({ answer, problem, onHide }: { answer: ShownAnswer | null; problem: string | null; onHide: (id: number) => void }) {
  const [copied, setCopied] = useState(false);
  const [main, ...rest] = (answer?.text ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  const supports = rest.map((l) => l.replace(/^[-•]\s*/, ''));
  const draft = !!answer && !answer.settled;
  const caretAt = answer?.writing ? (supports.length ? supports.length - 1 : -1) : null;
  return (
    <div className={'say-card' + (draft ? ' draft' : '')}>
      <div className="say-hd">
        <span className="kicker">Qué decir</span>
        {draft && <span className="chip changing">Puede cambiar</span>}
        <span className="grow" />
        {main && answer && (
          <>
            <button
              className="mini"
              onClick={() => {
                api.copy(answer.text);
                setCopied(true);
                setTimeout(() => setCopied(false), 1200);
              }}
            >
              {copied ? 'Copiado' : 'Copiar'}
            </button>
            <button className="mini" onClick={() => onHide(answer.id)}>
              Ocultar
            </button>
          </>
        )}
      </div>
      {problem && <p className="say-problem">{problem}</p>}
      {main ? (
        <>
          <p className="say">
            <Blanks text={main} />
            {caretAt === -1 && <span className="caret" />}
          </p>
          {supports.length > 0 && (
            <ul className="supports">
              {supports.map((s, i) => (
                <li key={i}>
                  <Blanks text={s} />
                  {caretAt === i && <span className="caret" />}
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <p className="say-empty">Cuando te pregunten algo, aquí aparece qué responder.</p>
      )}
    </div>
  );
}

/** "___" becomes a marked blank: a fact Pista does not know, for the user to fill in. */
function Blanks({ text }: { text: string }) {
  const parts = text.split(/_{3,}/);
  return (
    <>
      {parts.map((p, i) => (
        <span key={i}>
          {p}
          {i < parts.length - 1 && <span className="blank" title="Pista no sabe este dato: complétalo tú" />}
        </span>
      ))}
    </>
  );
}

function KeyCard(props: {
  title: string;
  lead: string;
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
    <div className="key-card">
      <h3>{props.title}</h3>
      <p className="lead">{props.lead}</p>
      <ol className="mini-steps">
        {props.steps.map((s, i) => (
          <li key={i}>
            <span>{s}</span>
          </li>
        ))}
      </ol>
      <form
        className="keyrow"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <input
          type="password"
          placeholder={props.placeholder}
          aria-label="Clave"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          autoFocus
          spellCheck={false}
        />
        <button className="btn orange" disabled={busy || !value.trim()}>
          {busy ? 'Comprobando…' : 'Comprobar'}
        </button>
      </form>
      {msg ? <p className="fine err">{msg}</p> : <p className="fine">Queda cifrada en este computador.</p>}
      {props.skip && (
        <button className="textlink" onClick={props.skip}>
          Ahora no: solo transcribir
        </button>
      )}
    </div>
  );
}

/** What the sphere opens: the real state of each connection, the shortcuts, privacy and the audio in use. */
function Settings({ state, close }: { state: OverlayState; close: () => void }) {
  const groq = state.needsKey ? { ok: false, text: 'Falta la clave' } : state.problem ? { ok: false, text: 'Con problemas' } : { ok: true, text: 'Conectado' };
  const claude = !state.answers
    ? { ok: false, text: 'Apagadas' }
    : state.brain === 'ready'
      ? { ok: true, text: 'Conectado' }
      : state.brain === 'needs-key'
        ? { ok: false, text: 'Falta la clave' }
        : { ok: false, text: 'Ahora no' };
  return (
    <div className="settings">
      <div className="group">
        <h5>Pasar la voz a texto</h5>
        <div className="row">
          <span className="ico" style={{ background: '#f55036' }}>
            G
          </span>
          <div>
            <div className="t1">Groq</div>
            <div className="t2">whisper-large-v3-turbo · gratis</div>
          </div>
          <State {...groq} />
        </div>
      </div>
      <div className="group">
        <h5>Pensar la respuesta</h5>
        <div className="row">
          <span className="ico" style={{ background: '#c96442' }}>
            A
          </span>
          <div>
            <div className="t1">Claude Haiku 5.5</div>
            <div className="t2">Anthropic</div>
          </div>
          {state.brain === 'skipped' && state.answers ? (
            <button
              className="btn outline sm"
              onClick={() => {
                api.setAnswers(true);
                close();
              }}
            >
              Conectar
            </button>
          ) : (
            <State {...claude} />
          )}
        </div>
        {[
          ['O', '#10a37f', 'OpenAI', 'GPT-6 Luna, con tu propia clave'],
          ['OR', '#4b5563', 'OpenRouter', 'Muchos modelos con una sola clave'],
          ['M', '#fa520f', 'Mistral', 'Con plan gratis'],
        ].map(([ico, bg, name, desc]) => (
          <div className="row soon" key={name}>
            <span className="ico" style={{ background: bg }}>
              {ico}
            </span>
            <div>
              <div className="t1">{name}</div>
              <div className="t2">{desc}</div>
            </div>
            <span className="pill">Pronto</span>
          </div>
        ))}
      </div>
      <div className="group">
        <h5>Atajos</h5>
        <div className="kbd-row">
          Mostrar u ocultar la ventanita
          <span>
            <kbd>Ctrl</kbd>
            <kbd>Alt</kbd>
            <kbd>H</kbd>
          </span>
        </div>
        <div className="kbd-row">
          Pausar o seguir escuchando
          <span>
            <kbd>Ctrl</kbd>
            <kbd>Alt</kbd>
            <kbd>M</kbd>
          </span>
        </div>
      </div>
      <div className="group">
        <h5>Privacidad</h5>
        <div className="kbd-row">
          No aparece al compartir pantalla ni en grabaciones
          <State ok text="Siempre" />
        </div>
        <div className="kbd-row">
          En pausa no se envía nada
          <State ok text="Siempre" />
        </div>
      </div>
      <div className="group">
        <h5>Audio</h5>
        <p className="device">{state.engine ?? 'Preparando el audio…'}</p>
      </div>
      <div className="settings-foot">
        <button className="btn outline sm" onClick={() => api.showWelcome()}>
          Ver otra vez la bienvenida
        </button>
        <button className="btn light sm" onClick={close}>
          Listo
        </button>
      </div>
    </div>
  );
}

function State({ ok, text }: { ok: boolean; text: string }) {
  return (
    <span className={'state' + (ok ? '' : ' bad')}>
      <i />
      {text}
    </span>
  );
}

function Link({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <a href="#" onClick={(e) => (e.preventDefault(), onClick())}>
      {children}
    </a>
  );
}

function Dots() {
  return (
    <span className="dots" aria-label="Hablando">
      <span />
      <span />
      <span />
    </span>
  );
}

function PauseIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <rect x="2.5" y="2" width="2.4" height="8" rx=".8" fill="currentColor" />
      <rect x="7.1" y="2" width="2.4" height="8" rx=".8" fill="currentColor" />
    </svg>
  );
}
function PlayIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" style={{ marginLeft: 1 }}>
      <path d="M3.5 2.2v7.6a.6.6 0 0 0 .9.5l6-3.8a.6.6 0 0 0 0-1l-6-3.8a.6.6 0 0 0-.9.5Z" fill="currentColor" />
    </svg>
  );
}
function HideIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M2 8s2.2-4.5 6-4.5S14 8 14 8s-2.2 4.5-6 4.5S2 8 2 8Z" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path d="M3 13 13 3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}
function LockIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true">
      <rect x="3" y="7" width="10" height="7" rx="2" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}
