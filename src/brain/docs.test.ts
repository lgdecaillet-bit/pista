import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { DocError, SUMMARY_TEXT_MAX, directText, docText, summarizeDoc, unzipEntry, wordXmlText } from './docs';
import type { Brain, BrainRequest } from './provider';

/** A small zip built by hand (the reader does not check the CRC). */
function makeZip(entries: { name: string; text: string; deflate?: boolean }[]): Uint8Array {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const raw = Buffer.from(e.text, 'utf8');
    const data = e.deflate ? zlib.deflateRawSync(raw) : raw;
    const name = Buffer.from(e.name, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(e.deflate ? 8 : 0, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(e.deflate ? 8 : 0, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, data);
    centrals.push(central, name);
    offset += local.length + name.length + data.length;
  }
  const dir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, dir, end]));
}

const XML =
  '<?xml version="1.0"?><w:document><w:body><w:p><w:r><w:t>Tarifas 2026</w:t></w:r></w:p>' +
  '<w:p><w:r><w:t>Diagnóstico:</w:t><w:tab/><w:t>2.400 USD &amp; visita</w:t></w:r></w:p><w:p><w:r><w:t xml:space="preserve">Plazo &lt;3 semanas&gt;</w:t></w:r></w:p></w:body></w:document>';

function fakeBrain(answer: string, seen: BrainRequest[]): Brain {
  return {
    id: 'fake',
    model: 'claude-haiku-5-5',
    price: { input: 0.1, cachedInput: 0.01, cacheWrite: 0.125, output: 0.5 },
    async stream(req, onText) {
      seen.push(req);
      onText(answer);
      return { input: 10_000, cachedInput: 0, cacheWrite: 0, output: 300 };
    },
  };
}

describe('Word sin dependencias', () => {
  it('saca el texto de word/document.xml, comprimido o no, un párrafo por línea', () => {
    for (const deflate of [true, false]) {
      const zip = makeZip([{ name: '[Content_Types].xml', text: '<x/>' }, { name: 'word/document.xml', text: XML, deflate }]);
      expect(docText('docx', zip)).toBe('Tarifas 2026\nDiagnóstico:\t2.400 USD & visita\nPlazo <3 semanas>');
    }
  });

  it('un archivo que no es un Word lo dice', () => {
    expect(() => docText('docx', new Uint8Array(Buffer.from('hola, no soy un zip')))).toThrow(DocError);
    expect(unzipEntry(makeZip([{ name: 'otra.xml', text: '<x/>' }]), 'word/document.xml')).toBeNull();
    expect(() => docText('docx', makeZip([{ name: 'otra.xml', text: '<x/>' }]))).toThrow('No encontré el texto');
  });

  it('entiende las entidades numéricas', () => {
    expect(wordXmlText('<w:p><w:t>&#225;rbol &#x00F1;and&#250;</w:t></w:p>')).toBe('árbol ñandú');
  });
});

describe('textos cortos', () => {
  it('un .txt o .md de hasta 3.000 caracteres va tal cual; uno más largo, o un PDF, se resume', () => {
    const bytes = (s: string) => new Uint8Array(Buffer.from(s, 'utf8'));
    expect(directText('md', bytes('﻿# Reglas\n- Nunca dar descuentos.\n'))).toBe('# Reglas\n- Nunca dar descuentos.');
    expect(directText('txt', bytes('x'.repeat(3001)))).toBeNull();
    expect(directText('pdf', bytes('%PDF'))).toBeNull();
  });
});

describe('Resumir', () => {
  it('un PDF va como documento a Claude, con más tiempo que una sugerencia', async () => {
    const seen: BrainRequest[] = [];
    const r = await summarizeDoc(fakeBrain('- Diagnóstico: 2.400 USD.', seen), { name: 'tarifas.pdf', kind: 'pdf', data: new Uint8Array(Buffer.from('%PDF-1.7 hola')) });
    expect(seen[0].pdf).toBe(Buffer.from('%PDF-1.7 hola').toString('base64'));
    expect(seen[0].timeoutMs).toBeGreaterThan(60_000);
    expect(seen[0].system).toContain('Nunca inventes');
    expect(r.text).toBe('- Diagnóstico: 2.400 USD.');
    // 10.000 in at 0.1 USD/M and 300 out at 0.5 USD/M.
    expect(r.costUsd).toBeCloseTo(0.00115, 6);
    expect(r.cut).toBe(false);
  });

  it('un Word va como texto, sin PDF; uno larguísimo va con su comienzo y lo dice', async () => {
    const seen: BrainRequest[] = [];
    await summarizeDoc(fakeBrain('- ok', seen), { name: 'p.docx', kind: 'docx', data: makeZip([{ name: 'word/document.xml', text: XML, deflate: true }]) });
    expect(seen[0].pdf).toBeUndefined();
    expect(seen[0].history).toContain('Documento «p.docx»:\nTarifas 2026');
    const long = await summarizeDoc(fakeBrain('- ok', seen), { name: 'l.txt', kind: 'txt', data: new Uint8Array(Buffer.from('a'.repeat(SUMMARY_TEXT_MAX + 10))) });
    expect(long.omitted).toBe(10);
    expect(seen[1].history).toContain('se cortó aquí');
  });

  it('sin texto, o sin respuesta, es un problema', async () => {
    const seen: BrainRequest[] = [];
    await expect(summarizeDoc(fakeBrain('- ok', seen), { name: 'v.txt', kind: 'txt', data: new Uint8Array() })).rejects.toThrow('No encontré texto');
    expect(seen).toHaveLength(0);
    await expect(summarizeDoc(fakeBrain('  ', seen), { name: 'a.pdf', kind: 'pdf', data: new Uint8Array([1]) })).rejects.toThrow('no devolvió');
  });
});
