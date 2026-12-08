import { describe, expect, it } from 'vitest';
import { GroqError } from './groq';
import { Job, Result, Transcriber } from './transcriber';

const job = (id: number): Job => ({ id, speaker: 'ellos', start: id, end: id + 1, audio: new Float32Array(10) });
const noSleep = () => Promise.resolve();

describe('Transcriber', () => {
  it('transcribes every phrase', async () => {
    const out: Result[] = [];
    const t = new Transcriber(async () => 'hola', { onResult: (r) => out.push(r), onProblem: () => {} }, 2, noSleep);
    [1, 2, 3].forEach((i) => t.add(job(i)));
    await t.idle();
    expect(out.map((r) => r.job.id).sort()).toEqual([1, 2, 3]);
  });

  it('keeps the phrase and retries after a network error', async () => {
    let calls = 0;
    const problems: (string | null)[] = [];
    const out: Result[] = [];
    const t = new Transcriber(
      async () => { if (++calls === 1) throw new GroqError('network', 'sin red'); return 'ok'; },
      { onResult: (r) => out.push(r), onProblem: (p) => problems.push(p?.kind ?? null) },
      1,
      noSleep,
    );
    t.add(job(1));
    await t.idle();
    expect(out).toHaveLength(1);
    expect(problems).toEqual(['network', null]);
  });

  it('waits for a new key after a key error', async () => {
    const out: Result[] = [];
    const t = new Transcriber(async () => { throw new GroqError('key', 'mala'); }, { onResult: (r) => out.push(r), onProblem: () => {} }, 1, noSleep);
    t.add(job(1));
    await new Promise((r) => setTimeout(r, 10));
    expect(t.pending).toBe(1);
    t.setTranscribe(async () => 'bien');
    await t.idle();
    expect(out[0].text).toBe('bien');
  });
});
