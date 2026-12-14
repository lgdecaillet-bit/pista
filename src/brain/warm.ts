// The open connection (entries 40 and 49 of the bitácora). Opening a secure connection to the provider takes
// several round trips; if the last request was a few seconds ago, the connection is already closed and the next
// answer pays for opening it again (0.5 to 0.9 s measured). While a meeting is being heard, a tiny request without
// key or meeting text goes to the provider every couple of seconds so the connection stays open. The provider
// answers "no key" (401): that costs no tokens and no money. Requests share the connection pool by origin, so the
// brain's next call reuses this connection.

export interface WarmOptions {
  everyMs?: number;
  fetchFn?: (url: string, init: RequestInit) => Promise<Response>;
}

export class Warmer {
  private url: string | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** The host a ping is still waiting on, if any. */
  private inFlight: string | null = null;
  private readonly everyMs: number;
  private readonly fetchFn: (url: string, init: RequestInit) => Promise<Response>;
  /** Requests sent, for the test log. */
  sent = 0;

  constructor(o: WarmOptions = {}) {
    this.everyMs = o.everyMs ?? 2000;
    this.fetchFn = o.fetchFn ?? ((u, i) => fetch(u, i));
  }

  /** Keeps the connection to this URL's host open; null stops. Calling it again with the same URL does nothing. */
  keep(url: string | null): void {
    if (url === this.url) return;
    this.stopTimer();
    this.url = url;
    if (!url) return;
    this.ping();
    this.timer = setInterval(() => this.ping(), this.everyMs);
    // Never keeps the app alive on its own.
    (this.timer as { unref?: () => void }).unref?.();
  }

  stop(): void {
    this.keep(null);
  }

  private stopTimer() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private ping() {
    const url = this.url;
    // A ping still waiting means the connection is busy anyway; a second one would open another connection.
    if (!url || this.inFlight === url) return;
    this.inFlight = url;
    this.sent++;
    this.fetchFn(url, { method: 'GET', signal: AbortSignal.timeout(5000) })
      // The body is read so the connection goes back to the pool.
      .then((r) => r.arrayBuffer())
      .catch(() => undefined)
      .finally(() => {
        if (this.inFlight === url) this.inFlight = null;
      });
  }
}
