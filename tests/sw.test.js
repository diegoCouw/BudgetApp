'use strict';
// De service worker zonder browser: wat gebeurt er als Cache Storage hapert?
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SCOPE = 'https://voorbeeld.be/BudgetApp/';

function start({ failures }) {
  const on = {}, log = { reads: 0, network: 0 };
  class Response { constructor(body, init = {}) { this.body = body; this.status = init.status || 200; } async json() { return JSON.parse(this.body); } }
  const stores = {
    'prospero-meta': { [SCOPE + '__active-version__']: '{"version":"1.0.0","cache":"prospero-app-1.0.0"}' },
    'prospero-app-1.0.0': { [SCOPE + 'index.html']: 'OUDE APP' },
  };
  const caches = {
    has: async n => n in stores,
    open: async n => {
      if (log.reads++ < failures) throw new TypeError('Internal error');
      return { match: async u => (u in stores[n] ? new Response(stores[n][u]) : undefined) };
    },
  };
  const self = { registration: { scope: SCOPE }, addEventListener: (t, f) => { on[t] = f; } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../pwa/sw.js'), 'utf8'),
    { self, caches, Response, URL, setTimeout: f => setTimeout(f, 0), fetch: async () => { log.network++; return new Response('NIEUWE APP'); } });
  const open = file => new Promise((resolve, reject) => on.fetch({
    request: { method: 'GET', url: SCOPE + file, mode: 'navigate' }, respondWith: p => p.then(resolve, reject), waitUntil() {},
  }));
  return { open, log };
}

test('een tijdelijke fout van de opslag wordt opnieuw geprobeerd', async () => {
  const sw = start({ failures: 3 });
  expect((await sw.open('')).body).toBe('OUDE APP');
  expect(sw.log.network).toBe(0);
});

test('blijft de opslag falen, dan verschijnt uitleg en nooit een versie van het netwerk', async () => {
  const sw = start({ failures: Infinity });
  const res = await sw.open('');
  expect(res.status).toBe(503);
  expect(res.body).toContain('Je gegevens zijn niet gewist');
  expect(sw.log.network).toBe(0);
});

test('een ontbrekend bestand komt nooit van het netwerk', async () => {
  const sw = start({ failures: 0 });
  expect((await sw.open('js/nieuw.js')).status).toBe(404);
  expect(sw.log.network).toBe(0);
});
