# Pista

Pista te dice qué responder en tus reuniones. Escucha la llamada (tu micrófono es «Yo» y el sonido del computador es
«Ellos»), la transcribe en vivo y, cuando la otra persona termina de hablar, te muestra qué decir. Su ventanita no
aparece cuando compartes pantalla ni en las grabaciones.

Es de código abierto y la hace [Plogy](https://plogy.xyz).

### [⬇ Descargar Pista para Windows](https://github.com/lgdecaillet-bit/merlin/releases/latest/download/Pista-Windows.zip)

Para Windows 10 y 11 (64 bits). Pesa unos 150 MB.

## Instalar

1. Descarga el archivo `Pista-Windows.zip` con el enlace de arriba.
2. Haz clic derecho sobre el archivo, elige **Extraer todo** y guarda la carpeta donde quieras (por ejemplo, en
   Documentos).
3. Abre la carpeta y haz doble clic en **Pista.exe**.

La primera vez se abre una bienvenida que te lleva paso a paso: conectas Groq (gratis), conectas Claude y pruebas el
audio. Son unos cinco minutos.

### Si Windows dice «Windows protegió su PC»

Pasa con las apps que no compran un certificado de firma. Toca **Más información** y después **Ejecutar de todas
formas**. Solo lo pregunta la primera vez. El código está aquí mismo, a la vista de cualquiera.

## Qué necesitas

- **Una clave de Groq**, gratis y sin tarjeta. Pasa la voz a texto.
- **Una clave de Claude**, de Anthropic. Escribe qué responder. Se paga por uso: en nuestras pruebas, una hora de
  reunión cuesta menos de medio dólar. Es opcional: sin ella, Pista solo transcribe.

Las claves son tuyas y quedan cifradas en tu computador. Pista no tiene servidor propio: el audio va directo a Groq y
el texto, directo a Claude.

## Usar

- La ventanita aparece arriba a la derecha. Arrástrala desde su barra para moverla.
- **Ctrl Alt H** la muestra o la oculta.
- **Ctrl Alt M** pausa o sigue escuchando. En pausa no se envía nada.
- La esfera de la barra abre los ajustes.

## Desinstalar

Borra la carpeta de Pista. Si también quieres borrar tus claves, borra la carpeta `%APPDATA%\merlin`.

## Para desarrollar

Necesitas Node.js 22.

```
npm install
npm start
```

- `npm test`: pruebas del corte de frases, filtros, eco, cola de transcripción y cerebro.
- `npm run typecheck`
- `npm run dist`: arma `dist/Pista-Windows.zip`.
- `npm run fixtures`: arma `test/fixtures/yo.wav` y `ellos.wav` (una conversación con eco simulado) a partir de
  frases grabadas. Las voces no se suben al repo.
- `npm run test:audio`: corre la app con esa conversación, sin llamada real, y deja `test/fixtures/resultado.json`.
- `--bienvenida` vuelve a mostrar la bienvenida. `--capturable` (solo en desarrollo) deja que las capturas de
  pantalla vean la ventanita.

**Publicar una versión:** sube la versión en `package.json`, crea la etiqueta y súbela
(`git tag v0.1.0 && git push origin v0.1.0`). GitHub Actions arma el zip y lo publica en Releases; el botón de
descarga apunta siempre a la última.

El plan está en [docs/plan.html](docs/plan.html) y cada decisión, en [docs/BITACORA.md](docs/BITACORA.md).

## Licencia

MIT. Mira [LICENSE](LICENSE).
