import { expect, it } from 'vitest';
import { decodeWav, encodeWav } from './wav';

it('round-trips samples', () => {
  const s = Float32Array.from([0, 0.5, -0.5, 0.25]);
  const back = decodeWav(encodeWav(s));
  expect(back.sampleRate).toBe(16000);
  back.samples.forEach((x, i) => expect(x).toBeCloseTo(s[i], 3));
});
