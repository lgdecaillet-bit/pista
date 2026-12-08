// AudioWorklet: deja pasar el micrófono solo cuando quien graba está hablando.
// Sin audífonos, el micrófono vuelve a captar lo que suena por los parlantes y en el video
// las voces de los demás quedan dobles. Se compara el micrófono con el audio de la llamada:
// si lo que entra se explica como eco de la llamada (o es ruido de fondo), se baja.
//
// Entrada 0: audio de la pestaña (referencia). Entrada 1: micrófono. Salida: micrófono filtrado.

const SUELO_SUBE = 1.0005; // el ruido de fondo estimado sube ~1,6 dB/s si el ambiente se hace más ruidoso
const MARGEN = 3; // ~10 dB por encima del ruido de fondo para considerar que es voz
const MARGEN_ECO = 2; // ~6 dB por encima del eco esperado (más alto corta la voz cuando hablan los dos)
const MINIMO = 0.003; // ~-50 dBFS: por debajo no es voz
const ATENUADO = 0.05; // ~-26 dB cuando no habla (no 0: suena más natural)

class CompuertaMic extends AudioWorkletProcessor {
  constructor() {
    super();
    const bloque = 128 / sampleRate;
    this.caidaTab = Math.exp(-bloque / 0.3); // el eco llega con retraso: se sostiene ~300 ms
    this.caidaMic = Math.exp(-bloque / 0.05);
    this.caidaLenta = Math.exp(-bloque / 0.15); // para aprender el acople sin irse a los valles entre sílabas
    this.ataque = 1 - Math.exp(-bloque / 0.005);
    this.soltar = 1 - Math.exp(-bloque / 0.2);
    this.sostener = Math.round(0.15 / bloque); // bloques que sigue abierta tras la última palabra

    this.tab = 0;
    this.mic = 0;
    this.micLento = 0;
    this.suelo = 0.01;
    this.acople = 0.5; // cuánto de la llamada vuelve por el micrófono; se aprende solo
    this.ganancia = 1;
    this.abierta = 0;
  }

  process(inputs, outputs) {
    const tab = inputs[0];
    const mic = inputs[1]?.[0];
    const salida = outputs[0][0];
    if (!mic || !salida) return true;

    const rms = (canal) => {
      let s = 0;
      for (let i = 0; i < canal.length; i++) s += canal[i] * canal[i];
      return Math.sqrt(s / canal.length);
    };

    const rmsTab = tab?.length ? Math.max(...tab.map(rms)) : 0;
    this.tab = Math.max(rmsTab, this.tab * this.caidaTab);
    const rmsMic = rms(mic);
    this.mic = Math.max(rmsMic, this.mic * this.caidaMic);
    this.micLento = Math.max(rmsMic, this.micLento * this.caidaLenta);
    this.suelo = Math.min(this.mic, Math.max(this.suelo * SUELO_SUBE, 1e-5));

    // si la proporción se parece a la aprendida es eco y se sigue de cerca; si es mucho mayor
    // probablemente hablan los dos a la vez, y solo se corrige muy lento
    const llamadaActiva = this.tab > MINIMO;
    if (llamadaActiva && this.micLento > this.suelo * 2) {
      const proporcion = this.micLento / this.tab;
      this.acople += (proporcion - this.acople) * (proporcion < this.acople * 2 ? 0.01 : 0.0002);
    }

    const eco = llamadaActiva ? this.acople * this.tab : 0;
    const voz = this.mic > MINIMO && this.mic > this.suelo * MARGEN && this.mic > eco * MARGEN_ECO;
    this.abierta = voz ? this.sostener : Math.max(0, this.abierta - 1);

    const objetivo = this.abierta ? 1 : ATENUADO;
    const paso = objetivo > this.ganancia ? this.ataque : this.soltar;
    for (let i = 0; i < salida.length; i++) {
      this.ganancia += (objetivo - this.ganancia) * (paso / salida.length);
      salida[i] = mic[i] * this.ganancia;
    }
    return true;
  }
}

registerProcessor('compuerta-mic', CompuertaMic);
