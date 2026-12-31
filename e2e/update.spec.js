'use strict';
const { test, expect, version, waitForOffline, appCaches } = require('./helpers.js');

const V1 = '2.0.0+aaaaaaa', V2 = '2.1.0+bbbbbbb';

async function install(site, device) {
  site.publish('2.0.0', 'aaaaaaa');
  const page = await device.open(site.url);
  await waitForOffline(page);
  await page.evaluate(() => { localStorage.setItem('eigen', 'bewaard'); return addTx({ amount: 12.5, cat: 'overig', date: todayISO(), ym: todayISO().slice(0, 7), desc: 'Test', ts: 1, type: 'expense', tags: [] }); });
  return page;
}
async function reopen(site, device) { await device.quit(); return device.open(site.url); }
async function expectDataKept(page) {
  expect(await page.evaluate(async () => [localStorage.getItem('eigen'), (await getAllTxs()).map(t => t.desc)])).toEqual(['bewaard', ['Test']]);
}
async function updateNow(page, expected) {
  await page.click('#upd-now');
  await page.waitForFunction(v => typeof APP_VERSION !== 'undefined' && APP_VERSION === v, expected);
}
async function manualCheck(page) { await page.click('#settings-btn'); await page.click('#check-upd-btn'); }

test.afterEach(({ device }) => { expect(device.errors).toEqual([]); });

test('offline openen werkt, zonder foutmelding', async ({ site, device }) => {
  await install(site, device);
  site.down = true;
  const page = await reopen(site, device);
  expect(await version(page)).toBe(V1);
  await expectDataKept(page);
  await expect(page.locator('#moverlay')).toBeHidden();
});

test('venster toont versies en wijzigingen; na "Later" en heropenen draait de oude versie', async ({ site, device }) => {
  await install(site, device);
  site.publish('2.2.0', 'bbbbbbb');
  let page = await reopen(site, device);
  await expect(page.locator('#upd-cur')).toHaveText(V1);
  await expect(page.locator('#upd-new')).toHaveText('2.2.0+bbbbbbb');
  await expect(page.locator('#upd-changes li')).toHaveText(['Grafiek per week', 'Blauwe knoppen', 'Snellere lijst']);
  await page.click('#upd-later');

  for (let i = 0; i < 2; i++) {
    page = await reopen(site, device);
    await page.waitForFunction(() => !_checking);
    expect(await version(page)).toBe(V1);
    await page.waitForTimeout(1200);
    await expect(page.locator('#moverlay')).toBeHidden();
  }
  await page.click('#settings-btn');
  await page.click('#show-upd-btn');
  await expect(page.locator('#upd-new')).toHaveText('2.2.0+bbbbbbb');
});

test('zonder bevestiging blijft alles van de oude versie, ook al staat de nieuwe online', async ({ site, device, browserName }) => {
  await install(site, device);
  site.publish('2.1.0', 'bbbbbbb');
  for (let i = 0; i < 3; i++) {
    await device.quit();
    site.requests.length = 0;
    const page = await device.open(site.url);
    await page.waitForFunction(() => _update);
    expect(await version(page)).toBe(V1);
    // WebKit vraagt bij een koude start index.html ook zelf op, maar gebruikt het antwoord niet (zie version())
    const allowed = browserName === 'webkit' ? /^(version\.json|sw\.js|index\.html)/ : /^(version\.json|sw\.js)/;
    expect(site.requests.filter(r => !allowed.test(r))).toEqual([]);
  }
});

test('heeft de browser de cache opgeruimd, dan herstelt de app zich', async ({ site, device }) => {
  let page = await install(site, device);
  await page.evaluate(async () => { for (const k of await caches.keys()) if (k.startsWith('prospero-app-')) await caches.delete(k); });
  site.slow = 200; // de app moet ook werken terwijl het herstel nog bezig is
  await page.reload();
  await page.waitForFunction(() => document.querySelectorAll('.day-btn').length === 7);
  await expect.poll(() => page.evaluate(async () => !!await (await caches.open('prospero-meta')).match(location.href + '__active-version__'))).toBe(true);
  expect(await appCaches(page)).toEqual(['prospero-app-' + V1]);
  site.down = true;
  page = await reopen(site, device);
  await expectDataKept(page);
});

test('"Update nu" activeert de nieuwe versie, ruimt op en behoudt de gegevens', async ({ site, device }) => {
  await install(site, device);
  site.publish('2.1.0', 'bbbbbbb');
  let page = await reopen(site, device);
  await updateNow(page, V2);
  await expect(page.locator('#toast')).toContainText('2.1.0');
  await expectDataKept(page);
  expect(await appCaches(page)).toEqual(['prospero-app-' + V2]);
  site.down = true;
  page = await reopen(site, device);
  expect(await version(page)).toBe(V2);
  await expectDataKept(page);
});

test('zelfde nummer, andere commit: kleine verbeteringen', async ({ site, device }) => {
  await install(site, device);
  site.publish('2.0.0', 'ccccccc');
  const page = await reopen(site, device);
  await expect(page.locator('#upd-changes')).toHaveText('Kleine verbeteringen achter de schermen.');
  await updateNow(page, '2.0.0+ccccccc');
});

for (const kind of ['missing', 'corrupt']) {
  test(`${kind === 'missing' ? 'ontbrekend' : 'beschadigd'} bestand: oude versie blijft werken en opnieuw proberen lukt`, async ({ site, device }) => {
    await install(site, device);
    site.publish('2.1.0', 'bbbbbbb');
    site[kind].add('js/render.js');
    let page = await reopen(site, device);
    await page.click('#upd-now');
    await expect(page.locator('#upd-error')).toContainText('Je huidige versie blijft gewoon werken');
    expect(await appCaches(page)).toEqual(['prospero-app-' + V1]);

    page = await reopen(site, device);
    expect(await version(page)).toBe(V1);
    await expectDataKept(page);
    site[kind].clear();
    await updateNow(page, V2);
    await expectDataKept(page);
  });
}

test('mislukt en meteen "Opnieuw proberen" lukt', async ({ site, device }) => {
  await install(site, device);
  site.publish('2.1.0', 'bbbbbbb');
  site.missing.add('css/app.css');
  const page = await reopen(site, device);
  await page.click('#upd-now');
  await expect(page.locator('#upd-now')).toHaveText('Opnieuw proberen');
  site.missing.clear();
  await updateNow(page, V2);
});

test('vastgelopen download mislukt en late berichten veranderen niets', async ({ site, device }) => {
  await install(site, device);
  site.publish('2.1.0', 'bbbbbbb');
  site.hang.add('js/render.js');
  const page = await reopen(site, device);
  await page.evaluate(() => { UPDATE_STALL_MS = 1500; });
  await page.click('#upd-now');
  await expect(page.locator('#upd-text')).toContainText('Downloaden');
  await expect(page.locator('#upd-error')).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(page.locator('#upd-error')).toBeVisible();
  expect(await version(page)).toBe(V1);
  await expect.poll(() => appCaches(page)).toEqual(['prospero-app-' + V1]);
});

test('ook een gewijzigde sw.js wacht op bevestiging', async ({ site, device }) => {
  await install(site, device);
  site.publish('2.1.0', 'bbbbbbb', { changedSW: true });
  let page = await reopen(site, device);
  await expect.poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration()).waiting)).toBe(true);
  await page.click('#upd-later');
  for (let i = 0; i < 2; i++) {
    page = await reopen(site, device);
    expect(await version(page)).toBe(V1);
    expect(await appCaches(page)).toEqual(['prospero-app-' + V1]);
  }
  await manualCheck(page);
  await updateNow(page, V2);
  await expectDataKept(page);
});

test('gewijzigde sw.js in dezelfde sessie: bevestigen activeert app én service worker', async ({ site, device }) => {
  const page = await install(site, device);
  site.publish('2.1.0', 'bbbbbbb', { changedSW: true });
  await manualCheck(page);
  await updateNow(page, V2);
  expect(await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return !!r.waiting; })).toBe(false);
  await expectDataKept(page);
});

test('handmatig controleren geeft een duidelijk antwoord', async ({ site, device }) => {
  const page = await install(site, device);
  await manualCheck(page);
  await expect(page.locator('#upd-feedback')).toContainText('nieuwste versie');
  site.missing.add('version.json');
  await page.click('#check-upd-btn');
  await expect(page.locator('#upd-feedback')).toContainText('mislukt');
  await page.evaluate(() => Object.defineProperty(navigator, 'onLine', { value: false, configurable: true }));
  await page.click('#check-upd-btn');
  await expect(page.locator('#upd-feedback')).toContainText('Geen internet');
  expect(site.requests.filter(r => r.startsWith('version.json')).every(r => /\?t=\d+$/.test(r))).toBe(true);
});

test('controleert bij nieuw internet en na meer dan 3 uur, niet eerder', async ({ site, device }) => {
  const page = await install(site, device);
  await page.waitForFunction(() => !_checking);
  const checks = () => site.requests.filter(r => r.startsWith('version.json')).length;
  const back = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const before = checks();
  await back(); await page.waitForTimeout(500);
  expect(checks()).toBe(before);
  await page.evaluate(() => localStorage.setItem('prospero_update_checked', String(Date.now() - 3 * 3600e3 - 1000)));
  await back(); await expect.poll(checks).toBe(before + 1);
  await page.waitForFunction(() => !_checking);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(checks).toBe(before + 2);
});

test('onderbreekt het invoeren niet: het venster komt pas nadat je klaar bent', async ({ site, device }) => {
  const page = await install(site, device);
  await page.click('#fab');
  await page.fill('#amt-in', '9.99');
  site.publish('2.1.0', 'bbbbbbb');
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForFunction(() => _updateQueued);
  await page.waitForTimeout(1000);
  await expect(page.locator('#amt-in')).toHaveValue('9.99');
  await page.click('[data-cat=overig]');
  await page.click('#save-btn');
  await expect(page.locator('#upd-new')).toHaveText(V2);
});
