// Counts test-colour pixels in a screenshot. Usage: node pixels.js <image> [rects.json | rectsJson]
// Prints JSON: whole-image share of magenta (protected window) and green (control window),
// and, for each named rect, the share of magenta, green and near-black pixels inside it.
const { execFileSync } = require('child_process');
const fs = require('fs');
const [img, rectsJson] = process.argv.slice(2);
const [w, h] = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', img])
  .toString().trim().split(',').map(Number);
const buf = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', img, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 28 });
const isMag = (r, g, b) => r > 230 && g < 40 && b > 230;
const isGrn = (r, g, b) => r < 40 && g > 230 && b < 40;
const isBlk = (r, g, b) => r < 12 && g < 12 && b < 12;
function count(x0, y0, rw, rh) {
  let n = 0, m = 0, g = 0, k = 0;
  const x1 = Math.min(w, x0 + rw), y1 = Math.min(h, y0 + rh);
  for (let y = Math.max(0, y0); y < y1; y += 2) for (let x = Math.max(0, x0); x < x1; x += 2) {
    const i = (y * w + x) * 3, r = buf[i], gg = buf[i + 1], b = buf[i + 2];
    n++; if (isMag(r, gg, b)) m++; if (isGrn(r, gg, b)) g++; if (isBlk(r, gg, b)) k++;
  }
  const f = v => n ? +(v / n).toFixed(4) : 0;
  return { magenta: f(m), green: f(g), black: f(k) };
}
const out = { w, h, whole: count(0, 0, w, h), rects: {} };
const rects = rectsJson ? JSON.parse(rectsJson.endsWith('.json') ? fs.readFileSync(rectsJson, 'utf8') : rectsJson) : null;
if (rects) for (const [name, r] of Object.entries(rects)) {
  // Trim 8 px so window edges and shadows do not count.
  out.rects[name] = count(r.x + 8, r.y + 8, r.w - 16, r.h - 16);
}
console.log(JSON.stringify(out));
