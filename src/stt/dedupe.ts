// Without headphones the microphone also hears the call, so "Yo" may repeat what "Ellos" just said.
// A "Yo" line is dropped when an "Ellos" line overlapping in time says mostly the same words.
import { words } from './text';

export interface TimedLine {
  speaker: 'yo' | 'ellos';
  start: number;
  end: number;
  text: string;
}

export function similarity(a: string, b: string): number {
  const wa = words(a), wb = words(b);
  if (!wa.length || !wb.length) return 0;
  const pool = new Map<string, number>();
  for (const w of wb) pool.set(w, (pool.get(w) ?? 0) + 1);
  let common = 0;
  for (const w of wa) {
    const n = pool.get(w) ?? 0;
    if (n > 0) { common++; pool.set(w, n - 1); }
  }
  return common / Math.min(wa.length, wb.length);
}

export function isEcho(line: TimedLine, others: TimedLine[], marginS = 2, threshold = 0.6): boolean {
  if (line.speaker !== 'yo') return false;
  return others.some(
    (o) => o.speaker === 'ellos' && o.start - marginS <= line.end && line.start <= o.end + marginS && similarity(line.text, o.text) >= threshold,
  );
}

/** The other order: an "Ellos" line arrived after its echo was already shown as "Yo". Returns those "Yo" lines. */
export function echoesOf<T extends TimedLine>(ellos: TimedLine, lines: T[], marginS = 2, threshold = 0.6): T[] {
  if (ellos.speaker !== 'ellos') return [];
  return lines.filter((l) => isEcho(l, [ellos], marginS, threshold));
}
