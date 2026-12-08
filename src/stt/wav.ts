/** 16-bit mono PCM WAV from float samples. */
export function encodeWav(samples: Float32Array, sampleRate = 16000): Uint8Array {
  const b = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (o: number, s: string) => [...s].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  b.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVEfmt ');
  b.setUint32(16, 16, true);
  b.setUint16(20, 1, true);
  b.setUint16(22, 1, true);
  b.setUint32(24, sampleRate, true);
  b.setUint32(28, sampleRate * 2, true);
  b.setUint16(32, 2, true);
  b.setUint16(34, 16, true);
  text(36, 'data');
  b.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++)
    b.setInt16(44 + i * 2, Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767))), true);
  return new Uint8Array(b.buffer);
}

/** Reads a 16-bit PCM WAV (any channel count; the first channel is kept). */
export function decodeWav(bytes: Uint8Array): { sampleRate: number; samples: Float32Array } {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let o = 12, fmt = { channels: 1, rate: 16000, bits: 16 };
  while (o + 8 <= v.byteLength) {
    const id = String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
    const size = v.getUint32(o + 4, true);
    if (id === 'fmt ') fmt = { channels: v.getUint16(o + 10, true), rate: v.getUint32(o + 12, true), bits: v.getUint16(o + 22, true) };
    if (id === 'data') {
      if (fmt.bits !== 16) throw new Error('Solo WAV de 16 bits');
      const n = Math.floor(size / 2 / fmt.channels);
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) out[i] = v.getInt16(o + 8 + i * 2 * fmt.channels, true) / 32768;
      return { sampleRate: fmt.rate, samples: out };
    }
    o += 8 + size + (size % 2);
  }
  throw new Error('WAV sin datos');
}
