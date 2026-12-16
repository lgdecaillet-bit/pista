// The golden rule of Phase 10c (entry 129 of the bitácora): Consultoría without a context of its mode asks Claude
// exactly what v0.5.0 asked. The texts of v0.5.0 were saved from `main` (b8b5708) in golden-v050.json, before any
// change; the other tests compare each function with itself, so they would not see a change in the requests.
//
// To write the file again (only on purpose, never to make this test pass): PISTA_GOLDEN_WRITE=1 npx vitest run golden
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { EMPTY_PROFILE, type Profile } from '../shared/profile';
import { emptyNotes } from '../shared/notes';
import { briefContext, briefRequest, briefSystemPrompt, type BriefInput } from './brief';
import { notesHistory, notesRequest, notesSystemPrompt, type NoteLine } from './notetaker';
import { systemPrompt } from './prompt';

const FILE = path.join(__dirname, 'golden-v050.json');

const WORK: Profile = {
  ...EMPTY_PROFILE,
  use: 'trabajo',
  name: 'Ana Rojas',
  role: 'Consultora de operaciones',
  company: 'Rumbo Logística',
  offer: 'Diagnóstico de bodega: 2.400 USD.',
  clients: 'Pymes de distribución',
  tone: 'cercano',
  know: 'Nunca prometer fechas sin revisar la agenda.',
  docs: [{ id: 'a', name: 'tarifas.md', kind: 'md', bytes: 40, addedAt: 1, summary: 'Tarifa por hora: 90 USD.', direct: true }],
};
const PERSONAL: Profile = { ...EMPTY_PROFILE, use: 'personal', name: 'Ana', meetings: 'Trámites y citas médicas', tone: 'directo' };

const LINES: NoteLine[] = [
  { id: 1, speaker: 'ellos', text: 'Tenemos tres bodegas y la de Cali va lenta.' },
  { id: 2, speaker: 'yo', text: '¿Desde cuándo pasa?' },
];

const NOTES = (() => {
  const n = emptyNotes();
  n['Situación'] = ['Tres bodegas'];
  n['Próximos pasos'] = ['Yo: mandar propuesta (viernes)'];
  return n;
})();

const MEETING: BriefInput = {
  title: 'Reunión del 15 dic, 11:02',
  startedAt: Date.UTC(2026, 11, 15, 16, 2),
  endedAt: Date.UTC(2026, 11, 15, 16, 47),
  guests: ['Marta'],
  lines: [{ speaker: 'ellos', start: 3, text: 'Hola' }],
  mine: 'Preguntar por Cali',
  ai: '## Situación\n- Tres bodegas',
};

/** The date line depends on the computer's time zone and language: it is the same function before and after. */
const noDate = (s: string) => s.replace(/^Fecha: .*$/m, 'Fecha: (la fecha)');

function texts(): Record<string, string> {
  return {
    'sugerir/sin-nada': systemPrompt(),
    'sugerir/vacio': systemPrompt({}),
    'sugerir/notas': systemPrompt({ notes: 'Precio: 100 USD' }),
    'sugerir/objetivo': systemPrompt({ goal: 'Cerrar la propuesta' }),
    'sugerir/perfil': systemPrompt({ profile: WORK }),
    'sugerir/perfil-vacio': systemPrompt({ profile: EMPTY_PROFILE, notes: 'algo' }),
    'sugerir/todo': systemPrompt({ profile: WORK, goal: 'Cerrar', notes: 'Mis apuntes', files: [{ name: 'a.txt', text: 'Texto' }] }),
    'sugerir/personal': systemPrompt({ profile: PERSONAL, goal: 'Pedir cita' }),
    'anotador/sin-nada': notesSystemPrompt(),
    'anotador/vacio': notesSystemPrompt({}),
    'anotador/objetivo': notesSystemPrompt({ goal: 'Entender el problema' }),
    'anotador/perfil': notesSystemPrompt({ profile: WORK, goal: 'Entender el problema' }),
    'anotador/personal': notesSystemPrompt({ profile: PERSONAL }),
    'anotador/pedido': notesRequest(LINES),
    'anotador/historia-vacia': notesHistory(emptyNotes(), []),
    'anotador/historia': notesHistory(NOTES, LINES),
    'brief/reglas': briefSystemPrompt(),
    'brief/contexto': noDate(briefContext(MEETING)),
    'brief/contexto-objetivo': noDate(briefContext({ ...MEETING, goal: 'Cerrar', mine: '', ai: '', guests: [] })),
    'brief/contexto-perfil': noDate(briefContext({ ...MEETING, goal: 'Cerrar', profile: WORK })),
    'brief/contexto-personal': noDate(briefContext({ ...MEETING, profile: PERSONAL })),
    'brief/pedido': briefRequest('[0:03] Ellos: Hola'),
  };
}

describe('regla de oro (Fase 10c): los pedidos de la v0.5.0, letra por letra', () => {
  if (process.env.PISTA_GOLDEN_WRITE === '1') fs.writeFileSync(FILE, JSON.stringify(texts(), null, 2) + '\n');
  const saved = JSON.parse(fs.readFileSync(FILE, 'utf8')) as Record<string, string>;
  const now = texts();

  it('están todos los casos', () => {
    expect(Object.keys(now).sort()).toEqual(Object.keys(saved).sort());
  });

  for (const key of Object.keys(saved)) {
    it(key, () => expect(now[key]).toBe(saved[key]));
  }
});
