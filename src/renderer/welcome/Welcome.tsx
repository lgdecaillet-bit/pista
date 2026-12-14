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
        <span className="brand">Pista</span>
        <span className="by">de Plogy</span>
        <ol className="dots" aria-label={`Paso ${at + 1} de ${STEPS.length}`}>
          {STEPS.map((k, i) => (
            <li key={k} className={i === at ? 'on' : i < at ? 'done' : ''} />
          ))}
        </ol>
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
          <button className="ghost" onClick={back}>
            Atrás
          </button>
        ) : (
          <span />
        )}
        {step === 'hola' && (
          <button className="primary" onClick={next}>
            Empezar
          </button>
        )}
        {step === 'groq' && (
          <button className="primary" onClick={next} disabled={!s.groq}>
            Siguiente
          </button>
        )}
        {step === 'claude' && (
          <button className="primary" onClick={next} disabled={s.brain === 'needs-key'}>
            Siguiente
          </button>
        )}
        {step === 'audio' && (
          <button className="primary" onClick={next}>
            Siguiente
          </button>
        )}
        {step === 'listo' && (
          <button className="primary" onClick={() => api.done()}>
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
      <p className="lead">En tus reuniones, te muestro qué responder justo cuando la otra persona termina de hablar.</p>
      <ul className="facts">
        <li>
          <b>Escucho las dos partes.</b> Tu micrófono es «Yo» y el sonido del computador es «Ellos»: sirve con Meet, Zoom, Teams o
          cualquier llamada.
        </li>
        <li>
          <b>Nadie más me ve.</b> Mi ventanita queda arriba a la derecha y no aparece cuando compartes pantalla ni en las grabaciones.
        </li>
        <li>
          <b>Sin servidores de por medio.</b> El audio va directo a Groq para pasarlo a texto y el texto va a Claude para pensar la
          respuesta, con tus propias claves.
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
            <button className="link-btn" onClick={() => api.open('groq-keys')}>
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
            <button className="link-btn" onClick={() => api.open('anthropic-keys')}>
              Abrir Anthropic ↗
            </button>
            <span>Crea tu cuenta o entra si ya tienes una.</span>
          </>,
          <>
            <button className="link-btn" onClick={() => api.open('anthropic-billing')}>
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

      <div className="channel">
        <div className="ch-head">
          <b>Yo</b>
          <span>tu micrófono</span>
          {heard.yo ? <em className="ok">✓ Te escucho</em> : <em>Di algo en voz alta</em>}
        </div>
        <Meter value={meter(s.levels.yo)} />
      </div>

      <div className="channel">
        <div className="ch-head">
          <b>Ellos</b>
          <span>el sonido del computador</span>
          {heard.ellos ? <em className="ok">✓ Escucho el computador</em> : <em>Toca «Reproducir un sonido»</em>}
        </div>
        <Meter value={meter(s.levels.ellos)} />
        <button className="link-btn" onClick={() => void play()} disabled={playing}>
          {playing ? 'Sonando…' : '▶ Reproducir un sonido'}
        </button>
      </div>

      {slow && (!heard.yo || !heard.ellos) && (
        <div className="help">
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
      <p className="lead">Cuando empiece tu reunión, Pista ya está escuchando. Su ventanita aparece arriba a la derecha.</p>
      <table className="keys">
        <tbody>
          <tr>
            <td>
              <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>H</kbd>
            </td>
            <td>Muestra u oculta la ventanita.</td>
          </tr>
          <tr>
            <td>
              <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>M</kbd>
            </td>
            <td>Pausa o sigue escuchando. En pausa no se envía nada.</td>
          </tr>
        </tbody>
      </table>
      <p className="note">Para moverla, arrastra la barra de arriba de la ventanita.</p>
      {skipped && <p className="note">Las respuestas quedan apagadas por ahora. La próxima vez que abras Pista te pide otra vez la clave de Claude.</p>}
    </>
  );
}

function Steps({ items }: { items: ReactNode[] }) {
  return (
    <ol className="steps">
      {items.map((it, i) => (
        <li key={i}>{it}</li>
      ))}
    </ol>
  );
}

function KeyBox(props: { done: boolean; doneText: string; placeholder: string; save: (k: string) => Promise<KeyResult> }) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  if (props.done) return <p className="ok-line">✓ {props.doneText}</p>;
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
        />
        <button className="primary" disabled={busy || !value.trim()}>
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
