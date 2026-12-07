# NOTAS: decisiones para después

Lo que no entra en el núcleo (oír, transcribir, sugerir) queda escrito aquí para no perderlo. Se decide cuando el núcleo funcione. Sin orden de prioridad.

## Producto

- **Agente de instalación.** Guía al instalar: ayuda a sacar la clave de Groq, pide los permisos de audio y pantalla, prueba que se oyen los dos canales y explica los errores.
- **Modos con plantillas.** Ventas, entrevistas, soporte, clínico: cada uno con sus instrucciones y señales propias.
- **Leer la pantalla.** Capturar lo que se ve (una pregunta de código, un documento) y preguntar sobre eso.
- **Separar a varias personas.** Hoy «Ellos» son todos los demás; con diarización se distingue a cada uno.
- **Mandar el resumen al CRM de Plogy.** Compromisos y siguiente paso directo al contacto.
- **Transcripción sin internet.** Descartada por ahora (7 dic 2026): Luciano no quiere modelos locales. En este equipo whisper.cpp con tarjeta gráfica lo bloquea Smart App Control; WebGPU dentro de Electron sí arrancaba (ver docs/fase0-resultados.md).
- **Versión para equipos.** Compartir contexto entre vendedores. Rompería «sin servidor», así que va aparte.

## Plataformas

- **Fase de Mac.** Audio del sistema con ScreenCaptureKit, permiso de grabación de pantalla explicado antes de pedirlo, firma de Apple (99 USD al año). Probar la invisibilidad en macOS 15: hay reportes de capturas nuevas que muestran ventanas marcadas como no compartibles.
- **Linux.** Después de Windows y Mac.
- **Tauri.** Pasar de Electron a Tauri para un instalador de unos 15 MB cuando el núcleo esté estable. Se descartó para empezar (7 dic 2026) porque en el equipo de desarrollo Smart App Control está activo y no hay Rust ni herramientas de compilación de Microsoft.

## Distribución

- **Licencia final.** MIT o Apache 2.0 (PATCH usa MIT), y cuándo hacer público el repo.
- **Actualizaciones automáticas** firmadas.
