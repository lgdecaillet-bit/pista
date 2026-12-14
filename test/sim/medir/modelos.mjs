const key = process.env.MERLIN_KEY_GROQ;
const r = await fetch('https://api.groq.com/openai/v1/models', { headers: { Authorization: `Bearer ${key}` } });
if (!r.ok) { console.log('ERROR', r.status); process.exit(1); }
const j = await r.json();
for (const m of j.data.sort((a, b) => a.id.localeCompare(b.id))) console.log(m.id, m.owned_by, m.context_window, m.active === false ? '(inactivo)' : '');
