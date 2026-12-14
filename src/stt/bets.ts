// Bookkeeping for "betting on the pause" (entry 41 of the bitácora). At a short pause the phrase so far is sent to
// transcribe; if they are still silent when the text comes back, it is shown at once. If they speak again, the bet
// is off: a late text is thrown away, and a text already on screen is replaced when the whole phrase is transcribed.
import type { Speaker } from './transcriber';

export interface Bet {
  jobId: number;
  /** They spoke again after it. */
  off: boolean;
  /** Its transcription came back. */
  done: boolean;
  /** The line it put on screen, if any. */
  lineId?: number;
}

export class Bets {
  private open = new Map<Speaker, Bet>();
  /** Lines shown by bets that were called off, waiting for the text of the whole phrase. */
  private stale = new Map<Speaker, number[]>();
  private byJob = new Map<number, Bet>();
  private replacesOf = new Map<number, number[]>();

  /** The phrase so far went to transcribe as job `jobId`. */
  place(speaker: Speaker, jobId: number): void {
    const bet: Bet = { jobId, off: false, done: false };
    this.open.set(speaker, bet);
    this.byJob.set(jobId, bet);
  }

  /** They spoke again: the open bet is off. */
  resume(speaker: Speaker): void {
    const bet = this.open.get(speaker);
    if (!bet) return;
    bet.off = true;
    this.open.delete(speaker);
    if (bet.lineId !== undefined) this.stale.set(speaker, [...(this.stale.get(speaker) ?? []), bet.lineId]);
  }

  /** The phrase closed. Says whether its audio still has to be transcribed (as job `jobId`) and which lines to
   *  remove right away. When a bet stands, its text is the phrase's text and `stands` is that bet. */
  end(speaker: Speaker, jobId: number): { transcribe: boolean; removeNow: number[]; stands?: Bet } {
    const bet = this.open.get(speaker);
    this.open.delete(speaker);
    const stale = this.stale.get(speaker) ?? [];
    this.stale.delete(speaker);
    if (bet && !bet.off) {
      if (bet.done) return { transcribe: false, removeNow: stale, stands: bet };
      this.replacesOf.set(bet.jobId, stale);
      return { transcribe: false, removeNow: [], stands: bet };
    }
    this.replacesOf.set(jobId, stale);
    return { transcribe: true, removeNow: [] };
  }

  /** A transcription came back. `show` is false for a bet they talked over; `replaces` are lines it takes the
   *  place of. Set `bet.lineId` if it ends up on screen. */
  result(jobId: number): { show: boolean; replaces: number[]; bet?: Bet } {
    const bet = this.byJob.get(jobId);
    this.byJob.delete(jobId);
    const replaces = this.replacesOf.get(jobId) ?? [];
    this.replacesOf.delete(jobId);
    if (bet) bet.done = true;
    return { show: !bet?.off, replaces, bet };
  }

  /** Pause: every open bet is off. */
  clear(): void {
    for (const bet of this.open.values()) bet.off = true;
    this.open.clear();
    this.stale.clear();
  }
}
