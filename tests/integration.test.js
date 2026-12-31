'use strict';
// logic.js en db.js samen, met een echte (nagebootste) browserdatabase.

require('fake-indexeddb/auto');
global.ymKey = require('../pwa/js/format.js').ymKey;
Object.assign(global, require('../pwa/js/logic.js'));
const db = require('../pwa/js/db.js');
const L = require('../pwa/js/logic.js');

const EMPTY = { transactions: [], categories: [], accounts: [], recurring: [], goals: [] };
const RENT = { amount: 750, type: 'expense', cat: 'wonen', desc: 'Huur', freq: 'monthly', dayOfMonth: 1, startDate: '2026-01-01', lastDate: null, uid: 'huur' };
const openApp = async day => { let n = 0; for (const r of await db.getAllRecords('recurring')) n += await db.bookRecurring(r.id, day); return n; };
const rents = async () => (await db.getAllTxs()).filter(t => t.desc === 'Huur').map(t => t.date);

beforeAll(() => db.openDB());
beforeEach(() => db.replaceAllData(EMPTY));

test('huur: meermaals openen, maanden niet openen, nooit dubbel', async () => {
  await db.addRecord('recurring', RENT);
  expect(await openApp('2026-01-01')).toBe(1);
  expect(await openApp('2026-01-01')).toBe(0);
  expect(await openApp('2026-01-31')).toBe(0);
  expect(await openApp('2026-06-15')).toBe(5);
  expect(await openApp('2026-06-15')).toBe(0);
  expect(await rents()).toEqual(['2026-01-01', '2026-02-01', '2026-03-01', '2026-04-01', '2026-05-01', '2026-06-01']);
});

test('huur: tien vensters tegelijk boeken samen één keer', async () => {
  const id = await db.addRecord('recurring', RENT);
  const counts = await Promise.all(Array.from({ length: 10 }, () => db.bookRecurring(id, '2026-03-05')));
  expect(counts.reduce((a, b) => a + b)).toBe(3);
  expect(await rents()).toHaveLength(3);
});

test('verwijderde of gewijzigde automatische boeking komt niet terug', async () => {
  await db.addRecord('recurring', RENT);
  await openApp('2026-02-10');
  const [jan, feb] = await db.getAllTxs();
  await db.delTx(jan.id);
  await db.updateTx(feb.id, { ...feb, amount: 700, date: '2026-01-28', ym: '2026-01' });
  expect(await openApp('2026-02-20')).toBe(0);
  expect((await db.getAllTxs()).map(t => t.amount)).toEqual([700]);
});

test('klok staat te ver en wordt teruggezet: niets wordt opnieuw geboekt', async () => {
  await db.addRecord('recurring', RENT);
  await openApp('2026-05-02');
  expect(await openApp('2026-02-02')).toBe(0);
  expect(await openApp('2026-05-02')).toBe(0);
  expect(await rents()).toHaveLength(5);
});

test('staat de periode er al door een import, dan wordt ze niet nog eens geboekt', async () => {
  const id = await db.addRecord('recurring', RENT);
  await db.addTx(L.recurringTx({ ...RENT, id }, { date: '2026-01-01', period: '2026-01' }, 1));
  expect(await openApp('2026-01-05')).toBe(0);
  expect(await rents()).toHaveLength(1);
});

test('onbekende vaste betaling boekt niets', async () => {
  expect(await db.bookRecurring(999, '2026-01-01')).toBe(0);
});

test('vaste overschrijving verplaatst geld zonder inkomst of uitgave', async () => {
  await db.addRecord('accounts', { id: 1, type: 'zicht', name: 'Z', startBalance: 2000, balanceSet: true });
  await db.addRecord('accounts', { id: 2, type: 'spaar', name: 'S', startBalance: 1000 });
  await db.addRecord('recurring', { ...RENT, desc: 'Sparen', type: 'transfer', amount: 500, fromAccountId: 1, toAccountId: 2 });
  await openApp('2026-01-01');
  const d = await db.readAllData();
  expect(d.accounts.map(a => L.calcAccountBalance(a, d.transactions))).toEqual([1500, 1500]);
  expect(L.netWorth(d.accounts, d.transactions)).toBe(3000);
  expect(L.totalsOf(d.transactions)).toEqual({ income: 0, expense: 0, net: 0 });
});

test('volledige back-up op een schone installatie: alles terug, en de toekomst loopt juist verder', async () => {
  await db.addRecord('accounts', { name: 'Zicht', type: 'zicht', startBalance: 1500.55, balanceSet: true });
  await db.addRecord('accounts', { name: 'Spaar', type: 'spaar', startBalance: 200 });
  await db.addRecord('categories', { label: 'Sport', emoji: '⚽', color: '#22C55E' });
  await db.addRecord('recurring', RENT);
  await db.addRecord('goals', { label: 'Fiets', type: 'target', amount: 900, active: true, accountId: 2, dateTo: '2027-06-01', catId: null, dateFrom: null });
  await db.addTxs([
    { amount: 60.1, type: 'expense', cat: 'u_1', date: '2026-02-03', ym: '2026-02', desc: 'Gym', ts: 1, tags: ['sport'], uid: 'a', splitId: 's' },
    { amount: 39.9, type: 'expense', cat: 'overig', date: '2026-02-03', ym: '2026-02', desc: 'Gym', ts: 2, tags: [], uid: 'b', splitId: 's' },
    { amount: 100, type: 'transfer', cat: 'transfer', date: '2026-02-04', ym: '2026-02', desc: '', ts: 3, tags: [], uid: 'c', fromAccountId: 1, toAccountId: 2 },
  ]);
  await openApp('2026-02-10');
  const before = await db.readAllData();
  const settings = { nospend: { '2026-02-05': true } };
  const file = JSON.stringify(L.buildBackup(before, settings, '2.1.0', '2026-02-10T10:00:00Z'));

  await db.replaceAllData(EMPTY); // schone installatie
  const b = L.parseBackup(JSON.parse(file));
  await db.replaceAllData(b.data);
  const after = await db.readAllData();

  expect(b.skipped).toBe(0);
  expect(b.settings).toEqual(settings);
  expect(after.transactions).toEqual(before.transactions);
  expect(after.accounts).toEqual(before.accounts);
  expect(after.categories).toEqual(before.categories);
  expect(after.goals).toEqual(before.goals);
  expect(after.accounts.map(a => L.calcAccountBalance(a, after.transactions))).toEqual(before.accounts.map(a => L.calcAccountBalance(a, before.transactions)));
  expect(await openApp('2026-02-10')).toBe(0);  // niets opnieuw
  expect(await openApp('2026-03-01')).toBe(1);  // volgende maand gewoon verder
  const id = await db.addTx({ amount: 1, date: '2026-03-01', ym: '2026-03', type: 'expense', cat: 'overig' });
  expect(before.transactions.map(t => t.id)).not.toContain(id); // nieuwe ids botsen niet
});

test('een geweigerd bestand raakt de bestaande gegevens niet aan', async () => {
  await db.addTx({ amount: 5, date: '2026-01-01', ym: '2026-01', type: 'expense', cat: 'overig', desc: 'blijft' });
  expect(() => L.parseBackup({ schema: 3, transactions: [], counts: { transactions: 4 } })).toThrow();
  expect((await db.getAllTxs()).map(t => t.desc)).toEqual(['blijft']);
});

test('rapport volgt meteen na wijzigen, verwijderen en importeren', async () => {
  const tx = { type: 'expense', cat: 'eten', date: '2026-05-05', ym: '2026-05', desc: 'x', ts: 1, tags: [] };
  const id = await db.addTx({ ...tx, amount: 10 });
  const spent = async () => L.monthReport(await db.getAllTxs(), '2026-05', '2026-06-01').expense.cur;
  expect(await spent()).toBe(10);
  await db.updateTx(id, { ...tx, amount: 12.34 });
  expect(await spent()).toBe(12.34);
  const cur = await db.readAllData();
  await db.replaceAllData(L.mergeData(cur, { ...EMPTY, transactions: [{ ...tx, id: 9, ts: 9, amount: 1 }] }, '2026-06-01'));
  expect(await spent()).toBe(13.34);
  await db.delTx(id);
  expect(await spent()).toBe(1);
});
