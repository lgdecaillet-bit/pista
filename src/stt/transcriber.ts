// Queue between the phrase detector and Groq. Phrases are never lost: on a network error or a rate limit the
// audio stays queued and is retried; with a bad key the queue waits until a new key arrives.
import { GroqError, GroqErrorKind } from './groq';

export type Speaker = 'yo' | 'ellos';

export interface Job {
  id: number;
  speaker: Speaker;
  start: number;
  end: number;
  audio: Float32Array;
}

export interface Result {
  job: Job;
  text: string;
  ms: number;
}

export interface TranscriberEvents {
  onResult(r: Result): void;
  /** null when everything works again. */
  onProblem(p: { kind: GroqErrorKind; message: string } | null): void;
}

type TranscribeFn = (audio: Float32Array, job: Job) => Promise<string>;
const BACKOFF_S = [1, 2, 5, 10, 20, 30];

export class Transcriber {
  private queue: Job[] = [];
  private running = 0;
  private blocked = false;
  private failures = 0;
  private waiters: (() => void)[] = [];
  private problem: GroqErrorKind | null = null;

  constructor(
    private transcribe: TranscribeFn | null,
    private readonly events: TranscriberEvents,
    private readonly concurrency = 2,
    private readonly sleep = (s: number) => new Promise<void>((r) => setTimeout(r, s * 1000)),
  ) {}

  get pending(): number {
    return this.queue.length + this.running;
  }

  add(job: Job): void {
    this.queue.push(job);
    this.pump();
  }

  /** New key (or the first one): unblocks the queue. */
  setTranscribe(fn: TranscribeFn | null): void {
    this.transcribe = fn;
    this.blocked = false;
    this.pump();
  }

  idle(): Promise<void> {
    if (this.pending === 0) return Promise.resolve();
    return new Promise((r) => this.waiters.push(r));
  }

  private pump(): void {
    while (!this.blocked && this.transcribe && this.running < this.concurrency && this.queue.length) {
      const job = this.queue.shift()!;
      this.running++;
      void this.work(job, this.transcribe);
    }
    if (this.pending === 0) this.waiters.splice(0).forEach((w) => w());
  }

  private async work(job: Job, fn: TranscribeFn): Promise<void> {
    const t0 = performance.now();
    try {
      const text = await fn(job.audio, job);
      this.failures = 0;
      if (this.problem) { this.problem = null; this.events.onProblem(null); }
      this.running--;
      this.events.onResult({ job, text, ms: Math.round(performance.now() - t0) });
      this.pump();
    } catch (e) {
      const err = e instanceof GroqError ? e : new GroqError('server', 'Error al transcribir.');
      this.problem = err.kind;
      this.events.onProblem({ kind: err.kind, message: err.message });
      this.queue.unshift(job);
      this.running--;
      if (err.kind === 'key') { this.blocked = true; return; }
      this.blocked = true;
      const wait = err.kind === 'limit' ? err.retryAfterS ?? 10 : BACKOFF_S[Math.min(this.failures++, BACKOFF_S.length - 1)];
      await this.sleep(wait);
      if (this.transcribe) { this.blocked = false; this.pump(); }
    }
  }
}
