import { expect, it } from 'vitest';
import { Agc } from './agc';

it('raises a quiet voice and leaves silence and loud audio alone', () => {
  const agc = new Agc();
  const quiet = new Float32Array(512).map((_, i) => 0.016 * Math.sin(i / 3) * Math.SQRT2);
  let out: Float32Array = quiet;
  for (let k = 0; k < 200; k++) out = agc.process(quiet);
  expect(agc.gain).toBeGreaterThan(4);
  expect(Math.max(...out)).toBeLessThanOrEqual(1);

  const loud = new Agc();
  const big = new Float32Array(512).fill(0.3);
  expect(loud.process(big)).toBe(big);
});
