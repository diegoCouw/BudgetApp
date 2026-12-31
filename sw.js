// ── Prospero service worker ─────────────────────────────────────────────────
// Een nieuwe versie wordt NOOIT vanzelf actief. Cache Storage bevat een verwijzing
// naar de actieve versie, en enkel uit die cache worden bestanden geserveerd.
// De verwijzing verandert alleen na "Update nu" (APPLY_UPDATE).
//
// De browser kan een gewijzigde sw.js zelf activeren zodra alle vensters dicht zijn.
// Dat is ongevaarlijk: ook die leest de verwijzing en toont dus de oude app.
// Verander daarom META, POINTER en de inhoud van de verwijzing nooit zonder overgang.
const META    = 'prospero-meta';
const PREFIX  = 'prospero-app-';
const LEGACY  = 'budget-';                  // caches van vóór v2.0.0
const SCOPE   = self.registration.scope;
const POINTER = SCOPE + '__active-version__';
const NETWORK_ONLY = ['version.json', 'precache.json', 'sw.js'];

// ── Verwijzing naar de actieve versie ───────────────────────────────────────
async function getActive() {
  const res = await (await caches.open(META)).match(POINTER);
  return res ? res.json() : null;           // { version, cache }
}

async function setActive(active) {
  await (await caches.open(META)).put(POINTER, new Response(JSON.stringify(active)));
}

async function clearActive() {
  await (await caches.open(META)).delete(POINTER);
}

async function deleteOldCaches(keep) {
  const keys = await caches.keys();
  await Promise.all(keys.filter(k => (k.startsWith(PREFIX) || k.startsWith(LEGACY)) && k !== keep)
    .map(k => caches.delete(k)));
}

// ── Downloaden en controleren ───────────────────────────────────────────────
async function fetchManifest(signal) {
  const res = await fetch(SCOPE + 'precache.json?t=' + Date.now(), { cache: 'no-store', signal });
  if (!res.ok) throw new Error('precache.json: HTTP ' + res.status);
  const manifest = await res.json();
  if (!manifest.version || !Array.isArray(manifest.files) || !manifest.files.length) throw new Error('precache.json is ongeldig');
  return manifest;
}

async function sha256(buf) {
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

// Vult een nieuwe cache. Klopt er één bestand niet, dan verdwijnt de hele cache.
async function downloadVersion(manifest, signal, onProgress) {
  const name = PREFIX + manifest.version;
  await caches.delete(name);
  const cache = await caches.open(name);
  const queue = manifest.files.slice();
  let done = 0;

  async function worker() {
    while (queue.length) {
      const file = queue.shift();
      const url  = new URL(file.url, SCOPE).href;
      // De hash in de URL omzeilt een verouderde kopie op de servers van GitHub Pages
      const res  = await fetch(url + '?v=' + file.hash, { cache: 'no-store', signal });
      if (!res.ok) throw new Error(file.url + ': HTTP ' + res.status);
      const body = await res.arrayBuffer();
      if (await sha256(body) !== file.hash) throw new Error(file.url + ': beschadigd');
      signal.throwIfAborted();
      await cache.put(url, new Response(body, { headers: { 'Content-Type': res.headers.get('Content-Type') || 'application/octet-stream' } }));
      onProgress(++done, manifest.files.length);
    }
  }

  const results = await Promise.allSettled([worker(), worker(), worker(), worker()].map(p => p.catch(e => { queue.length = 0; throw e; })));
  const failed  = results.find(r => r.status === 'rejected');
  if (failed || signal.aborted) {
    await caches.delete(name);
    throw failed ? failed.reason : new Error('geannuleerd');
  }
  return { version: manifest.version, cache: name };
}

// Enkel bij de allereerste installatie, of als de browser de cache zelf heeft gewist
let _installing = null;
function installFirstVersion() {
  _installing = _installing || (async () => {
    const active = await downloadVersion(await fetchManifest(), new AbortController().signal, () => {});
    await setActive(active);
  })().finally(() => { _installing = null; });
  return _installing;
}

// ── Levenscyclus ────────────────────────────────────────────────────────────
self.addEventListener('install', e => {
  // Chromium vraagt bij het openen index.html soms ook zelf aan het netwerk, naast deze service worker.
  // Zo kan een nieuwe index.html bij oude scripts belanden. Deze route schakelt dat uit.
  if (e.addRoutes) {
    try {
      e.waitUntil(Promise.resolve(e.addRoutes({ condition: { urlPattern: new URLPattern({}) }, source: 'fetch-event' })).catch(() => {}));
    } catch (_) {}
  }
  // Is er al een actieve versie, dan verandert er niets: geen download, geen skipWaiting.
  e.waitUntil((async () => { if (!await getActive()) await installFirstVersion(); })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const active = await getActive();
    if (active) await deleteOldCaches(active.cache);
    await self.clients.claim();
  })());
});

// ── Bestanden serveren ──────────────────────────────────────────────────────
// Safari geeft vlak na het starten soms een interne fout op Cache Storage. Even later lukt het wel.
async function withRetry(read) {
  for (let i = 0; ; i++) {
    try { return await read(); }
    catch (err) { if (i === 4) throw err; await new Promise(r => setTimeout(r, 50 << i)); }
  }
}

// Bestand uit de actieve cache, of null als de browser die cache heeft opgeruimd
async function fromActive(file) {
  const active = await getActive();
  if (active && await caches.has(active.cache)) {
    // Nooit een ontbrekend bestand van het netwerk halen: dat kan al van een nieuwere versie zijn
    return await (await caches.open(active.cache)).match(SCOPE + file) || new Response('Niet gevonden', { status: 404 });
  }
  // De verwijzing moet weg vóór een nieuwe installatie, anders serveren we uit een cache die nog halfvol is
  if (active) await clearActive();
  return null;
}

const RETRY_PAGE = '<!doctype html><html lang="nl"><meta charset="utf-8"><meta name="viewport" content="width=device-width">' +
  '<title>Prospero</title><body style="font:17px/1.5 system-ui;padding:80px 24px;text-align:center"><h1 style="font-size:20px">Prospero kon niet openen</h1>' +
  '<p>Je gegevens zijn niet gewist.</p><p><a href="./">Opnieuw proberen</a></p>';

self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || !url.href.startsWith(SCOPE)) return;
  const file = url.pathname.slice(new URL(SCOPE).pathname.length) || 'index.html';
  if (NETWORK_ONLY.includes(file)) return;

  e.respondWith((async () => {
    let hit;
    try { hit = await withRetry(() => fromActive(file)); }
    catch (_) { return new Response(RETRY_PAGE, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }); }
    if (hit) return hit;
    // De browser heeft de cache opgeruimd: online verder werken en opnieuw installeren
    if (req.mode === 'navigate') e.waitUntil(installFirstVersion().catch(() => {}));
    return fetch(req);
  })());
});

// ── Update na bevestiging door de gebruiker ─────────────────────────────────
let _current = null; // { id, abort, finished }

async function applyUpdate(id, version, reply) {
  if (_current) { _current.abort.abort(); await _current.finished; }
  const abort = new AbortController();
  let finish;
  _current = { id, abort, finished: new Promise(r => { finish = r; }) };
  try {
    const active = await getActive();
    if (!active || active.version !== version) {
      const manifest = await fetchManifest(abort.signal);
      if (manifest.version !== version) throw new Error('precache.json hoort bij ' + manifest.version);
      const next = await downloadVersion(manifest, abort.signal,
        (done, total) => reply({ type: 'PROGRESS', id, done, total }));
      if (abort.signal.aborted) { await caches.delete(next.cache); throw new Error('geannuleerd'); }
      await setActive(next);
      await deleteOldCaches(next.cache);
    }
    reply({ type: 'DONE', id });
    // Alleen hier: de gebruiker heeft bevestigd en de nieuwe versie is volledig gecontroleerd
    if (self.registration.waiting) await self.skipWaiting();
  } catch (err) {
    reply({ type: 'FAILED', id, reason: String(err && err.message || err) });
  } finally {
    _current = null;
    finish();
  }
}

self.addEventListener('message', e => {
  const msg = e.data;
  // Versies vóór 2.0.0 sturen deze tekst nadat de gebruiker de update bevestigde
  if (msg === 'skipWaiting') { self.skipWaiting(); return; }
  if (!msg) return;
  if (msg.type === 'APPLY_UPDATE') {
    e.waitUntil(applyUpdate(msg.id, msg.version, m => e.ports[0].postMessage(m)));
  } else if (msg.type === 'CANCEL_UPDATE' && _current && _current.id === msg.id) {
    _current.abort.abort();
  }
});

// ── Meldingen ───────────────────────────────────────────────────────────────
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(
    clients.matchAll({ type: 'window' }).then(list => {
      const open = list.find(c => c.url.startsWith(SCOPE) && 'focus' in c);
      return open ? open.focus() : clients.openWindow(SCOPE);
    })
  );
});
