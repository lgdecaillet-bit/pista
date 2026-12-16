// What the profile and the goal cost each «Sugerir» (Phase 10a): the same conversation, asked with and without them,
// against the real Claude. It does not use Groq, so it can be run when Groq's free limit is used up.
// Run it with:
//   $env:MEDIR_RESULTADO='…\resultado.json'; $env:MEDIR_PERFIL='…\perfil.json'
//   scripts\con-claves.ps1 npx vitest run --config vitest.sim.config.ts test/sim/perfil.sim.ts
// MEDIR_RESULTADO is a test/fixtures/resultado.json from «npm run test:audio» (its lines are the conversation);
// MEDIR_PERFIL is a profile JSON with filler data. MEDIR_VUELTAS (default 3) is how many times each case is asked;
// MEDIR_SALIDA, if set, is where the report is written. MEDIR_CONTEXTO (Phase 10c), if set, is a text file with the
// context of a mode: a third case asks with the profile, the goal and that context, in MEDIR_MODO (default general).
import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { anthropicBrain } from '../../src/brain/anthropic';
import { Asker } from '../../src/brain/ask';
import type { MeetingContext, Turn } from '../../src/brain/prompt';
import { cleanModeContext, isMode } from '../../src/shared/modes';
import { cleanProfile, profileChars } from '../../src/shared/profile';

interface Line {
  speaker: Turn['speaker'];
  end: number;
  text: string;
}

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

test('el perfil y el objetivo en cada Sugerir', async () => {
  const key = process.env.PISTA_KEY_CLAUDE ?? process.env.PISTA_KEY_ANTHROPIC;
  expect(key, 'falta la clave de Claude (usa scripts\\con-claves.ps1)').toBeTruthy();
  const lines = (JSON.parse(readFileSync(process.env.MEDIR_RESULTADO ?? '', 'utf8')).lines as Line[]) ?? [];
  expect(lines.length).toBeGreaterThan(0);
  const profile = cleanProfile(JSON.parse(readFileSync(process.env.MEDIR_PERFIL ?? '', 'utf8')));
  const rounds = Number(process.env.MEDIR_VUELTAS ?? 3);
  const cases: { name: string; ctx: MeetingContext }[] = [
    { name: 'sin perfil', ctx: {} },
    { name: 'con perfil y objetivo', ctx: { profile, goal: 'Saber su presupuesto real y dejar agendada la propuesta' } },
  ];
  const modeContext = process.env.MEDIR_CONTEXTO ? cleanModeContext(readFileSync(process.env.MEDIR_CONTEXTO, 'utf8')) : '';
  const mode = isMode(process.env.MEDIR_MODO) ? process.env.MEDIR_MODO : 'general';
  if (modeContext)
    cases.push({ name: `con perfil, objetivo y contexto del modo ${mode}`, ctx: { ...cases[1].ctx, mode, modeContext } });
  const at = [12, 30, 48];
  type Out = { ms: number[]; input: number[]; cached: number[]; write: number[]; output: number[]; usd: number[]; texts: string[] };
  const out: Record<string, Out> = {};
  for (const c of cases) out[c.name] = { ms: [], input: [], cached: [], write: [], output: [], usd: [], texts: [] };
  const brain = anthropicBrain(key!);
  for (let r = 0; r < rounds; r++)
    for (const c of r % 2 ? [...cases].reverse() : cases)
      for (const t of at) {
        const asker = new Asker(brain, { onSuggestion: () => {}, onList: () => {} });
        const history: Turn[] = lines.filter((l) => l.end <= t).map((l) => ({ speaker: l.speaker, text: l.text }));
        const s = await asker.ask(history, c.ctx);
        const u = asker.stats.usage;
        const o = out[c.name];
        o.ms.push(s?.ms ?? NaN);
        o.input.push(u.input);
        o.cached.push(u.cachedInput);
        o.write.push(u.cacheWrite);
        o.output.push(u.output);
        o.usd.push(asker.costUsd);
        if (r === rounds - 1) o.texts.push(`a los ${t} s: «${s?.question ?? ''}» → ${s?.text ?? s?.error ?? ''}`);
      }
  const report = Object.fromEntries(
    Object.entries(out).map(([name, o]) => [
      name,
      {
        pedidos: o.ms.length,
        visibleMsMediana: median(o.ms),
        visibleMs: o.ms,
        tokensEntradaMediana: median(o.input.map((x, i) => x + o.cached[i] + o.write[i])),
        tokensEnCacheMediana: median(o.cached),
        tokensEscritosEnCache: o.write.reduce((a, b) => a + b, 0),
        tokensSalidaMediana: median(o.output),
        usdMediana: median(o.usd),
        ultimaVuelta: o.texts,
      },
    ]),
  );
  const text = JSON.stringify({ perfilCaracteres: profileChars(profile), contextoCaracteres: modeContext.length, vueltas: rounds, ...report }, null, 2);
  if (process.env.MEDIR_SALIDA) writeFileSync(process.env.MEDIR_SALIDA, text);
  console.log(text);
});
