import { describe, expect, it } from 'vitest';
import { echoesOf, isEcho, TimedLine } from './dedupe';

const ellos: TimedLine = { speaker: 'ellos', start: 10, end: 14, text: '¿Cuánto cuesta el paquete completo y qué incluye el soporte?' };

describe('isEcho', () => {
  it('drops my line when it repeats what they said at the same time', () => {
    expect(isEcho({ speaker: 'yo', start: 10.2, end: 14.1, text: 'cuánto cuesta el paquete completo' }, [ellos])).toBe(true);
  });
  it('keeps my line when it says something else', () => {
    expect(isEcho({ speaker: 'yo', start: 10.5, end: 13, text: 'Perfecto, les mando la propuesta el jueves' }, [ellos])).toBe(false);
  });
  it('keeps my line when the same words come much later', () => {
    expect(isEcho({ speaker: 'yo', start: 40, end: 43, text: 'cuánto cuesta el paquete completo' }, [ellos])).toBe(false);
  });
  it('never drops their lines', () => {
    expect(isEcho({ ...ellos }, [ellos])).toBe(false);
  });
});

describe('echoesOf', () => {
  // Real case: my echo of a shorter stretch was transcribed before their longer phrase.
  const mine = { id: 1, speaker: 'yo' as const, start: 26.0, end: 30.8, text: 'A los 21, creo una inteligencia artificial para hacer trampa en entrevistas.' };
  const other = { id: 2, speaker: 'yo' as const, start: 31, end: 33, text: 'Qué interesante, cuéntame más' };
  const late: TimedLine = { speaker: 'ellos', start: 25.6, end: 37.0, text: 'A los 21 creó una inteligencia artificial para hacer trampa en entrevistas. Contó que lo usó con Amazon.' };
  it('finds my lines that were only an echo of a phrase that arrived later', () => {
    expect(echoesOf(late, [mine, other])).toEqual([mine]);
  });
  it('finds nothing for my own phrases', () => {
    expect(echoesOf({ ...mine }, [mine, other])).toEqual([]);
  });
});
