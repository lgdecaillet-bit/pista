import { describe, expect, it } from 'vitest';
import { Feed } from './feed';

function setup() {
  const calls: string[] = [];
  const feed = new Feed({
    partial: (s, t) => calls.push(`partial ${s} «${t}»`),
    final: (s, t) => calls.push(`final ${s} «${t}»`),
  });
  return { feed, calls };
}

describe('Feed', () => {
  it('a phrase of Yo goes in finished', () => {
    const { feed, calls } = setup();
    feed.closed('yo', { job: 1 });
    feed.heard('yo', 1, 'Hola, ¿cómo están?');
    expect(calls).toEqual(['final yo «Hola, ¿cómo están?»']);
  });

  it('a bet that came back before the phrase closed: asked at the pause, then closed with the same text', () => {
    const { feed, calls } = setup();
    feed.heard('ellos', 5, '¿Cuánto cuesta?');
    feed.closed('ellos', { stands: { jobId: 5, done: true } });
    expect(calls).toEqual(['partial ellos «¿Cuánto cuesta?»', 'final ellos «¿Cuánto cuesta?»']);
  });

  it('a bet still transcribing when the phrase closed: its text is the final one', () => {
    const { feed, calls } = setup();
    feed.closed('ellos', { stands: { jobId: 7, done: false } });
    feed.heard('ellos', 7, '¿Se conecta con SAP?');
    expect(calls).toEqual(['final ellos «¿Se conecta con SAP?»']);
  });

  it('a bet they talked over: the whole phrase is the final one', () => {
    const { feed, calls } = setup();
    feed.heard('ellos', 3, 'Queremos saber');
    // they spoke again: the bet is off, the phrase is transcribed whole as job 4
    feed.closed('ellos', { job: 4 });
    feed.heard('ellos', 4, 'Queremos saber si se conecta con SAP.');
    expect(calls).toEqual(['partial ellos «Queremos saber»', 'final ellos «Queremos saber si se conecta con SAP.»']);
  });

  it('a phrase that came out empty still closes, so the drafts go away', () => {
    const { feed, calls } = setup();
    feed.heard('ellos', 3, 'Mmm');
    feed.closed('ellos', { job: 4 });
    feed.heard('ellos', 4, '');
    expect(calls).toEqual(['partial ellos «Mmm»', 'final ellos «»']);
  });

  it('a bet that showed nothing asks nothing until the phrase closes', () => {
    const { feed, calls } = setup();
    feed.heard('ellos', 2, '');
    feed.closed('ellos', { stands: { jobId: 2, done: true } });
    expect(calls).toEqual(['final ellos «»']);
  });
});
