# Política de privacidad de Pista

Última actualización: 14 de diciembre de 2026.

Pista es un programa de código abierto de Plogy que corre en tu computador. Plogy no tiene un servidor para Pista: no
recibe tu audio, tus textos, tus claves ni datos de uso. Todo lo que dice esta página se puede comprobar en el código
de este repositorio.

## Qué sale de tu computador

Pista solo se comunica con dos servicios, y siempre con las claves que pegas en la app.

| Qué se envía | A quién | Cuándo |
|---|---|---|
| El audio de cada frase que se dice en la reunión: tu micrófono («Yo») y el sonido del computador («Ellos») | [Groq](https://groq.com/privacy-policy/), para pasarlo a texto | Mientras Pista escucha. En pausa no se envía nada |
| Lo último que se dijo en la reunión, ya en texto (hasta unos 6.000 caracteres) | [Anthropic](https://www.anthropic.com/legal/privacy), para que Claude escriba qué responder | Solo cuando pulsas **Sugerir** (o <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>Enter</kbd>), si conectaste Claude |
| Pedidos vacíos, sin audio ni texto de la reunión, para mantener abierta la conexión | Groq y Anthropic | Mientras Pista escucha. Solo sirven para que la respuesta llegue más rápido |

Lo que Groq y Anthropic hacen con esos datos lo deciden sus propias políticas, enlazadas en la tabla.

Pista no tiene publicidad ni estadísticas de uso, y no manda informes de errores.

## Qué se guarda en tu computador

- Tus claves de Groq y de Claude, cifradas con Windows para tu cuenta de usuario, en la carpeta `%APPDATA%\pista`.
- Una marca de que ya viste la bienvenida, en la misma carpeta.

Pista no guarda grabaciones ni transcripciones de las reuniones. Lo que se ve en la ventanita se borra al cerrar la app.

## Cómo apagarlo

- **Pausa** (<kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>M</kbd>, o clic derecho en el ícono junto al reloj): deja de escuchar
  y de enviar audio. A Anthropic solo va texto si pulsas **Sugerir**.
- Si no pulsas **Sugerir**, no se envía nada a Anthropic: la transcripción sigue igual.
- **Salir de Pista** (en el ícono junto al reloj): cierra la app.
- Para borrar tus claves, borra la carpeta `%APPDATA%\pista`. Los pasos para desinstalar están en el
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
  for transcription, with your own Groq key, only while Pista is listening (not paused).
- **The latest part of the meeting transcript** (up to about 6,000 characters) goes to
  [Anthropic](https://www.anthropic.com/legal/privacy) so Claude can suggest a reply, with your own key, only when you
  press **Sugerir** (Ctrl+Alt+Enter).
- **Empty keep-alive requests**, with no meeting content, go to Groq and Anthropic while listening.
- No ads, no analytics, no crash reports. Recordings and transcripts are not saved to disk.
- Stored locally: your API keys, encrypted by Windows for your user account, and a "welcome seen" flag, in `%APPDATA%\pista`.
- Turn it off with Pause (Ctrl+Alt+M) or by quitting the app. Nothing goes to Anthropic unless you press Sugerir. Delete `%APPDATA%\pista` to erase
  your keys.
