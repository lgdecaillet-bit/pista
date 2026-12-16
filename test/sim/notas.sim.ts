// The context of a mode in the notetaker (Phase 10c, entry 129): it says what to look for, but the notes keep only
// what was said. The same meeting is noted several times by the real Claude, in each mode, with and without the
// context, and the report tells if words of the context that nobody said reached the notes. It does not use Groq.
// Run it with:
//   $env:MEDIR_RESULTADO='…\resultado.json'; $env:MEDIR_CONTEXTO='…\contexto.txt'; $env:MEDIR_FUERA='palabra|otra'
//   scripts\con-claves.ps1 npx vitest run --config vitest.sim.config.ts test/sim/notas.sim.ts
// MEDIR_RESULTADO is a test/fixtures/resultado.json from «npm run test:audio» (its lines are the meeting, its goal the
// goal); MEDIR_CONTEXTO is a text file with filler context; MEDIR_FUERA lists, separated by «|», words of that context
// that nobody said in the meeting. MEDIR_VUELTAS (default 2) is how many times each case is noted; MEDIR_SALIDA, if
// set, is where the report is written.
import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { anthropicBrain } from '../../src/brain/anthropic';
import { Notetaker, type NotesContext } from '../../src/brain/notetaker';
import { plainText } from '../../src/shared/brief';
import { cleanModeContext } from '../../src/shared/modes';
import { emptyNotes } from '../../src/shared/notes';

test('el contexto del modo no se anota si nadie lo dijo', async () => {
  const key = process.env.PISTA_KEY_CLAUDE ?? process.env.PISTA_KEY_ANTHROPIC;
  expect(key, 'falta la clave de Claude (usa scripts\\con-claves.ps1)').toBeTruthy();
  const run = JSON.parse(readFileSync(process.env.MEDIR_RESULTADO ?? '', 'utf8'));
  const lines = (run.lines as { speaker: 'yo' | 'ellos'; text: string }[]) ?? [];
  expect(lines.length).toBeGreaterThan(0);
  const modeContext = cleanModeContext(readFileSync(process.env.MEDIR_CONTEXTO ?? '', 'utf8'));
  const outside = (process.env.MEDIR_FUERA ?? '').split('|').map((w) => w.trim()).filter(Boolean);
  const rounds = Number(process.env.MEDIR_VUELTAS ?? 2);
  const goal = run.objetivo ?? '';
  const cases: { name: string; ctx: NotesContext }[] = [
    { name: 'General sin contexto', ctx: { mode: 'general', goal } },
    { name: 'General con contexto', ctx: { mode: 'general', goal, modeContext } },
    { name: 'Consultoría con contexto', ctx: { mode: 'consultoria', goal, modeContext } },
  ];
  const has = (text: string, what: string) => ` ${plainText(text)} `.includes(` ${plainText(what)} `);
  const out: Record<string, { notas: string; delContexto: string[]; usd: number }[]> = {};
  for (const c of cases) out[c.name] = [];
  for (let r = 0; r < rounds; r++)
    for (const c of cases) {
      let text = '';
      const taker = new Notetaker(anthropicBrain(key!), { onNotes: (_id, _n, t) => (text = t) }, { checkEveryMs: 0, everyLines: 1000 });
      taker.setOn(true);
      taker.start(1, emptyNotes(), c.ctx);
      lines.forEach((l, i) => taker.add({ id: i + 1, speaker: l.speaker, text: l.text }));
      await taker.finish(90_000);
      out[c.name].push({ notas: text, delContexto: outside.filter((w) => has(text, w)), usd: +taker.costUsd.toFixed(5) });
    }
  const report = { vueltas: rounds, contextoCaracteres: modeContext.length, ...out };
  console.log(JSON.stringify(report, null, 2));
  if (process.env.MEDIR_SALIDA) writeFileSync(process.env.MEDIR_SALIDA, JSON.stringify(report, null, 2));
}, 600_000);
