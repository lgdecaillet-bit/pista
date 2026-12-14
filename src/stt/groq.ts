// Whisper large-v3-turbo on Groq with the user's own key. The key only travels in the Authorization header;
// it is never logged and never sent to the windows.
import { encodeWav } from './wav';

const BASE = 'https://api.groq.com/openai/v1';
export const GROQ_MODEL = 'whisper-large-v3-turbo';
/** Answers without a key, to keep the connection open (src/brain/warm.ts, entry 54 of the bitácora). */
export const GROQ_WARM_URL = `${BASE}/models`;

export type GroqErrorKind = 'key' | 'limit' | 'network' | 'server';

export class GroqError extends Error {
  constructor(
    readonly kind: GroqErrorKind,
    message: string,
    readonly retryAfterS?: number,
  ) {
    super(message);
  }
}

export interface TranscribeOptions {
  language?: string;
  prompt?: string;
  signal?: AbortSignal;
}

export async function transcribeGroq(key: string, audio: Float32Array, opts: TranscribeOptions = {}): Promise<string> {
  const form = new FormData();
  form.append('file', new Blob([encodeWav(audio) as BlobPart], { type: 'audio/wav' }), 'frase.wav');
  form.append('model', GROQ_MODEL);
  form.append('language', opts.language ?? 'es');
  form.append('response_format', 'json');
  form.append('temperature', '0');
  if (opts.prompt) form.append('prompt', opts.prompt);
  const r = await call(key, '/audio/transcriptions', { method: 'POST', body: form, signal: opts.signal });
  const body = (await r.json()) as { text?: string };
  return (body.text ?? '').trim();
}

/** Checks a key without spending audio: lists the models. */
export async function checkGroqKey(key: string): Promise<void> {
  await call(key, '/models', { method: 'GET' });
}

async function call(key: string, path: string, init: RequestInit): Promise<Response> {
  let r: Response;
  try {
    r = await fetch(BASE + path, { ...init, headers: { Authorization: `Bearer ${key}` } });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new GroqError('network', 'No hay conexión con Groq.');
  }
  if (r.ok) return r;
  if (r.status === 401 || r.status === 403) throw new GroqError('key', 'La clave de Groq no es válida.');
  if (r.status === 429) {
    const after = Number(r.headers.get('retry-after'));
    throw new GroqError('limit', 'Groq llegó a su límite gratis por ahora.', Number.isFinite(after) && after > 0 ? after : 10);
  }
  throw new GroqError('server', `Groq respondió con un error (${r.status}).`);
}
