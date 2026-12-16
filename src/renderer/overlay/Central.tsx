// La Central (Phase 8, entry 82): the meetings kept on this computer, inside the settings of the invisible overlay, so
// it does not show in a shared screen either. A list with a search (titles, guests and transcripts), and each meeting
// with its title and guests to edit, its tabs (Brief, Transcripción, Notas, Sugerencias), export to .md and delete,
// both confirmed here. The meeting in progress goes on top and follows the meeting live. The brief shows as a sheet
// with the brand of Perfil › Marca, and «Exportar PDF» saves that sheet (Phase 10b). The mode of each meeting shows in
// the list and in the detail (Phase 10c, entry 87: there is more than one now); the sheet and the PDF do not carry it.
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { hasBrand } from '../../shared/brand';
import { briefMarkdown, parseBrief, participantOffers, titleOffer, type Brief } from '../../shared/brief';
import { clock, costLabel, DAYS, dayLabel, hhmm, modelName, MONTHS, span } from '../../shared/format';
import type { MeetingDetail, MeetingSummary } from '../../shared/ipc';
import { parseNotes, visibleSections } from '../../shared/notes';
import { MODE_LABEL, type MeetingMode } from '../../shared/modes';
import { sheetModel } from '../../shared/sheet';
import { Sheet, useBrand } from './Sheet';
import { api, Blanks, Link, splitSuggestion, who } from './ui';

type DetailTab = 'brief' | 'trans' | 'notas' | 'sugs';

/** «desde las 11:02 · 3:15» in progress; «11:02–11:05 · 3 min» when it ended. */
function times(m: { startedAt: number; endedAt: number | null }, now: number) {
  return m.endedAt === null ? `desde las ${hhmm(m.startedAt)} · ${clock((now - m.startedAt) / 1000)}` : span(m.startedAt, m.endedAt);
}

/** The line found by the search, with the words between «[» and «]» marked. */
function Hit({ text }: { text: string }) {
  const parts = text.split(/\[([^\]]*)\]/);
  return (
    <div className="hit">
      {parts.map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : <span key={i}>{p}</span>))}
    </div>
  );
}

export function Central(props: {
  list: MeetingSummary[] | null;
  now: number;
  /** Goes up when something saved changed: read again. */
  tick: number;
  /** Open this meeting («Abrir en la Central»); `n` changes on every request. */
  target: { meetingId: number; n: number } | null;
  /** The meeting in progress, if any: it cannot be deleted from here. */
  liveId: number | null;
  /** «Conectar»: Conexiones › Claude, for the brief without a key. */
  connectClaude: () => void;
  /** Goes up when the profile or the brand changed: the sheet reads them again (Phase 10b). */
  profileTick: number;
  /** Perfil › Marca, from the sheet with no brand. */
  openBrand: () => void;
}) {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<MeetingSummary[] | null>(null);
  const [openId, setOpenId] = useState<number | null>(props.target?.meetingId ?? null);
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const say = (text: string) => {
    setNotice(text);
    clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), 3500);
  };

  useEffect(() => {
    if (props.target) setOpenId(props.target.meetingId);
  }, [props.target]);

  // The search runs in main (FTS5 over the transcripts), a moment after the last key, and again when the base changes.
  useEffect(() => {
    if (!query.trim()) return setFound(null);
    let stale = false;
    const t = setTimeout(() => void api.central.search(query).then((r) => !stale && setFound(r)), 150);
    return () => ((stale = true), clearTimeout(t));
  }, [query, props.tick]);

  if (openId !== null)
    return (
      <MeetingView
        id={openId}
        now={props.now}
        tick={props.tick}
        liveId={props.liveId}
        connectClaude={props.connectClaude}
        profileTick={props.profileTick}
        openBrand={props.openBrand}
        back={() => setOpenId(null)}
        deleted={() => (setOpenId(null), say('Reunión borrada de este computador.'))}
      />
    );

  const searching = !!query.trim();
  const shown = searching ? found : props.list;
  const live = shown?.filter((m) => m.live) ?? [];
  const rest = shown?.filter((m) => !m.live) ?? [];
  const row = (m: MeetingSummary) => {
    const d = new Date(m.startedAt);
    const guests = m.guests.length ? ' · ' + m.guests.map((g) => g.split(' ')[0]).join(', ') : '';
    return (
      <button key={m.id} className={'meet' + (m.live ? ' is-live' : '')} data-open={m.id} onClick={() => setOpenId(m.id)}>
        <span className="m-date">
          {d.getDate()}
          <small>{MONTHS[d.getMonth()]}</small>
        </span>
        <div className="m-main">
          <div className="t1">{m.title}</div>
          <div className="t2">
            {DAYS[d.getDay()]} · {times(m, props.now)} · <span className="m-mode">{MODE_LABEL[m.mode]}</span>
            {guests}
          </div>
          {m.hit && <Hit text={m.hit} />}
        </div>
        {m.live ? <span className="pill live">En curso</span> : <span className="t2 chev">›</span>}
      </button>
    );
  };
  return (
    <div className="central">
      <h3>Central</h3>
      <p className="lead">Tus reuniones, guardadas solo en este computador.</p>
      <input
        className="search"
        aria-label="Buscar reuniones"
        placeholder="Buscar en títulos, invitados y transcripciones…"
        autoComplete="off"
        spellCheck={false}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && query && (e.stopPropagation(), setQuery(''))}
      />
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {live.length > 0 && (
        <div className="group">
          <h5>En curso</h5>
          {live.map(row)}
        </div>
      )}
      <div className="group">
        <h5>{searching ? 'Encontradas' : 'Guardadas'}</h5>
        {shown === null ? (
          <p className="empty-list">Buscando…</p>
        ) : rest.length ? (
          rest.map(row)
        ) : (
          <p className="empty-list">
            {searching
              ? live.length
                ? 'Ninguna reunión guardada dice eso.'
                : 'Ninguna reunión dice eso.'
              : 'Todavía no hay reuniones guardadas. Cuando termines una, aparece aquí.'}
          </p>
        )}
      </div>
    </div>
  );
}

/** One meeting, with everything kept in it. */
function MeetingView(props: {
  id: number;
  now: number;
  tick: number;
  liveId: number | null;
  connectClaude: () => void;
  profileTick: number;
  openBrand: () => void;
  back: () => void;
  deleted: () => void;
}) {
  const [m, setM] = useState<MeetingDetail | null | undefined>(undefined);
  // With a brief the meeting opens on it; without one, on its transcript (entry 104).
  const [tab, setTab] = useState<DetailTab>('trans');
  const picked = useRef<number | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; warn?: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const top = useRef<HTMLDivElement>(null);

  const load = () =>
    api.central.get(props.id).then((d) => {
      // The first time this meeting opens, its tab: the brief if it has one.
      if (d && picked.current !== d.id) {
        picked.current = d.id;
        setTab(d.brief ? 'brief' : 'trans');
      }
      setM(d);
    });
  useEffect(() => {
    void load();
  }, [props.id, props.tick]);
  // Another tab starts at the top. Not scrollIntoView: it would also eat the padding of the scrolling body.
  useEffect(() => {
    const body = top.current?.closest('.s-body');
    if (body) body.scrollTop = 0;
  }, [tab]);
  // Gone (deleted from somewhere else, or a meeting that is not there): back to the list.
  useEffect(() => {
    if (m === null) props.back();
  }, [m]);
  if (!m) return <p className="empty-list">{m === undefined ? 'Abriendo…' : ''}</p>;

  const live = m.id === props.liveId;
  const update = async (patch: { title?: string; guests?: string[]; goal?: string }) => {
    const r = await api.central.update(m.id, patch);
    if (!r.ok) setMsg({ text: r.message, warn: true });
    await load();
    return r.ok;
  };
  const remove = async () => {
    setBusy(true);
    const r = await api.central.delete(m.id);
    setBusy(false);
    if (r.ok) props.deleted();
    else (setConfirmDel(false), setMsg({ text: r.message, warn: true }));
  };
  const exportMd = async () => {
    setBusy(true);
    const r = await api.central.export(m.id);
    setBusy(false);
    setMsg(r.ok ? { text: `Guardada en Descargas: ${r.name}` } : { text: r.message, warn: true });
  };
  // «Exportar PDF» (Phase 10b): the sheet as it is seen here, with the brand, to Downloads. Nothing is sent.
  const exportPdf = async () => {
    setBusy(true);
    setMsg({ text: 'Armando el PDF…' });
    const r = await api.central.exportPdf(m.id);
    setBusy(false);
    setMsg(r.ok ? { text: `Guardado en Descargas: ${r.name}` } : { text: r.message, warn: true });
  };
  // «Generar brief» and «Regenerar» (entry 108): only now does the meeting go to Claude. It comes back with
  // central-changed; until then the tab says «Armando el brief…».
  const generate = async () => {
    setTab('brief');
    setMsg(null);
    const r = await api.central.brief(m.id);
    if (!r.ok) setMsg({ text: r.message, warn: true });
    await load();
  };
  const brief = m.brief ? parseBrief(m.brief.text).brief : null;
  const work = m.briefWork;
  const copyBrief = () => {
    if (!brief) return;
    const when = [`${dayLabel(m.startedAt)} ${new Date(m.startedAt).getFullYear()}`, m.endedAt !== null ? span(m.startedAt, m.endedAt) : '']
      .filter(Boolean)
      .join(' · ');
    const guests = m.guests.length ? `\nInvitados: ${m.guests.join(', ')}` : '';
    const goal = m.goal ? `\nObjetivo: ${m.goal}` : '';
    api.copy(briefMarkdown(brief, 2, { title: m.title, when: when + guests + goal }) + '\n');
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const canGenerate = !live && !brief && !work.making && !work.needsKey;
  const n = m.suggestions.length;
  const tabs: [DetailTab, string][] = [
    ['brief', 'Brief'],
    ['trans', 'Transcripción'],
    ['notas', 'Notas'],
    ['sugs', n ? `Sugerencias · ${n}` : 'Sugerencias'],
  ];
  return (
    <div className="meeting" ref={top}>
      <button className="back" onClick={props.back}>
        ‹ Central
      </button>
      <TitleEdit title={m.title} save={(title) => update({ title })} />
      <div className="m-meta">
        <span>
          {dayLabel(m.startedAt)} · {times(m, props.now)}
        </span>
        <span className="pill" data-mode={m.mode} title="El modo con que empezó la reunión">
          {MODE_LABEL[m.mode]}
        </span>
        {live && <span className="pill live">En curso</span>}
      </div>
      <GoalEdit goal={m.goal} save={(goal) => update({ goal })} />
      <Guests guests={m.guests} save={(guests) => update({ guests })} />
      <div className="seg2 d-tabs" role="tablist" aria-label="Partes de la reunión">
        {tabs.map(([id, name]) => (
          <button key={id} role="tab" data-dtab={id} aria-selected={tab === id} onClick={() => setTab(id)}>
            {name}
          </button>
        ))}
      </div>
      {tab === 'brief' ? (
        <BriefTab
          m={m}
          live={live}
          brief={brief}
          generate={() => void generate()}
          connect={props.connectClaude}
          addGuests={(names) => void update({ guests: [...m.guests, ...names] })}
          useTitle={(title) => void update({ title })}
          profileTick={props.profileTick}
          openBrand={props.openBrand}
        />
      ) : tab === 'trans' ? (
        m.transcript.length ? (
          <div className="d-lines">
            {m.transcript.map((l) => (
              <div className={'ln ' + l.speaker} key={l.id}>
                <span className={'who ' + l.speaker}>{who(l.speaker)}</span>
                <p>{l.text}</p>
                <time>{clock(l.start)}</time>
              </div>
            ))}
          </div>
        ) : (
          <div className="box">{live ? 'Cuando alguien hable, aparece aquí.' : 'Esta reunión no tiene transcripción.'}</div>
        )
      ) : tab === 'notas' ? (
        <NotesView mine={m.mine} ai={m.ai} mode={m.mode} />
      ) : n ? (
        m.suggestions.map((s) => {
          const { main, supports } = splitSuggestion(s.text);
          return (
            <div className="sug-item" key={s.id}>
              <p className="q">
                {clock((s.at - m.startedAt) / 1000)} · {s.question ? `Te preguntaron «${s.question}»` : 'Sin pregunta directa'}
              </p>
              <p className="a">
                <Blanks text={main} />
              </p>
              {supports.length > 0 && (
                <ul className="supports">
                  {supports.map((x, i) => (
                    <li key={i}>
                      <Blanks text={x} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })
      ) : (
        <div className="box">No pediste sugerencias en esta reunión.</div>
      )}
      <div className="d-actions">
        {tab === 'brief' && brief && !live && (
          <>
            <button className="btn light sm" data-act="copy-brief" onClick={copyBrief}>
              {copied ? 'Copiado' : 'Copiar brief'}
            </button>
            <button className="btn outline sm" data-act="regen" disabled={work.making || work.needsKey} onClick={() => void generate()}>
              Regenerar
            </button>
            <button className="btn orange sm" data-act="export-pdf" disabled={busy} onClick={() => void exportPdf()}>
              Exportar PDF
            </button>
          </>
        )}
        {tab !== 'brief' && canGenerate && (
          <button className="btn outline sm" data-act="gen-brief" onClick={() => void generate()}>
            Generar brief
          </button>
        )}
        {!live && (
          <button className="btn outline sm" disabled={busy} onClick={() => void exportMd()}>
            Exportar .md
          </button>
        )}
        <span className="grow" />
        {live ? (
          <span className="t2">Se termina desde el panel, con «Terminar».</span>
        ) : (
          <button className="btn outline sm danger-text" disabled={busy || confirmDel} onClick={() => (setConfirmDel(true), setMsg(null))}>
            Borrar reunión
          </button>
        )}
      </div>
      {msg && <p className={'fine' + (msg.warn ? ' err' : '')}>{msg.text}</p>}
      {confirmDel && !live && (
        <div
          className="del-confirm"
          role="alertdialog"
          aria-label="Borrar la reunión"
          onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), setConfirmDel(false))}
        >
          <span>
            ¿Borrar «{m.title}»? Se borran su transcripción, sus notas, sus sugerencias y su brief de este computador. No se puede
            deshacer.
          </span>
          <button className="btn outline sm" autoFocus onClick={() => setConfirmDel(false)}>
            Cancelar
          </button>
          <button className="btn danger sm" disabled={busy} onClick={() => void remove()}>
            Borrar
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * The tab Brief (Phase 9, entry 108): nothing goes to Claude until «Generar brief» is pressed. Then «Armando el
 * brief…», and the brief as a white sheet, with the brand of Perfil › Marca if there is one (Phase 10b). Above it, what
 * the brief offers and never does on its own: the people named who are not guests yet, and a title.
 */
function BriefTab(props: {
  m: MeetingDetail;
  live: boolean;
  brief: Brief | null;
  generate: () => void;
  connect: () => void;
  addGuests: (names: string[]) => void;
  useTitle: (title: string) => void;
  profileTick: number;
  openBrand: () => void;
}) {
  const { m, live, brief } = props;
  const work = m.briefWork;
  const [noTitle, setNoTitle] = useState(false);
  const { view, logo } = useBrand(props.profileTick);
  if (live) return <div className="box">El brief se arma cuando la reunión termina: después, pulsa «Generar brief» aquí.</div>;
  const connect = (
    <>
      Para armar el brief, conecta Claude. <Link onClick={props.connect}>Conectar</Link>
    </>
  );
  const people = brief ? participantOffers(brief.participants, m.guests) : [];
  const title = brief && !noTitle ? titleOffer(brief.title, m.title) : null;
  return (
    <div className="brief-tab">
      {work.making && (
        <div className="box" role="status">
          <span className="making">
            <span className="spinner" />
            Armando el brief…
          </span>{' '}
          Claude está leyendo la reunión; tarda unos segundos.
        </div>
      )}
      {!work.making && work.problem && (
        <div className="box warn" role="alert">
          <span>{work.problem}</span>{' '}
          {work.needsKey ? (
            <Link onClick={props.connect}>Conectar</Link>
          ) : (
            !brief && (
              <button className="btn outline sm" data-act="regen" onClick={props.generate}>
                Regenerar
              </button>
            )
          )}
        </div>
      )}
      {!brief && !work.making && !work.problem && (
        <div className="box brief-invite">
          {work.needsKey ? (
            connect
          ) : (
            <>
              <p>
                <b>Arma el brief de esta reunión.</b> Pista le manda a Claude la transcripción y tus notas, y te devuelve un
                resumen con los puntos clave, las decisiones, los compromisos y las preguntas abiertas.
              </p>
              <p className="t2">Solo se manda al pulsar. Cuesta menos de un centavo de dólar.</p>
              <button className="btn orange sm" data-act="gen-brief" onClick={props.generate}>
                Generar brief
              </button>
            </>
          )}
        </div>
      )}
      {brief && (people.length > 0 || title) && (
        <div className="offers">
          {title && (
            <div className="offer">
              <span className="o-q">¿Usar este título?</span>
              <span className="o-v">«{title}»</span>
              <button className="btn light sm" data-act="use-title" onClick={() => props.useTitle(title)}>
                Usar
              </button>
              <button className="textlink" onClick={() => setNoTitle(true)}>
                No, gracias
              </button>
            </div>
          )}
          {people.length > 0 && (
            <div className="offer">
              <span className="o-q">{people.length === 1 ? 'Se nombró a alguien' : 'Se nombró a estas personas'}. ¿Agregar a invitados?</span>
              <span className="o-people">
                {people.map((p) => (
                  <button key={p} className="guest add" data-act="add-guest" title={`Agregar a ${p} a los invitados`} onClick={() => props.addGuests([p])}>
                    + {p}
                  </button>
                ))}
                {people.length > 1 && (
                  <button className="textlink" onClick={() => props.addGuests(people)}>
                    Agregar a todos
                  </button>
                )}
              </span>
            </div>
          )}
        </div>
      )}
      {brief && view && <Sheet model={sheetModel(m, brief, view.brand, view.profile)} logo={logo} />}
      {brief && m.brief && (
        <p className="fine">
          Lo armó {modelName(m.brief.model ?? 'Claude')} el {dayLabel(m.brief.at)}, {hhmm(m.brief.at)} · costó {costLabel(m.brief.costUsd)}.{' '}
          {view && hasBrand(view.brand) ? (
            'La marca va en esta hoja y en el PDF; «Copiar brief» y el .md van sin marca.'
          ) : (
            <>
              ¿Tu logo y tus colores en esta hoja y en el PDF? <Link onClick={props.openBrand}>Perfil › Marca</Link>
            </>
          )}
        </p>
      )}
    </div>
  );
}

/** The title, edited in place: Enter or leaving it saves, Esc puts it back. */
function TitleEdit({ title, save }: { title: string; save: (t: string) => Promise<boolean> }) {
  const [value, setValue] = useState(title);
  const editing = useRef(false);
  // While it is being written, a new reading of the base does not overwrite it.
  useEffect(() => {
    if (!editing.current) setValue(title);
  }, [title]);
  const commit = async () => {
    editing.current = false;
    const v = value.replace(/\s+/g, ' ').trim();
    if (!v) return setValue(title);
    if (v !== title && !(await save(v))) setValue(title);
  };
  const key = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') e.currentTarget.blur();
    else if (e.key === 'Escape') {
      e.stopPropagation();
      editing.current = false;
      setValue(title);
      // Blurring after the value is back keeps commit from saving what was being written.
      const el = e.currentTarget;
      setTimeout(() => el.blur());
    }
  };
  return (
    <input
      className="m-title"
      aria-label="Título de la reunión"
      title="Toca para cambiar el título"
      value={value}
      maxLength={120}
      spellCheck={false}
      onFocus={() => (editing.current = true)}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => void commit()}
      onKeyDown={key}
    />
  );
}

/** The goal of the meeting (Phase 10a, entry 116), edited in place like the title; empty is «no goal». */
function GoalEdit({ goal, save }: { goal: string; save: (g: string) => Promise<boolean> }) {
  const [value, setValue] = useState(goal);
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setValue(goal);
  }, [goal]);
  const commit = async () => {
    editing.current = false;
    const v = value.replace(/\s+/g, ' ').trim();
    if (v !== goal && !(await save(v))) setValue(goal);
  };
  return (
    <label className="m-goal">
      <span>Objetivo</span>
      <textarea
        rows={1}
        aria-label="Objetivo de la reunión"
        placeholder="Sin objetivo · toca para agregarlo"
        value={value}
        maxLength={300}
        spellCheck={false}
        onFocus={() => (editing.current = true)}
        onChange={(e) => setValue(e.target.value.replace(/\s*\n\s*/g, ' '))}
        onBlur={() => void commit()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.currentTarget.blur();
          }
          else if (e.key === 'Escape') {
            e.stopPropagation();
            editing.current = false;
            setValue(goal);
            const el = e.currentTarget;
            setTimeout(() => el.blur());
          }
        }}
      />
    </label>
  );
}

/** The guests: Pista does not know them, so they are added by hand (entry 89). Enter adds (also several, with commas). */
function Guests({ guests, save }: { guests: string[]; save: (g: string[]) => Promise<boolean> }) {
  const [value, setValue] = useState('');
  const add = async () => {
    const more = value
      .split(',')
      .map((g) => g.trim())
      .filter(Boolean);
    if (!more.length) return;
    if (await save([...guests, ...more])) setValue('');
  };
  return (
    <div className="guests">
      <span className="lbl">Invitados</span>
      {guests.map((g, i) => (
        <span className="guest" key={g}>
          {g}
          <button aria-label={`Quitar a ${g}`} title={`Quitar a ${g}`} onClick={() => void save(guests.filter((_, j) => j !== i))}>
            ×
          </button>
        </span>
      ))}
      <input
        className="add-guest"
        placeholder="+ Agregar invitado"
        aria-label="Agregar invitado"
        value={value}
        maxLength={200}
        spellCheck={false}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void add();
          else if (e.key === 'Escape' && value) (e.stopPropagation(), setValue(''));
        }}
      />
    </div>
  );
}

/** «Mis notas» as written, and «Notas de Pista» by sections, like the tab Notas of the bar: the sections with points,
 *  of whatever mode. */
function NotesView({ mine, ai, mode }: { mine: string; ai: string; mode: MeetingMode }) {
  const notes = parseNotes(ai).notes;
  const sections = visibleSections(notes, mode).filter((s) => notes[s].length);
  return (
    <div className="d-notes">
      <p className="sub-h">Mis notas</p>
      {mine.trim() ? <p className="mine-notes">{mine}</p> : <p className="t2 none">No escribiste notas.</p>}
      <p className="sub-h">
        <span className="ai-dot" />
        Notas de Pista
      </p>
      {sections.length ? (
        sections.map((s) => (
          <div className="ai-sec" key={s}>
            <h4>{s}</h4>
            <ul>
              {notes[s].map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </div>
        ))
      ) : (
        <p className="t2 none">El anotador no escribió nada.</p>
      )}
    </div>
  );
}
