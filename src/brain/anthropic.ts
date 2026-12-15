// Claude through the official Anthropic library, with the user's own key. The key only goes to the library;
// it is never logged and never sent to a window.
import Anthropic from '@anthropic-ai/sdk';
import { BrainError, type Brain, type BrainRequest, type Usage } from './provider';

/** The fast, low-cost Claude: starts answering in well under a second. */
export const CLAUDE_FAST = 'claude-haiku-5-5';

// USD per million tokens (prompts up to 100K tokens). Cache reads cost a tenth, cache writes a quarter more.
const PRICES: Record<string, Brain['price']> = {
  'claude-haiku-5-5': { input: 0.1, cachedInput: 0.01, cacheWrite: 0.125, output: 0.5 },
  'claude-sonnet-5-5': { input: 2, cachedInput: 0.2, cacheWrite: 2.5, output: 10 },
};

export function anthropicBrain(key: string, model: string = CLAUDE_FAST): Brain {
  // No automatic retries: a late answer to an old question is worse than no answer.
  const client = new Anthropic({ apiKey: key, maxRetries: 0, timeout: 15_000 });
  return {
    id: 'anthropic',
    model,
    price: PRICES[model] ?? PRICES[CLAUDE_FAST],
    warmUrl: 'https://api.anthropic.com/v1/models',
    async stream(req: BrainRequest, onText: (delta: string) => void): Promise<Usage> {
      const usage: Usage = { input: 0, cachedInput: 0, cacheWrite: 0, output: 0 };
      try {
        const stream = client.messages.stream(
          {
            model,
            max_tokens: req.maxTokens,
            // Thinking first would delay the first word; these answers must start immediately.
            thinking: { type: 'disabled' },
            // The two stable parts are marked so repeated calls during one question reuse them.
            system: [{ type: 'text', text: req.system, cache_control: { type: 'ephemeral' } }],
            messages: [
              {
                role: 'user',
                content: [
                  ...(req.pdf ? [{ type: 'document' as const, source: { type: 'base64' as const, media_type: 'application/pdf' as const, data: req.pdf } }] : []),
                  { type: 'text', text: req.history, cache_control: { type: 'ephemeral' } },
                  { type: 'text', text: req.live },
                ],
              },
            ],
          },
          { signal: req.signal, ...(req.timeoutMs ? { timeout: req.timeoutMs } : {}) },
        );
        for await (const event of stream) {
          if (event.type === 'message_start') {
            const u = event.message.usage;
            usage.input = u.input_tokens;
            usage.cachedInput = u.cache_read_input_tokens ?? 0;
            usage.cacheWrite = u.cache_creation_input_tokens ?? 0;
          } else if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
            onText(event.delta.text);
          } else if (event.type === 'message_delta') {
            usage.output = event.usage.output_tokens;
          }
        }
        return usage;
      } catch (e) {
        throw toBrainError(e);
      }
    },
  };
}

/** Checks a key without spending tokens: lists the models. */
export async function checkAnthropicKey(key: string): Promise<void> {
  try {
    await new Anthropic({ apiKey: key, maxRetries: 0, timeout: 10_000 }).models.list({ limit: 1 });
  } catch (e) {
    throw toBrainError(e);
  }
}

function toBrainError(e: unknown): unknown {
  if (e instanceof Anthropic.APIUserAbortError) return e;
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
    return new BrainError('key', 'La clave de Anthropic no es válida.');
  }
  if (e instanceof Anthropic.RateLimitError) {
    const after = Number(e.headers?.get('retry-after'));
    return new BrainError('limit', 'Anthropic llegó al límite de tu cuenta por ahora.', Number.isFinite(after) && after > 0 ? after : 10);
  }
  if (e instanceof Anthropic.APIConnectionError) return new BrainError('network', 'No hay conexión con Anthropic.');
  if (e instanceof Anthropic.APIError) return new BrainError('server', `Anthropic respondió con un error (${e.status ?? 'sin código'}).`);
  return e;
}
