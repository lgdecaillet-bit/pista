// Perfil (Phase 10a, entries 115, 116 and 119 of the bitácora): who «Yo» is and what they offer, so Pista suggests with
// their data and not with «___». Three parts: «Tú» (the fields, by use: Trabajo or Personal), «Documentos» (PDF, Word
// or text, used only once summarized with «Resumir») and «Marca» (Phase 10b: logo, colors and font of the briefs).
// «Tú» and «Documentos» go to Claude only inside what the user already asks for, and the notice at the top says so; the
// brand never goes.
import { useEffect, useRef, useState, type DragEvent, type ReactElement } from 'react';
import { BRAND_FONTS, cleanColor, LOGO_MAX_BYTES, sheetLook, type BrandFont } from '../../shared/brand';
import { emptyBrief } from '../../shared/brief';
import { hhmm } from '../../shared/format';
import type { ProfileView } from '../../shared/ipc';
import { sheetModel } from '../../shared/sheet';
import { Sheet, useBrand } from './Sheet';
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
type Part = 'tu' | 'docs' | 'marca';

const num = (n: number) => n.toLocaleString('es');
const SAVE_MS = 500;

const fieldsOf = (p: Profile): Fields => {
  const { docs: _d, ...f } = p;
  return f;
};

export function Perfil({ tick, connectClaude, brandAsked = 0 }: { tick: number; connectClaude: () => void; brandAsked?: number }) {
  const [view, setView] = useState<ProfileView | null>(null);
  const [fields, setFields] = useState<Fields | null>(null);
  // Opened from «Perfil › Marca» of the Central: on Marca.
  const [part, setPart] = useState<Part>(brandAsked ? 'marca' : 'tu');
  useEffect(() => {
    if (brandAsked) setPart('marca');
  }, [brandAsked]);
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
        <button role="tab" data-ptab="marca" aria-selected={part === 'marca'} onClick={() => setPart('marca')}>
          Marca
        </button>
      </div>
      {part !== 'marca' && <Privacy />}
      {msg && <p className="notice warn">{msg}</p>}
      {part === 'marca' ? (
        <BrandTab fields={fields} tick={tick} />
      ) : part === 'tu' ? (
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
                <span>¿Borrar el perfil, los documentos y la marca? No se puede deshacer.</span>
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

/**
 * «Marca» (Phase 10b, entries 117 and 119): the logo (PNG or SVG, checked by main), two colors and one of four system
 * fonts, with a preview of the sheet. It shows on the sheet of the Central and in «Exportar PDF»; never goes to Claude.
 */
function BrandTab({ fields, tick }: { fields: Fields; tick: number }) {
  const { view, logo, reload } = useBrand(tick);
  const [msg, setMsg] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  // The colors follow the picker at once; they are saved a moment after the last change.
  const [draft, setDraft] = useState<{ main?: string; accent?: string }>({});
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pending = useRef<{ main?: string; accent?: string }>({});
  const input = useRef<HTMLInputElement>(null);
  const flush = () => {
    clearTimeout(timer.current);
    const p = pending.current;
    pending.current = {};
    if (Object.keys(p).length) void api.profile.setBrand(p).then((r) => (!r.ok && setMsg(r.message), setDraft({})));
  };
  useEffect(() => flush, []);
  if (!view) return <p className="empty-list">Abriendo…</p>;
  const brand = { ...view.brand, ...draft };
  const look = sheetLook(brand);

  const color = (k: 'main' | 'accent', v: string) => {
    setDraft((d) => ({ ...d, [k]: v }));
    pending.current = { ...pending.current, [k]: v };
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 300);
  };
  const act = async (p: Promise<{ ok: boolean; message?: string }>) => {
    setMsg(null);
    setBusy(true);
    const r = await p;
    setBusy(false);
    if (!r.ok) setMsg(r.message ?? 'No funcionó.');
    reload();
  };
  const upload = async (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    if (f.size > LOGO_MAX_BYTES) return setMsg('El logo pesa más de 2 MB. Usa uno más liviano.');
    await act(api.profile.setLogo(f.name, new Uint8Array(await f.arrayBuffer())));
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    void upload(e.dataTransfer.files);
  };
  const chosen = brand.main || brand.accent || brand.font !== 'sistema';

  // The preview: the profile as it is written now, and a short sheet of example.
  const now = Date.now();
  const sample = sheetModel(
    { title: 'Reunión con un cliente', startedAt: now - 30 * 60_000, endedAt: now, guests: [], goal: '' },
    {
      ...emptyBrief(),
      summary: 'Aquí va de qué se habló y en qué quedó la reunión.',
      commitments: [`Tú: mandar la propuesta (antes de las ${hhmm(now + 2 * 3600_000)})`],
    },
    brand,
    { ...fields, docs: [] },
  );
  const sampleShown = { ...sample, sections: sample.sections.filter((s) => s.name === 'Resumen' || s.name === 'Compromisos') };

  return (
    <>
      <p className="lead brand-lead">
        La marca de tus briefs: se ve en la hoja de la Central y en «Exportar PDF». Se guarda en este computador y no va a Claude.
      </p>
      {msg && <p className="notice warn">{msg}</p>}
      <div className="brand-grid">
        <div className="field">
          <span>Logo</span>
          <div
            className={'logo-box' + (over ? ' over' : '')}
            onDragOver={(e) => (e.preventDefault(), setOver(true))}
            onDragLeave={() => setOver(false)}
            onDrop={drop}
          >
            <span className="lg">{logo ? <img src={logo} alt="Tu logo" draggable={false} /> : <span className="t2">—</span>}</span>
            <span className="l-name">
              <span className="t1">{brand.logo ? brand.logo.name : 'Sin logo'}</span>
              PNG o SVG · hasta 2 MB
            </span>
            <span className="acts">
              <button className="mini" disabled={busy} onClick={() => input.current?.click()}>
                {brand.logo ? 'Cambiar' : 'Subir'}
              </button>
              {brand.logo && (
                <button className="mini" disabled={busy} data-act="remove-logo" onClick={() => void act(api.profile.removeLogo())}>
                  Quitar logo
                </button>
              )}
            </span>
            <input
              ref={input}
              type="file"
              accept=".png,.svg,image/png,image/svg+xml"
              hidden
              onChange={(e) => (void upload(e.target.files), (e.target.value = ''))}
            />
          </div>
        </div>
        <label className="field">
          <span>Fuente</span>
          <select
            className="select"
            value={brand.font}
            onChange={(e) => void act(api.profile.setBrand({ font: e.target.value as BrandFont }))}
          >
            {(Object.keys(BRAND_FONTS) as BrandFont[]).map((f) => (
              <option key={f} value={f} style={{ fontFamily: BRAND_FONTS[f].css }}>
                {BRAND_FONTS[f].label}
              </option>
            ))}
          </select>
          <span className="t2 brand-hint">Fuentes de tu computador: no se descarga ninguna.</span>
        </label>
      </div>
      <div className="field">
        <span>Colores</span>
        <div className="colors">
          <ColorPick name="Principal" hint="títulos" value={brand.main} set={(v) => color('main', v)} />
          <ColorPick name="Acento" hint="detalles" value={brand.accent} set={(v) => color('accent', v)} />
        </div>
      </div>
      {(look.darkened.main || look.darkened.accent) && (
        <p className="fine">
          {look.darkened.main && look.darkened.accent
            ? 'Tus colores son muy claros para leerse sobre blanco: la hoja usa una versión más oscura de cada uno.'
            : look.darkened.main
              ? 'El color principal es muy claro para leerse sobre blanco: en los títulos se usa una versión más oscura.'
              : 'El acento es muy claro para verse sobre blanco: se usa una versión más oscura.'}
        </p>
      )}
      {chosen && (
        <p className="brand-reset">
          <button
            className="textlink inline"
            onClick={() => (clearTimeout(timer.current), (pending.current = {}), setDraft({}), void act(api.profile.setBrand({ main: '', accent: '', font: 'sistema' })))}
          >
            Quitar colores y fuente
          </button>
        </p>
      )}
      <p className="prev-lbl">Vista previa</p>
      <Sheet model={sampleShown} logo={logo} />
      <p className="fine">
        {look.branded
          ? 'El encabezado lleva tu nombre, tu rol y tu empresa de «Tú». '
          : 'Sin marca, la hoja va limpia, con una fuente neutra. '}
        «Copiar brief» y «Exportar .md» siguen sin marca, para pegarlos en un correo o en el CRM.
      </p>
    </>
  );
}

/** One color: the swatch opens the picker; the code can also be written («#1f4e79»). Empty: none chosen. */
function ColorPick(props: { name: string; hint: string; value: string; set: (v: string) => void }) {
  const [text, setText] = useState(props.value);
  useEffect(() => setText(props.value), [props.value]);
  const commit = () => {
    const c = cleanColor(text);
    if (c || !text.trim()) props.set(c);
    else setText(props.value);
  };
  return (
    <label className="color">
      <input type="color" aria-label={`Color ${props.name.toLowerCase()}`} value={props.value || '#8a8580'} onChange={(e) => props.set(e.target.value)} />
      <span className="c-name">
        <span>
          {props.name} <small className="t2">· {props.hint}</small>
        </span>
        <input
          className="hex"
          aria-label={`Código del color ${props.name.toLowerCase()}`}
          value={text}
          placeholder="Sin elegir"
          maxLength={7}
          spellCheck={false}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
      </span>
    </label>
  );
}

export function InfoIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="6.3" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path d="M8 7v4M8 4.8v.1" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
