# Política de privacidad de Pista

Última actualización: 15 de diciembre de 2026.

Pista es un programa de código abierto de Plogy que corre en tu computador. Plogy no tiene un servidor para Pista: no
recibe tu audio, tus textos, tus claves ni datos de uso. Todo lo que dice esta página se puede comprobar en el código
de este repositorio.

## Qué sale de tu computador

Pista solo se comunica con dos servicios, y siempre con las claves que pegas en la app.

| Qué se envía | A quién | Cuándo |
|---|---|---|
| El audio de cada frase que se dice en la reunión: tu micrófono («Yo») y el sonido del computador («Ellos») | [Groq](https://groq.com/privacy-policy/), para pasarlo a texto | Desde que pulsas ▶ hasta que terminas la reunión. Antes del ▶ y en pausa no se envía nada |
| Lo último que se dijo en la reunión, ya en texto (hasta unos 6.000 caracteres), tus notas de la pestaña **Notas** si escribiste algo, el objetivo de la reunión si lo anotaste, tu **Perfil** si escribiste algo en él y el contexto del modo de la reunión (**Modos**) si lo escribiste | [Anthropic](https://www.anthropic.com/legal/privacy), para que Claude escriba qué responder | Solo cuando pulsas **Sugerir** (o <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>Enter</kbd>), si conectaste Claude |
| Las frases nuevas de la reunión, ya en texto, las notas que Pista lleva hasta ese momento, el objetivo, tu **Perfil** y el contexto del modo (si los escribiste) | [Anthropic](https://www.anthropic.com/legal/privacy), para que Claude ordene las notas de la reunión | Solo si prendiste **Anotador IA** en la pestaña **Notas** (viene apagado): cada 90 segundos, o cada 12 frases, mientras la reunión está en curso, sin pausa y hay frases nuevas, y una vez más al terminarla |
| La reunión ya terminada, en texto: la transcripción (si es muy larga, sin una parte del medio), tus notas («Mis notas»), las notas de Pista, el título, la fecha, los invitados, el objetivo, tu **Perfil** y el contexto del modo con que empezó esa reunión (si los escribiste) | [Anthropic](https://www.anthropic.com/legal/privacy), para que Claude arme el brief de esa reunión | Solo cuando pulsas **Generar brief** o **Regenerar** en la Central, si conectaste Claude. Nunca se arma solo |
| Un documento que agregaste en **Perfil › Documentos** (el PDF tal cual; de un Word o un texto, solo su texto) | [Anthropic](https://www.anthropic.com/legal/privacy), para que Claude haga un resumen corto que después va con tu Perfil | Solo cuando pulsas **Resumir** o **Volver a resumir** en ese documento, una vez por pulsación. Agregar un documento no envía nada |
| Pedidos vacíos, sin audio ni texto de la reunión, para mantener abierta la conexión | Groq y Anthropic | Mientras la reunión está en curso y sin pausa. Solo sirven para que la respuesta llegue más rápido |

Lo que Groq y Anthropic hacen con esos datos lo deciden sus propias políticas, enlazadas en la tabla.

La **marca** de tus briefs (el logo, los colores y la letra de **Perfil › Marca**) no va en ninguno de esos pedidos: solo
se usa en tu computador, para dibujar la hoja del brief y el PDF.

Pista no tiene publicidad ni estadísticas de uso, y no manda informes de errores.

## Qué se guarda en tu computador

- Tus claves de Groq y de Claude, cifradas con Windows para tu cuenta de usuario, en la carpeta `%APPDATA%\pista`.
- Una marca de que ya viste la bienvenida, si dejaste prendido el anotador y qué parte de los ajustes abriste la última
  vez, en la misma carpeta.
- **Tus reuniones**, en el archivo `%APPDATA%\pista\pista.db`. Cada reunión guarda su título, los invitados que le
  agregues en la Central, la hora en que empezó y
  terminó, la transcripción (el texto de cada frase, quién la dijo y en qué segundo), las sugerencias de Claude, con lo
  que costó cada una, y las notas: las tuyas («Mis notas») y las del anotador («Notas de Pista»), si estaba prendido.
  Si pediste el brief, guarda también el último que armó Claude, con lo que costó; **Regenerar** reemplaza el anterior.
  Ese archivo no se cifra aparte: lo protege tu cuenta de Windows, como el resto de tus documentos.
- Lo que escribes en **Mis notas** antes de pulsar ▶, en el archivo `%APPDATA%\pista\borrador-notas.json`. Al empezar
  la reunión pasa a `pista.db`, con esa reunión, y el archivo se borra.
- **El objetivo** que anotas al pulsar ▶ (o después, durante la reunión o en la Central), en `pista.db`, con su reunión.
- **Tu Perfil** (los campos de **Perfil › Tú**, los resúmenes de tus documentos y los colores y la letra de
  **Perfil › Marca**), en `%APPDATA%\pista\perfil.json`, y una copia de cada documento que agregaste y de tu logo, en
  la carpeta `%APPDATA%\pista\perfil`. **Borrar mi perfil** borra todo eso, la marca incluida; **Quitar** borra un
  documento y su resumen, y **Quitar logo** borra la copia del logo. El archivo original que elegiste no se toca.
- **El contexto de cada modo** (lo que escribes en **Modos**), en `%APPDATA%\pista\modos.json`. Cada reunión guarda,
  en `pista.db`, una copia del contexto con que empezó y su modo: así, cambiar el contexto no cambia las reuniones
  pasadas. **Borrar contexto** borra el de **Modos**, no las copias de las reuniones pasadas: esas se borran con la
  reunión, desde la Central. La copia no va en el `.md` que exportas.

Pista no guarda el audio: solo el texto. Antes de pulsar ▶ y en pausa no guarda nada de lo que se dice, porque no
escucha. Nada de esto sale de tu computador.

Mientras Pista está abierta, Windows puede mostrar que usa el micrófono, aunque no haya reunión: Pista deja conectados
el micrófono y el sonido del computador para empezar al instante cuando pulsas ▶. Sin reunión ese audio no se transcribe,
no se guarda y no se envía; solo la bienvenida mide su volumen, en tu computador, para probar el audio. Si no quieres que quede conectado, cierra Pista con **Salir de Pista**.

### Ver, exportar y borrar tus reuniones

Tus reuniones están en la **Central**: la abre la esfera de la ventanita, o **Abrir la Central** en el ícono junto al
reloj. Se muestra dentro de la misma ventanita, así que tampoco sale cuando compartes pantalla. Lo mismo pasa con el
**Perfil**, salvo dos ventanas de Windows: la que elige un archivo («elige un archivo», también para el logo) y la que
elige un color en **Perfil › Marca**. Esas son ventanas normales y sí salen si compartes pantalla. Arrastrar el archivo
sobre Pista no abre la primera, y el color también se puede escribir a mano (por ejemplo `#1f4e79`).

- **Borrar reunión**: Pista pide confirmarlo y borra de tu computador su transcripción, sus notas y sus sugerencias. No
  se puede deshacer. También borra su brief. La reunión en curso no se borra: primero termínala con **Terminar**.
- **Copiar brief**: pone el brief en el portapapeles, como texto y sin tu marca, para pegarlo donde quieras. Pista no lo
  envía.
- **Exportar PDF**: guarda el brief como una hoja en PDF en tu carpeta **Descargas**, con tu logo, tu nombre, tus colores
  y tu letra si los pusiste en **Perfil › Marca** (si no, en una letra neutra). Pista arma el PDF en tu computador y no
  lo envía a ningún lado; desde ahí ese archivo es tuyo, y no se borra si después borras la reunión.
- **Exportar .md**: escribe, sin tu marca, la reunión (título, fecha, invitados, el brief si lo pediste, tus notas, las de Pista, las sugerencias y la
  transcripción) en un archivo de texto en tu carpeta **Descargas**. Pista no lo envía a ningún lado; desde ahí ese
  archivo es tuyo, y no se borra si después borras la reunión.
- Para borrar todas juntas: cierra Pista con **Salir de Pista** y borra el archivo `%APPDATA%\pista\pista.db` (y, si
  están, `pista.db-wal` y `pista.db-shm`). Tus claves siguen ahí.

## Cómo apagarlo

- **Sin reunión** (al abrir Pista, y después de **Terminar**): no escucha, no transcribe y no envía nada.
- **Pausa** (▶, <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>M</kbd>, o clic derecho en el ícono junto al reloj): durante la
  reunión, deja de escuchar y de enviar audio. A Anthropic solo va texto si pulsas **Sugerir**.
- Si no pulsas **Sugerir**, **Generar brief** ni **Resumir** y el **Anotador IA** está apagado, no se envía nada a
  Anthropic: la transcripción sigue igual.
- **El brief**: no se arma si no pulsas **Generar brief** o **Regenerar** en la Central.
- **Tu Perfil, el objetivo y el contexto de los modos** no se envían por sí solos: van solo dentro de esos pedidos. Para
  que no vayan, deja el objetivo vacío, usa **Borrar mi perfil** (en **Perfil › Tú**) y **Borrar contexto** (en
  **Modos**). Una reunión ya empezada sigue con la copia del contexto que tomó al empezar.
- **Anotador IA** (el interruptor al pie de «Notas de Pista», en la pestaña **Notas**): apagado no hace ninguna llamada
  a Claude, y lo que se dice mientras está apagado no se manda después. Pista recuerda cómo lo dejaste.
- **Salir de Pista** (en el ícono junto al reloj): cierra la app.
- Para borrar tus claves y tus reuniones, borra la carpeta `%APPDATA%\pista`. Los pasos para desinstalar están en el
  [README](README.md#desinstalar).

## Las otras personas de la reunión

Pista escucha también lo que dicen los demás. Avísales que usas un asistente que transcribe la llamada, y revisa las
reglas de tu país o de tu empresa sobre grabar o transcribir conversaciones.

## Instalación

La línea de PowerShell del README baja Pista desde GitHub (la página de Releases de este repositorio) y no envía nada.
Al terminar muestra un resumen de esta política.

## Preguntas

Abre un [issue](https://github.com/lgdecaillet-bit/pista/issues) en este repositorio.

---

## Privacy policy (English summary)

Pista runs on your computer. Plogy operates no server for it and receives no audio, text, keys or usage data.

- **Audio** of each spoken phrase (your microphone and the computer's sound) goes to [Groq](https://groq.com/privacy-policy/)
  for transcription, with your own Groq key, only during a meeting (from ▶ until «Terminar») and not while paused.
- **The latest part of the meeting transcript** (up to about 6,000 characters), and your own notes from the Notas tab
  if you wrote any, go to [Anthropic](https://www.anthropic.com/legal/privacy) so Claude can suggest a reply, with your
  own key, only when you press **Sugerir** (Ctrl+Alt+Enter).
- **Your profile, the meeting's goal and the context of its mode** («Perfil», «Objetivo» and «Modos»), if you wrote
  them, go to Anthropic only inside those same requests (Sugerir, the note-taker and the brief), never on their own.
- **A document in Perfil › Documentos** (the PDF as is; only the text of a Word or text file) goes to Anthropic only
  when you press **Resumir** on it, so Claude writes a short summary that then travels with your profile. Adding a
  document sends nothing. The Windows dialog to pick a file is a normal window and shows in a shared screen; dragging
  the file onto Pista does not open it.
- **The AI note-taker** («Anotador IA», off by default): only if you turn it on, the new lines of the transcript and
  the notes so far go to Anthropic every 90 seconds (or every 12 lines) during the meeting, and once more when it ends.
- **The brief**: only when you press **Generar brief** or **Regenerar** in the Central, a finished meeting (its
  transcript, without part of the middle if it is very long, your notes, Pista's notes, title, date and guests) goes to
  Anthropic so Claude can write a summary. It is never made on its own.
- **Empty keep-alive requests**, with no meeting content, go to Groq and Anthropic during a meeting, while not paused.
- No ads, no analytics, no crash reports. Audio is never saved.
- Stored locally, in `%APPDATA%\pista`: your API keys, encrypted by Windows for your user account; a "welcome seen"
  flag, the note-taker switch and the last settings module you opened; your meetings in `pista.db` (title, the guests
  you add, start and end time, the transcript text, Claude's
  suggestions with their cost, your notes, the note-taker's notes and the latest brief, if you asked for one); and the notes you write before pressing ▶, in
  `borrador-notas.json`, until the meeting starts; each meeting's goal, in `pista.db`; your profile in `perfil.json` and
  a copy of each document you added in the `perfil` folder; the brand of your briefs (Perfil › Marca: logo, colors and
  font) in `perfil.json` and the `perfil` folder too («Borrar mi perfil» erases all of it); the context of each mode in
  `modos.json`, and in `pista.db` a copy of the one each meeting started with («Borrar contexto» does not erase the
  copies of past meetings: they go when the meeting is deleted). The brand never goes to
  Anthropic or anywhere else. Meetings never leave your computer.
- Pista opens with no meeting and hears nothing until you press ▶. Pause with Ctrl+Alt+M or quit the app. Nothing goes
  to Anthropic unless you press Sugerir, Generar brief or Resumir, or turn the note-taker on.
- **The Central** (the sphere of the overlay) lists your meetings, inside the same overlay, so it stays out of a shared
  screen too. There you read and copy each meeting's brief, delete one meeting with its brief (after confirming; not the one in progress) or export it as a `.md` file to
  your Downloads folder, which is not sent anywhere. **Exportar PDF** saves the brief as a PDF page in Downloads, with
  your brand if you set one; Pista makes it on your computer and sends it nowhere. The Windows dialogs to pick a file
  or a color are normal windows and show in a shared screen. To erase all of them, quit Pista and delete
  `%APPDATA%\pista\pista.db`; delete the whole `%APPDATA%\pista` folder to also erase your keys.
