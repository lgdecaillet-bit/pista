import { describe, expect, it } from 'vitest';
import { cleanTranscript } from './filters';

describe('cleanTranscript', () => {
  it('drops subtitle hallucinations', () => {
    expect(cleanTranscript('Subtítulos realizados por la comunidad de Amara.org')).toBe('');
    expect(cleanTranscript('¡Suscríbete al canal!')).toBe('');
    expect(cleanTranscript(' Gracias. ')).toBe('');
    expect(cleanTranscript('¡Gracias!')).toBe('');
    expect(cleanTranscript('Ok, ok.')).toBe('Ok, ok.');
  });
  it('keeps real speech that mentions thanks', () => {
    expect(cleanTranscript('Gracias por recibirnos hoy.')).toBe('Gracias por recibirnos hoy.');
  });
  it('removes looped sentences', () => {
    expect(cleanTranscript('¿Cuánto cuesta? ¿Cuánto cuesta? ¿Cuánto cuesta?')).toBe('¿Cuánto cuesta?');
  });
});
