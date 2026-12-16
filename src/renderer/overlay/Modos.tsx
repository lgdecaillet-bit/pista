// Modos (Phase 10c, entry 129 of the bitácora): the two modes, General and Consultoría, each with the context the user
// writes for that kind of meeting. A mode opened shows what it does, the sections of the note-taker (only to read),
// and its context, with an example and «Borrar contexto», which leaves the mode as it comes. There is no «Crear modo».
// The context goes to Claude only inside what the user already asks for, like the profile (entry 115).
import { useEffect, useRef, useState } from 'react';
import { MODE_ABOUT, MODE_CONTEXT_MAX, MODE_EXAMPLE, MODE_LABEL, MODES, type MeetingMode, type ModeContexts } from '../../shared/modes';
import { sectionsOf } from '../../shared/notes';
import { InfoIcon } from './Perfil';
import { api } from './ui';

const num = (n: number) => n.toLocaleString('es');
const SAVE_MS = 500;

export function Modos() {
  const [contexts, setContexts] = useState<ModeContexts | null>(null);
  const [open, setOpen] = useState<MeetingMode | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pending = useRef<{ mode: MeetingMode; text: string } | null>(null);

  useEffect(() => {
    void api.modes.get().then(setContexts);
  }, []);

  const flush = () => {
    clearTimeout(timer.current);
    const p = pending.current;
    pending.current = null;
    if (p) void api.modes.setContext(p.mode, p.text).then((r) => !r.ok && setMsg(r.message));
  };
  // Leaving the module, or the mode, saves what was written in the last half second.
  useEffect(() => flush, []);
  const edit = (mode: MeetingMode, text: string) => {
    setContexts((c) => (c ? { ...c, [mode]: text } : c));
    pending.current = { mode, text };
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, SAVE_MS);
  };
  const go = (mode: MeetingMode | null) => {
    flush();
    setConfirmDel(false);
    setMsg(null);
    setOpen(mode);
  };

  if (!contexts) return <p className="empty-list">Abriendo…</p>;

  if (!open)
    return (
      <div className="modos">
        <h3>Modos</h3>
        <p className="lead">Al pulsar ▶ eliges el modo de la reunión. Viene siempre General; Consultoría se elige a mano.</p>
        <div className="mode-list" role="list">
          {MODES.map((m) => {
            const n = contexts[m].trim().length;
            return (
              <button key={m} className="mode-row" role="listitem" data-mode={m} onClick={() => go(m)}>
                <span className="mode-name">
                  {MODE_LABEL[m]}
                  {m === 'general' && <span className="pill">Viene elegido</span>}
                </span>
                <span className="mode-about">{MODE_ABOUT[m]}</span>
                <span className={'mode-ctx' + (n ? ' on' : '')}>{n ? `Con tu contexto · ${num(n)} caracteres` : 'Sin contexto'}</span>
              </button>
            );
          })}
        </div>
      </div>
    );

  const text = contexts[open];
  const chars = text.trim().length;
  const clear = async () => {
    clearTimeout(timer.current);
    pending.current = null;
    const r = await api.modes.clear(open);
    setConfirmDel(false);
    if (!r.ok) setMsg(r.message);
    setContexts(await api.modes.get());
  };
  return (
    <div className="modos">
      <button className="back" onClick={() => go(null)}>
        ‹ Modos
      </button>
      <h3>{MODE_LABEL[open]}</h3>
      <p className="lead">{MODE_ABOUT[open]}</p>
      <div className="field">
        <span>Secciones de las notas de Pista</span>
        <div className="mode-secs">
          {sectionsOf(open).map((s) => (
            <span key={s} className="pill">
              {s}
            </span>
          ))}
        </div>
      </div>
      <div className="priv">
        <InfoIcon />
        <span>
          Tu contexto va a Claude <b>solo dentro de lo que ya pides</b> en las reuniones de este modo: cada Sugerir, el anotador (si está
          prendido) y Generar brief. Se guarda en este computador.
        </span>
      </div>
      {msg && <p className="notice warn">{msg}</p>}
      <label className="field">
        <span>
          Tu contexto <small>· para que Pista te ayude a tu manera en este tipo de reunión</small>
        </span>
        <textarea
          className="area mode-area"
          aria-label={`Contexto del modo ${MODE_LABEL[open]}`}
          value={text}
          maxLength={MODE_CONTEXT_MAX}
          placeholder={MODE_EXAMPLE[open]}
          spellCheck={false}
          onChange={(e) => edit(open, e.target.value)}
        />
      </label>
      <div className={'meter' + (chars >= MODE_CONTEXT_MAX ? ' over' : '')}>
        <span>
          {num(chars)} de {num(MODE_CONTEXT_MAX)} caracteres
        </span>
        <span className="bar-m" aria-hidden="true">
          <i style={{ width: `${Math.min(100, (chars / MODE_CONTEXT_MAX) * 100)}%` }} />
        </span>
      </div>
      <p className="fine">
        Cuenta desde la próxima reunión que empieces en este modo. Cada reunión guarda el contexto con que empezó: cambiarlo o borrarlo aquí
        no cambia las reuniones pasadas.
      </p>
      <p className="del-row">
        {confirmDel ? (
          <span className="confirm">
            <span>¿Borrar el contexto? El modo queda como viene.</span>
            <button className="btn danger sm" onClick={() => void clear()}>
              Borrar
            </button>
            <button className="btn outline sm" onClick={() => setConfirmDel(false)}>
              Cancelar
            </button>
          </span>
        ) : (
          <button className="danger-link" disabled={!chars} onClick={() => setConfirmDel(true)}>
            Borrar contexto
          </button>
        )}
      </p>
    </div>
  );
}
