import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Warmer } from './warm';

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

describe('Warmer', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const ok: Fetch = () => Promise.resolve(new Response('', { status: 401 }));

  it('pings at once and then every interval, without key or body', async () => {
    const fetchFn = vi.fn(ok);
    const w = new Warmer({ everyMs: 2000, fetchFn });
    w.keep('https://api.example.com/v1/models');
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe('https://api.example.com/v1/models');
    expect(init!.headers).toBeUndefined();
    expect(init!.body).toBeUndefined();
    await vi.advanceTimersByTimeAsync(6000);
    expect(fetchFn).toHaveBeenCalledTimes(4);
    w.stop();
  });

  it('stops pinging when stopped', async () => {
    const fetchFn = vi.fn(ok);
    const w = new Warmer({ everyMs: 2000, fetchFn });
    w.keep('https://a/models');
    w.stop();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('does nothing when asked again for the same URL, and switches hosts', async () => {
    const fetchFn = vi.fn(ok);
    const w = new Warmer({ everyMs: 2000, fetchFn });
    w.keep('https://a/models');
    w.keep('https://a/models');
    expect(fetchFn).toHaveBeenCalledTimes(1);
    w.keep('https://b/models');
    expect(fetchFn).toHaveBeenLastCalledWith('https://b/models', expect.anything());
    await vi.advanceTimersByTimeAsync(2000);
    expect(fetchFn.mock.calls.filter(([u]) => u === 'https://a/models')).toHaveLength(1);
    w.stop();
  });

  it('never sends a second ping while one is still waiting', async () => {
    let release: () => void = () => undefined;
    const fetchFn = vi.fn<Fetch>(() => new Promise<Response>((r) => (release = () => r(new Response('')))));
    const w = new Warmer({ everyMs: 2000, fetchFn });
    w.keep('https://a/models');
    await vi.advanceTimersByTimeAsync(6000);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    release();
    await vi.advanceTimersByTimeAsync(2000);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    w.stop();
  });

  it('survives network errors', async () => {
    const fetchFn = vi.fn<Fetch>(() => Promise.reject(new Error('offline')));
    const w = new Warmer({ everyMs: 2000, fetchFn });
    w.keep('https://a/models');
    await vi.advanceTimersByTimeAsync(4000);
    expect(fetchFn).toHaveBeenCalledTimes(3);
    w.stop();
  });
});
