import { describe, expect, it } from 'vitest';
import { EMPTY_PROFILE } from '../shared/profile';
import { historyBlock, parseSuggestion, systemPrompt } from './prompt';

describe('parseSuggestion', () => {
  it('splits the question from the answer', () => {
    const raw = 'Pregunta: ¿Pueden integrarlo con HubSpot?\nCon HubSpot ___.\n- ¿Qué usan hoy para WhatsApp?';
    expect(parseSuggestion(raw, true)).toEqual({
      question: '¿Pueden integrarlo con HubSpot?',
      text: 'Con HubSpot ___.\n- ¿Qué usan hoy para WhatsApp?',
    });
  });

  it('«Pregunta: —» means they asked nothing', () => {
    expect(parseSuggestion('Pregunta: —\n¿Qué es lo más urgente para ustedes?', true)).toEqual({
      question: '',
      text: '¿Qué es lo más urgente para ustedes?',
    });
    expect(parseSuggestion('Pregunta: -\nSigamos.', true).question).toBe('');
  });

  it('while the text arrives: nothing until the question line is complete', () => {
    const full = 'Pregunta: Qué incluye el soporte\nIncluye soporte por correo.';
    const seen = Array.from({ length: full.length + 1 }, (_, i) => parseSuggestion(full.slice(0, i)));
    const cut = full.indexOf('\n');
    for (let i = 0; i <= cut; i++) expect(seen[i]).toEqual({ question: null, text: '' });
    expect(seen[cut + 1]).toEqual({ question: 'Qué incluye el soporte', text: '' });
    expect(seen[cut + 9]).toEqual({ question: 'Qué incluye el soporte', text: 'Incluye' });
    expect(seen.at(-1)).toEqual({ question: 'Qué incluye el soporte', text: 'Incluye soporte por correo.' });
  });

  it('the label may come in pieces, with quotes or bold', () => {
    expect(parseSuggestion('Preg')).toEqual({ question: null, text: '' });
    expect(parseSuggestion('**Pregunta:** «Cuánto cuesta»\nCuesta ___.', true)).toEqual({ question: 'Cuánto cuesta', text: 'Cuesta ___.' });
    expect(parseSuggestion('Question: How much is it?\nIt is ___.', true).question).toBe('How much is it?');
  });

  it('if the AI skips the label, everything is the answer', () => {
    expect(parseSuggestion('El paquete cuesta ___.')).toEqual({ question: '', text: 'El paquete cuesta ___.' });
    expect(parseSuggestion('Perfecto, lo vemos.\n- Te envío ___', true)).toEqual({ question: '', text: 'Perfecto, lo vemos.\n- Te envío ___' });
  });

  it('a complete text with only the question line has an empty answer', () => {
    expect(parseSuggestion('Pregunta: Cuánto cuesta', true)).toEqual({ question: 'Cuánto cuesta', text: '' });
  });
});

describe('prompt', () => {
  it('asks always for a suggestion, with the question first, and no verdicts', () => {
    const p = systemPrompt();
    expect(p).toContain('Pregunta:');
    expect(p).toContain('___');
    expect(p).not.toMatch(/IGUAL|NUEVA/);
  });

  it('keeps the context the user loaded', () => {
    expect(systemPrompt({ notes: 'Precio: 100 USD' })).toContain('Precio: 100 USD');
  });

  it('«Mis notas» solas entran como contexto, sin quitar el aviso de que no sabe nada más de «Yo»', () => {
    const p = systemPrompt({ notes: '— Carla es la que decide' });
    expect(p).toContain('Notas de «Yo»:\n— Carla es la que decide');
    expect(p).toContain('no sabes nada de «Yo» ni de su empresa más allá de lo que se diga en la reunión o esté en esas notas');
    expect(p).not.toContain('no cargó nada');
    // Without notes, the same text as before Phase 7.
    expect(systemPrompt({ notes: '   ' })).toBe(systemPrompt());
    expect(systemPrompt()).toContain('«Yo» no cargó nada. Guíate solo por la conversación.\nEso significa que no sabes nada');
  });

  it('con perfil: va el perfil, sus reglas y el tono; sin perfil escrito, el mismo texto de antes', () => {
    const profile = { ...EMPTY_PROFILE, name: 'Ana Rojas', company: 'Rumbo Logística', offer: 'Diagnóstico en 3 semanas.', tone: 'directo' as const };
    const p = systemPrompt({ profile, goal: 'Cerrar la visita a bodega' });
    expect(p).toContain('Perfil de «Yo» (lo escribió en Pista):\nNombre: Ana Rojas');
    expect(p).toContain('Lo que «Yo» quiere lograr: Cerrar la visita a bodega');
    expect(p).toContain('Lo que dice el perfil de «Yo» es cierto');
    expect(p).toContain('«___»');
    expect(p).toContain('Tono de las sugerencias: directo');
    expect(p.indexOf('Perfil de «Yo»')).toBeLessThan(p.indexOf('Lo que «Yo» quiere lograr'));
    // Nothing written: the prompt does not change.
    expect(systemPrompt({ profile: { ...EMPTY_PROFILE, tone: 'formal' } })).toBe(systemPrompt());
    expect(systemPrompt({ profile: EMPTY_PROFILE, notes: 'x' })).toBe(systemPrompt({ notes: 'x' }));
  });

  it('con «Personal» no le hace vender ni hablar de una empresa', () => {
    const p = systemPrompt({ profile: { ...EMPTY_PROFILE, use: 'personal', name: 'Ana', meetings: 'Trámites' } });
    expect(p).toContain('no habla en nombre de una empresa');
    expect(p).not.toContain('ni de su empresa');
  });

  it('says when nobody spoke yet', () => {
    expect(historyBlock([])).toMatch(/acaba de empezar/);
    expect(historyBlock([{ speaker: 'yo', text: 'Hola' }])).toBe('Conversación hasta ahora:\nYo: Hola');
  });
});
