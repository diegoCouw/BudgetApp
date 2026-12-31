'use strict';
// Volledige gebruikersscenario's, zoals iemand de app echt gebruikt. Bedragen worden op het scherm gelezen.
const fs = require('fs');
const { test, expect, waitForOffline } = require('./helpers.js');

const TODAY = '2026-12-15';
const eur = n => new RegExp('^\\+?' + (n < 0 ? '-' : '') + '€.' + Math.abs(n).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '\\.') + '$');

test.beforeEach(({ site }) => { site.publish('2.1.0', 'aaaaaaa'); });
test.afterEach(({ device }) => { expect(device.errors).toEqual([]); });

// ── Handelingen ──────────────────────────────────────────────────────────────
const closed = p => expect(p.locator('#moverlay')).toBeHidden();
async function close(p) { await p.keyboard.press('Escape'); await closed(p); }

async function add(p, { type = 'expense', amount, cat, desc = '', date, tags, split }) {
  await p.click('#fab');
  if (type !== 'expense') await p.click('#tt-' + type);
  await p.fill(type === 'transfer' ? '#trans-amt' : '#amt-in', String(amount));
  if (split) {
    await p.click('#split-toggle');
    for (let i = 2; i < split.length; i++) await p.click('#split-add-row');
    for (let i = 0; i < split.length; i++) {
      await p.locator('.split-cat').nth(i).selectOption(split[i][0]);
      await p.locator('.split-amt').nth(i).fill(String(split[i][1]));
    }
  } else if (type === 'expense') await p.click(`#cg [data-cat=${cat}]`);
  await p.fill('#desc-in', desc);
  if (date) await p.fill('#date-in', date);
  if (tags) await p.fill('#tags-in', tags);
  await p.click('#save-btn');
  await closed(p);
}
async function settings(p, link) { await p.click('#settings-btn'); await p.click('#link-' + link); await expect(p.locator('#add-item-btn, #rem-btn')).toBeVisible(); }
async function setBalance(p, amount) { await p.click('#h-balance'); await p.fill('#acc-balance', String(amount)); await p.click('#save-acc-btn'); await closed(p); }
async function addSavings(p, name, amount) {
  await settings(p, 'accounts'); await p.click('#add-item-btn');
  await p.fill('#acc-name', name); await p.fill('#acc-balance', String(amount)); await p.click('#save-acc-btn');
  await expect(p.locator('.settings-item', { hasText: name })).toBeVisible(); await close(p);
}
async function balances(p) {
  await settings(p, 'accounts');
  const out = {};
  for (const r of await p.locator('.settings-item').all()) out[await r.locator('.settings-item-label').innerText()] = await r.locator('span').innerText();
  if (await p.locator('#net-worth').count()) out.samen = await p.locator('#net-worth span').last().innerText();
  await close(p);
  return out;
}
const balance = p => p.locator('#h-balance strong');
const nav = (p, v) => p.click(`.nb[data-v=${v}]`);
const legend = (p, name) => p.locator('.leg-item', { hasText: name }).locator('.leg-amt');
const tile = (p, name) => p.locator('.tile', { hasText: name }).first().locator('strong');
async function openTx(p, text) { await nav(p, 'transacties'); await p.locator('#t-list .tx', { hasText: text }).first().click(); await expect(p.locator('#edit-btn')).toBeVisible(); }
async function del(p, id = '#del-btn') { await p.click(id); await p.click(id); await closed(p); }
async function exportFile(p) {
  await p.click('#settings-btn');
  const [d] = await Promise.all([p.waitForEvent('download'), p.click('#export-btn')]);
  const file = await d.path(); await expect(p.locator('#toast')).toContainText('Back-up gemaakt'); await close(p);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}
async function importFile(p, content, how) {
  await p.click('#settings-btn');
  await p.setInputFiles('#import-file', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(typeof content === 'string' ? content : JSON.stringify(content)) });
  if (!how) return;
  await p.click(how === 'replace' ? '#replace-btn' : '#merge-btn');
  if (how === 'replace') await p.click('#confirm-replace');
  await closed(p);
}

// ── Scenario's ───────────────────────────────────────────────────────────────
test('A — dagelijkse uitgaven met opsplitsing, en alles blijft na herladen', async ({ site, device }) => {
  const p = await device.open(site.url, { today: TODAY });
  await setBalance(p, 1000);
  await add(p, { amount: 12.35, cat: 'boodschappen', desc: 'Bakker', tags: 'ontbijt' });
  await add(p, { amount: 0.1, cat: 'transport', desc: 'Parking' });
  await add(p, { amount: 100, split: [['boodschappen', 60], ['transport', 25], ['overig', 15]], desc: 'Dagje uit' });
  const check = async () => {
    await expect(p.locator('.days-today')).toContainText('112,45');
    await expect(legend(p, 'Boodschappen')).toHaveText(eur(72.35));
    await expect(legend(p, 'Transport')).toHaveText(eur(25.1));
    await expect(legend(p, 'Overig')).toHaveText(eur(15));
    await expect(balance(p)).toHaveText(eur(887.55));
  };
  await check();
  await p.reload();
  await check();
});

test('A — een verdeling die niet klopt wordt geweigerd, alle delen samen verwijderen kan', async ({ site, device }) => {
  const p = await device.open(site.url, { today: TODAY });
  await p.click('#fab'); await p.fill('#amt-in', '100'); await p.click('#split-toggle');
  await p.locator('.split-amt').nth(0).fill('60'); await p.locator('.split-amt').nth(1).fill('39.99');
  await expect(p.locator('#split-remaining')).toContainText('0,01');
  await p.click('#save-btn');
  await expect(p.locator('#form-err')).toContainText('verdeling');
  await p.locator('.split-amt').nth(1).fill('40'); await p.fill('#desc-in', 'Markt'); await p.click('#save-btn'); await closed(p);
  await openTx(p, 'Markt');
  await expect(p.locator('#mcontent')).toContainText('opgedeelde uitgave van €');
  await del(p, '#del-all-btn');
  await expect(p.locator('#t-list')).toContainText('Geen transacties');
});

test('B — beginsaldo, inkomsten, uitgaven, wijzigen en verwijderen', async ({ site, device }) => {
  const p = await device.open(site.url, { today: TODAY });
  await setBalance(p, 500);
  await add(p, { type: 'income', amount: 2100.5, desc: 'Loon' });
  await add(p, { amount: 750, cat: 'wonen', desc: 'Huur' });
  await add(p, { amount: 45.25, cat: 'kleding', desc: 'Trui' });
  await expect(balance(p)).toHaveText(eur(1805.25));
  await openTx(p, 'Trui'); await p.click('#edit-btn'); await p.fill('#amt-in', '54.99'); await p.click('#save-edit-btn');
  await expect(p.locator('#mcontent')).toContainText('45,25'); // toont ook het oude bedrag
  await p.click('#confirm-edit-btn'); await closed(p);
  await nav(p, 'home'); await expect(balance(p)).toHaveText(eur(1795.51));
  await openTx(p, 'Huur'); await del(p);
  await nav(p, 'home'); await expect(balance(p)).toHaveText(eur(2545.51));
  await expect(p.locator('.net-row')).toContainText('2.045,51');
});

test('C — overschrijving: beide rekeningen juist, vermogen en cijfers onveranderd, ook na wijzigen', async ({ site, device }) => {
  const p = await device.open(site.url, { today: TODAY });
  await setBalance(p, 2000); await addSavings(p, 'Spaarboekje', 1000);
  await add(p, { type: 'transfer', amount: 500, desc: 'Sparen' });
  let b = await balances(p);
  expect(b.Zichtrekening).toMatch(eur(1500)); expect(b.Spaarboekje).toMatch(eur(1500)); expect(b.samen).toMatch(eur(3000));
  await nav(p, 'statistieken');
  await expect(tile(p, 'Uitgaven')).toHaveText(eur(0)); await expect(tile(p, 'Inkomsten')).toHaveText(eur(0));
  await openTx(p, 'Sparen'); await p.click('#edit-btn'); await p.fill('#amt-in', '200'); await p.click('#save-edit-btn'); await p.click('#confirm-edit-btn'); await closed(p);
  b = await balances(p);
  expect(b.Zichtrekening).toMatch(eur(1800)); expect(b.Spaarboekje).toMatch(eur(1200)); expect(b.samen).toMatch(eur(3000));
  await openTx(p, 'Sparen'); await del(p);
  b = await balances(p);
  expect(b.Zichtrekening).toMatch(eur(2000)); expect(b.Spaarboekje).toMatch(eur(1000));
});

test('D — huur wordt één keer per maand geboekt, ook na maanden niet openen of in twee vensters', async ({ site, device }) => {
  let p = await device.open(site.url, { today: '2026-08-20' });
  await settings(p, 'recurring'); await p.click('#add-item-btn');
  await p.fill('#rec-amount', '750'); await p.click('#cg-rec [data-cat=wonen]'); await p.fill('#rec-desc', 'Huur'); await p.fill('#rec-day', '31'); await p.click('#save-rec-btn');
  await expect(p.locator('.settings-item')).toContainText('Volgende: 31 aug');
  await close(p);
  const rents = q => q.evaluate(async () => (await getAllTxs()).map(t => t.date));
  expect(await rents(p)).toEqual([]);

  await p.clock.setFixedTime(new Date('2026-08-31T12:00:00+02:00')); await p.reload();
  await expect(p.locator('#toast')).toContainText('1 vaste betaling geboekt');
  await p.reload(); await p.waitForSelector('.day-btn');
  expect(await rents(p)).toEqual(['2026-08-31']);

  // Drie maanden niet geopend, daarna twee vensters tegelijk
  const q = await device.context.newPage();
  await Promise.all([p, q].map(async w => { await w.clock.setFixedTime(new Date('2026-11-30T12:00:00+01:00')); await w.goto(site.url); await w.waitForSelector('.day-btn'); }));
  await expect.poll(() => rents(p)).toEqual(['2026-08-31', '2026-09-30', '2026-10-31', '2026-11-30']);
  await q.close();

  // Verwijderen: komt niet terug
  await openTx(p, 'Huur'); await expect(p.locator('#mcontent')).toContainText('Automatisch geboekt'); await del(p);
  await p.reload(); await p.waitForSelector('.day-btn');
  expect(await rents(p)).toHaveLength(3);
});

test('D — wekelijks, pauzeren en automatisch sparen', async ({ site, device }) => {
  const p = await device.open(site.url, { today: '2026-12-01' });
  await setBalance(p, 1000); await addSavings(p, 'Reis', 0);
  await settings(p, 'recurring'); await p.click('#add-item-btn'); await p.click('.rec-type[data-type=transfer]');
  await p.fill('#rec-amount', '25'); await p.fill('#rec-desc', 'Reisgeld'); await p.selectOption('#rec-freq', 'weekly'); await p.selectOption('#rec-weekday', '1'); await p.click('#save-rec-btn');
  await expect(p.locator('.settings-item')).toContainText('elke maandag'); await close(p);
  await p.clock.setFixedTime(new Date('2026-12-15T12:00:00+01:00')); await p.reload(); await p.waitForSelector('.day-btn');
  let b = await balances(p);
  expect(b.Reis).toMatch(eur(50)); expect(b.samen).toMatch(eur(1000));
  await settings(p, 'recurring'); await p.locator('.settings-item').click(); await p.check('#rec-paused'); await p.click('#save-rec-btn'); await expect(p.locator('.settings-item')).toContainText('Gepauzeerd'); await close(p);
  await p.clock.setFixedTime(new Date('2027-01-20T12:00:00+01:00')); await p.reload(); await p.waitForSelector('.day-btn');
  await settings(p, 'recurring'); await p.locator('.settings-item').click(); await p.uncheck('#rec-paused'); await p.click('#save-rec-btn'); await expect(p.locator('.settings-item')).toContainText('Volgende: 25 jan'); await close(p);
  b = await balances(p);
  expect(b.Reis).toMatch(eur(50)); // niets ingehaald
});

test('E — maand- en categoriebudget met opsplitsing, overschrijding en rest', async ({ site, device }) => {
  const p = await device.open(site.url, { today: TODAY });
  const goal = async (type, name, amount, cat) => {
    await settings(p, 'goals'); await p.click('#add-item-btn'); await p.selectOption('#goal-type', type); await p.fill('#goal-label', name); await p.fill('#goal-amount', String(amount));
    if (cat) await p.selectOption('#goal-cat', cat);
    await p.click('#save-goal-btn'); await expect(p.locator('.settings-item', { hasText: name })).toBeVisible(); await close(p);
  };
  await goal('total', 'Maand', 200); await goal('category', 'Eten', 50, 'boodschappen');
  await add(p, { type: 'income', amount: 5000, desc: 'Loon' });
  await add(p, { amount: 100, split: [['boodschappen', 40], ['wonen', 60]], desc: 'Gesplitst' });
  const card = n => p.locator('.goal-card', { hasText: n });
  await expect(card('Maand')).toContainText('50%'); await expect(card('Maand').locator('.goal-left')).toContainText('100,00 over');
  await expect(card('Eten')).toContainText('80%'); await expect(card('Eten').locator('.goal-pct')).toHaveClass(/warn/);
  await add(p, { amount: 20.01, cat: 'boodschappen', desc: 'Extra' });
  await expect(card('Eten')).toContainText('120%'); await expect(card('Eten').locator('.goal-pct')).toHaveClass(/over/);
  await expect(card('Eten').locator('.goal-left')).toContainText('10,01 te veel');
  await expect(card('Maand')).toContainText('60%');
});

test('E — spaardoel volgt het echte saldo en verplaatst zelf nooit geld', async ({ site, device }) => {
  const p = await device.open(site.url, { today: TODAY });
  await setBalance(p, 1000); await addSavings(p, 'Reis', 100);
  await settings(p, 'goals'); await p.click('#add-item-btn'); await p.selectOption('#goal-type', 'target'); await p.fill('#goal-label', 'Italië'); await p.fill('#goal-amount', '400'); await p.fill('#goal-to', '2027-07-01'); await p.click('#save-goal-btn');
  await expect(p.locator('.settings-item')).toContainText('Italië'); await close(p);
  await expect(p.locator('.goal-card')).toContainText('25%'); await expect(balance(p)).toHaveText(eur(1000));
  await add(p, { type: 'transfer', amount: 300 });
  await expect(p.locator('.goal-card')).toContainText('Bereikt');
});

test('F — maandrapport met vergelijking, meteen juist na een wijziging, ook voor vroegere maanden', async ({ site, device }) => {
  const p = await device.open(site.url, { today: TODAY });
  await add(p, { type: 'income', amount: 2000, desc: 'Loon nov', date: '2026-11-02' });
  await add(p, { amount: 100, cat: 'kleding', desc: 'Jas', date: '2026-11-10' });
  await add(p, { amount: 80, cat: 'boodschappen', desc: 'Colruyt nov', date: '2026-11-12' });
  await add(p, { type: 'income', amount: 2200, desc: 'Loon dec', date: '2026-12-02' });
  await add(p, { amount: 150, cat: 'boodschappen', desc: 'Kerstinkopen', date: '2026-12-10' });
  await add(p, { amount: 30, cat: 'kleding', desc: 'Sjaal', date: '2026-12-11' });
  await nav(p, 'statistieken');
  await expect(p.locator('#s-mlabel')).toHaveText('December 2026');
  await expect(tile(p, 'Uitgaven')).toHaveText(eur(180)); await expect(p.locator('.tile').first()).toContainText('evenveel');
  await expect(tile(p, 'Netto')).toHaveText(eur(2020)); await expect(tile(p, 'Gemiddeld')).toHaveText(eur(12));
  await expect(tile(p, 'Duurste dag')).toHaveText(eur(150));
  await expect(p.locator('#s-top .tx-desc')).toHaveText(['Kerstinkopen', 'Sjaal']);
  await expect(p.locator('.insights')).toContainText('gestegen: Boodschappen'); await expect(p.locator('.insights')).toContainText('gedaald: Kleding');
  await expect(p.locator('.cmp[data-cat=boodschappen]')).toContainText('+88%');
  await p.locator('#s-top .tx').first().click(); await p.click('#edit-btn'); await p.fill('#amt-in', '250'); await p.click('#save-edit-btn'); await p.click('#confirm-edit-btn'); await closed(p);
  await expect(tile(p, 'Uitgaven')).toHaveText(eur(280)); await expect(p.locator('.tile').first()).toContainText('+56%');
  await p.click('#s-prev');
  await expect(tile(p, 'Uitgaven')).toHaveText(eur(180)); await expect(p.locator('.tile').first()).toContainText('geen gegevens in oktober');
});

test('G — volledige back-up terugzetten op een schone installatie, en ongedaan maken', async ({ site, device }) => {
  const p = await device.open(site.url, { today: TODAY });
  await setBalance(p, 1000); await addSavings(p, 'Reis', 50);
  await settings(p, 'cats'); await p.click('#add-item-btn'); await p.fill('#cat-label', 'Hond'); await p.fill('#cat-emoji', '🐶'); await p.click('#save-cat-btn'); await expect(p.locator('.settings-item')).toContainText('Hond'); await close(p);
  await add(p, { amount: 33.33, cat: 'u_1', desc: 'Brokken', tags: 'dier' });
  await add(p, { amount: 10, split: [['wonen', 4], ['overig', 6]], desc: 'Mix' });
  await add(p, { type: 'transfer', amount: 20 });
  await settings(p, 'recurring'); await p.click('#add-item-btn'); await p.fill('#rec-amount', '9.99'); await p.click('#cg-rec [data-cat=entertainment]'); await p.fill('#rec-desc', 'Muziek'); await p.click('#save-rec-btn'); await expect(p.locator('.settings-item')).toContainText('Muziek'); await close(p);
  await settings(p, 'goals'); await p.click('#add-item-btn'); await p.fill('#goal-label', 'Maand'); await p.fill('#goal-amount', '500'); await p.click('#save-goal-btn'); await expect(p.locator('.settings-item')).toContainText('Maand'); await close(p);
  await p.locator('.day-btn').nth(4).click(); await p.locator('#day-none, #day-add').first().waitFor(); await close(p);
  const file = await exportFile(p), before = await balances(p);
  const all = () => p.evaluate(() => readAllData());
  const saved = await all();

  // Schone installatie: alle opslag weg
  await p.evaluate(async () => { _db.close(); localStorage.clear(); for (const d of ['budget_v1', 'prospero_veiligheid']) await new Promise(r => { const q = indexedDB.deleteDatabase(d); q.onsuccess = q.onerror = q.onblocked = r; }); });
  await p.reload(); await p.waitForSelector('.day-btn');
  expect((await all()).transactions).toEqual([]);
  await add(p, { amount: 1, cat: 'overig', desc: 'Per ongeluk' });

  await importFile(p, file, 'replace');
  expect(await all()).toEqual(saved);
  expect(await balances(p)).toEqual(before);
  await p.reload(); await p.waitForSelector('.day-btn');
  expect((await all()).transactions).toHaveLength(saved.transactions.length); // Muziek niet opnieuw geboekt
  await importFile(p, file, 'merge');
  expect(await all()).toEqual(saved); // nog eens samenvoegen verandert niets

  await p.click('#settings-btn'); await p.click('#undo-import-btn'); await p.click('#undo-import-btn'); await closed(p);
  expect(await all()).toEqual(saved);
});

test('G — import ongedaan maken geeft de vorige gegevens terug; foute bestanden veranderen niets', async ({ site, device }) => {
  const p = await device.open(site.url, { today: TODAY });
  const old = await exportFile(p);
  await add(p, { amount: 77, cat: 'overig', desc: 'Belangrijk' });
  const count = () => p.evaluate(async () => (await getAllTxs()).length);
  for (const bad of ['{kapot', '[]', '{"transactions":5}', { ...old, schema: 99 }, { ...old, counts: { ...old.counts, transactions: 4 } }]) {
    await importFile(p, bad);
    await expect(p.locator('#import-err')).toContainText('niet gewijzigd'); await close(p);
    expect(await count()).toBe(1);
  }
  await importFile(p, old, 'replace'); expect(await count()).toBe(0);
  await p.click('#settings-btn'); await p.click('#undo-import-btn'); await p.click('#undo-import-btn'); await closed(p);
  await nav(p, 'transacties'); await expect(p.locator('#t-list')).toContainText('Belangrijk');
});

test('G — export voor Excel bevat elke soort in de juiste kolom', async ({ site, device }) => {
  const p = await device.open(site.url, { today: TODAY });
  await addSavings(p, 'Reis', 0);
  await add(p, { amount: 1234.5, cat: 'wonen', desc: '=1+1' }); await add(p, { type: 'transfer', amount: 5 });
  await p.click('#settings-btn');
  const [d] = await Promise.all([p.waitForEvent('download'), p.click('#export-csv-btn')]);
  const csv = fs.readFileSync(await d.path(), 'utf8');
  expect(csv).toContain('15/12/2026;Uitgave;"Wonen";"\'=1+1";"";"Zichtrekening";"";1234,50;;');
  expect(csv).toContain('"Zichtrekening";"Reis";;;5,00');
});

test('H — offline alles kunnen: invoeren, wijzigen, budget, rapport en back-up', async ({ site, device }) => {
  let p = await device.open(site.url, { today: TODAY });
  await setBalance(p, 100); await add(p, { amount: 10, cat: 'overig', desc: 'Online' });
  await waitForOffline(p); await p.waitForTimeout(2500);
  site.down = true;
  await p.reload(); await p.waitForSelector('.day-btn');
  await add(p, { amount: 5, cat: 'overig', desc: 'Offline' });
  await openTx(p, 'Online'); await p.click('#edit-btn'); await p.fill('#amt-in', '11'); await p.click('#save-edit-btn'); await p.click('#confirm-edit-btn'); await closed(p);
  await nav(p, 'statistieken'); await expect(tile(p, 'Uitgaven')).toHaveText(eur(16));
  expect((await exportFile(p)).transactions).toHaveLength(2);
  await device.quit();
  p = await device.open(site.url, { today: TODAY });
  await expect(balance(p)).toHaveText(eur(84)); await expect(p.locator('#h-recent .tx')).toHaveCount(2);
});

test('I — van de echte versie 2.0.0 naar deze versie, met behoud van alle gegevens', async ({ site, device }) => {
  const old = require('path').join(site.dir, 'oud');
  fs.mkdirSync(old);
  require('child_process').execSync(`git archive 7daa275 pwa | tar x -C "${old}"`, { shell: '/bin/bash' });
  site.publish('2.0.0', '7daa275', { src: old + '/pwa' });
  let p = await device.open(site.url, { today: TODAY });
  await waitForOffline(p);
  await p.evaluate(async () => {
    await putRecord('accounts', { ..._accounts[0], startBalance: 1000, balanceSet: true });
    await addRecord('recurring', { amount: 700, cat: 'wonen', desc: 'Huur', dayOfMonth: 1, lastProcessedYM: '2026-12', type: 'expense' });
    await addTx({ amount: 700, cat: 'wonen', date: '2026-12-01', ym: '2026-12', desc: 'Huur', ts: 5, type: 'expense', tags: [], auto: true });
    await addTx({ amount: 0.1, cat: 'overig', date: '2026-12-02', ym: '2026-12', desc: 'Snoep', ts: 6, type: 'expense', tags: [] });
  });
  const backup20 = await p.evaluate(async () => buildBackup(await readAllData(), {}, '2.0.0', 'x'));
  site.publish('2.1.0', 'bbbbbbb');
  await device.quit();
  p = await device.open(site.url, { today: TODAY });
  await expect(p.locator('#upd-new')).toHaveText('2.1.0+bbbbbbb'); await p.click('#upd-later'); await closed(p);
  await device.quit();
  p = await device.open(site.url, { today: TODAY });
  expect(await p.evaluate(() => APP_VERSION)).toBe('2.0.0+7daa275');
  await p.click('#settings-btn'); await p.click('#show-upd-btn'); await p.click('#upd-now');
  await p.waitForFunction(() => typeof APP_VERSION !== 'undefined' && APP_VERSION === '2.1.0+bbbbbbb'); await p.waitForSelector('.day-btn');
  // Versie 2.0.0 haalde nog lettertypes bij Google op. Vanaf hier mag dat niet meer.
  device.errors = device.errors.filter(e => !/fonts\.(googleapis|gstatic)\.com/.test(e));
  await expect(balance(p)).toHaveText(eur(299.9));
  const txs = () => p.evaluate(async () => (await getAllTxs()).map(t => t.desc).sort());
  expect(await txs()).toEqual(['Huur', 'Snoep']);          // huur van december niet opnieuw
  await importFile(p, backup20, 'merge');                   // back-up van de oude versie
  expect(await txs()).toEqual(['Huur', 'Snoep']);
  await p.clock.setFixedTime(new Date('2027-01-01T12:00:00+01:00')); await p.reload(); await p.waitForSelector('.day-btn');
  expect(await txs()).toEqual(['Huur', 'Huur', 'Snoep']);  // januari wel
});

// ── Dagen, zoeken, veiligheid en randgevallen ────────────────────────────────
test('dagen: ingevuld, niets uitgegeven en nog in te vullen blijven uit elkaar', async ({ site, device }) => {
  const p = await device.open(site.url, { today: '2027-01-02' });
  await add(p, { amount: 5, cat: 'overig', desc: 'Oud', date: '2026-12-28' });
  const cls = async () => (await p.locator('.day-btn').evaluateAll(b => b.map(x => x.className.split(' ')[1])));
  expect(await cls()).toEqual(['before', 'filled', 'missing', 'missing', 'missing', 'missing', 'today']);
  await p.locator('.day-btn').nth(4).click(); await p.click('#day-none'); await closed(p); // 31 december
  expect((await cls())[4]).toBe('none');
  await p.locator('.day-btn').nth(4).click(); await p.click('#day-add'); await expect(p.locator('#date-in')).toHaveValue('2026-12-31');
  await p.fill('#amt-in', '3'); await p.click('#cg [data-cat=overig]'); await p.fill('#desc-in', 'Toch iets'); await p.click('#save-btn'); await closed(p);
  await expect(p.locator('#h-mlabel')).toHaveText('Januari 2027'); // het overzicht springt niet weg
  expect((await cls())[4]).toBe('filled');
  await p.locator('.day-btn').nth(4).click(); await p.locator('#day-list .tx').click(); await del(p);
  expect((await cls())[4]).toBe('missing'); // niet stilletjes terug naar "niets uitgegeven"
});

test('zoeken en filteren combineren en wissen', async ({ site, device }) => {
  const p = await device.open(site.url, { today: TODAY });
  await add(p, { amount: 10, cat: 'overig', desc: 'Snoep', tags: 'feest', date: '2026-11-05' });
  await add(p, { amount: 90, cat: 'kleding', desc: 'Jas' }); await add(p, { type: 'income', amount: 50, desc: 'Verkoop' });
  await nav(p, 'transacties');
  const names = p.locator('#t-list .tx-desc');
  await p.fill('#t-search', 'overig'); await expect(p.locator('#t-list')).toContainText('Geen resultaten'); // inkomst is geen Overig
  await p.click('#t-filter-toggle'); await p.selectOption('#f-scope', 'all'); await expect(names).toHaveText(['Snoep']);
  await p.fill('#t-search', 'FEEST'); await expect(names).toHaveText(['Snoep']);
  await p.fill('#t-search', ''); await p.selectOption('#f-sort', 'amount-desc'); await expect(names).toHaveText(['Jas', 'Verkoop', 'Snoep']);
  await p.selectOption('#f-type', 'expense'); await p.fill('#f-min', '20'); await p.locator('#f-min').blur(); await expect(names).toHaveText(['Jas']);
  await expect(p.locator('#t-summary')).toContainText('1 transactie · uit €');
  await p.click('#t-filter-clear'); await expect(names).toHaveCount(2);
});

test('invoer met HTML of scripts wordt gewoon als tekst getoond, ook uit een back-up', async ({ site, device }) => {
  const p = await device.open(site.url, { today: TODAY });
  const evil = `<img src=x onerror="window.__xss=1">'"`;
  await add(p, { amount: 1, cat: 'overig', desc: evil, tags: evil });
  const file = await exportFile(p);
  file.categories.push({ id: 1, label: evil, emoji: '<b>', color: 'red;"' }); file.counts.categories++;
  file.accounts[0].name = evil; file.transactions[0].cat = 'u_1';
  file.goals.push({ id: 1, type: 'total', label: evil, amount: 5 }); file.counts.goals++;
  file.recurring.push({ id: 1, amount: 5, desc: evil, cat: 'u_1', freq: 'daily', startDate: TODAY }); file.counts.recurring++;
  await importFile(p, file, 'replace');
  for (const v of ['transacties', 'statistieken', 'home']) { await nav(p, v); await p.waitForTimeout(100); }
  for (const l of ['goals', 'cats', 'accounts', 'recurring']) { await settings(p, l); await p.locator('.settings-item').first().click(); await p.waitForTimeout(50); await close(p); }
  await p.locator('#h-recent .tx').first().click(); await p.waitForTimeout(100);
  expect(await p.evaluate(() => [window.__xss, document.querySelectorAll('img').length])).toEqual([undefined, 0]);
  await close(p);
});

test('dubbel tikken, nul, te groot en te veel decimalen', async ({ site, device }) => {
  const p = await device.open(site.url, { today: TODAY });
  await p.click('#fab'); await p.click('#cg [data-cat=overig]');
  for (const v of ['0', '-5', '0.004', '9999999999']) { await p.fill('#amt-in', v); await p.click('#save-btn'); await expect(p.locator('#form-err')).toContainText('bedrag'); }
  await p.fill('#amt-in', '1.005');
  await p.evaluate(() => { const b = document.getElementById('save-btn'); b.click(); b.click(); b.click(); }); await closed(p);
  expect(await p.evaluate(async () => (await getAllTxs()).map(t => t.amount))).toEqual([1.01]);
});

test('volle opslag geeft een duidelijke melding en het ingevulde blijft staan', async ({ site, device }) => {
  const p = await device.open(site.url, { today: TODAY });
  await p.evaluate(() => { const f = IDBObjectStore.prototype.add; IDBObjectStore.prototype.add = function (v) { const r = f.call(this, v), t = this.transaction; r.addEventListener('success', () => t.abort()); return r; }; });
  await p.click('#fab'); await p.fill('#amt-in', '12'); await p.click('#cg [data-cat=overig]'); await p.click('#save-btn');
  await expect(p.locator('#form-err')).toContainText('mislukt'); await expect(p.locator('#amt-in')).toHaveValue('12');
  expect(await p.evaluate(async () => (await getAllTxs()).length)).toBe(0);
});

test('rekening met geschiedenis verwijderen bewaart alle transacties en namen', async ({ site, device }) => {
  const p = await device.open(site.url, { today: TODAY });
  await setBalance(p, 100); await addSavings(p, 'Oud boekje', 0);
  await add(p, { type: 'transfer', amount: 10, desc: 'Heen' });
  const remove = async () => { await settings(p, 'accounts'); await p.locator('.settings-item', { hasText: 'Oud boekje' }).click(); await p.click('#del-btn'); await p.click('#del-btn'); };
  await remove(); await expect(p.locator('#form-err')).toContainText('Schrijf eerst het saldo'); await close(p);
  await settings(p, 'accounts'); await p.locator('.settings-item', { hasText: 'Oud boekje' }).click(); await p.fill('#acc-balance', '0'); await p.click('#save-acc-btn'); await expect(p.locator('#add-item-btn')).toBeVisible(); await close(p);
  await remove(); await expect(p.locator('.settings-item')).toHaveCount(1); await close(p);
  await nav(p, 'transacties'); await expect(p.locator('#t-list .tx-cat')).toContainText('Zichtrekening → Oud boekje');
});

for (const [name, viewport] of [['kleine iPhone', { width: 320, height: 568 }], ['liggend', { width: 844, height: 390 }], ['tablet', { width: 820, height: 1180 }], ['computer', { width: 1440, height: 900 }]]) {
  test(`geen horizontaal schuiven met lange teksten en grote bedragen: ${name}`, async ({ site, device }) => {
    const p = await device.open(site.url, { today: TODAY, viewport });
    await p.evaluate(async () => {
      const long = 'Eenheellangeomschrijvingzonderspaties'.repeat(2);
      await addTxs([0, 1, 2].map(i => ({ amount: 999999999.99, cat: 'gezondheid', date: '2026-1' + i + '-01', ym: '2026-1' + i, desc: long, ts: i, type: i === 1 ? 'income' : 'expense', tags: [long] })));
      await addRecord('goals', { label: long, type: 'total', amount: 999999999, active: true });
      await putRecord('accounts', { ..._accounts[0], startBalance: -1, balanceSet: true }); await loadState();
    });
    const fits = () => p.evaluate(() => ['main', 'msheet'].every(id => { const e = document.getElementById(id); return e.scrollWidth <= e.clientWidth + 1; }) && document.documentElement.scrollWidth <= innerWidth &&
      // geen enkel bedrag mag buiten zijn kader vallen of afgesneden zijn
      [...document.querySelectorAll('.leg-amt, .tx-amt, .goal-pct, .goal-amounts, .tile strong, .cmp-head strong, .ser span, #h-balance strong, .net-row strong')].filter(e => e.offsetParent)
        .every(e => e.getBoundingClientRect().right <= e.closest('.card, .tile, .goal-card').getBoundingClientRect().right + 0.5));
    for (const v of ['transacties', 'statistieken', 'home']) { await nav(p, v); await p.waitForTimeout(100); expect(await fits(), v).toBe(true); }
    await nav(p, 'transacties'); await p.click('#t-filter-toggle'); expect(await fits(), 'filters').toBe(true);
    await p.click('#fab'); await p.waitForSelector('#amt-in'); expect(await fits(), 'invoer').toBe(true); await close(p);
    await p.click('#settings-btn'); expect(await fits(), 'instellingen').toBe(true);
    await p.click('#link-recurring'); await p.click('#add-item-btn'); expect(await fits(), 'vaste betaling').toBe(true); await close(p);
  });
}

test('instellingen sluiten tijdens het maken van een back-up: het venster blijft dicht', async ({ site, device }) => {
  const p = await device.open(site.url, { today: TODAY });
  await p.evaluate(() => { const real = render; render = async () => { await new Promise(ok => setTimeout(ok, 700)); await real(); }; });
  await p.click('#settings-btn');
  await Promise.all([p.waitForEvent('download'), p.click('#export-btn')]);
  await close(p); await p.waitForTimeout(1000); await closed(p);
});

test('de vraag over een maandoverschot onderbreekt nooit een invoer', async ({ site, device }) => {
  const p = await device.open(site.url, { today: TODAY });
  await add(p, { type: 'income', amount: 500, desc: 'Loon', date: '2026-11-25' });
  // Trage opslag: de gebruiker tikt op + voor de vraag klaarstaat
  await p.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => {
    const real = getAllTxs; getAllTxs = async () => { const r = await real(); await new Promise(ok => setTimeout(ok, 400)); return r; };
  }); });
  await p.reload(); await p.click('#fab'); await p.fill('#amt-in', '12.34');
  await p.waitForFunction(() => _booted);
  await expect(p.locator('#amt-in')).toHaveValue('12.34'); await close(p);
  await p.reload(); await expect(p.locator('#rollover-later')).toBeVisible(); // de vraag komt later alsnog
});

test('de cursor springt niet weg als je meteen na het openen in een ander veld typt', async ({ site, device }) => {
  const p = await device.open(site.url, { today: TODAY });
  const focusAfter = id => p.evaluate(async veld => {
    document.getElementById(veld).focus(); await new Promise(ok => setTimeout(ok, 200)); return document.activeElement.id;
  }, id);
  await p.evaluate(() => { document.getElementById('fab').click(); return new Promise(ok => { const t = setInterval(() => { if (document.getElementById('desc-in')) { clearInterval(t); document.getElementById('desc-in').focus(); ok(); } }, 1); }); });
  await p.waitForTimeout(200); expect(await p.evaluate(() => document.activeElement.id)).toBe('desc-in');
  await p.evaluate(() => document.getElementById('tt-income').click()); expect(await focusAfter('desc-in')).toBe('desc-in');
  await close(p); await p.click('#fab'); await expect(p.locator('#amt-in')).toBeFocused(); // zonder ingrijpen staat de cursor wel in het bedrag
});

test('toetsenbord: invoeren zonder muis, focus blijft in het venster en keert terug', async ({ site, device }) => {
  const p = await device.open(site.url, { today: TODAY });
  await p.focus('#fab'); await p.keyboard.press('Enter'); await expect(p.locator('#amt-in')).toBeFocused();
  for (let i = 0; i < 40; i++) { await p.keyboard.press('Tab'); expect(await p.evaluate(() => document.getElementById('msheet').contains(document.activeElement))).toBe(true); }
  await close(p); await expect(p.locator('#fab')).toBeFocused();
});

test('elk veld en elke knop heeft een naam voor schermlezers', async ({ site, device }) => {
  const p = await device.open(site.url, { today: TODAY });
  await addSavings(p, 'Reis', 0);
  const check = async where => expect(await p.evaluate(() => [...document.querySelectorAll('button, input, select')]
    .filter(e => !(e.getAttribute('aria-label') || e.innerText.trim() || (e.labels && e.labels.length) || e.type === 'file')).map(e => e.id || e.className)), where).toEqual([]);
  for (const v of ['transacties', 'statistieken', 'home']) { await nav(p, v); await check(v); }
  await p.click('#fab'); await check('uitgave'); await p.click('#split-toggle'); await check('opdelen'); await p.click('#tt-transfer'); await check('overschrijving'); await close(p);
  await p.click('#settings-btn'); await check('instellingen'); await close(p);
  for (const l of ['goals', 'cats', 'accounts', 'recurring']) { await settings(p, l); await p.click('#add-item-btn'); await p.locator('#mcontent input').first().waitFor(); await check(l); await close(p); }
  await settings(p, 'goals'); await p.click('#add-item-btn'); for (const t of ['category', 'period', 'target']) { await p.selectOption('#goal-type', t); await check('doel ' + t); } await close(p);
  await p.click('#h-balance'); await p.locator('#acc-balance').waitFor(); await check('saldo'); await close(p);
});

test('10.000 transacties: openen, zoeken en rapport blijven vlot', async ({ site, device }) => {
  const p = await device.open(site.url, { today: TODAY });
  await p.evaluate(async () => {
    const cats = ['boodschappen', 'wonen', 'transport', 'kleding'];
    await addTxs(Array.from({ length: 10000 }, (_, i) => { const d = addDays('2026-12-15', -(i % 2500)); return { amount: (i % 9999 + 1) / 100, cat: cats[i % 4], date: d, ym: d.slice(0, 7), desc: 'Aankoop ' + i, ts: i, type: 'expense', tags: [] }; }));
  });
  const ms = await p.evaluate(async () => {
    const t = async f => { const a = performance.now(); await f(); return Math.round(performance.now() - a); };
    txFilter.scope = 'all';
    return { overzicht: await t(renderHome), rapport: await t(renderStats), alles: await t(renderTransacties), zoeken: await t(() => { txFilter.q = 'aankoop 99'; return renderTransacties(); }), rijen: document.querySelectorAll('#t-list .tx').length };
  });
  console.log(test.info().project.name, JSON.stringify(ms));
  expect(ms.rijen).toBe(100);
  for (const k of ['overzicht', 'rapport', 'alles', 'zoeken']) expect(ms[k], k).toBeLessThan(2000);
});
