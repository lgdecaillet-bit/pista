import { describe, expect, it } from 'vitest';
import { Bets } from './bets';

describe('Bets', () => {
  it('a bet that stands is the phrase: nothing more to transcribe', () => {
    const b = new Bets();
    b.place('ellos', 1);
    const r = b.result(1);
    expect(r.show).toBe(true);
    r.bet!.lineId = 10;
    expect(b.end('ellos', 2)).toMatchObject({ transcribe: false, removeNow: [], stands: { jobId: 1, done: true } });
  });

  it('the phrase can close before the bet comes back', () => {
    const b = new Bets();
    b.place('ellos', 1);
    expect(b.end('ellos', 2).transcribe).toBe(false);
    expect(b.result(1).show).toBe(true);
  });

  it('a bet they talked over before it came back is thrown away', () => {
    const b = new Bets();
    b.place('ellos', 1);
    b.resume('ellos');
    expect(b.result(1).show).toBe(false);
    expect(b.end('ellos', 2)).toEqual({ transcribe: true, removeNow: [] });
    expect(b.result(2)).toMatchObject({ show: true, replaces: [] });
  });

  it('a bet already on screen is replaced by the whole phrase', () => {
    const b = new Bets();
    b.place('ellos', 1);
    b.result(1).bet!.lineId = 10;
    b.resume('ellos');
    expect(b.end('ellos', 2).transcribe).toBe(true);
    expect(b.result(2).replaces).toEqual([10]);
  });

  it('a second bet that stands replaces the first one shown', () => {
    const b = new Bets();
    b.place('ellos', 1);
    b.result(1).bet!.lineId = 10;
    b.resume('ellos');
    b.place('ellos', 2);
    expect(b.end('ellos', 3).transcribe).toBe(false);
    expect(b.result(2).replaces).toEqual([10]);
  });

  it('when the standing bet is already on screen, the old line goes at once', () => {
    const b = new Bets();
    b.place('ellos', 1);
    b.result(1).bet!.lineId = 10;
    b.resume('ellos');
    b.place('ellos', 2);
    b.result(2).bet!.lineId = 11;
    expect(b.end('ellos', 3)).toMatchObject({ transcribe: false, removeNow: [10], stands: { jobId: 2, done: true } });
  });

  it('a phrase with no bet is transcribed as before', () => {
    const b = new Bets();
    expect(b.end('yo', 1)).toEqual({ transcribe: true, removeNow: [] });
    expect(b.result(1)).toMatchObject({ show: true, replaces: [] });
  });

  it('pausing calls every open bet off', () => {
    const b = new Bets();
    b.place('ellos', 1);
    b.clear();
    expect(b.result(1).show).toBe(false);
  });
});
