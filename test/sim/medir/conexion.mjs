// Times a request with no key on a new connection and on a reused one, after different idle times.
const hosts = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function hit(url) {
  const t = performance.now();
  const r = await fetch(url, { method: 'GET' });
  await r.arrayBuffer();
  return Math.round(performance.now() - t);
}
for (const url of hosts) {
  const out = [];
  out.push(['nueva', await hit(url)]);
  for (const idle of [0, 0, 1000, 3000, 5000, 8000, 15000, 30000]) {
    await sleep(idle);
    out.push([`tras ${idle / 1000}s`, await hit(url)]);
  }
  console.log(url, out.map(([k, v]) => `${k}: ${v} ms`).join(' | '));
}
