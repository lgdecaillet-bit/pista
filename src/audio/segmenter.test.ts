import { describe, expect, it } from 'vitest';
import { Segmenter, SegmenterEvent } from './segmenter';

const FRAME_MS = 32;
const frame = (v = 0.1) => new Float32Array(512).fill(v);

/** Feeds a pattern: [prob, durationMs][] and returns the events. */
function run(pattern: [number, number][], opts = {}) {
  const s = new Segmenter(opts);
  const events: SegmenterEvent[] = [];
  for (const [p, ms] of pattern)
    for (let i = 0; i < Math.round(ms / FRAME_MS); i++) {
      const e = s.push(frame(), p);
      if (e) events.push(e);
    }
  const f = s.flush();
  if (f) events.push(f);
  return events;
}
const ends = (ev: SegmenterEvent[]) => ev.flatMap((e) => (e.type === 'end' ? [e.segment] : []));

describe('Segmenter', () => {
  it('keeps a mid-sentence pause inside one phrase', () => {
    const ev = run([[0, 500], [0.9, 2000], [0.1, 600], [0.9, 1500], [0, 1500]]);
    const s = ends(ev);
    expect(s).toHaveLength(1);
    expect(s[0].reason).toBe('silence');
    expect(s[0].end - s[0].start).toBeGreaterThan(4);
  });

  it('splits two phrases separated by more than a second of silence', () => {
    expect(ends(run([[0.9, 2000], [0, 1300], [0.9, 2000], [0, 1300]]))).toHaveLength(2);
  });

  it('includes ~300 ms before the first speech frame', () => {
    const [s] = ends(run([[0, 1000], [0.9, 1000], [0, 1200]]));
    expect(s.start).toBeCloseTo(1.0 - 0.32, 1);
  });

  it('drops short noises', () => {
    const ev = run([[0, 500], [0.9, 200], [0, 1500]]);
    expect(ends(ev)).toHaveLength(0);
    expect(ev.map((e) => e.type)).toEqual(['start', 'discard']);
  });

  it('closes a long monologue at the first short pause after 15 s', () => {
    const s = ends(run([[0.9, 16000], [0.1, 300], [0.9, 3000], [0, 1200]]));
    expect(s[0].reason).toBe('soft-max');
    expect(s).toHaveLength(2);
  });

  it('cuts at 25 s when there is no pause at all', () => {
    const s = ends(run([[0.9, 30000], [0, 1200]]));
    expect(s[0].reason).toBe('hard-max');
    expect(s[0].end - s[0].start).toBeLessThanOrEqual(25.1);
  });

  it('trims trailing silence but keeps a short tail', () => {
    const [s] = ends(run([[0.9, 2000], [0, 1200]]));
    expect(s.end - s.start).toBeLessThan(2.7);
  });

  describe('bets on a short pause', () => {
    const bet = { betSilenceMs: 350 };
    const types = (ev: SegmenterEvent[]) => ev.map((e) => e.type);

    it('hands out the phrase at 350 ms of silence and still closes it at 1 s', () => {
      const ev = run([[0.9, 2000], [0, 1300]], bet);
      expect(types(ev)).toEqual(['start', 'bet', 'end']);
      const b = ev[1].type === 'bet' ? ev[1].segment : null;
      expect(b!.reason).toBe('bet');
      expect(b!.end - b!.start).toBeCloseTo(ends(ev)[0].end - ends(ev)[0].start, 1);
    });

    it('calls the bet off when they speak again, and the phrase keeps all its audio', () => {
      const ev = run([[0.9, 2000], [0, 500], [0.9, 1500], [0, 1300]], bet);
      expect(types(ev)).toEqual(['start', 'bet', 'resume', 'bet', 'end']);
      expect(ends(ev)[0].end - ends(ev)[0].start).toBeGreaterThan(3.8);
    });

    it('does not bet on a pause shorter than 350 ms', () => {
      expect(types(run([[0.9, 2000], [0, 250], [0.9, 1000], [0, 1300]], bet))).toEqual(['start', 'bet', 'end']);
    });

    it('does not bet on a noise too short to be speech', () => {
      expect(types(run([[0.9, 200], [0, 1300]], bet))).toEqual(['start', 'discard']);
    });

    it('makes no bets unless asked', () => {
      expect(types(run([[0.9, 2000], [0, 500], [0.9, 1500], [0, 1300]]))).toEqual(['start', 'end']);
    });
  });

  it('«Sugerir» closes a phrase in progress that has enough speech, and the next words start a new one', () => {
    const s = new Segmenter();
    for (let i = 0; i < Math.round(1500 / FRAME_MS); i++) s.push(frame(), 0.9);
    const cut = s.cut();
    expect(cut?.type).toBe('end');
    expect(s.speaking).toBe(false);
    expect(s.push(frame(), 0.9)?.type).toBe('start');
  });

  it('«Sugerir» leaves open a phrase that just started, so its first words are not lost', () => {
    const s = new Segmenter();
    for (let i = 0; i < Math.round(200 / FRAME_MS); i++) s.push(frame(), 0.9);
    expect(s.cut()).toBeNull();
    expect(s.speaking).toBe(true);
    for (let i = 0; i < Math.round(1500 / FRAME_MS); i++) s.push(frame(), 0.9);
    const ev = s.flush();
    expect(ev?.type === 'end' && ev.segment.end - ev.segment.start).toBeGreaterThan(1.6);
  });

  it('«Sugerir» does nothing when nobody is talking', () => {
    expect(new Segmenter().cut()).toBeNull();
  });

  it('in pause the clock goes on, and a new meeting puts it back at zero', () => {
    const s = new Segmenter();
    for (let i = 0; i < 100; i++) s.skip(); // 3.2 s in pause
    expect(s.push(frame(), 0.9)).toEqual({ type: 'start', start: 3.2 });
    s.restart();
    expect(s.speaking).toBe(false);
    expect(s.push(frame(), 0.9)).toEqual({ type: 'start', start: 0 });
  });
});
