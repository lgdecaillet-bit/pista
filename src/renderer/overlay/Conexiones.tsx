// Conexiones (Phase 8, entry 82): the settings of before, in their own module. With what Pista hears and thinks (Groq
// and Claude, each key changed right here, entry 67), the providers to come, and at the foot the shortcuts, privacy,
// the audio in use and the welcome again.
import { useEffect, useState, type ReactNode } from 'react';
import type { KeyName, KeyResult, OverlayState } from '../../shared/ipc';
import { api, Link, State } from './ui';

export function Conexiones({ state, editFirst }: { state: OverlayState; editFirst: { key: KeyName; n: number } | null }) {
  const [editing, setEditing] = useState<KeyName | null>(editFirst?.key ?? null);
  const [changed, setChanged] = useState<KeyName | null>(null);
  // «Usar otra clave» and «Conectar» open right on their key, also when the module was already open.
  useEffect(() => {
    if (editFirst) setEditing(editFirst.key);
  }, [editFirst]);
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
    <div className="conexiones">
      <h3>Conexiones</h3>
      <p className="lead">Con qué oye y con qué piensa. Cada clave es tuya y queda cifrada en este computador.</p>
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
        <h5>Sugerir, anotar y armar el brief</h5>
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
        <div className="kbd-row">
          Mostrar u ocultar la ventanita
          <span>
            <kbd>Ctrl</kbd>
            <kbd>Alt</kbd>
            <kbd>H</kbd>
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
          A Claude solo va texto cuando pulsas Sugerir, Generar brief o Resumir
          <State ok text="Siempre" />
        </div>
        <div className="kbd-row">
          Anotador IA: manda la reunión a Claude cada 90 s
          <State ok={!state.annotator} text={state.annotator ? 'Prendido' : 'Apagado'} />
        </div>
        <div className="kbd-row">
          Tu perfil y el objetivo van solo con esos pedidos y el anotador; el contexto del modo, solo con Sugerir
          <State ok text="Siempre" />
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
      <button className="btn outline sm" onClick={() => api.showWelcome()}>
        Ver otra vez la bienvenida
      </button>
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
