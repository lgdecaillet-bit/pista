// The first launch (entry 60 of the bitácora): what Pista is, the two keys step by step, a test of both audio
// channels and the shortcuts. It is the "installer" of entry 48, inside the app. Nothing is transcribed while it is open.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { KeyResult, Speaker, WelcomeApi, WelcomeState } from '../../shared/ipc';

declare global {
  interface Window {
    pista: WelcomeApi;
  }
}
const api = window.pista;

const STEPS = ['hola', 'groq', 'claude', 'audio', 'listo'] as const;
type Step = (typeof STEPS)[number];

const INITIAL: WelcomeState = {
  groq: false,
  brain: 'needs-key',
  engine: null,
  problem: null,
  speaking: { yo: false, ellos: false },
  levels: { yo: 0, ellos: 0 },
};

export function Welcome() {
  const [s, setS] = useState(INITIAL);
  const [step, setStep] = useState<Step>('hola');
  const at = STEPS.indexOf(step);
  const next = () => setStep(STEPS[Math.min(at + 1, STEPS.length - 1)]);
  const back = () => setStep(STEPS[Math.max(at - 1, 0)]);

  useEffect(() => {
    api.onState(setS);
    api.ready();
  }, []);

  return (
    <div className="page">
      <header>
        <span className="sphere" aria-hidden="true" />
        <span className="brand">Pista</span>
        <span className="by">de Plogy</span>
      </header>

      <main key={step}>
        {step === 'hola' && <Hola />}
        {step === 'groq' && <GroqStep connected={s.groq} />}
        {step === 'claude' && <ClaudeStep status={s.brain} onSkip={next} />}
        {step === 'audio' && <AudioStep s={s} />}
        {step === 'listo' && <Listo skipped={s.brain !== 'ready'} />}
      </main>

      <footer>
        {at > 0 ? (
          <button className="pbtn outline sm" onClick={back}>
            Atrás
          </button>
        ) : (
          <span className="spacer" />
        )}
        <ol className="dots" aria-label={`Paso ${at + 1} de ${STEPS.length}`}>
          {STEPS.map((k, i) => (
            <li key={k} className={i === at ? 'on' : i < at ? 'done' : ''} />
          ))}
        </ol>
        {step === 'hola' && (
          <button className="pbtn ink" onClick={next}>
            Empezar
          </button>
        )}
        {step === 'groq' && (
          <button className="pbtn ink" onClick={next} disabled={!s.groq}>
            Siguiente
          </button>
        )}
        {step === 'claude' && (
          <button className="pbtn ink" onClick={next} disabled={s.brain === 'needs-key'}>
            Siguiente
          </button>
        )}
        {step === 'audio' && (
          <button className="pbtn ink" onClick={next}>
            Siguiente
          </button>
        )}
        {step === 'listo' && (
          <button className="pbtn orange" onClick={() => api.done()}>
            Empezar a usar Pista
          </button>
        )}
      </footer>
    </div>
  );
}

function Hola() {
  return (
    <>
      <h1>Hola. Soy Pista.</h1>
      <p className="lead">En tus reuniones te muestro qué responder justo cuando la otra persona termina de hablar.</p>
      {/* A real answer from the test run of 14 Dec (entry 61), so the first screen shows what Pista does. */}
      <div className="preview" aria-label="Ejemplo">
        <p className="q">
          <b>Ellos</b>¿Cuánto cuesta el paquete completo y que incluya el soporte?
        </p>
        <div className="say-card">
          <span className="kicker">Qué decir</span>
          <p className="say">
            El precio del paquete completo con soporte es <span className="blank" title="Pista no sabe este dato: complétalo tú" />, y
            se lo confirmo por escrito.
          </p>
        </div>
      </div>
      <ul className="facts">
        <li className="wglass">
          <span className="fi">
            <EarIcon />
          </span>
          <div>
            <b>Escucho las dos partes</b>
            <span>Tu micrófono es «Yo» y el sonido del computador es «Ellos». Sirve con Meet, Zoom, Teams o cualquier llamada.</span>
          </div>
        </li>
        <li className="wglass">
          <span className="fi">
            <HideIcon />
          </span>
          <div>
            <b>Nadie más me ve</b>
            <span>Mi ventanita no aparece cuando compartes pantalla ni en las grabaciones.</span>
          </div>
        </li>
        <li className="wglass">
          <span className="fi">
            <LockIcon />
          </span>
          <div>
            <b>Sin servidores de por medio</b>
            <span>El audio va directo a Groq y el texto a Claude, con tus propias claves.</span>
          </div>
        </li>
      </ul>
      <p className="note">Para empezar necesitas dos claves. Te llevo paso a paso: son unos cinco minutos.</p>
    </>
  );
}

function GroqStep({ connected }: { connected: boolean }) {
  return (
    <>
      <p className="kicker">Paso 1 de 3 · Pasar la voz a texto</p>
      <h1>Conecta Groq</h1>
      <p className="lead">Groq convierte en texto lo que se dice en la reunión. Es gratis y no pide tarjeta.</p>
      <Steps
        items={[
          <>
            <button className="pbtn ink sm" onClick={() => api.open('groq-keys')}>
              Abrir Groq ↗
            </button>
            <span>Se abre en tu navegador. Entra con tu cuenta de Google o con tu correo.</span>
          </>,
          <>
            Toca <q>Create API Key</q>, escribe un nombre cualquiera (por ejemplo, <i>Pista</i>) y confirma.
          </>,
          <>
            Copia la clave que aparece. Empieza con <code>gsk_</code> y Groq la muestra una sola vez.
          </>,
        ]}
      />
      <KeyBox done={connected} doneText="Groq quedó conectado." placeholder="Pega aquí la clave (gsk_…)" save={api.setKey} />
    </>
  );
}

function ClaudeStep({ status, onSkip }: { status: WelcomeState['brain']; onSkip: () => void }) {
  return (
    <>
      <p className="kicker">Paso 2 de 3 · Pensar la respuesta</p>
      <h1>Conecta Claude</h1>
      <p className="lead">
        Claude, de Anthropic, escribe qué responder. Se paga por uso: en nuestras pruebas, una hora de reunión cuesta menos de medio
        dólar.
      </p>
      <Steps
        items={[
          <>
            <button className="pbtn ink sm" onClick={() => api.open('anthropic-keys')}>
              Abrir Anthropic ↗
            </button>
            <span>Crea tu cuenta o entra si ya tienes una.</span>
          </>,
          <>
            <button className="pbtn outline sm" onClick={() => api.open('anthropic-billing')}>
              Cargar saldo ↗
            </button>
            <span>Agrega una tarjeta y carga saldo. Con el mínimo alcanza para muchas reuniones.</span>
          </>,
          <>
            En <q>API Keys</q>, toca <q>Create Key</q>, ponle un nombre (<i>Pista</i>) y copia la clave. Empieza con <code>sk-ant-</code>.
          </>,
        ]}
      />
      <KeyBox
        done={status === 'ready'}
        doneText="Claude quedó conectado."
        placeholder="Pega aquí la clave (sk-ant-…)"
        save={api.setBrainKey}
      />
      {status !== 'ready' && (
        <button
          className="skip"
          onClick={() => {
            api.skipBrain();
            onSkip();
          }}
        >
          Ahora no: por ahora solo quiero la transcripción
        </button>
      )}
    </>
  );
}

/** Loudness in RMS turned into 0..1 for a meter: -60 dB is empty, -10 dB is full. */
const meter = (rms: number) => Math.max(0, Math.min(1, (20 * Math.log10(Math.max(rms, 1e-6)) + 60) / 50));
/** Loud enough to count as "the computer's sound arrives". */
const HEARD = 0.02;

function AudioStep({ s }: { s: WelcomeState }) {
  const [heard, setHeard] = useState<Record<Speaker, boolean>>({ yo: false, ellos: false });
  const [slow, setSlow] = useState(false);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    setHeard((h) => ({
      yo: h.yo || s.speaking.yo,
      ellos: h.ellos || s.speaking.ellos || s.levels.ellos > HEARD,
    }));
  }, [s]);

  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 15_000);
    return () => clearTimeout(t);
  }, []);

  const play = async () => {
    setPlaying(true);
    await chime();
    setPlaying(false);
  };

  return (
    <>
      <p className="kicker">Paso 3 de 3 · Audio</p>
      <h1>Probemos que te escucho</h1>
      <p className="lead">Nada de esto se transcribe ni se envía: es solo una prueba.</p>
      {s.problem ? (
        <div className="warn">
          <b>No pude empezar a escuchar.</b> {s.problem}
          <br />
          Revisa que Windows deje usar el micrófono (Configuración › Privacidad y seguridad › Micrófono) y vuelve a abrir Pista.
        </div>
      ) : !s.engine ? (
        <p className="muted">Preparando el audio…</p>
      ) : null}

      <div className="channel wglass">
        <div className="ch-head">
          <b>Yo</b>
          <span>tu micrófono</span>
          {heard.yo ? <em className="ok">Te escucho</em> : <em>Di algo en voz alta</em>}
        </div>
        <Meter value={meter(s.levels.yo)} />
      </div>

      <div className="channel wglass">
        <div className="ch-head">
          <b>Ellos</b>
          <span>el sonido del computador</span>
          {heard.ellos ? <em className="ok">Escucho el computador</em> : <em>Toca «Reproducir un sonido»</em>}
        </div>
        <Meter value={meter(s.levels.ellos)} />
        <button className="pbtn outline sm" onClick={() => void play()} disabled={playing}>
          {playing ? 'Sonando…' : '▶ Reproducir un sonido'}
        </button>
      </div>

      {slow && (!heard.yo || !heard.ellos) && (
        <div className="help wglass">
          {!heard.yo && (
            <p>
              <b>¿La barra de «Yo» no se mueve?</b> En Windows, abre Configuración › Sistema › Sonido y elige el micrófono correcto en
              «Entrada».
            </p>
          )}
          {!heard.ellos && (
            <p>
              <b>¿La de «Ellos» no se mueve?</b> Sube el volumen del computador y prueba otra vez. Con audífonos también funciona.
            </p>
          )}
          <p className="muted">Puedes seguir igual y probarlo en tu próxima llamada.</p>
        </div>
      )}
      {s.engine && <p className="device">{s.engine}</p>}
    </>
  );
}

function Listo({ skipped }: { skipped: boolean }) {
  return (
    <>
      <h1>Todo listo</h1>
      <p className="lead">
        Cuando empiece tu reunión, pulsa <b>▶</b> en la ventanita, arriba a la derecha. Hasta entonces, Pista no escucha ni
        envía nada.
      </p>
      <div className="keys">
        <div className="kr wglass">
          <span>
            <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>H</kbd>
          </span>
          <span>Muestra u oculta la ventanita.</span>
        </div>
        <div className="kr wglass">
          <span>
            <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>M</kbd>
          </span>
          <span>Empieza la reunión, y después la pausa o la sigue. Sin reunión o en pausa no se envía nada.</span>
        </div>
      </div>
      <p className="note">Para moverla, arrastra su barra. La esfera abre los ajustes.</p>
      {skipped && <p className="note">Las respuestas quedan apagadas por ahora. La próxima vez que abras Pista te pide otra vez la clave de Claude.</p>}
    </>
  );
}

function Steps({ items }: { items: ReactNode[] }) {
  return (
    <ol className="steps">
      {items.map((it, i) => (
        <li key={i} className="wglass">
          <span className="n">{i + 1}</span>
          <div>{it}</div>
        </li>
      ))}
    </ol>
  );
}

function KeyBox(props: { done: boolean; doneText: string; placeholder: string; save: (k: string) => Promise<KeyResult> }) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  if (props.done)
    return (
      <p className="ok-line wglass">
        <span className="ck">✓</span>
        {props.doneText}
      </p>
    );
  const save = async () => {
    setBusy(true);
    setMsg(null);
    const r = await props.save(value);
    setBusy(false);
    if (r.ok) setValue('');
    else {
      setMsg(r.message ?? 'No funcionó. Revisa la clave y vuelve a intentar.');
      input.current?.focus();
    }
  };
  return (
    <>
      <form
        className="keyform"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <input
          ref={input}
          type="password"
          placeholder={props.placeholder}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          spellCheck={false}
          autoComplete="off"
          aria-label="Clave"
          aria-invalid={!!msg}
        />
        <button className="pbtn orange" disabled={busy || !value.trim()}>
          {busy ? 'Comprobando…' : 'Comprobar'}
        </button>
      </form>
      {msg ? <p className="err">{msg}</p> : <p className="fine">Queda guardada y cifrada en este computador. Pista no la manda a ningún otro lado.</p>}
    </>
  );
}

function Meter({ value }: { value: number }) {
  return (
    <div className="meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)}>
      <div style={{ transform: `scaleX(${value})` }} />
    </div>
  );
}

/** A short, soft melody through the speakers, so the computer's sound reaches the "Ellos" channel. */
async function chime(): Promise<void> {
  const ctx = new AudioContext();
  const notes = [523.25, 659.25, 783.99, 1046.5, 783.99, 659.25];
  const t0 = ctx.currentTime + 0.05;
  notes.forEach((f, i) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.value = f;
    const t = t0 + i * 0.28;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.25, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + 0.55);
  });
  await new Promise((r) => setTimeout(r, notes.length * 280 + 600));
  await ctx.close();
}

function EarIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M5 6a3 3 0 1 1 6 0c0 2-2 2.5-2 4.5a2 2 0 0 1-3.5 1.3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}
function HideIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M2 8s2.2-4.5 6-4.5S14 8 14 8s-2.2 4.5-6 4.5S2 8 2 8Z" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path d="M3 13 13 3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}
function LockIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <rect x="3" y="7" width="10" height="7" rx="2" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}
