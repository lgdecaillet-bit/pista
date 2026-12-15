// La Central (Phase 8, entry 82): the meetings kept on this computer, inside the settings of the invisible overlay, so
// it does not show in a shared screen either. A list with a search (titles, guests and transcripts), and each meeting
// with its title and guests to edit, its tabs (Brief, Transcripción, Notas, Sugerencias), export to .md and delete,
// both confirmed here. The meeting in progress goes on top and follows the meeting live.
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { clock, DAYS, dayLabel, hhmm, MONTHS, span } from '../../shared/format';
import type { MeetingDetail, MeetingSummary } from '../../shared/ipc';
import { NOTE_SECTIONS, parseNotes } from '../../shared/notes';
import { api, Blanks, splitSuggestion, who } from './ui';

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
            {DAYS[d.getDay()]} · {times(m, props.now)}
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
function MeetingView(props: { id: number; now: number; tick: number; liveId: number | null; back: () => void; deleted: () => void }) {
  const [m, setM] = useState<MeetingDetail | null | undefined>(undefined);
  // The brief arrives in Phase 9: until then the meeting opens on its transcript.
  const [tab, setTab] = useState<DetailTab>('trans');
  const [confirmDel, setConfirmDel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; warn?: boolean } | null>(null);
  const top = useRef<HTMLDivElement>(null);

  const load = () => api.central.get(props.id).then(setM);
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
  const update = async (patch: { title?: string; guests?: string[] }) => {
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
        {live && <span className="pill live">En curso</span>}
      </div>
      <Guests guests={m.guests} save={(guests) => update({ guests })} />
      <div className="seg2 d-tabs" role="tablist" aria-label="Partes de la reunión">
        {tabs.map(([id, name]) => (
          <button key={id} role="tab" data-dtab={id} aria-selected={tab === id} onClick={() => setTab(id)}>
            {name}
          </button>
        ))}
      </div>
      {tab === 'brief' ? (
        <div className="box">
          <b>El brief llega pronto.</b> Al terminar cada reunión, Pista va a armar un resumen sencillo: los puntos clave, las
          decisiones, los compromisos y las preguntas abiertas.
        </div>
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
        <NotesView mine={m.mine} ai={m.ai} />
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
            ¿Borrar «{m.title}»? Se borran su transcripción, sus notas y sus sugerencias de este computador. No se puede deshacer.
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

/** «Mis notas» as written, and «Notas de Pista» by sections, like the tab Notas of the bar. */
function NotesView({ mine, ai }: { mine: string; ai: string }) {
  const notes = parseNotes(ai).notes;
  const sections = NOTE_SECTIONS.filter((s) => notes[s].length);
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
