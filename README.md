# Merlin

Copiloto de reuniones de Plogy para Windows: escucha la llamada (tu micrófono es «Yo», el audio del computador es
«Ellos»), la transcribe en vivo y, más adelante, sugiere qué decir. La ventana no aparece en pantallas compartidas,
capturas ni grabaciones.

Estado: Fase 1 (Oído). El plan completo está en [docs/plan.html](docs/plan.html) y las pruebas de riesgo en
[docs/fase0-resultados.md](docs/fase0-resultados.md).

## Cómo funciona la transcripción

1. Merlin oye dos canales: el micrófono (pasa por una compuerta que baja el eco de los parlantes) y el audio del
   computador (lo que suena en Meet, Zoom o Teams).
2. Un detector de voz (Silero, incluido en la app) corta cada canal en frases: cierra la frase tras 1 s de silencio y
   parte los tramos de más de 15 s en la siguiente pausa.
3. Cada frase va a Whisper large-v3-turbo en Groq con **tu propia clave gratis** (console.groq.com/keys). La clave
   queda cifrada en tu computador; Merlin no tiene servidor propio.
4. Se quitan las alucinaciones típicas de Whisper y, sin audífonos, las frases de «Yo» que repiten lo que dijo «Ellos».

## Uso

```
npm install
npm start
```

La primera vez pide la clave de Groq. Atajos: **Ctrl Alt H** muestra u oculta la ventana, **Ctrl Alt M** pausa.

## Desarrollo

- `npm test`: pruebas del corte de frases, filtros, eco y cola de transcripción.
- `npm run typecheck`
- `npm run fixtures`: arma `test/fixtures/yo.wav` y `ellos.wav` (una conversación con eco simulado) a partir de
  frases grabadas. Las voces no se suben al repo.
- `npm run test:audio`: transcribe esa conversación sin llamada real y deja `test/fixtures/resultado.json`.
- `node --experimental-transform-types scripts/try-segmenter.mjs archivo.wav`: muestra cómo corta las frases el
  detector.
- `--capturable` (solo en desarrollo) deja que las capturas de pantalla vean la ventana, para documentar.
