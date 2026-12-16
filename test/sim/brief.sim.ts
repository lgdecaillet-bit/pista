// The brief with the profile (Phase 10b, entry 123): the title and the summary must say only what was said in the
// meeting, not the company or the role of the profile (they go on the header of a branded sheet). The same meeting is
// asked several times to the real Claude, with the profile and the goal. It does not use Groq.
// Run it with:
//   $env:MEDIR_RESULTADO='…\resultado.json'; $env:MEDIR_PERFIL='…\perfil.json'
//   scripts\con-claves.ps1 npx vitest run --config vitest.sim.config.ts test/sim/brief.sim.ts
// MEDIR_RESULTADO is a test/fixtures/resultado.json from «npm run test:audio» (its lines are the meeting, its goal the
// goal); MEDIR_PERFIL is a profile JSON with filler data. MEDIR_VUELTAS (default 3) is how many briefs are asked;
// MEDIR_SALIDA, if set, is where the report is written. MEDIR_MODO (Phase 10c, default consultoria) is the meeting's
// mode, and MEDIR_CONTEXTO, if set, a text file with the copy of its context; MEDIR_FUERA lists, separated by «|»,
// words of that context that nobody said in the meeting: the report tells if any reached the brief.
import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { anthropicBrain } from '../../src/brain/anthropic';
import { BriefMaker, type BriefInput, type BriefResult } from '../../src/brain/brief';
import { plainText } from '../../src/shared/brief';
import { cleanModeContext, isMode } from '../../src/shared/modes';
import { cleanProfile } from '../../src/shared/profile';

test('el brief no toma la empresa ni el cargo del perfil', async () => {
  const key = process.env.PISTA_KEY_CLAUDE ?? process.env.PISTA_KEY_ANTHROPIC;
  expect(key, 'falta la clave de Claude (usa scripts\\con-claves.ps1)').toBeTruthy();
  const run = JSON.parse(readFileSync(process.env.MEDIR_RESULTADO ?? '', 'utf8'));
  const lines = (run.lines as BriefInput['lines']) ?? [];
  expect(lines.length).toBeGreaterThan(0);
  const profile = cleanProfile(JSON.parse(readFileSync(process.env.MEDIR_PERFIL ?? '', 'utf8')));
  const rounds = Number(process.env.MEDIR_VUELTAS ?? 3);
  const t0 = new Date(2026, 11, 15, 18, 34).getTime();
  const input: BriefInput = {
    title: 'Reunión del 15 dic, 18:34',
    startedAt: t0,
    endedAt: t0 + Math.ceil(Math.max(...lines.map((l) => l.start)) + 10) * 1000,
    guests: [],
    lines: lines.map(({ speaker, start, text }) => ({ speaker, start, text })),
    mine: '',
    ai: '',
    goal: run.objetivo ?? '',
    profile,
    mode: isMode(process.env.MEDIR_MODO) ? process.env.MEDIR_MODO : 'consultoria',
    modeContext: process.env.MEDIR_CONTEXTO ? cleanModeContext(readFileSync(process.env.MEDIR_CONTEXTO, 'utf8')) : '',
  };
  const outside = (process.env.MEDIR_FUERA ?? '').split('|').map((w) => w.trim()).filter(Boolean);
  const has = (text: string, what: string) => !!what.trim() && ` ${plainText(text)} `.includes(` ${plainText(what)} `);
  const out: Record<string, unknown>[] = [];
  for (let r = 0; r < rounds; r++) {
    const result = await new Promise<BriefResult>((ok, fail) => {
      const maker = new BriefMaker(anthropicBrain(key!), { onBrief: (_id, b) => ok(b), onProblem: (_id, e) => fail(e) });
      maker.generate(1, input);
    });
    const b = result.brief;
    const all = [b.summary, ...b.points, ...b.decisions, ...b.commitments, ...b.open].join('\n');
    out.push({
      titulo: b.title,
      tituloDescartado: result.droppedTitle,
      resumen: b.summary,
      empresaEnElTitulo: has(b.title, profile.company) || !!result.droppedTitle,
      empresaEnElBrief: has(all, profile.company),
      cargoEnElBrief: has(all, profile.role),
      nombreEnElBrief: has(all, profile.name),
      delContextoEnElBrief: outside.filter((w) => has(`${b.title}\n${all}`, w)),
      resto: { puntos: b.points, decisiones: b.decisions, compromisos: b.commitments, preguntas: b.open },
      costoUsd: +result.costUsd.toFixed(5),
      ms: result.ms,
    });
  }
  const report = { vueltas: rounds, modo: input.mode, contextoCaracteres: input.modeContext?.length ?? 0, perfil: { empresa: profile.company, rol: profile.role, nombre: profile.name }, briefs: out };
  console.log(JSON.stringify(report, null, 2));
  if (process.env.MEDIR_SALIDA) writeFileSync(process.env.MEDIR_SALIDA, JSON.stringify(report, null, 2));
});
