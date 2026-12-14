// What the ear hears, handed to the brain the way the simulation measured it (entries 40 and 41 of the bitácora):
//   - a bet of "Ellos" that comes back while they are still silent goes in as the phrase so far (partial), so the
//     AI is asked at the short pause instead of waiting for the phrase to close;
//   - when the phrase closes, the brain gets it as finished (final): with the text of the bet that stood, or with
//     the text of the whole phrase once it is transcribed. If that text is the one already asked, the brain does
//     not ask again.
// "Yo" never bets: each of its phrases goes in as finished.
// No Electron here, so it can be tested on its own.
import type { Speaker } from '../shared/ipc';

export interface BrainSink {
  partial(speaker: Speaker, text: string): void;
  final(speaker: Speaker, text: string): void;
}

export class Feed {
  /** Jobs whose text is the whole phrase. */
  private finals = new Set<number>();
  /** What the bets of the open phrase of "Ellos" put on screen, by job. */
  private betText = new Map<number, string>();

  constructor(private readonly sink: BrainSink) {}

  /**
   * A phrase closed. `job` is the job that will transcribe it whole, when it has to be transcribed; `stands` is the
   * bet that already is its text (done: its transcription came back).
   */
  closed(speaker: Speaker, o: { job?: number; stands?: { jobId: number; done: boolean } }): void {
    if (o.job !== undefined) this.finals.add(o.job);
    if (o.stands) {
      if (o.stands.done) this.sink.final(speaker, this.betText.get(o.stands.jobId) ?? '');
      else this.finals.add(o.stands.jobId);
    }
    if (speaker === 'ellos') this.betText.clear();
  }

  /** A transcription came back and was not discarded. `text` is what went on screen: '' when nothing did. */
  heard(speaker: Speaker, jobId: number, text: string): void {
    if (this.finals.delete(jobId)) {
      this.sink.final(speaker, text);
      return;
    }
    // A bet of a phrase that is still open.
    this.betText.set(jobId, text);
    if (text) this.sink.partial(speaker, text);
  }

  clear(): void {
    this.finals.clear();
    this.betText.clear();
  }
}
