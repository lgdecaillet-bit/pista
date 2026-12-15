// The overlay, on the design of the approved mockups (entries 61, 62 and 89 of the bitácora): a bar with the sphere,
// the tabs En vivo | Notas, the clock, «Sugerir», ▶/Pause and Hide. En vivo has the suggestion card and the
// transcript; Notas has «Mis notas» and «Notas de Pista» (Phase 7, entry 82). The sphere opens a small settings view.
// «Sugerir» asks only when pressed (entry 80). Pista opens with no meeting: ▶ starts it and «Terminar», at the foot,
// ends it after asking (entry 81).
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { KeyResult, Line, OverlayApi, OverlayState, SavedMeeting, Speaker, Suggestion } from '../../shared/ipc';
import { NOTE_SECTIONS, countNotes, parseNotes, type Notes } from '../../shared/notes';

declare global {
  interface Window {
    overlay: OverlayApi;
  }
}
const api = window.overlay;

const INITIAL: OverlayState = {
  needsKey: false,
  meeting: null,
  paused: false,
  ending: false,
  saved: null,
  storeProblem: null,
  speaking: { yo: false, ellos: false },
  problem: null,
  groqLimit: false,
  engine: null,
  brain: 'skipped',
  brainProblem: null,
  askKey: false,
  annotator: false,
  notesProblem: null,
};

type Tab = 'live' | 'notes';
type Seg = 'mine' | 'ai';
const pointKey = (s: string, p: string) => `${s}\n${p}`;

function clock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return (h ? `${h}:${String(m).padStart(2, '0')}` : String(m)) + ':' + String(r).padStart(2, '0');
}
const who = (s: Speaker) => (s === 'yo' ? 'Yo' : 'Ellos');
const hhmm = (at: number) => new Date(at).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit', hour12: false });

export function App() {
  const [state, setState] = useState(INITIAL);
  const [lines, setLines] = useState<Line[]>([]);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  /** The suggestion on the card, by id; null when the card is closed. */
  const [viewing, setViewing] = useState<number | null>(null);
  const [settings, setSettings] = useState(false);
  /** Which key the settings open on, when a notice sends the user there. */
  const [settingsKey, setSettingsKey] = useState<KeyName | null>(null);
  const [now, setNow] = useState(Date.now());
  /** «Terminar» was pressed once: the foot asks to confirm. */
  const [confirmEnd, setConfirmEnd] = useState(false);
  /** «Sugerir» was pressed before ▶: a short notice says why nothing happens (entry 93). */
  const [needMeeting, setNeedMeeting] = useState(false);
  const needTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const root = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  /** En vivo or Notas; «Sugerir» always goes back to En vivo. */
  const [tab, setTab] = useState<Tab>('live');
  /** Inside Notas: «Mis notas» or «Notas de Pista». */
  const [seg, setSeg] = useState<Seg>('mine');
  const [myNotes, setMyNotes] = useState('');
  const [aiText, setAiText] = useState('');
  /** The note-taker wrote something nobody has looked at yet: the dot. */
  const [unseen, setUnseen] = useState(false);
  /** The points that just arrived, to mark them. */
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const aiRef = useRef('');

  useEffect(() => {
    api.onEvent((e) => {
      if (e.type === 'state') setState(e.state);
      else if (e.type === 'my-notes') setMyNotes(e.text);
      else if (e.type === 'ai-notes') {
        const before = parseNotes(aiRef.current).notes;
        const now = parseNotes(e.text).notes;
        aiRef.current = e.text;
        setAiText(e.text);
        if (e.fresh) {
          const old = new Set(NOTE_SECTIONS.flatMap((s) => before[s].map((p) => pointKey(s, p))));
          const added = NOTE_SECTIONS.flatMap((s) => now[s].map((p) => pointKey(s, p))).filter((k) => !old.has(k));
          setFresh(new Set(added));
          if (added.length) setUnseen(true);
        } else {
          setFresh(new Set());
          if (!e.text) setUnseen(false);
        }
      } else if (e.type === 'open-live') {
        setTab('live');
        setSettings(false);
      }
      else if (e.type === 'remove') setLines((ls) => ls.filter((l) => !e.ids.includes(l.id)));
      else if (e.type === 'suggestions') {
        setSuggestions(e.list);
        // A new press shows its own suggestion; if the one on the card left the list, the card shows the last one.
        setViewing((v) => {
          const last = e.list.at(-1);
          if (last?.writing) return last.id;
          return v !== null && !e.list.some((x) => x.id === v) ? (last?.id ?? null) : v;
        });
      } else if (e.type === 'suggestion') setSuggestions((ls) => ls.map((x) => (x.id === e.suggestion.id ? e.suggestion : x)));
      else if (e.type === 'reset') {
        setLines([]);
        setSuggestions([]);
        setViewing(null);
        setConfirmEnd(false);
      } else if (e.type === 'need-meeting') {
        setNeedMeeting(true);
        clearTimeout(needTimer.current);
        needTimer.current = setTimeout(() => setNeedMeeting(false), 3500);
      } else if (e.type === 'line') setLines((ls) => [...ls, e.line].sort((a, b) => a.start - b.start).slice(-60));
    });
    api.ready();
    const t = setInterval(() => setNow(Date.now()), 1000);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && (setSettings(false), setConfirmEnd(false));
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
  }, [lines, state.speaking, tab]);

  // Looking at «Notas de Pista» takes the dot away.
  const seeingAi = !settings && tab === 'notes' && seg === 'ai';
  useEffect(() => {
    if (seeingAi && unseen) setUnseen(false);
  }, [seeingAi, unseen]);
  const ai = useMemo(() => parseNotes(aiText).notes, [aiText]);

  const meeting = state.meeting;
  // The confirmation only makes sense while there is a meeting to end.
  useEffect(() => {
    if (!meeting) setConfirmEnd(false);
    else setNeedMeeting(false);
  }, [meeting]);

  const live = !!meeting && !state.paused && !state.needsKey;
  const status = state.needsKey ? 'Falta la clave' : !meeting ? 'Sin reunión' : state.paused ? 'En pausa' : 'Escuchando';
  const talking: Speaker | null = state.speaking.ellos ? 'ellos' : state.speaking.yo ? 'yo' : null;
  const shown = suggestions.find((x) => x.id === viewing) ?? null;
  const thinking = suggestions.some((x) => x.writing);

  return (
    <div className={'stack' + (live ? ' live' : '')} ref={root}>
      <div className="bar glass" role="toolbar" aria-label="Pista">
        <button
          className="sphere-btn"
          aria-label="Ajustes"
          aria-expanded={settings}
          title="Ajustes"
          onClick={() => (setSettingsKey(null), setSettings((v) => !v))}
        >
          <span className="sphere" />
        </button>
        <span className="sep" aria-hidden="true" />
        <div className="tabs" role="tablist" aria-label="Vistas">
          {(
            [
              ['live', 'En vivo'],
              ['notes', 'Notas'],
            ] as const
          ).map(([id, name]) => (
            <button
              key={id}
              className="tab"
              role="tab"
              data-tab={id}
              aria-selected={!settings && tab === id}
              onClick={() => (setSettings(false), setTab(id))}
            >
              {name}
              {id === 'notes' && unseen && (tab !== 'notes' || settings) && <span className="badge" aria-label="Pista anotó algo nuevo" />}
            </button>
          ))}
        </div>
        <span className="rec" title={status}>
          <i />
          {clock(meeting ? now - meeting.startedAt : 0)}
        </span>
        <button
          className={'sug-btn' + (thinking ? ' busy' : '')}
          // Not `disabled`: pressing it still says why it is off.
          aria-disabled={!meeting}
          title={meeting ? 'Sugerir · Ctrl Alt Enter' : 'Primero empieza la reunión con ▶'}
          aria-label={meeting ? 'Sugerir qué decir' : 'Sugerir: primero empieza la reunión'}
          onClick={() => api.suggest()}
        >
          <SparkIcon />
          Sugerir
        </button>
        <PlayButton meeting={!!meeting} paused={state.paused} disabled={state.ending} />
        <button className="icon-btn ghost" aria-label="Ocultar" title="Ocultar · Ctrl Alt H" onClick={() => api.hide()}>
          <HideIcon />
        </button>
      </div>

      <section className="panel glass">
        {settings ? (
          <Settings state={state} editFirst={settingsKey} close={() => setSettings(false)} />
        ) : tab === 'notes' ? (
          <NotesPane
            state={state}
            seg={seg}
            setSeg={setSeg}
            unseen={unseen}
            mine={myNotes}
            setMine={(t) => (setMyNotes(t), api.setNotes(t))}
            ai={ai}
            fresh={fresh}
            connectClaude={() => (setSettingsKey('anthropic'), setSettings(true))}
          />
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
            {state.storeProblem && (
              <p className="notice warn">
                <b>{state.storeProblem}</b>
              </p>
            )}
            {!meeting && state.saved && <SavedCard m={state.saved} />}
            {!meeting && needMeeting && (
              <p className="notice">
                <b>Primero empieza la reunión con ▶.</b> Sin reunión, Pista no escucha y no tiene qué leer.
              </p>
            )}
            {meeting && state.paused && (
              <p className="notice">
                <b>En pausa.</b> Pista no escucha ni transcribe; «Sugerir» usa lo que ya se oyó. Vuelve con <kbd>Ctrl</kbd>
                <kbd>Alt</kbd>
                <kbd>M</kbd> o con ▶.
              </p>
            )}
            {state.problem && (
              <div className="notice warn">
                <b>{state.problem}</b> Las frases quedan guardadas y se transcriben al volver.
                {state.groqLimit && (
                  <>
                    {' '}
                    <Link onClick={() => (setSettingsKey('groq'), setSettings(true))}>Usar otra clave</Link>
                  </>
                )}
              </div>
            )}
            {!meeting ? null : state.askKey && state.brain !== 'ready' ? (
              <KeyCard
                title="Para sugerir, conecta Claude"
                lead="Claude escribe qué responder. Se paga por uso: cada sugerencia cuesta menos de un centavo de dólar."
                problem={state.brainProblem}
                placeholder="sk-ant-…"
                save={(k) => api.setBrainKey(k)}
                skip={() => api.skipBrain()}
                skipLabel="Ahora no"
                steps={[
                  <>
                    Abre <Link onClick={() => api.openBrainKeys()}>console.anthropic.com</Link>, carga saldo y crea una clave en «API
                    Keys».
                  </>,
                  <>Pégala aquí. Después se sugiere solo.</>,
                ]}
              />
            ) : shown ? (
              <SuggestionCard
                s={shown}
                index={suggestions.indexOf(shown)}
                total={suggestions.length}
                startedAt={meeting?.startedAt ?? shown.at}
                go={(i) => setViewing(suggestions[i]?.id ?? null)}
                close={() => setViewing(null)}
              />
            ) : (
              suggestions.length === 0 &&
              !state.paused && (
                <p className="hint">
                  Cuando te pregunten algo, pulsa <b>Sugerir</b> o <kbd>Ctrl</kbd>
                  <kbd>Alt</kbd>
                  <kbd>Enter</kbd>.
                </p>
              )
            )}
            {!meeting ? (
              <div className="idle">
                <button className="big-play" aria-label="Empezar reunión" title="Empezar reunión · Ctrl Alt M" onClick={() => api.togglePause()}>
                  <PlayIcon size={18} />
                </button>
                <b>Pulsa ▶ cuando empiece la reunión</b>
                <p>Hasta entonces, Pista no escucha ni envía nada.</p>
              </div>
            ) : (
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
            )}
          </>
        )}

        {!settings &&
          tab === 'live' &&
          (meeting && confirmEnd && !state.ending ? (
            <div className="foot confirm" role="alertdialog" aria-label="Terminar la reunión">
              <span className="ask">¿Terminar la reunión? Queda guardada en este computador.</span>
              <span className="grow" />
              <button className="btn outline sm" onClick={() => setConfirmEnd(false)}>
                Seguir
              </button>
              <button className="btn orange sm" autoFocus onClick={() => (setConfirmEnd(false), api.endMeeting())}>
                Terminar
              </button>
            </div>
          ) : (
            <div className="foot">
              <span className={'speaking' + (talking && live ? ' on' : '') + (talking === 'yo' ? ' me' : '')}>
                <i />
                {!meeting
                  ? 'Sin reunión'
                  : state.ending
                    ? 'Guardando la reunión…'
                    : state.needsKey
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
              {meeting && (
                <button className="btn outline sm" disabled={state.ending} onClick={() => setConfirmEnd(true)}>
                  Terminar
                </button>
              )}
            </div>
          ))}
      </section>
    </div>
  );
}

/** ▶ with no meeting (starts it, orange), Pause during the meeting, ▶ again while paused (entry 81). */
function PlayButton({ meeting, paused, disabled }: { meeting: boolean; paused: boolean; disabled: boolean }) {
  const label = !meeting ? 'Empezar reunión' : paused ? 'Seguir' : 'Pausar';
  return (
    <button
      className={'icon-btn pause-btn' + (!meeting || paused ? ' go' : '')}
      aria-pressed={meeting ? paused : undefined}
      aria-label={label}
      title={label + ' · Ctrl Alt M'}
      disabled={disabled}
      onClick={() => api.togglePause()}
    >
      {!meeting || paused ? <PlayIcon /> : <PauseIcon />}
    </button>
  );
}

/** «Reunión guardada»: what was just saved. The brief (Phase 9) and «Abrir en la Central» (Phase 8) go in its
 *  bottom row, where it now says where the meeting is kept. */
function SavedCard({ m }: { m: SavedMeeting }) {
  const minutes = Math.max(1, Math.round((m.endedAt - m.startedAt) / 60000));
  return (
    <div className="saved" aria-live="polite">
      <span className="kicker">Reunión guardada</span>
      <p className="t">{m.title}</p>
      <p className="m">
        {hhmm(m.startedAt)}–{hhmm(m.endedAt)} · {minutes} min · {m.lines} {m.lines === 1 ? 'frase' : 'frases'} · {m.suggestions}{' '}
        {m.suggestions === 1 ? 'sugerencia' : 'sugerencias'}
        {m.notes > 0 && ' · con notas'}
      </p>
      <div className="row-a">
        <span className="ok">Guardada solo en este computador</span>
      </div>
    </div>
  );
}

/** The tab Notas (Phase 7, entry 82): «Mis notas», a notebook that is saved on its own and goes to «Sugerir» as
 *  context (before ▶ it prepares the next meeting, entry 89), and «Notas de Pista», what the AI note-taker writes in
 *  the sections of the consulting mode, with its switch. */
function NotesPane(props: {
  state: OverlayState;
  seg: Seg;
  setSeg: (s: Seg) => void;
  unseen: boolean;
  mine: string;
  setMine: (text: string) => void;
  ai: Notes;
  fresh: Set<string>;
  connectClaude: () => void;
}) {
  const { state, seg, ai } = props;
  const meeting = state.meeting;
  const [copied, setCopied] = useState(false);
  const n = countNotes(ai);
  const copy = () => {
    const text =
      seg === 'mine'
        ? props.mine
        : NOTE_SECTIONS.filter((s) => ai[s].length)
            .map((s) => [s, ...ai[s].map((p) => `- ${p}`)].join('\n'))
            .join('\n\n');
    api.copy(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };
  // One line over the AI notes: why it does not write, or what it is doing.
  const meta: { text: ReactNode; warn?: boolean } | null = !state.annotator
    ? { text: 'Anotador apagado: no hace ninguna llamada a Claude. Lo anotado hasta ahora se queda.', warn: true }
    : state.brain !== 'ready'
      ? {
          text: (
            <>
              Para que Pista anote, conecta Claude. <Link onClick={props.connectClaude}>Conectar</Link>
            </>
          ),
          warn: true,
        }
      : state.notesProblem
        ? { text: `No pude anotar: ${state.notesProblem} Lo intento de nuevo en un rato.`, warn: true }
        : !meeting
          ? null
          : state.paused
            ? { text: 'En pausa: Pista no anota hasta que sigas.' }
            : { text: `Pista anota mientras escucha · ${n} ${n === 1 ? 'nota' : 'notas'}` };
  return (
    <div className="notes">
      <div className="notes-top">
        <div className="seg2" role="tablist" aria-label="Tipo de notas">
          <button role="tab" data-seg="mine" aria-selected={seg === 'mine'} onClick={() => props.setSeg('mine')}>
            Mis notas
          </button>
          <button role="tab" data-seg="ai" aria-selected={seg === 'ai'} onClick={() => props.setSeg('ai')}>
            <span className="ai-dot" />
            Notas de Pista
            {props.unseen && seg !== 'ai' && <span className="seg-badge" aria-label="Notas nuevas" />}
          </button>
        </div>
      </div>
      {seg === 'mine' ? (
        <div className="notes-body">
          <textarea
            className="notebook"
            aria-label="Tus notas"
            placeholder="Escribe lo que quieras recordar. Solo lo ves tú, y Pista lo tiene en cuenta al sugerir."
            value={props.mine}
            onChange={(e) => props.setMine(e.target.value)}
            spellCheck={false}
          />
        </div>
      ) : (
        <div className="notes-body ai">
          {meta && <p className={'ai-meta' + (meta.warn ? ' off' : '')}>{meta.text}</p>}
          {meeting ? (
            NOTE_SECTIONS.map((s) => (
              <div className="ai-sec" key={s}>
                <h4>{s}</h4>
                <ul>
                  {ai[s].length ? (
                    ai[s].map((p) => (
                      <li key={p} className={props.fresh.has(pointKey(s, p)) ? 'new' : undefined}>
                        {p}
                      </li>
                    ))
                  ) : (
                    <li className="empty">Todavía nada.</li>
                  )}
                </ul>
              </div>
            ))
          ) : (
            <p className="t2">El anotador escribe durante la reunión. Empieza una con ▶.</p>
          )}
        </div>
      )}
      <div className="foot">
        {seg === 'mine' ? (
          <span className="note-hint">
            {meeting ? 'Se guarda sola, con esta reunión. Pista la usa al sugerir.' : 'Se guarda con la próxima reunión que empieces.'}
          </span>
        ) : (
          <label className="switch" title="Encender o apagar el anotador IA">
            <input type="checkbox" checked={state.annotator} onChange={(e) => api.setAnnotator(e.target.checked)} />
            <span className="track" aria-hidden="true" />
            <span>Anotador IA</span>
          </label>
        )}
        <span className="grow" />
        <button className="mini" disabled={seg === 'mine' ? !props.mine.trim() : n === 0} onClick={copy}>
          {copied ? 'Copiado' : 'Copiar todo'}
        </button>
      </div>
    </div>
  );
}

/** The card of «Sugerir», in three moments: thinking, the question it detected, and what to say with its supports.
 *  "___" is a fact Pista does not know. ‹ › go through the earlier suggestions of the meeting. */
function SuggestionCard(props: {
  s: Suggestion;
  index: number;
  total: number;
  startedAt: number;
  go: (index: number) => void;
  close: () => void;
}) {
  const { s, index, total } = props;
  const [copied, setCopied] = useState(false);
  const [main, ...rest] = s.text.split('\n').map((l) => l.trim()).filter(Boolean);
  const supports = rest.map((l) => l.replace(/^[-•]\s*/, ''));
  const thinking = s.writing && s.question === null;
  const caretAt = s.writing ? (supports.length ? supports.length - 1 : -1) : null;
  return (
    <div className="sug-card" aria-live="polite">
      <div className="say-hd">
        <span className="kicker">{thinking ? 'Pensando' : 'Te preguntaron'}</span>
        <span className="grow" />
        {total > 1 && (
          <span className="navs">
            <button className="nav-btn" aria-label="Sugerencia anterior" disabled={index <= 0} onClick={() => props.go(index - 1)}>
              <PrevIcon />
            </button>
            <span>
              {index + 1} / {total}
            </span>
            <button className="nav-btn" aria-label="Sugerencia siguiente" disabled={index >= total - 1} onClick={() => props.go(index + 1)}>
              <NextIcon />
            </button>
          </span>
        )}
        {!thinking && main && (
          <button
            className="mini"
            onClick={() => {
              api.copy(s.text);
              setCopied(true);
              setTimeout(() => setCopied(false), 1200);
            }}
          >
            {copied ? 'Copiado' : 'Copiar'}
          </button>
        )}
        <button className="mini" title="Cerrar" onClick={props.close}>
          Cerrar
        </button>
      </div>
      {thinking ? (
        <div className="thinking">
          <Dots />
          Leyendo lo último de la reunión…
        </div>
      ) : (
        <>
          {s.question ? (
            <p className="asked">«{s.question}»</p>
          ) : s.question === '' ? (
            <p className="asked none">Nada directo. Lo más útil ahora:</p>
          ) : null}
          {s.error && <p className="say-problem">{s.error}</p>}
          {(main || s.writing) && <span className="kicker say-k">Qué decir</span>}
          {main ? (
            <>
              <p className="say">
                <Blanks text={main} />
                {caretAt === -1 && <span className="caret" />}
              </p>
              {supports.length > 0 && (
                <ul className="supports">
                  {supports.map((x, i) => (
                    <li key={i}>
                      <Blanks text={x} />
                      {caretAt === i && <span className="caret" />}
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            s.writing && (
              <p className="say">
                <span className="caret" />
              </p>
            )
          )}
          {!s.writing && !s.error && (
            <p className="say-meta">
              {clock(s.at - props.startedAt)}
              {s.ms !== null && <> · empezó a verse {(s.ms / 1000).toFixed(1).replace('.', ',')} s después de pulsar</>} · {s.model}
            </p>
          )}
        </>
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
  skipLabel?: string;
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
          {props.skipLabel ?? 'Ahora no: solo transcribir'}
        </button>
      )}
    </div>
  );
}

type KeyName = 'groq' | 'anthropic';

/** What the sphere opens: the real state of each connection, the shortcuts, privacy and the audio in use.
 *  Each key can be changed here, not only in the welcome (entry 67 of the bitácora). */
function Settings({ state, editFirst, close }: { state: OverlayState; editFirst: KeyName | null; close: () => void }) {
  const [editing, setEditing] = useState<KeyName | null>(editFirst);
  const [changed, setChanged] = useState<KeyName | null>(null);
  useEffect(() => setEditing(editFirst), [editFirst]);
  const groq = state.needsKey
    ? { ok: false, text: 'Falta la clave' }
    : state.groqLimit
      ? { ok: false, text: 'Sin cupo' }
      : state.problem
        ? { ok: false, text: 'Con problemas' }
        : { ok: true, text: 'Conectado' };
  const claude =
    state.brain === 'ready'
      ? state.brainProblem
        ? { ok: false, text: 'Con problemas' }
        : { ok: true, text: 'Conectado' }
      : { ok: false, text: 'Falta la clave' };
  const done = (k: KeyName) => (setEditing(null), setChanged(k));
  const change = (k: KeyName, has: boolean) =>
    editing !== k && (
      <button className="textlink keylink" onClick={() => (setEditing(k), setChanged(null))}>
        {changed === k ? 'Clave cambiada. Cambiar otra vez' : has ? 'Cambiar clave' : 'Poner clave'}
      </button>
    );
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
        {change('groq', !state.needsKey)}
        {editing === 'groq' && (
          <KeyEditor
            placeholder="gsk_…"
            problem={state.groqLimit ? 'Con una clave de otra cuenta de Groq vuelves a tener cupo gratis.' : null}
            get={<Link onClick={() => api.openKeys()}>Sacar una clave en console.groq.com</Link>}
            save={(k) => api.setKey(k)}
            done={() => done('groq')}
            cancel={() => setEditing(null)}
          />
        )}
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
          <State {...claude} />
        </div>
        {change('anthropic', state.brain === 'ready')}
        {editing === 'anthropic' && (
          <KeyEditor
            placeholder="sk-ant-…"
            problem={state.brainProblem}
            get={<Link onClick={() => api.openBrainKeys()}>Sacar una clave en console.anthropic.com</Link>}
            save={(k) => api.setBrainKey(k)}
            done={() => done('anthropic')}
            cancel={() => setEditing(null)}
          />
        )}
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
          Sugerir qué decir
          <span>
            <kbd>Ctrl</kbd>
            <kbd>Alt</kbd>
            <kbd>Enter</kbd>
          </span>
        </div>
        <div className="kbd-row">
          Empezar la reunión, pausar o seguir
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
          A Claude solo va texto cuando pulsas Sugerir
          <State ok text="Siempre" />
        </div>
        <div className="kbd-row">
          Anotador IA: manda la reunión a Claude cada 90 s
          <State ok={!state.annotator} text={state.annotator ? 'Prendido' : 'Apagado'} />
        </div>
        <div className="kbd-row">
          Sin reunión o en pausa no se escucha ni se transcribe
          <State ok text="Siempre" />
        </div>
        <div className="kbd-row">
          Las reuniones se guardan solo en este computador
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

/** Changing a key inside the settings: it is checked before it replaces the saved one. */
function KeyEditor(props: {
  placeholder: string;
  problem: string | null;
  get: ReactNode;
  save: (key: string) => Promise<KeyResult>;
  done: () => void;
  cancel: () => void;
}) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setMsg(null);
    const r = await props.save(value);
    setBusy(false);
    if (r.ok) props.done();
    else setMsg(r.message ?? 'No funcionó.');
  };
  return (
    <div className="key-edit">
      {props.problem && <p className="fine">{props.problem}</p>}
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
          aria-label="Clave nueva"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), props.cancel())}
          autoFocus
          spellCheck={false}
        />
        <button className="btn orange" disabled={busy || !value.trim()}>
          {busy ? 'Comprobando…' : 'Guardar'}
        </button>
      </form>
      {msg ? (
        <p className="fine err">{msg}</p>
      ) : (
        <p className="fine">La comprobamos antes de reemplazar la que tienes. Queda cifrada en este computador.</p>
      )}
      <div className="key-edit-foot">
        <span className="fine">{props.get}</span>
        <button className="textlink" onClick={props.cancel}>
          Cancelar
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

function SparkIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M6 .8 7.2 4.8 11.2 6 7.2 7.2 6 11.2 4.8 7.2.8 6l4-1.2Z" fill="currentColor" />
    </svg>
  );
}
function PrevIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <path d="M6.5 2 3.5 5l3 3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
function NextIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <path d="M3.5 2l3 3-3 3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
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
function PlayIcon({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" aria-hidden="true" style={{ marginLeft: 1 }}>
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
