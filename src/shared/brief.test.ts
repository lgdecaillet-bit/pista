import { describe, expect, it } from 'vitest';
import { briefMarkdown, emptyBrief, formatBrief, parseBrief, participantOffers, sameName, titleOffer } from './brief';

const CLEAN = `## Título sugerido
Diagnóstico de inventario con Bodega Norte

## Participantes
- Carla Méndez
- Pablo

## Resumen
Bodega Norte quiere dejar el Excel del inventario.
Se acordó partir por un diagnóstico de cuatro semanas.

## Puntos clave
- Cotizan unos 25 proyectos al mes.
- No saben qué proyectos dejan pérdida.

## Decisiones
- Partir por un diagnóstico de cuatro semanas.

## Compromisos
- Carla Méndez: mandar las cotizaciones del último semestre (el viernes)
- Tú: propuesta de alcance (___)

## Preguntas abiertas
- ¿Quién aprueba el presupuesto?`;

describe('parseBrief', () => {
  it('lee las siete secciones, con el resumen en un solo párrafo', () => {
    const { brief, found } = parseBrief(CLEAN);
    expect(found.size).toBe(7);
    expect(brief).toEqual({
      title: 'Diagnóstico de inventario con Bodega Norte',
      participants: ['Carla Méndez', 'Pablo'],
      summary: 'Bodega Norte quiere dejar el Excel del inventario. Se acordó partir por un diagnóstico de cuatro semanas.',
      points: ['Cotizan unos 25 proyectos al mes.', 'No saben qué proyectos dejan pérdida.'],
      decisions: ['Partir por un diagnóstico de cuatro semanas.'],
      commitments: ['Carla Méndez: mandar las cotizaciones del último semestre (el viernes)', 'Tú: propuesta de alcance (___)'],
      open: ['¿Quién aprueba el presupuesto?'],
    });
  });

  it('acepta títulos en negrita, con dos puntos, sin tildes o con el texto en la misma línea', () => {
    const messy = [
      'Aquí tienes el brief:',
      '**Titulo sugerido:** «Seguimiento con Clínica Vida».',
      '**Participantes:** Andrea Soto, Luis y Marta',
      'RESUMEN:',
      '- Aprobaron la propuesta.',
      '- El plazo es el problema.',
      '# Puntos clave',
      '* Firman este mes si son cuatro semanas.',
      'Decisiones: Ninguna.',
      '### Compromisos',
      '1. Tú: ver si se llega a cuatro semanas (jueves)',
      'Preguntas abiertas:',
      '- ¿Qué sale del alcance?',
      '## Otra cosa que inventó',
      '- esto no va a ninguna parte',
    ].join('\n');
    const { brief, found } = parseBrief(messy);
    expect(found.size).toBe(7);
    expect(brief.title).toBe('Seguimiento con Clínica Vida');
    expect(brief.participants).toEqual(['Andrea Soto', 'Luis', 'Marta']);
    expect(brief.summary).toBe('Aprobaron la propuesta. El plazo es el problema.');
    expect(brief.points).toEqual(['Firman este mes si son cuatro semanas.']);
    expect(brief.decisions).toEqual([]);
    expect(brief.commitments).toEqual(['Tú: ver si se llega a cuatro semanas (jueves)']);
    expect(brief.open).toEqual(['¿Qué sale del alcance?']);
  });

  it('un compromiso con dos puntos no se confunde con un título', () => {
    const { brief } = parseBrief('## Compromisos\nCarla: mandar el Excel (viernes)\n- Pablo: revisar los filtros');
    expect(brief.commitments).toEqual(['Carla: mandar el Excel (viernes)', 'Pablo: revisar los filtros']);
  });

  it('quita repetidos, vacíos y el cargo entre paréntesis de los participantes', () => {
    const { brief } = parseBrief('## Participantes\n- Carla Méndez (gerenta)\n- carla mendez\n- (nadie más)\n- Ninguno\n## Puntos clave\n- Uno\n- Uno');
    expect(brief.participants).toEqual(['Carla Méndez']);
    expect(brief.points).toEqual(['Uno']);
  });

  it('«Ellos», «Yo» o «el cliente» no son participantes, aunque la IA los ponga', () => {
    // In the Phase 9 test, Haiku listed «Ellos» as the only participant.
    const { brief } = parseBrief('## Participantes\n- Ellos\n- Yo\n- Tú\n- El cliente\n- Carla');
    expect(brief.participants).toEqual(['Carla']);
  });

  it('«Ninguna decisión registrada» deja la sección vacía; «No hay presupuesto» es un punto', () => {
    // Haiku wrote the first one in the Phase 9 test.
    const { brief } = parseBrief(
      '## Puntos clave\n- No hay presupuesto aprobado para el primer trimestre.\n## Decisiones\n- Ninguna decisión registrada.\n- No se tomaron decisiones en esta reunión.\n## Compromisos\n- No hubo compromisos.\n## Preguntas abiertas\n- Sin preguntas abiertas.',
    );
    expect(brief.points).toEqual(['No hay presupuesto aprobado para el primer trimestre.']);
    expect(brief.decisions).toEqual([]);
    expect(brief.commitments).toEqual([]);
    expect(brief.open).toEqual([]);
  });

  it('una respuesta sin secciones no trae nada', () => {
    const { found, brief } = parseBrief('Lo siento, no puedo ayudar con eso.');
    expect(found.size).toBe(0);
    expect(brief).toEqual(emptyBrief());
  });
});

describe('formatBrief y briefMarkdown', () => {
  it('lo guardado se vuelve a leer igual', () => {
    const { brief } = parseBrief(CLEAN);
    const kept = formatBrief(brief);
    expect(parseBrief(kept).brief).toEqual(brief);
    expect(kept.startsWith('## Título sugerido\nDiagnóstico de inventario con Bodega Norte\n\n## Participantes\n- Carla Méndez')).toBe(true);
  });

  it('la hoja trae solo el resumen y las cuatro listas, y dice lo que no salió', () => {
    const b = { ...parseBrief(CLEAN).brief, decisions: [] };
    const md = briefMarkdown(b, 2, { title: 'Bodega Norte', when: 'lunes 14 dic 2026 · 11:02–11:05 · 3 min' });
    expect(md.split('\n').slice(0, 8)).toEqual([
      '# Bodega Norte',
      '',
      'lunes 14 dic 2026 · 11:02–11:05 · 3 min',
      '',
      '## Resumen',
      '',
      'Bodega Norte quiere dejar el Excel del inventario. Se acordó partir por un diagnóstico de cuatro semanas.',
      '',
    ]);
    expect(md).toContain('## Decisiones\n\n_No salió en la reunión._');
    expect(md).toContain('## Compromisos\n\n- Carla Méndez: mandar las cotizaciones del último semestre (el viernes)\n- Tú: propuesta de alcance (___)');
    expect(md).not.toContain('Participantes');
    expect(md).not.toContain('Título sugerido');
  });
});

describe('lo que el brief ofrece', () => {
  it('«Carla» y «Carla Méndez» son la misma persona; «Carla» y «Carlos», no', () => {
    expect(sameName('Carla', 'Carla Méndez')).toBe(true);
    expect(sameName('carla mendez', 'Carla Méndez')).toBe(true);
    expect(sameName('Carla', 'Carlos')).toBe(false);
    expect(sameName('', 'Carla')).toBe(false);
  });

  it('ofrece como invitados solo a quienes no están', () => {
    expect(participantOffers(['Carla Méndez', 'Pablo', 'Andrea Soto'], ['Carla', 'andrea soto'])).toEqual(['Pablo']);
    expect(participantOffers([], ['Ana'])).toEqual([]);
  });

  it('ofrece el título solo si es otro', () => {
    expect(titleOffer('«Diagnóstico con Bodega Norte».', 'Reunión del 14 dic, 11:02')).toBe('Diagnóstico con Bodega Norte');
    expect(titleOffer('Diagnóstico con Bodega Norte', 'diagnostico con bodega norte')).toBeNull();
    expect(titleOffer('', 'Reunión del 14 dic, 11:02')).toBeNull();
  });
});
