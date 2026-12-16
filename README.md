<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/portada-oscura.png">
  <img src="docs/readme/portada.png" width="830" alt="Pista, de Plogy. Te dice qué responder en tus reuniones: escucha la llamada y, cuando pulsas Sugerir, te muestra qué decir. Al lado, la ventanita de Pista durante una reunión en modo General: arriba, la barra con el botón Sugerir; después, el objetivo, la pregunta que te hicieron y qué decir; abajo, lo que dijo cada parte.">
</picture>

<br><br>

<a href="#instalar"><img src="docs/readme/descargar.png" width="340" alt="Descargar Pista para Windows"></a>

<sub>Windows 10 y 11 (64 bits) · unos 150 MB · <a href="https://github.com/lgdecaillet-bit/pista/releases">todas las versiones</a></sub>

</div>

<br>

## Qué hace

Pista se queda a un costado de la pantalla mientras hablas por Meet, Zoom, Teams o cualquier otra llamada.

1. **Escucha las dos partes** desde que pulsas ▶ hasta que terminas la reunión. Tu micrófono es «Yo» y el sonido del
   computador es «Ellos».
2. **Transcribe la llamada** en vivo.
3. **Te muestra qué decir** cuando pulsas **Sugerir**: una frase para decir en voz alta y hasta dos preguntas de apoyo.
   Si falta un dato que solo tú sabes, como un precio, deja un hueco para que lo completes. Si lo escribiste en tu
   **Perfil**, usa el tuyo.
4. **Sabe quién eres y a qué vas**: en el **Perfil** escribes qué ofreces, tus precios y tus reglas, y agregas PDF o
   Word que Claude resume una vez. Al pulsar ▶ eliges el modo de la reunión, **General** o **Consultoría**, y anotas el
   objetivo, si quieres. Cada modo puede llevar tu contexto: lo que Pista debe tener en cuenta al sugerir en ese tipo
   de reunión.
5. **Toma notas**: las tuyas, en un cuaderno que Pista tiene en cuenta al sugerir, y, si lo prendes, las de un
   anotador IA que ordena la reunión según el modo: en **General**, los temas, los datos, lo que falta confirmar y los
   próximos pasos; en **Consultoría**, la situación, los dolores, los datos, las hipótesis, lo que falta confirmar y los
   próximos pasos.
6. **Guarda cada reunión en tu computador**, con su transcripción, sus sugerencias y sus notas. No se sube a ningún lado.
7. **Arma el brief** de una reunión que terminó, si lo pides con **Generar brief** en la Central: un resumen sencillo
   con los puntos clave, las decisiones, los compromisos de cada quien y las preguntas que quedaron abiertas, listo para
   copiar y pegar, o para guardar como PDF con tu logo, tus colores y tu letra.

Su ventanita no aparece cuando compartes pantalla ni en las grabaciones. Solo tú la ves.

## Instalar

Abre **PowerShell** (búscalo en el menú Inicio), pega esta línea y presiona Enter:

```powershell
irm https://raw.githubusercontent.com/lgdecaillet-bit/pista/main/instalar.ps1 | iex
```

Baja la última versión, deja a Pista en el menú Inicio y la abre. Para actualizarla, vuelve a pegar la misma línea:
tus claves y ajustes se quedan. Lo que hace la línea está en [instalar.ps1](instalar.ps1), a la vista de cualquiera.

<details>
<summary>Otra forma: bajar el zip</summary>

1. Descarga [Pista-Windows.zip](https://github.com/lgdecaillet-bit/pista/releases/latest/download/Pista-Windows.zip).
2. Haz clic derecho sobre el archivo, elige **Extraer todo** y guárdalo donde quieras (por ejemplo, en Documentos).
   Queda una sola carpeta, **Pista**, con todo adentro.
3. Abre la carpeta **Pista** y haz doble clic en **Pista.exe**.

Si Windows dice «Windows protegió su PC», toca **Más información** y después **Ejecutar de todas formas**. Ese aviso
sale con los programas bajados desde el navegador que no tienen firma, y solo aparece la primera vez. Con la línea de
PowerShell no aparece.

</details>

> **Si Windows dice que Smart App Control bloqueó Pista:** Pista todavía no está firmada.
> Smart App Control no deja abrir igual un programa sin firma, ni con la línea ni con el zip. Windows le pregunta a
> Microsoft por cada programa nuevo, y a veces lo deja pasar al rato: vuelve a intentarlo más tarde. No te recomendamos
> apagar Smart App Control, porque después no se puede volver a encender sin reinstalar Windows.

La primera vez se abre una bienvenida que te lleva paso a paso: conectas Groq, conectas Claude y pruebas el audio. Son
unos cinco minutos.

<p align="center">
  <img src="docs/readme/galeria.png" width="830" alt="A la izquierda, la bienvenida de la primera vez. A la derecha, la Central de los ajustes, con una reunión guardada y su brief: el resumen y los puntos clave.">
</p>

## Qué necesitas

| Clave | Para qué | Cuánto cuesta |
|---|---|---|
| **Groq** | Pasa la voz a texto | Gratis y sin tarjeta |
| **Claude**, de Anthropic | Escribe qué responder cuando pulsas **Sugerir**, las notas del anotador IA si lo prendes, el brief cuando lo pides y el resumen de un documento del Perfil cuando pulsas **Resumir** | Se paga por uso: cada sugerencia, cada brief y cada resumen cuestan menos de un centavo de dólar, y el anotador, unos centavos por hora de reunión |

Sin la clave de Claude, Pista igual transcribe.

Las claves son tuyas y quedan cifradas en tu computador. Pista no tiene servidor propio: el audio va directo a Groq y
el texto, directo a Claude.

## Usar

- Pista abre **sin reunión y sin escuchar**. Cuando empiece la llamada, pulsa **▶** (o <kbd>Ctrl</kbd> <kbd>Alt</kbd>
  <kbd>M</kbd>): Pista te pregunta qué quieres lograr. Arriba eliges el modo: viene siempre **General**; si es una
  consultoría, elige **Consultoría**. Escribe el objetivo y pulsa **Empezar** (o <kbd>Enter</kbd>), o
  **Empezar sin objetivo**. El objetivo se cambia durante la reunión, arriba en **En vivo**, donde también se ve el
  modo; el modo no se cambia con la reunión en curso. Al final pulsa **Terminar**, abajo en la ventanita, y confírmalo:
  la reunión queda guardada. Si sales de Pista con la reunión abierta, se termina y se guarda sola.
- <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>H</kbd> muestra u oculta la ventanita.
- **Sugerir** (el botón naranja de la barra, o <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>Enter</kbd>): cuando te pregunten algo,
  Pista lee lo último de la reunión y te muestra qué te preguntaron y qué decir. Solo sugiere cuando lo pides. Con ‹ ›
  vuelves a las sugerencias anteriores.
  Antes de pulsar ▶ está apagado: sin reunión no hay nada que leer.
- **Notas**, la segunda pestaña de la barra:
  - **Mis notas** es tu cuaderno. Se guarda solo, con la reunión, y Pista lo lee cada vez que pulsas Sugerir. Antes del
    ▶ te sirve para preparar la reunión: lo que escribas pasa a la próxima que empieces.
  - **Notas de Pista** son las del anotador IA: cada 90 segundos, si hubo frases nuevas, Claude ordena lo que se dijo.
    Se prende y se apaga con el interruptor **Anotador IA**, al pie; viene apagado. Apagado no hace ninguna llamada.
    Cuando anota algo nuevo, la pestaña muestra un punto.
- Con la reunión en curso, ▶ y <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>M</kbd> pausan o siguen. La pausa no termina la
  reunión. En pausa no se escucha ni se transcribe; si pulsas Sugerir, usa lo que ya se oyó.
- Para mover la ventanita, arrastra su barra. La esfera abre los ajustes al lado, con tres partes:
  - **Central**: tus reuniones guardadas. Buscas en títulos, invitados y transcripciones, y abres una para ver su
    brief, su transcripción, tus notas, las de Pista y las sugerencias. En la pestaña **Brief**, **Generar brief** le pide
    a Claude un resumen de la reunión; **Copiar brief** lo deja listo para pegar, **Exportar PDF** lo guarda como una
    hoja en tu carpeta Descargas (con tu marca, si la pusiste) y **Regenerar** arma otro en su lugar. Ahí también le
    cambias el título y el objetivo, le agregas invitados, la exportas a un archivo `.md` en tu carpeta Descargas o la
    borras. Cada reunión muestra su modo. La reunión en curso sale arriba.
  - **Perfil**: quién eres, para que Pista sugiera con tus datos. En **Tú** eliges si lo usas para el trabajo o para tu
    vida personal, y escribes tu nombre, qué ofreces, tus clientes, el tono y lo que Pista debe saber. En
    **Documentos** sueltas un PDF, un Word o un texto: un texto corto va tal cual; lo demás se usa cuando pulsas
    **Resumir** y Claude lo resume (el resumen se puede corregir). Todo es opcional, y va a Claude solo dentro de
    Sugerir, el anotador y el brief. En **Marca** subes tu logo (PNG o SVG, hasta 2 MB), eliges dos colores y una
    letra, y ves cómo queda la hoja del brief. La marca se usa solo en esa hoja y en el PDF: nunca va a Claude. Si un
    color se lee mal sobre blanco, Pista usa uno más oscuro del mismo tono.
  - **Modos**: **General** y **Consultoría**. Al abrir uno ves qué hace, las secciones de sus notas y **tu contexto**:
    lo que Pista debe saber para ayudarte en ese tipo de reunión (por ejemplo, «Asesoro pymes de logística; me interesa
    detectar cuellos de botella en bodega»), hasta 2.000 caracteres. Va a Claude solo dentro de cada Sugerir de las
    reuniones de ese modo (no al anotador ni al brief), y cuenta desde la próxima reunión. **Borrar contexto** deja el
    modo como viene.
  - **Conexiones**: tus claves de Groq y de Claude, los atajos y la privacidad.

  <kbd>Esc</kbd> o **Cerrar** los cierra. Como la ventanita, no salen cuando compartes pantalla. Al terminar una reunión,
  **Abrir en la Central** la muestra ahí.
- Pista queda abierta en segundo plano, con su ícono junto al reloj (si no lo ves, está bajo la flecha <kbd>^</kbd>). Un
  clic muestra u oculta la ventanita. Con clic derecho empiezas, pausas o terminas la reunión, abres la Central, eliges si
  abre al iniciar Windows o la cierras. Cuando abre con Windows, empieza oculta y sin reunión.

## Desinstalar

1. Si marcaste «Abrir al iniciar Windows», desmárcalo en el ícono junto al reloj. Después ciérrala con **Salir de Pista**.
2. Borra la carpeta de Pista: `%LOCALAPPDATA%\Programs\Pista` si la instalaste con la línea de PowerShell, o la carpeta
   donde extrajiste el zip.
3. Si la instalaste con la línea, borra también el acceso **Pista** que está en
   `%APPDATA%\Microsoft\Windows\Start Menu\Programs`.
4. Si también quieres borrar tus claves y tus reuniones guardadas, borra la carpeta `%APPDATA%\pista`.

## Para desarrollar

Necesitas Node.js 22.

```
npm install
npm start
```

- `npm test`: pruebas del corte de frases, filtros, eco, cola de transcripción, cerebro, notas, el brief, la Central,
  el Perfil, la marca y los modos.
- `npm run typecheck`
- `npm run dist`: arma `dist/Pista-Windows.zip`.
- `npm run fixtures`: arma `test/fixtures/yo.wav` y `ellos.wav` (una conversación con eco simulado) a partir de
  frases grabadas. Las voces no se suben al repo.
- `npm run test:audio`: corre la app con esa conversación, sin llamada real, y deja `test/fixtures/resultado.json`.
- Con `--brief`, la prueba con audio también pide el brief al terminar y lo deja en el resultado.
- `--perfil=archivo.json` le da a la prueba con audio un perfil de ejemplo (no toca el tuyo) y `--objetivo="…"`, el
  objetivo de la reunión.
- `--modo=general` o `--modo=consultoria` elige el modo de la reunión de prueba (sin la opción, General, como en la
  app; para comparar con las corridas de antes de los modos, usa Consultoría) y `--contexto-modo="…"` le da un contexto
  a ese modo, sin tocar el tuyo.
- `--exportar-pdf`, junto con `--brief`, también guarda el brief en PDF al terminar y deja su archivo, su peso y sus
  páginas en el resultado. `--logo=archivo.png` (o `.svg`) le agrega un logo al perfil de ejemplo.
- `--pdf-de-prueba=carpeta` arma solo el PDF del último brief guardado en `carpeta/pista-prueba.db` (una copia, sin
  audio ni claves), con el `--perfil` y el `--logo` que le pases, y deja `carpeta/resultado-pdf.json`.
- `test/sim/brief.sim.ts` pide el brief a Claude de verdad sobre un resultado guardado y revisa que el título y el
  resumen no traigan datos del perfil que no se dijeron (cómo correrlo está al inicio del archivo; gasta menos de un
  centavo por vuelta). `test/sim/perfil.sim.ts` mide cuánto le suman a Sugerir el perfil, el objetivo y el contexto
  de un modo, y `test/sim/notas.sim.ts` revisa que el anotador no anote lo que nadie dijo. Tampoco usan Groq.
- `--bienvenida` vuelve a mostrar la bienvenida. `--capturable` (solo en desarrollo) deja que las capturas de
  pantalla vean la ventanita.

**Publicar una versión:** sube la versión en `package.json`, crea la etiqueta y súbela
(`git tag v0.6.0 && git push origin v0.6.0`). GitHub Actions arma el zip y lo publica en Releases; el botón de
descarga apunta siempre a la última.

## Privacidad

Pista no tiene servidor propio. El audio va a Groq y el texto a Claude, con tus claves, y sin reunión o en pausa no se
envía nada. A Claude va texto solo cuando pulsas Sugerir y, si prendiste el anotador IA, cada cierto tiempo durante la
reunión, cuando pulsas Generar brief en la Central y cuando pulsas Resumir en un documento del Perfil. Tu Perfil y el
objetivo van solo dentro de esos pedidos, y el contexto de cada modo, solo dentro de Sugerir. Las reuniones, sus notas
y sus briefs se guardan solo en tu computador, en `%APPDATA%\pista\pista.db`, y cada una se borra desde la Central; el
Perfil, en `%APPDATA%\pista\perfil.json` y la carpeta `perfil`, y se borra con **Borrar mi perfil**; el contexto de
los modos, en `%APPDATA%\pista\modos.json`. La marca de tus briefs (logo, colores y letra) se queda en tu computador y
no se envía; **Exportar PDF** guarda la hoja en Descargas sin enviarla.
Todo el detalle está en la [política de privacidad](PRIVACIDAD.md).

## Licencia

El código es MIT: mira [LICENSE](LICENSE). La tipografía Plogy Display va con la licencia abierta de fuentes SIL OFL 1.1
([OFL.txt](src/renderer/public/fonts/OFL.txt)): se puede usar y modificar libremente, pero una versión modificada no puede
llamarse «Plogy Display».

<br>

<p align="center">
  <a href="https://plogy.xyz"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/plogy-white.svg"><img src="docs/readme/plogy-color.svg" height="64" alt="Plogy"></picture></a>
  <br>
  <sub>Pista es parte de los proyectos abiertos de <a href="https://plogy.xyz">Plogy</a>.</sub>
</p>
