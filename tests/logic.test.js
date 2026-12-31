'use strict';

const L = require('../pwa/js/logic.js');

const exp = (date, amount, more) => Object.assign({ date, amount, type: 'expense', cat: 'overig', desc: '', ts: 1 }, more);
const T = '2026-12-31';

// ── Datums & bedragen ────────────────────────────────────────────────────────

test('addDays en shiftYM werken over jaargrens en zomeruur', () => {
  expect(L.addDays('2026-12-31', 1)).toBe('2027-01-01');
  expect(L.addDays('2026-03-29', 1)).toBe('2026-03-30');
  expect(L.addDays('2026-10-25', -1)).toBe('2026-10-24');
  expect(L.shiftYM('2026-01', -1)).toBe('2025-12');
  expect(L.daysInMonth('2028-02')).toBe(29);
});

test('isValidISO weigert onbestaande datums', () => {
  expect(L.isValidISO('2026-02-29')).toBe(false);
  expect(L.isValidISO('')).toBe(false);
  expect(L.isValidISO('2026-02-28')).toBe(true);
});

test('parseAmount aanvaardt komma en rondt af op cent', () => {
  expect(L.parseAmount('12,345')).toBe(12.35);
  expect(L.parseAmount('')).toBeNaN();
  expect(L.parseAmount(null)).toBeNaN();
});

// ── Saldo ────────────────────────────────────────────────────────────────────

test('saldo telt inkomsten, uitgaven en overschrijvingen, maar niets uit de toekomst', () => {
  const zicht = { id: 1, type: 'zicht', startBalance: 100 }, spaar = { id: 2, type: 'spaar', startBalance: 0 };
  const txs = [exp('2026-12-01', 30), exp('2026-12-02', 500, { type: 'income' }),
    exp('2026-12-03', 200, { type: 'transfer', fromAccountId: 1, toAccountId: 2 }), exp('2027-01-05', 999)];
  expect(L.calcAccountBalance(zicht, txs, T)).toBe(370);
  expect(L.calcAccountBalance(spaar, txs, T)).toBe(200);
});

test('startBalanceFor laat het saldo exact op het echte bedrag uitkomen', () => {
  const acc = { id: 1, type: 'zicht', startBalance: 0 };
  const txs = [exp('2026-12-01', 30.1), exp('2026-12-02', 20.2)];
  acc.startBalance = L.startBalanceFor(acc, txs, 812.45, T);
  expect(L.calcAccountBalance(acc, txs, T)).toBe(812.45);
});

test('saldo is pas bekend nadat het is ingesteld', () => {
  expect(L.hasKnownBalance({ type: 'zicht', startBalance: 0 })).toBe(false);
  expect(L.hasKnownBalance({ type: 'zicht', startBalance: 0, balanceSet: true })).toBe(true);
  expect(L.hasKnownBalance({ type: 'spaar', startBalance: 0 })).toBe(true);
});

// ── Domicilieringen ──────────────────────────────────────────────────────────

test('dag 31 wordt in een korte maand op de laatste dag geboekt', () => {
  expect(L.recurringDue({ dayOfMonth: 31, lastProcessedYM: '2026-10' }, '2026-11-29')).toEqual([]);
  expect(L.recurringDue({ dayOfMonth: 31, lastProcessedYM: '2026-10' }, '2026-11-30')).toEqual([{ date: '2026-11-30', ym: '2026-11' }]);
});

test('gemiste maanden worden ingehaald, de lopende maand pas op de dag zelf', () => {
  expect(L.recurringDue({ dayOfMonth: 10, lastProcessedYM: '2026-10' }, '2027-01-05').map(d => d.date))
    .toEqual(['2026-11-10', '2026-12-10']);
});

test('een verwerkte maand wordt niet opnieuw geboekt en een nieuwe start deze maand', () => {
  expect(L.recurringDue({ dayOfMonth: 1, lastProcessedYM: '2026-12' }, T)).toEqual([]);
  expect(L.recurringDue({ dayOfMonth: 1, lastProcessedYM: null }, T)).toHaveLength(1);
});

test('inhalen gaat hoogstens 12 maanden terug', () => {
  expect(L.recurringDue({ dayOfMonth: 1, lastProcessedYM: '2020-01' }, T)).toHaveLength(13);
});

// ── Dagelijks bijhouden ──────────────────────────────────────────────────────

test('dayStrip toont ingevuld, niets uitgegeven, vergeten en vandaag', () => {
  const txs = [exp('2026-12-27', 10), exp('2026-12-27', 5), exp('2026-12-29', 700, { auto: true })];
  const s = L.dayStrip(txs, { '2026-12-28': true }, T, 7);
  expect(s.map(d => d.status)).toEqual(['before', 'before', 'filled', 'none', 'missing', 'missing', 'today']);
  expect(s[2].total).toBe(15);
});

test('reeks telt door tot gisteren zolang vandaag nog open staat', () => {
  const txs = [exp('2026-12-28', 1), exp('2026-12-30', 1)];
  expect(L.trackingStreak(txs, { '2026-12-29': true }, T)).toBe(3);
  expect(L.trackingStreak(txs, {}, T)).toBe(1);
  expect(L.trackingStreak([], {}, T)).toBe(0);
});

// ── Snel invoeren ────────────────────────────────────────────────────────────

test('frequentEntries sorteert op gebruik en neemt het laatste bedrag', () => {
  const txs = [exp('2026-12-01', 3, { desc: 'Bakker', cat: 'boodschappen' }), exp('2026-12-20', 4.2, { desc: 'bakker', cat: 'boodschappen' }),
    exp('2026-12-30', 50, { desc: 'Tanken', cat: 'transport' }), exp('2026-12-30', 700, { desc: 'Huur', auto: true }),
    exp('2026-01-01', 9, { desc: 'Oud' }), exp('2026-12-30', 9)];
  expect(L.frequentEntries(txs, T).map(e => [e.desc, e.amount, e.count])).toEqual([['bakker', 4.2, 2], ['Tanken', 50, 1]]);
});

test('suggestCat gebruikt de laatste categorie voor dezelfde omschrijving', () => {
  const txs = [exp('2026-12-01', 3, { desc: 'Bakker', cat: 'restaurant' }), exp('2026-12-20', 4, { desc: 'Bakker', cat: 'boodschappen' })];
  expect(L.suggestCat(' bakker ', txs)).toBe('boodschappen');
  expect(L.suggestCat('slager', txs)).toBeNull();
  expect(L.suggestCat('', txs)).toBeNull();
});

// ── Doelstellingen ───────────────────────────────────────────────────────────

test('overschreden budget is rood en toont het echte percentage', () => {
  expect(L.goalProgress({ type: 'total', amount: 100 }, 150)).toEqual({ pct: 150, width: 100, cls: 'over' });
  expect(L.goalProgress({ type: 'total', amount: 100 }, 100).cls).toBe('warn');
  expect(L.goalProgress({ type: 'total', amount: 100 }, 20).cls).toBe('ok');
});

test('spaardoel: negatief gespaard is 0%', () => {
  expect(L.goalProgress({ type: 'savings', amount: 100 }, -50)).toEqual({ pct: 0, width: 0, cls: 'over' });
  expect(L.goalProgress({ type: 'savings', amount: 100 }, 120)).toEqual({ pct: 120, width: 100, cls: 'ok' });
});

// ── Back-up ──────────────────────────────────────────────────────────────────

const DATA = {
  transactions: [
    { id: 5, amount: 20, type: 'transfer', date: '2026-12-01', ym: '2026-12', cat: 'transfer', desc: 'Sparen', ts: 11, tags: [], fromAccountId: 1, toAccountId: 2 },
    { id: 6, amount: 7.5, type: 'expense', date: '2026-12-02', ym: '2026-12', cat: 'u_3', desc: 'Gym', ts: 12, tags: ['sport'] },
  ],
  categories: [{ id: 3, label: 'Sport', emoji: '⚽', color: '#22C55E' }],
  accounts: [{ id: 1, name: 'Zicht', type: 'zicht', startBalance: 100, balanceSet: true }, { id: 2, name: 'Spaar', type: 'spaar', startBalance: 0 }],
  recurring: [{ id: 1, amount: 30, cat: 'u_3', desc: 'Abo', dayOfMonth: 31, lastProcessedYM: '2026-12', type: 'expense' }],
  goals: [{ id: 1, label: 'Sport', type: 'category', catId: 'u_3', amount: 50, active: true }],
};
const EMPTY = { transactions: [], categories: [], accounts: [], recurring: [], goals: [] };
const roundtrip = d => L.parseBackup(JSON.parse(JSON.stringify(L.buildBackup(d, { nospend: { '2026-12-03': true } }, '2.0.0', 'nu'))));

test('back-up maken en terugzetten verliest niets', () => {
  const b = roundtrip(DATA);
  expect(b.full).toBe(true);
  expect(b.skipped).toBe(0);
  expect(b.data).toEqual(DATA);
  expect(b.settings.nospend).toEqual({ '2026-12-03': true });
});

test('oude back-up zonder schema wordt herkend als enkel transacties', () => {
  const b = L.parseBackup({ version: '1.3.0', transactions: [{ id: 1, amount: 5, date: '2026-12-01', cat: 'overig' }] });
  expect(b.full).toBe(false);
  expect(b.data.transactions[0]).toMatchObject({ amount: 5, type: 'expense', ym: '2026-12' });
});

test('ongeldige transacties worden geteld en overgeslagen, een fout bestand geweigerd', () => {
  const b = L.parseBackup({ transactions: [null, { amount: -1, date: '2026-12-01' }, { amount: 1, date: 'x' }, { amount: 1, date: '2026-12-01', type: 'hack' }] });
  expect(b.data.transactions).toEqual([]);
  expect(b.skipped).toBe(4);
  expect(() => L.parseBackup({})).toThrow();
  expect(() => L.parseBackup(null)).toThrow();
});

test('kleur uit een back-up kan geen opmaak injecteren', () => {
  const b = L.parseBackup({ schema: 2, transactions: [], categories: [{ id: 1, label: 'X', emoji: 'x', color: 'red;"><script>' }] });
  expect(b.data.categories[0].color).toBe('#6B7280');
});

test('dezelfde back-up samenvoegen geeft geen dubbels', () => {
  expect(L.mergeData(DATA, roundtrip(DATA).data)).toEqual(DATA);
});

test('samenvoegen hernummert categorieën en rekeningen en past verwijzingen aan', () => {
  const cur = Object.assign({}, EMPTY, {
    categories: [{ id: 3, label: 'Huisdier', emoji: '🐾', color: '#EF4444' }],
    accounts: [{ id: 9, name: 'Mijn zicht', type: 'zicht', startBalance: 5 }, { id: 2, name: 'Vakantie', type: 'spaar', startBalance: 0 }],
  });
  const m = L.mergeData(cur, DATA);
  const sport = m.categories.find(c => c.label === 'Sport');
  const spaar = m.accounts.find(a => a.name === 'Spaar');
  expect(sport.id).not.toBe(3);
  expect(m.accounts).toHaveLength(3);
  expect(m.transactions[0]).toMatchObject({ fromAccountId: 9, toAccountId: spaar.id });
  expect(m.transactions[1].cat).toBe('u_' + sport.id);
  expect(m.recurring[0].cat).toBe('u_' + sport.id);
  expect(m.goals[0].catId).toBe('u_' + sport.id);
});

test('samenvoegen in een verse installatie neemt het ingestelde saldo over', () => {
  const m = L.mergeData(Object.assign({}, EMPTY, { accounts: [{ id: 1, name: 'Zichtrekening', type: 'zicht', startBalance: 0 }] }), DATA);
  expect(m.accounts[0]).toMatchObject({ id: 1, startBalance: 100, balanceSet: true });
});

// ── Herinnering ──────────────────────────────────────────────────────────────

test('agendabestand herhaalt dagelijks op het gekozen uur', () => {
  const ics = L.buildReminderICS('20:30', T, 'https://x.be/');
  expect(ics).toContain('DTSTART:20261231T203000\r\n');
  expect(ics).toContain('RRULE:FREQ=DAILY');
  expect(ics).toContain('BEGIN:VALARM');
});
