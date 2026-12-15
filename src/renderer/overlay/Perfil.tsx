// Perfil (Phase 10a, entries 115, 116 and 119 of the bitácora): who «Yo» is and what they offer, so Pista suggests with
// their data and not with «___». Two parts: «Tú» (the fields, by use: Trabajo or Personal) and «Documentos» (PDF, Word
// or text, used only once summarized with «Resumir»). «Marca» comes in 10b. Everything here goes to Claude only inside
// what the user already asks for; the notice at the top says so.
import { useEffect, useRef, useState, type DragEvent, type ReactElement } from 'react';
import type { ProfileView } from '../../shared/ipc';
import {
  DOC_MAX_BYTES,
  EMPTY_PROFILE,
  PROFILE_MAX_CHARS,
  TONES,
  docKind,
  profileChars,
  type Profile,
  type ProfileDoc,
  type ProfileTone,
} from '../../shared/profile';
import { api, Link } from './ui';

type Fields = Omit<Profile, 'docs'>;
type Part = 'tu' | 'docs';

const num = (n: number) => n.toLocaleString('es');
const SAVE_MS = 500;

const fieldsOf = (p: Profile): Fields => {
  const { docs: _d, ...f } = p;
  return f;
};

export function Perfil({ tick, connectClaude }: { tick: number; connectClaude: () => void }) {
  const [view, setView] = useState<ProfileView | null>(null);
  const [fields, setFields] = useState<Fields | null>(null);
  const [part, setPart] = useState<Part>('tu');
  const [confirmDel, setConfirmDel] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pending = useRef<Fields | null>(null);

  const load = (withFields = false) =>
    api.profile.get().then((v) => {
      setView(v);
      // What is being typed is not overwritten by a new reading.
      if (withFields || !pending.current) setFields((f) => (withFields || !f ? fieldsOf(v.profile) : f));
    });
  useEffect(() => {
    void load(true);
  }, []);
  useEffect(() => {
    if (tick) void load();
  }, [tick]);

  const flush = () => {
    clearTimeout(timer.current);
    const f = pending.current;
    pending.current = null;
    if (f) void api.profile.save(f).then((r) => !r.ok && setMsg(r.message));
  };
  // Leaving the module saves what was written in the last half second.
  useEffect(() => flush, []);
  const edit = (patch: Partial<Fields>) => {
    setFields((f) => {
      const next = { ...(f ?? fieldsOf(EMPTY_PROFILE)), ...patch };
      pending.current = next;
      return next;
    });
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, SAVE_MS);
  };

  if (!view || !fields) return <p className="empty-list">Abriendo…</p>;
  const docs = view.profile.docs;
  const chars = profileChars({ ...fields, docs });
  const work = fields.use === 'trabajo';
  const clear = async () => {
    clearTimeout(timer.current);
    pending.current = null;
    const r = await api.profile.clear();
    setConfirmDel(false);
    if (!r.ok) setMsg(r.message);
    await load(true);
  };

  const meter = (
    <div className={'meter' + (chars > PROFILE_MAX_CHARS ? ' over' : '')}>
      <span>
        Tu perfil ocupa {num(chars)} de {num(PROFILE_MAX_CHARS)} caracteres
      </span>
      <span className="bar-m" aria-hidden="true">
        <i style={{ width: `${Math.min(100, (chars / PROFILE_MAX_CHARS) * 100)}%` }} />
      </span>
    </div>
  );

  return (
    <div className="perfil">
      <h3>Perfil</h3>
      <p className="lead">Quién eres y qué ofreces, para que Pista sugiera con tus datos y no con «___».</p>
      <div className="seg2 p-sub" role="tablist" aria-label="Partes del perfil">
        <button role="tab" aria-selected={part === 'tu'} onClick={() => setPart('tu')}>
          Tú
        </button>
        <button role="tab" aria-selected={part === 'docs'} onClick={() => setPart('docs')}>
          Documentos{docs.length ? ` · ${docs.length}` : ''}
        </button>
      </div>
      <Privacy />
      {msg && <p className="notice warn">{msg}</p>}
      {part === 'tu' ? (
        <>
          <div className="field">
            <span>¿Para qué usas Pista?</span>
            <div className="seg2" role="radiogroup" aria-label="Para qué usas Pista">
              {(
                [
                  ['trabajo', 'Trabajo'],
                  ['personal', 'Personal'],
                ] as const
              ).map(([id, name]) => (
                <button key={id} role="radio" aria-checked={fields.use === id} aria-selected={fields.use === id} onClick={() => edit({ use: id })}>
                  {name}
                </button>
              ))}
            </div>
          </div>
          <div className="two">
            <Text label="Tu nombre" value={fields.name} max={200} set={(name) => edit({ name })} />
            {work ? <Text label="Tu rol" value={fields.role} max={200} placeholder="Por ejemplo: gerente comercial" set={(role) => edit({ role })} /> : <span />}
          </div>
          {work ? (
            <>
              <Text label="Empresa" value={fields.company} max={200} set={(company) => edit({ company })} />
              <Area
                label="Qué ofreces"
                hint="productos o servicios, plazos y precios que Pista puede decir"
                value={fields.offer}
                set={(offer) => edit({ offer })}
              />
              <Text label="Clientes típicos" value={fields.clients} max={1000} set={(clients) => edit({ clients })} />
            </>
          ) : (
            <Area
              label="¿Para qué reuniones?"
              hint="así Pista sabe de qué se trata"
              placeholder="Por ejemplo: trámites, citas médicas, reuniones del colegio, entrevistas de trabajo"
              value={fields.meetings}
              max={2000}
              set={(meetings) => edit({ meetings })}
            />
          )}
          <div className="field">
            <span>Tono de las sugerencias</span>
            <div className="chips">
              {(Object.keys(TONES) as Exclude<ProfileTone, ''>[]).map((t) => (
                <button key={t} className="chip" aria-pressed={fields.tone === t} onClick={() => edit({ tone: fields.tone === t ? '' : t })}>
                  {TONES[t].label}
                </button>
              ))}
            </div>
          </div>
          <Area label="Lo que Pista debe saber" hint="reglas, datos, lo que nunca debe decir" value={fields.know} set={(know) => edit({ know })} />
          {meter}
          <p className="fine">
            {chars > PROFILE_MAX_CHARS
              ? 'Se pasa del tope: lo que sobre no viaja. Acorta un campo o un resumen. '
              : 'Mientras más largo, más tarda y cuesta cada Sugerir. '}
            {!work && 'Con «Personal», Pista deja el enfoque de negocio y habla de ti, no de una empresa.'}
          </p>
          <p className="del-row">
            {confirmDel ? (
              <span className="confirm">
                <span>¿Borrar el perfil y los documentos? No se puede deshacer.</span>
                <button className="btn danger sm" onClick={() => void clear()}>
                  Borrar
                </button>
                <button className="btn outline sm" onClick={() => setConfirmDel(false)}>
                  Cancelar
                </button>
              </span>
            ) : (
              <button className="danger-link" onClick={() => setConfirmDel(true)}>
                Borrar mi perfil
              </button>
            )}
          </p>
        </>
      ) : (
        <Documents view={view} meter={meter} connectClaude={connectClaude} reload={() => void load()} />
      )}
    </div>
  );
}

function Privacy() {
  return (
    <div className="priv">
      <InfoIcon />
      <span>
        Lo que escribas aquí va a Claude <b>solo dentro de lo que ya pides</b>: cada Sugerir, el anotador (si está prendido) y Generar brief.
        Tenerlo escrito no manda nada por sí solo. Para que no vaya, bórralo. Se guarda en este computador.
      </span>
    </div>
  );
}

function Text(props: { label: string; value: string; max: number; placeholder?: string; set: (v: string) => void }) {
  return (
    <label className="field">
      <span>{props.label}</span>
      <input
        className="input"
        value={props.value}
        maxLength={props.max}
        placeholder={props.placeholder}
        spellCheck={false}
        onChange={(e) => props.set(e.target.value)}
      />
    </label>
  );
}

function Area(props: { label: string; hint?: string; value: string; max?: number; placeholder?: string; set: (v: string) => void }) {
  return (
    <label className="field">
      <span>
        {props.label} {props.hint && <small>· {props.hint}</small>}
      </span>
      <textarea
        className="area"
        value={props.value}
        maxLength={props.max ?? 6000}
        placeholder={props.placeholder}
        spellCheck={false}
        onChange={(e) => props.set(e.target.value)}
      />
    </label>
  );
}

const TYPE_LABEL: Record<ProfileDoc['kind'], string> = { pdf: 'PDF', docx: 'DOC', txt: 'TXT', md: 'MD' };
const size = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

/** «Documentos»: drop or choose a file; a PDF or a Word waits for «Resumir». */
function Documents(props: { view: ProfileView; meter: ReactElement; connectClaude: () => void; reload: () => void }) {
  const { view } = props;
  const [over, setOver] = useState(false);
  const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    setMsg(null);
    setAdding(true);
    const problems: string[] = [];
    for (const f of Array.from(files)) {
      if (!docKind(f.name)) problems.push(`«${f.name}»: Pista lee archivos .pdf, .docx, .txt o .md.`);
      else if (f.size > DOC_MAX_BYTES) problems.push(`«${f.name}» pesa más de 10 MB.`);
      else {
        const r = await api.profile.addDoc(f.name, new Uint8Array(await f.arrayBuffer()));
        if (!r.ok) problems.push(`«${f.name}»: ${r.message}`);
      }
    }
    setAdding(false);
    if (problems.length) setMsg(problems.join(' '));
    props.reload();
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    void add(e.dataTransfer.files);
  };
  const act = async (p: Promise<{ ok: boolean; message?: string }>) => {
    const r = await p;
    if (!r.ok) setMsg(r.message ?? 'No funcionó.');
    props.reload();
  };

  return (
    <>
      <div
        className={'drop' + (over ? ' over' : '')}
        onDragOver={(e) => (e.preventDefault(), setOver(true))}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
      >
        <b>{adding ? 'Agregando…' : 'Suelta aquí un PDF, Word o texto'}</b>
        <span>
          .pdf, .docx, .txt o .md · hasta 10 MB · o{' '}
          <button className="textlink inline" onClick={() => input.current?.click()}>
            elige un archivo
          </button>
        </span>
        <span>
          Pista no usa un PDF o un Word hasta que pulsas <b className="soft">Resumir</b>: Claude lo lee una vez (un PDF de 20 páginas cuesta menos de un
          centavo de dólar) y guarda un resumen que puedes corregir.
        </span>
        <input
          ref={input}
          type="file"
          accept=".pdf,.docx,.txt,.md"
          multiple
          hidden
          onChange={(e) => (void add(e.target.files), (e.target.value = ''))}
        />
      </div>
      {msg && <p className="fine err">{msg}</p>}
      {view.profile.docs.map((d) => (
        <DocRow
          key={d.id}
          d={d}
          busy={view.busy.includes(d.id)}
          problem={view.problems[d.id] ?? null}
          hasBrain={view.hasBrain}
          open={open === d.id}
          toggle={() => setOpen(open === d.id ? null : d.id)}
          summarize={() => void act(api.profile.summarize(d.id))}
          remove={() => void act(api.profile.removeDoc(d.id))}
          saveSummary={(text) => void act(api.profile.setSummary(d.id, text))}
          connectClaude={props.connectClaude}
        />
      ))}
      {props.meter}
      <p className="fine">
        Lo que viaja con cada pedido es el resumen, no el archivo. Un texto corto (.txt o .md, hasta 3.000 caracteres) va tal cual, sin
        resumir. «Quitar» borra la copia y el resumen.
      </p>
    </>
  );
}

function DocRow(props: {
  d: ProfileDoc;
  busy: boolean;
  problem: string | null;
  hasBrain: boolean;
  open: boolean;
  toggle: () => void;
  summarize: () => void;
  remove: () => void;
  saveSummary: (text: string) => void;
  connectClaude: () => void;
}) {
  const { d } = props;
  const [text, setText] = useState(d.summary);
  useEffect(() => setText(d.summary), [d.summary]);
  const done = !!d.summary.trim();
  let state: ReactElement;
  if (props.busy)
    state = (
      <span className="making">
        <span className="spinner" />
        Claude lo está leyendo…
      </span>
    );
  else if (props.problem) state = <span className="st wait long">{props.problem}</span>;
  else if (d.direct) state = <span className="st">Texto corto · va tal cual</span>;
  else if (done) state = <span className="st">Resumido · {num(d.summary.trim().length)} caracteres</span>;
  else state = <span className="st wait">Sin resumir · aún no se usa</span>;
  const summarize = props.hasBrain ? (
    <button className="btn orange sm" onClick={props.summarize}>
      {props.problem ? 'Probar de nuevo' : 'Resumir'}
    </button>
  ) : (
    <span className="fine nokey">
      Para resumir, <Link onClick={props.connectClaude}>conecta Claude</Link>
    </span>
  );
  return (
    <div className="doc">
      <div className="doc-hd">
        <span className={'ftype ' + d.kind}>{TYPE_LABEL[d.kind]}</span>
        <span className="doc-name">
          <span className="t1">{d.name}</span>
          <br />
          <span className="t2">{size(d.bytes)}</span> · {state}
        </span>
        <span className="acts">
          {!props.busy && !done && !d.direct && summarize}
          {!props.busy && (done || d.direct) && (
            <button className="mini" onClick={props.toggle}>
              {props.open ? 'Ocultar' : d.direct ? 'Ver texto' : 'Ver resumen'}
            </button>
          )}
          {!props.busy && (
            <button className="mini" onClick={props.remove}>
              Quitar
            </button>
          )}
        </span>
      </div>
      {props.open && (done || d.direct) && (
        <div className="sum">
          <textarea
            className="area"
            aria-label={`${d.direct ? 'Texto' : 'Resumen'} de ${d.name}`}
            value={text}
            maxLength={PROFILE_MAX_CHARS}
            spellCheck={false}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => text !== d.summary && props.saveSummary(text)}
          />
          <p className="fine">
            Puedes corregirlo. Es lo único de este archivo que va a Claude.{' '}
            {!d.direct && props.hasBrain && (
              <button className="textlink inline" onClick={props.summarize}>
                Volver a resumir
              </button>
            )}
          </p>
        </div>
      )}
    </div>
  );
}

function InfoIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="6.3" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path d="M8 7v4M8 4.8v.1" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
