// The documents of the profile (Phase 10a, entries 115 and 119 of the bitácora): a PDF, a Word or a text file that
// «Yo» adds to their profile. Pista does not use one until «Resumir» is pressed: then Claude Haiku reads it once and
// writes a summary, and the summary is what travels with each request, never the file. A short .txt or .md goes as
// it is, without summarizing.
//
// No new dependencies (entry 14): Claude reads the PDF itself, and a .docx is a zip with the text in
// word/document.xml, which Node's zlib opens.
import zlib from 'node:zlib';
import { DIRECT_MAX_CHARS, type DocKind } from '../shared/profile';
import { costUsd, type Brain, type Usage } from './provider';

/** At most this much text of a Word or a long text file goes to be summarized. */
export const SUMMARY_TEXT_MAX = 150_000;
export const SUMMARY_MAX_TOKENS = 900;
/** A long PDF takes Claude a while to read: far more than the 15 s of a suggestion. */
export const SUMMARY_TIMEOUT_MS = 180_000;
/** word/document.xml unpacked, at most (a zip bomb stops here). */
const XML_MAX_BYTES = 60 * 1024 * 1024;

export class DocError extends Error {}

/** Finds one file inside a zip and returns its bytes; null if it is not there. */
export function unzipEntry(zip: Uint8Array, name: string): Buffer | null {
  const buf = Buffer.from(zip.buffer, zip.byteOffset, zip.byteLength);
  // The end of the central directory: its signature, searched from the end (a comment may follow it).
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65_535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new DocError('El archivo no es un Word válido.');
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  for (let n = 0; n < count && p + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const entry = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;
    if (entry !== name) continue;
    if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) throw new DocError('El archivo no es un Word válido.');
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    if (method === 0) return Buffer.from(data);
    if (method === 8) {
      try {
        return zlib.inflateRawSync(data, { maxOutputLength: XML_MAX_BYTES });
      } catch {
        throw new DocError('No pude abrir el Word: está dañado o es demasiado grande.');
      }
    }
    throw new DocError('El Word usa una compresión que Pista no lee.');
  }
  return null;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** The text of word/document.xml: one paragraph per line. */
export function wordXmlText(xml: string): string {
  return xml
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<w:(?:br|cr)\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (m, dec, hex, name) => {
      if (dec) return String.fromCodePoint(Number(dec));
      if (hex) return String.fromCodePoint(parseInt(hex, 16));
      return ENTITIES[name] ?? m;
    })
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** The text of a Word, a .txt or a .md. A PDF has none here: Claude reads it. */
export function docText(kind: DocKind, data: Uint8Array): string {
  if (kind === 'pdf') throw new DocError('Un PDF lo lee Claude directamente.');
  if (kind === 'docx') {
    const xml = unzipEntry(data, 'word/document.xml');
    if (!xml) throw new DocError('No encontré el texto de ese Word.');
    return wordXmlText(xml.toString('utf8'));
  }
  // .txt or .md, without the BOM a Windows editor may leave.
  return Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('utf8').replace(/^﻿/, '').trim();
}

/** A .txt or .md short enough to go as it is (entry 119): its text; null if it must be summarized. */
export function directText(kind: DocKind, data: Uint8Array): string | null {
  if (kind !== 'txt' && kind !== 'md') return null;
  const t = docText(kind, data);
  return t.length <= DIRECT_MAX_CHARS ? t : null;
}

const RULES = `Eres Pista, un copiloto para reuniones. «Yo», la persona a la que ayudas, subió este documento a su perfil para que durante sus reuniones Pista le sugiera qué decir con datos ciertos. Escribe un resumen que sirva para eso.

Reglas:
- Solo lo que «Yo» podría necesitar decir o tener presente en una reunión: de qué se trata, qué ofrece, precios, plazos, condiciones, cifras, nombres de productos, de personas o de lugares, y lo que el documento dice que no se puede o no se debe.
- Copia las cifras, las fechas y los nombres tal cual. Nunca inventes ni completes lo que el documento no dice.
- En puntos que empiezan con «- ». Si ayuda, agrúpalos bajo un título corto en su propia línea.
- 2.000 caracteres como máximo en total.
- En el idioma del documento.
- Responde solo con el resumen: nada antes ni después.`;

export function docSummaryPrompt(): string {
  return RULES;
}

export interface DocSummary {
  text: string;
  usage: Usage;
  costUsd: number;
  ms: number;
  /** It came back cut at its token limit: what it wrote is kept. */
  cut: boolean;
  /** Only the start of a very long text went (characters left out). */
  omitted: number;
}

/** «Resumir»: one call to Claude with the file. */
export async function summarizeDoc(
  brain: Brain,
  doc: { name: string; kind: DocKind; data: Uint8Array },
  o: { signal?: AbortSignal; now?: () => number } = {},
): Promise<DocSummary> {
  const now = o.now ?? Date.now;
  let pdf: string | undefined;
  let body: string;
  let omitted = 0;
  if (doc.kind === 'pdf') {
    pdf = Buffer.from(doc.data.buffer, doc.data.byteOffset, doc.data.byteLength).toString('base64');
    body = `El documento «${doc.name}» va arriba, en PDF.`;
  } else {
    const text = docText(doc.kind, doc.data);
    if (!text) throw new DocError('No encontré texto en ese archivo.');
    omitted = Math.max(0, text.length - SUMMARY_TEXT_MAX);
    body = `Documento «${doc.name}»:\n${text.slice(0, SUMMARY_TEXT_MAX)}${omitted ? '\n[… el documento sigue, pero es muy largo y se cortó aquí …]' : ''}`;
  }
  const t0 = now();
  let raw = '';
  const usage = await brain.stream(
    {
      system: RULES,
      history: body,
      live: 'Escribe el resumen.',
      maxTokens: SUMMARY_MAX_TOKENS,
      signal: o.signal,
      pdf,
      timeoutMs: SUMMARY_TIMEOUT_MS,
    },
    (d) => (raw += d),
  );
  const text = raw.trim();
  if (!text) throw new DocError('Claude no devolvió un resumen. Prueba de nuevo.');
  return { text, usage, costUsd: costUsd(brain, usage), ms: now() - t0, cut: usage.output >= SUMMARY_MAX_TOKENS, omitted };
}
