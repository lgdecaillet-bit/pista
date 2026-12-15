// What every "brain" (the AI that writes the answer) must do. The prompt comes in three parts, ordered by how
// often they change, so the provider can reuse (cache) the parts that did not change between calls.

export interface BrainRequest {
  /** Instructions and meeting context: the same during the whole meeting. */
  system: string;
  /** The conversation so far: changes only when someone finishes a phrase. Never empty. */
  history: string;
  /** What is being said right now: changes with every few words. */
  live: string;
  maxTokens: number;
  signal?: AbortSignal;
  /** A PDF that goes before the history, in base64 (the profile's documents, Phase 10a). Only Claude reads it. */
  pdf?: string;
  /** How long the call may take, in ms; by default the provider's own limit (15 s with Claude). */
  timeoutMs?: number;
}

export interface Usage {
  /** Input tokens paid at full price. */
  input: number;
  /** Input tokens read from the provider's cache (cheaper). */
  cachedInput: number;
  /** Input tokens written to the cache (a bit more expensive, once). */
  cacheWrite: number;
  output: number;
}

export const NO_USAGE: Usage = { input: 0, cachedInput: 0, cacheWrite: 0, output: 0 };

export type BrainErrorKind = 'key' | 'limit' | 'network' | 'server';

export class BrainError extends Error {
  constructor(
    readonly kind: BrainErrorKind,
    message: string,
    readonly retryAfterS?: number,
  ) {
    super(message);
  }
}

export interface Brain {
  readonly id: string;
  readonly model: string;
  /** USD per million tokens, to show the user what a meeting costs. */
  readonly price: { input: number; cachedInput: number; cacheWrite: number; output: number };
  /** A URL on the provider's host that answers without a key, to keep the connection open (see warm.ts). */
  readonly warmUrl?: string;
  /**
   * Streams the answer: calls onText with each piece as it arrives and resolves with what was spent.
   * When the signal aborts it rejects (any error); callers that aborted must ignore that rejection.
   */
  stream(req: BrainRequest, onText: (delta: string) => void): Promise<Usage>;
}

export function costUsd(brain: Brain, u: Usage): number {
  const p = brain.price;
  return (u.input * p.input + u.cachedInput * p.cachedInput + u.cacheWrite * p.cacheWrite + u.output * p.output) / 1e6;
}

export function addUsage(a: Usage, b: Usage): Usage {
  return {
    input: a.input + b.input,
    cachedInput: a.cachedInput + b.cachedInput,
    cacheWrite: a.cacheWrite + b.cacheWrite,
    output: a.output + b.output,
  };
}
