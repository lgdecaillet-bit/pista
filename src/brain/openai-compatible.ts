// Any provider that speaks the OpenAI chat format (OpenAI, Groq, OpenRouter, Cerebras, a local server...), with the
// user's own key. The key only travels in the Authorization header; it is never logged or sent to a window.
import { BrainError, type Brain, type BrainRequest, type Usage } from './provider';

export interface OpenAiCompatibleOptions {
  id: string;
  baseUrl: string;
  model: string;
  price: Brain['price'];
  /** Extra fields for the request body, for what each provider calls differently (for example the thinking effort). */
  extra?: Record<string, unknown>;
  /** Tokens added to the limit for models that think before answering: their thinking counts against it. */
  thinkingAllowance?: number;
}

/** Groq with an open model that starts answering in a few tenths of a second. */
export function groqOptions(model = 'openai/gpt-oss-120b'): OpenAiCompatibleOptions {
  return {
    id: 'groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    model,
    price: { input: 0.15, cachedInput: 0.075, cacheWrite: 0.15, output: 0.6 },
    extra: { reasoning_effort: 'low', include_reasoning: false },
    thinkingAllowance: 400,
  };
}

interface Chunk {
  choices?: { delta?: { content?: string | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } } | null;
  x_groq?: { usage?: Chunk['usage'] };
}

export function openAiCompatibleBrain(key: string, o: OpenAiCompatibleOptions): Brain {
  return {
    id: o.id,
    model: o.model,
    price: o.price,
    warmUrl: `${o.baseUrl}/models`,
    async stream(req: BrainRequest, onText: (delta: string) => void): Promise<Usage> {
      if (req.pdf) throw new BrainError('server', 'Este proveedor no lee archivos PDF.');
      let r: Response;
      try {
        r = await fetch(`${o.baseUrl}/chat/completions`, {
          method: 'POST',
          signal: req.signal,
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: o.model,
            stream: true,
            stream_options: { include_usage: true },
            max_completion_tokens: req.maxTokens + (o.thinkingAllowance ?? 0),
            messages: [
              { role: 'system', content: req.system },
              { role: 'user', content: `${req.history}\n\n${req.live}` },
            ],
            ...o.extra,
          }),
        });
      } catch (e) {
        if (req.signal?.aborted) throw e;
        throw new BrainError('network', `No hay conexión con ${o.id}.`);
      }
      if (!r.ok || !r.body) throw httpError(o.id, r);

      const usage: Usage = { input: 0, cachedInput: 0, cacheWrite: 0, output: 0 };
      const read = (u: Chunk['usage']) => {
        if (!u) return;
        const cached = u.prompt_tokens_details?.cached_tokens ?? 0;
        usage.input = (u.prompt_tokens ?? 0) - cached;
        usage.cachedInput = cached;
        usage.output = u.completion_tokens ?? 0;
      };
      const decoder = new TextDecoder();
      let buffer = '';
      for await (const bytes of r.body as unknown as AsyncIterable<Uint8Array>) {
        buffer += decoder.decode(bytes, { stream: true });
        let end: number;
        while ((end = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, end).trim();
          buffer = buffer.slice(end + 1);
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trim();
          if (!data || data === '[DONE]') continue;
          let chunk: Chunk;
          try {
            chunk = JSON.parse(data) as Chunk;
          } catch {
            continue;
          }
          const text = chunk.choices?.[0]?.delta?.content;
          if (text) onText(text);
          read(chunk.usage ?? chunk.x_groq?.usage);
        }
      }
      return usage;
    },
  };
}

function httpError(id: string, r: Response): BrainError {
  if (r.status === 401 || r.status === 403) return new BrainError('key', `La clave de ${id} no es válida.`);
  if (r.status === 429) {
    const after = Number(r.headers.get('retry-after'));
    return new BrainError('limit', `${id} llegó al límite de tu cuenta por ahora.`, Number.isFinite(after) && after > 0 ? after : 10);
  }
  return new BrainError('server', `${id} respondió con un error (${r.status}).`);
}
