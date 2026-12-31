'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const playwright = require('@playwright/test');
const { build } = require('../scripts/build.js');

const SRC = path.join(__dirname, '..', 'pwa');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const LOG = {
  '2.0.0': '## [2.0.0] - 2026-12-31\n- Eerste versie\n',
  '2.1.0': '## [2.1.0] - 2027-01-10\n- Blauwe knoppen\n- Snellere lijst\n',
  '2.2.0': '## [2.2.0] - 2027-01-20\n- Grafiek per week\n',
};

// Bootst GitHub Pages na, met een submap en caching, en kan offline gaan of bestanden breken
class Site {
  constructor() {
    this.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prospero-e2e-'));
    this.reset();
  }
  reset() { this.down = false; this.missing = new Set(); this.corrupt = new Set(); this.hang = new Set(); this.slow = 0; this.requests = []; }

  start() {
    this.server = http.createServer((req, res) => {
      if (this.down) return req.socket.destroy();
      const url  = new URL(req.url, 'http://x');
      const file = url.pathname.replace(/^\/BudgetApp\//, '') || 'index.html';
      this.requests.push(file + url.search);
      const full = path.join(this.dir, 'dist', file);
      if (this.hang.has(file)) return;
      if (!url.pathname.startsWith('/BudgetApp/') || this.missing.has(file) || !fs.existsSync(full)) { res.writeHead(404); return res.end('404'); }
      const send = () => {
        res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'max-age=600' });
        res.end(this.corrupt.has(file) ? 'kapot(((' : fs.readFileSync(full));
      };
      // Enkel de downloads van de service worker (?v=) vertragen
      if (this.slow && url.searchParams.has('v')) setTimeout(send, this.slow); else send();
    });
    return new Promise(r => this.server.listen(0, '127.0.0.1', () => { this.url = `http://localhost:${this.server.address().port}/BudgetApp/`; r(); }));
  }
  stop() { this.server.closeAllConnections(); return new Promise(r => this.server.close(r)); }

  publish(version, commit, { changedSW = false, src = SRC } = {}) {
    const upTo = Object.keys(LOG).filter(v => v <= version).reverse().map(v => LOG[v]).join('\n');
    build({ src, out: path.join(this.dir, 'dist'), version, commit, changelog: upTo });
    if (changedSW) fs.appendFileSync(path.join(this.dir, 'dist', 'sw.js'), `\n// gewijzigd ${commit}\n`);
  }
}

// Een browser met een echt profiel: sluiten en heropenen is dus echt sluiten
class Device {
  constructor(browserName) { this.type = playwright[browserName]; this.profile = fs.mkdtempSync(path.join(os.tmpdir(), 'prospero-profiel-')); this.errors = []; }
  // today: 'JJJJ-MM-DD' laat de app denken dat het die dag is
  async open(url, { today, ...options } = {}) {
    // Zonder schuivende vensters: de test tikt anders binnen 50 ms op een knop die nog beweegt (gemeten: 1 op 480 in WebKit)
    this.context = await this.type.launchPersistentContext(this.profile, { viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', locale: 'nl-BE', timezoneId: 'Europe/Brussels', acceptDownloads: true, ...options });
    const page = this.context.pages()[0] || await this.context.newPage();
    // WebKit meldt het als fout wanneer een pagina herlaadt terwijl ze nog op updates controleert
    page.on('pageerror', e => { if (!/version\.json\?t=\d+ due to access control checks/.test(e.message)) this.errors.push(e.message); });
    // De app mag met geen enkele andere server praten
    page.on('request', r => { if (/^https?:/.test(r.url()) && !r.url().startsWith(new URL(url).origin)) this.errors.push('externe verbinding: ' + r.url()); });
    if (today) await page.clock.setFixedTime(new Date(today + 'T12:00:00+01:00'));
    await page.goto(url);
    // Pas klaar als ook de controle op "wat is nieuw" gebeurd is, anders opent dat venster midden in de test
    await page.waitForFunction(() => document.querySelectorAll('.day-btn').length === 7 && localStorage.getItem('prospero_seen_version') &&
      (typeof _booted === 'undefined' || _booted)); // versies vóór 2.1.0 kennen _booted niet
    return page;
  }
  // De browser schrijft service worker en caches met wat vertraging naar schijf
  async quit() { await this.context.pages()[0].waitForTimeout(2500); await this.context.close(); }
}

// Pagina en scripts moeten altijd van dezelfde versie zijn
async function version(page) {
  const v = await page.evaluate(() => ({ html: document.documentElement.dataset.version, js: APP_VERSION,
    worker: performance.getEntriesByType('navigation').map(n => n.workerStart), controlled: !!navigator.serviceWorker.controller }));
  playwright.expect(v.html, JSON.stringify(v)).toBe(v.js);
  return v.js;
}
// waitForFunction wacht niet op een async functie, expect.poll met evaluate wel
const waitForOffline = page => playwright.expect.poll(() => page.evaluate(async () => {
  const reg = await navigator.serviceWorker.getRegistration();
  return !!(reg && reg.active && navigator.serviceWorker.controller);
}), { timeout: 15000 }).toBe(true);
const appCaches = page => page.evaluate(async () => (await caches.keys()).filter(k => k.startsWith('prospero-app-')));

const test = playwright.test.extend({
  site: async ({}, use) => { const s = new Site(); await s.start(); await use(s); await s.stop(); fs.rmSync(s.dir, { recursive: true, force: true }); },
  device: async ({ browserName }, use, info) => {
    playwright.expect(browserName).toBe(info.project.name); // anders test je stilletjes twee keer dezelfde browser
    const d = new Device(browserName); 
    await use(d);
    if (d.context) await d.context.close().catch(() => {});
    fs.rmSync(d.profile, { recursive: true, force: true });
  },
});

module.exports = { test, expect: playwright.expect, version, waitForOffline, appCaches };
