// Median time of a keyless request after different idle times on the same connection pool.
const url = process.argv[2];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function hit() {
  const t = performance.now();
  const r = await fetch(url);
  await r.arrayBuffer();
  return Math.round(performance.now() - t);
}
const med = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
await hit();
for (const idle of [0, 1000, 2000, 4000, 6000, 10000, 20000]) {
  const xs = [];
  for (let i = 0; i < 6; i++) { await sleep(idle); xs.push(await hit()); }
  console.log(`inactiva ${idle / 1000}s: mediana ${med(xs)} ms  [${xs.join(', ')}]`);
}
