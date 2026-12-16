import { describe, expect, it } from 'vitest';
import { CONSULTING_SECTIONS, countNotes, emptyNotes, formatNotes, mergeNotes, parseNotes } from './notes';

describe('notas de Pista', () => {
  it('lee los títulos aunque vengan en negrita, con dos puntos o sin tildes, y los puntos con viñetas o números', () => {
    const { notes, found } = parseNotes(
      [
        '**Situación:**',
        '- Distribuidora en crecimiento.',
        '## Dolores',
        '* Atrasos desde marzo.',
        '• Pedidos armados en Excel.',
        'Datos:',
        '1. 180 pedidos al día.',
        '# Proximos pasos',
        '- **Visita a bodega.**',
      ].join('\n'),
    );
    expect(notes['Situación']).toEqual(['Distribuidora en crecimiento.']);
    expect(notes['Dolores']).toEqual(['Atrasos desde marzo.', 'Pedidos armados en Excel.']);
    expect(notes['Datos']).toEqual(['180 pedidos al día.']);
    expect(notes['Próximos pasos']).toEqual(['Visita a bodega.']);
    expect([...found]).toEqual(['Situación', 'Dolores', 'Datos', 'Próximos pasos']);
  });

  it('una sección escrita vacía («- Nada») no tiene puntos, y se repiten puntos una sola vez', () => {
    const { notes, found } = parseNotes('## Hipótesis\n- (nada)\n## Datos\n- 4 personas por turno.\n- 4 personas por turno');
    expect(found.has('Hipótesis')).toBe(true);
    expect(notes['Hipótesis']).toEqual([]);
    expect(notes['Datos']).toEqual(['4 personas por turno.']);
  });

  it('la explicación de una sección copiada como punto se deja afuera (pasó en la corrida de la Fase 8)', () => {
    const { notes } = parseNotes(
      '## Situación\n- quiénes son, qué hacen y el contexto del problema.\n- Ellos manejan un presupuesto trimestral.\n' +
        '## Datos\n- Cifras, fechas, plazos, nombres, cargos y herramientas que se dijeron\n- Presupuesto: 50 millones.',
    );
    expect(notes['Situación']).toEqual(['Ellos manejan un presupuesto trimestral.']);
    expect(notes['Datos']).toEqual(['Presupuesto: 50 millones.']);
  });

  it('un título con su primer punto en la misma línea también vale, pero no un punto que empieza con un título', () => {
    const { notes, found } = parseNotes(
      ['```', 'Situación: distribuidora en crecimiento.', '**Dolores:** atrasos desde marzo.', '- Datos: no es título.', '```'].join('\n'),
    );
    expect([...found]).toEqual(['Situación', 'Dolores']);
    expect(notes['Situación']).toEqual(['distribuidora en crecimiento.']);
    expect(notes['Dolores']).toEqual(['atrasos desde marzo.', 'Datos: no es título.']);
  });

  it('lo que va fuera de una sección conocida se deja afuera', () => {
    const { notes } = parseNotes('Aquí van las notas:\n- suelto\n## Resumen\n- otro suelto\n## Datos\n- uno');
    expect(countNotes(notes)).toBe(1);
  });

  it('se guardan con los seis títulos en orden y se leen igual', () => {
    const notes = emptyNotes();
    notes['Dolores'] = ['Atrasos.'];
    notes['Próximos pasos'] = ['Mandar la planilla (viernes).'];
    const text = formatNotes(notes, CONSULTING_SECTIONS);
    expect(text.split('\n').filter((l) => l.startsWith('## '))).toEqual(CONSULTING_SECTIONS.map((s) => `## ${s}`));
    expect(parseNotes(text).notes).toEqual(notes);
  });

  it('unir: una respuesta sin ninguna sección no sirve', () => {
    expect(mergeNotes(emptyNotes(), 'No hay nada que anotar.', false, CONSULTING_SECTIONS)).toBeNull();
  });
});
