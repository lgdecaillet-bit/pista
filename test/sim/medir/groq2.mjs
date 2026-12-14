const key = process.env.MERLIN_KEY_GROQ;
const system = 'Eres Merlin, un copiloto que le sopla a una persona qué decir durante una reunión en vivo. «Yo» es la persona a la que ayudas; «Ellos» son los demás. Escribe lo que «Yo» debería decir ahora: una línea directa de máximo 20 palabras y hasta dos apoyos cortos que empiecen con «- ». Si falta un dato concreto, deja un hueco «___». Nada más.';
const user = 'Conversación hasta ahora:\nYo: Hola, gracias por recibirnos hoy, queríamos mostrarles cómo funciona la plataforma.\nEllos: El presupuesto para este trimestre ronda los cincuenta millones de pesos.\n\nLo último de Ellos (pueden seguir hablando): «¿Cuánto cuesta el paquete completo y qué incluye el soporte?»\n\nLo que debería decir Yo:';
async function once(model, extra) {
  const t0 = performance.now(); let first = 0, text = '', usage = null, headers = null;
  const r = await fetch('https://api.groq.com/openai/v1/chat/completions', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ model, stream: true, stream_options: { include_usage: true }, max_completion_tokens: 600, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], ...extra }) });
  if (!r.ok) { console.log(model, 'ERROR', r.status, (await r.text()).slice(0, 300)); return null; }
  headers = Object.fromEntries([...r.headers].filter(([k]) => k.startsWith('x-ratelimit-limit') || k.startsWith('x-ratelimit-remaining')));
  const dec = new TextDecoder(); let buf = '';
  for await (const b of r.body) { buf += dec.decode(b, { stream: true }); let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!line.startsWith('data:')) continue; const d = line.slice(5).trim(); if (d === '[DONE]' || !d) continue; const c = JSON.parse(d); const t = c.choices?.[0]?.delta?.content; if (t) { if (!first) first = performance.now() - t0; text += t; } usage = c.usage ?? c.x_groq?.usage ?? usage; } }
  console.log(`${model}: primera palabra ${Math.round(first)} ms, completa ${Math.round(performance.now() - t0)} ms, entrada ${usage?.prompt_tokens}, salida ${usage?.completion_tokens}`);
  return { text, headers };
}
for (const [model, extra] of [['openai/gpt-oss-120b', { reasoning_effort: 'low', include_reasoning: false }], ['openai/gpt-oss-20b', { reasoning_effort: 'low', include_reasoning: false }], ['qwen/qwen3.8-27b', {}], ['qwen/qwen3.8-27b', { reasoning_effort: 'none' }]]) {
  let last = null;
  for (let i = 0; i < 4; i++) { const r = await once(model, extra); if (!r) break; last = r; }
  if (last) { console.log('  →', last.text.replace(/\n/g, ' / ').slice(0, 400)); console.log('  límites', JSON.stringify(last.headers)); }
}
