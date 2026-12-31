// Controleert na de publicatie of de site echt de nieuwe versie geeft, en elk bestand klopt.
// Gebruik: node scripts/verify-live.js <url> <verwachte versie>
'use strict';
const crypto = require('crypto');

const base = process.argv[2], expected = process.argv[3];
const get = f => fetch(`${base}${f}?t=${Date.now()}`, { cache: 'no-store' });
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  let live = 'onbereikbaar';
  for (let i = 0; i < 30; i++) {            // GitHub Pages heeft tijd nodig
    try { live = (await (await get('version.json')).json()).version; } catch (_) {}
    if (live === expected) break;
    await wait(10000);
  }
  if (live !== expected) throw new Error(`de site geeft ${live}, verwacht was ${expected}`);

  const manifest = await (await get('precache.json')).json();
  if (manifest.version !== expected) throw new Error('precache.json hoort bij een andere versie');
  for (const f of manifest.files) {
    const res  = await get(f.url);
    const hash = crypto.createHash('sha256').update(Buffer.from(await res.arrayBuffer())).digest('hex');
    if (!res.ok || hash !== f.hash) throw new Error(`${f.url} klopt niet (HTTP ${res.status})`);
  }
  console.log(`Live en gecontroleerd: ${expected}, ${manifest.files.length} bestanden`);
})().catch(e => { console.error('CONTROLE NA PUBLICATIE MISLUKT: ' + e.message); process.exit(1); });
