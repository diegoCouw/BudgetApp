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
  expect(L.parseAmount('1.005')).toBe(1.01);
  expect(L.parseAmount('1.234,56')).toBe(1234.56);
  expect(L.parseAmount('1,234.56')).toBe(1234.56);
  expect(L.parseAmount('1.234.567')).toBe(1234567);
  expect(L.parseAmount('€ 10 000,10')).toBe(10000.1);
  expect(L.parseAmount('-0,004')).toBe(0);
  expect(L.parseAmount('-5,5')).toBe(-5.5);
  ['abc', '1e5', '--1', '1,2,3', Infinity, {}].forEach(v => expect(L.parseAmount(v)).toBeNaN());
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

// ── Vaste betalingen ─────────────────────────────────────────────────────────

const dates = (item, today) => L.recurringDue(item, today).map(d => d.date);

test('dag 31 wordt in een korte maand op de laatste dag geboekt, ook in een schrikkeljaar', () => {
  expect(dates({ dayOfMonth: 31, lastProcessedYM: '2026-10' }, '2026-11-29')).toEqual([]);
  expect(dates({ dayOfMonth: 31, lastProcessedYM: '2026-10' }, '2026-11-30')).toEqual(['2026-11-30']);
  expect(dates({ freq: 'monthly', dayOfMonth: 30, startDate: '2028-02-01' }, '2028-03-01')).toEqual(['2028-02-29']);
  expect(dates({ freq: 'monthly', dayOfMonth: 30, startDate: '2027-02-01' }, '2027-03-01')).toEqual(['2027-02-28']);
});

test('gemiste maanden worden ingehaald, de lopende maand pas op de dag zelf', () => {
  expect(dates({ dayOfMonth: 10, lastProcessedYM: '2026-10' }, '2027-01-05')).toEqual(['2026-11-10', '2026-12-10']);
});

test('dagelijks, wekelijks en jaarlijks', () => {
  expect(dates({ freq: 'daily', startDate: '2026-12-29' }, T)).toEqual(['2026-12-29', '2026-12-30', '2026-12-31']);
  expect(dates({ freq: 'weekly', weekday: 1, startDate: '2026-12-10' }, T)).toEqual(['2026-12-14', '2026-12-21', '2026-12-28']);
  expect(dates({ freq: 'yearly', month: 2, dayOfMonth: 29, startDate: '2026-01-01' }, '2028-12-31')).toEqual(['2026-02-28', '2027-02-28', '2028-02-29']);
});

test('begin- en einddatum tellen mee, erna gebeurt niets', () => {
  const r = { freq: 'monthly', dayOfMonth: 15, startDate: '2026-02-15', endDate: '2026-04-15' };
  expect(dates(r, T)).toEqual(['2026-02-15', '2026-03-15', '2026-04-15']);
  expect(dates({ ...r, startDate: '2026-02-16' }, T)).toEqual(['2026-03-15', '2026-04-15']);
  expect(L.nextRecurringDate({ ...r, lastDate: '2026-04-15' }, T)).toBeNull();
});

test('de dag, het bedrag of de weekdag wijzigen boekt een verwerkte periode niet opnieuw', () => {
  expect(dates({ freq: 'monthly', dayOfMonth: 20, lastDate: '2026-12-05' }, T)).toEqual([]);
  expect(dates({ freq: 'weekly', weekday: 3, lastDate: '2026-12-28' }, T)).toEqual([]);
  expect(dates({ freq: 'yearly', month: 11, dayOfMonth: 1, lastDate: '2026-03-01' }, T)).toEqual([]);
});

test('een andere frequentie begint pas in de volgende periode', () => {
  const weekly = L.recurringNewFreq({ freq: 'weekly', weekday: 4, lastDate: '2026-12-01' }, T);
  expect(dates(weekly, T)).toEqual([]);
  expect(dates(weekly, '2027-01-07')).toEqual(['2027-01-07']);
  expect(L.recurringNewFreq({ freq: 'weekly', weekday: 4 }, T).lastDate).toBeNull();
});

test('gepauzeerd boekt niets, hervatten haalt niets in', () => {
  const r = { freq: 'monthly', dayOfMonth: 5, lastDate: '2026-08-05', paused: true };
  expect(dates(r, T)).toEqual([]);
  expect(L.nextRecurringDate(r, T)).toBeNull();
  const again = { ...L.recurringRestart(r, '2026-12-01'), paused: false };
  expect(dates(again, T)).toEqual(['2026-12-05']);
});

test('volgende datum slaat de verwerkte periode over', () => {
  expect(L.nextRecurringDate({ freq: 'monthly', dayOfMonth: 31, lastDate: T }, T)).toBe('2027-01-31');
  expect(L.nextRecurringDate({ freq: 'monthly', dayOfMonth: 31, lastDate: '2026-11-30' }, T)).toBe(T);
});

test('inhalen gaat hoogstens 3 jaar terug, ook als de klok verkeerd stond', () => {
  expect(dates({ freq: 'monthly', dayOfMonth: 1, lastDate: '2000-01-01' }, T)).toHaveLength(36);
  expect(dates({ freq: 'monthly', dayOfMonth: 1, lastDate: '2030-01-01' }, T)).toEqual([]); // klok stond te ver
});

test('een oude vaste betaling zonder verwerkte maand start in de huidige maand', () => {
  expect(dates({ dayOfMonth: 1, lastProcessedYM: null }, T)).toEqual(['2026-12-01']);
  expect(dates({ dayOfMonth: 1, lastProcessedYM: '2026-12' }, T)).toEqual([]);
});

test('recurringTx koppelt de boeking aan haar vaste betaling en periode', () => {
  const due = { date: '2026-12-01', period: '2026-12' };
  expect(L.recurringTx({ id: 4, amount: 5, cat: 'wonen', desc: 'Huur' }, due, 9)).toMatchObject({ type: 'expense', cat: 'wonen', auto: true, recurringId: 4, recurringPeriod: '2026-12', ym: '2026-12' });
  expect(L.recurringTx({ id: 4, amount: 5, type: 'income' }, due, 9).cat).toBe('inkomst');
  expect(L.recurringTx({ id: 4, amount: 5, type: 'transfer', fromAccountId: 1, toAccountId: 2 }, due, 9)).toMatchObject({ cat: 'transfer', fromAccountId: 1, toAccountId: 2 });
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

test('overschreden budget is rood en toont het echte percentage en verschil', () => {
  expect(L.goalProgress({ type: 'total', amount: 100 }, 150)).toEqual({ pct: 150, width: 100, cls: 'over', left: -50 });
  expect(L.goalProgress({ type: 'total', amount: 100 }, 100)).toMatchObject({ cls: 'warn', left: 0 });
  expect(L.goalProgress({ type: 'total', amount: 100 }, 20).cls).toBe('ok');
  expect(L.goalProgress({ type: 'total', amount: 100 }, 99.99).pct).toBe(99); // nooit te vroeg 100%
});

test('spaardoel: negatief gespaard is 0%, bereikt is groen', () => {
  expect(L.goalProgress({ type: 'savings', amount: 100 }, -50)).toMatchObject({ pct: 0, width: 0, cls: 'over', left: 150 });
  expect(L.goalProgress({ type: 'savings', amount: 100 }, 50).cls).toBe('warn');
  expect(L.goalProgress({ type: 'target', amount: 100 }, 99)).toMatchObject({ cls: 'warn', left: 1 });
  expect(L.goalProgress({ type: 'target', amount: 100 }, 120)).toMatchObject({ cls: 'ok', width: 100 });
});

test('goalValue telt enkel uitgaven mee in budgetten, nooit inkomsten of overschrijvingen', () => {
  const accs = [{ id: 1, type: 'zicht' }, { id: 2, type: 'spaar', startBalance: 100 }];
  const txs = [exp('2026-12-01', 60, { cat: 'wonen' }), exp('2026-12-02', 40, { cat: 'overig' }), exp('2026-11-30', 7),
    exp('2026-12-03', 1000, { type: 'income' }), exp('2026-12-04', 200, { type: 'transfer', fromAccountId: 1, toAccountId: 2 })]
    .map(t => ({ ...t, ym: t.date.slice(0, 7) }));
  const v = (g, ym = '2026-12') => L.goalValue(g, txs, accs, ym, T);
  expect(v({ type: 'total' })).toBe(100);
  expect(v({ type: 'category', catId: 'wonen' })).toBe(60);
  expect(v({ type: 'period', dateFrom: '2026-11-30', dateTo: '2026-12-01' })).toBe(67);
  expect(v({ type: 'savings' })).toBe(900);
  expect(v({ type: 'savings' }, '2026-11')).toBeNull();
  expect(v({ type: 'target', accountId: 2 })).toBe(300);
  expect(v({ type: 'target', accountId: 99 })).toBe(0);
});

// ── Zoeken en filteren ───────────────────────────────────────────────────────

describe('filterTxs', () => {
  const label = t => ({ income: 'Inkomst', transfer: 'Overschrijving' })[t.type] || { wonen: 'Wonen', overig: 'Overig' }[t.cat];
  const txs = [exp('2026-12-01', 60, { id: 1, cat: 'wonen', desc: 'Huur', tags: ['vast'] }), exp('2026-12-05', 5.5, { id: 2, desc: 'Brood' }),
    exp('2026-12-03', 1000, { id: 3, type: 'income', cat: 'inkomst', desc: 'Loon' }), exp('2026-12-04', 200, { id: 4, type: 'transfer', cat: 'transfer', fromAccountId: 1, toAccountId: 2 })];
  const ids = (f, acc) => L.filterTxs(txs, f, label, acc).map(t => t.id);

  test('zoekt op omschrijving, zichtbare categorienaam en tag', () => {
    expect(ids({ q: ' HUUR ' })).toEqual([1]);
    expect(ids({ q: 'vast' })).toEqual([1]);
    expect(ids({ q: 'overig' })).toEqual([2]);          // vroeger ook inkomsten en overschrijvingen
    expect(ids({ q: 'inkomst' })).toEqual([3]);
    expect(ids({ q: 'overschr' })).toEqual([4]);
  });
  test('combineert soort, datum en bedrag', () => {
    expect(ids({ type: 'expense', min: 5.5, max: 60 })).toEqual([2, 1]);
    expect(ids({ type: 'expense', min: 5.51 })).toEqual([1]);
    expect(ids({ from: '2026-12-03', to: '2026-12-04' })).toEqual([4, 3]);
    expect(ids({ q: 'huur', type: 'income' })).toEqual([]);
  });
  test('filtert op rekening', () => {
    expect(ids({}, { id: 2, type: 'spaar' })).toEqual([4]);
    expect(ids({}, { id: 1, type: 'zicht' })).toEqual([2, 4, 3, 1]);
  });
  test('sorteert op datum en bedrag', () => {
    expect(ids({ sort: 'date-asc' })).toEqual([1, 3, 4, 2]);
    expect(ids({ sort: 'amount-desc' })).toEqual([3, 4, 1, 2]);
    expect(ids({ sort: 'amount-asc' })).toEqual([2, 1, 4, 3]);
  });
});

// ── Maandrapport ─────────────────────────────────────────────────────────────

describe('monthReport', () => {
  const ym = t => ({ ...t, ym: t.date.slice(0, 7) });
  const txs = [
    exp('2026-11-01', 700, { cat: 'wonen', auto: true }), exp('2026-11-10', 100, { cat: 'kleding' }), exp('2026-11-02', 2000, { type: 'income' }),
    exp('2026-12-01', 750, { cat: 'wonen', auto: true }), exp('2026-12-10', 40.1, { cat: 'kleding', desc: 'Trui' }), exp('2026-12-10', 60.2, { cat: 'eten', desc: 'Feest' }),
    exp('2026-12-12', 9, { cat: 'overig', correction: true }), exp('2026-12-02', 2100, { type: 'income' }), exp('2026-12-03', 300, { type: 'transfer' }),
  ].map(ym);
  const r = L.monthReport(txs, '2026-12', '2027-01-15');

  test('totalen en vergelijking, zonder overschrijvingen', () => {
    expect(r.expense).toEqual({ cur: 859.3, prev: 800, diff: 59.3, pct: 7 });
    expect(r.income).toEqual({ cur: 2100, prev: 2000, diff: 100, pct: 5 });
    expect(r.net).toMatchObject({ cur: 1240.7, prev: 1200, diff: 40.7 });
    expect(r.count).toBe(6);
  });
  test('dag, gemiddelde, grootste uitgaven en vaste betalingen', () => {
    expect(r.topDay).toEqual({ date: '2026-12-01', total: 750 });
    expect(r.perDay).toBe(27.72);
    expect(r.top.map(t => t.desc)).toEqual(['Feest', 'Trui']); // geen vaste betaling of correctie
    expect(r.recurringTotal).toEqual({ cur: 750, prev: 700, diff: 50, pct: 7 });
    expect(r.corrections).toBe(9);
  });
  test('categorieën: som klopt, stijger en daler juist, ook als een categorie verdwijnt', () => {
    expect(L.round2(r.cats.reduce((s, c) => s + c.cur, 0))).toBe(r.expense.cur);
    expect(r.riser.id).toBe('eten');
    expect(r.faller).toMatchObject({ id: 'kleding', diff: -59.9, pct: -60 });
    expect(r.cats.find(c => c.id === 'eten').pct).toBeNull(); // vorige maand 0: geen percentage
  });
  test('lopende maand telt enkel de verstreken dagen; lege maand geeft geen fouten', () => {
    const now = L.monthReport(txs, '2026-12', '2026-12-10');
    expect(now).toMatchObject({ running: true, days: 10, perDay: 85.03 });
    const empty = L.monthReport([], '2026-12', T);
    expect(empty).toMatchObject({ count: 0, hasPrev: false, topDay: null, riser: null, faller: null, perDay: 0 });
    expect(empty.expense.pct).toBeNull();
  });
  test('reeks van zes maanden over de jaargrens, gemiddelde zonder lege maanden', () => {
    const s = L.monthSeries(txs, '2027-01', 6);
    expect(s.map(m => m.ym)).toEqual(['2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01']);
    expect(s[3]).toMatchObject({ income: 2000, expense: 800 });
    expect(L.averageExpense(s)).toBe(829.65);
    expect(L.averageExpense([])).toBe(0);
  });
});

// ── Export voor Excel ────────────────────────────────────────────────────────

test('buildCSV zet elke soort in een eigen kolom en beschermt tegen formules', () => {
  const csv = L.buildCSV([
    exp('2026-12-01', 1234.5, { id: 1, desc: '=HYPERLINK("x")', tags: ['a', 'b;c'] }), exp('2026-12-02', 10, { id: 2, type: 'income', desc: 'Loon\nextra' }),
    exp('2026-12-03', 7, { id: 3, type: 'transfer', fromAccountId: 1, toAccountId: 2 }),
  ], t => t.type, id => ({ 1: 'Zicht', 2: 'Spaar' })[id || 1]);
  expect(csv.charCodeAt(0)).toBe(0xFEFF);
  expect(csv.slice(1).trim().split('\r\n')).toEqual([
    'Datum;Type;Categorie;Omschrijving;Tags;Van rekening;Naar rekening;Uitgave;Inkomst;Overschrijving',
    '03/12/2026;Overschrijving;"transfer";"";"";"Zicht";"Spaar";;;7,00',
    '02/12/2026;Inkomst;"income";"Loon extra";"";"";"Zicht";;10,00;',
    `01/12/2026;Uitgave;"expense";"'=HYPERLINK(""x"")";"a, b;c";"Zicht";"";1234,50;;`,
  ]);
});

// ── Back-up ──────────────────────────────────────────────────────────────────

const DATA = {
  transactions: [
    { id: 5, amount: 20, type: 'transfer', date: '2026-12-01', ym: '2026-12', cat: 'transfer', desc: 'Sparen', ts: 11, tags: [], fromAccountId: 1, toAccountId: 2 },
    { id: 6, amount: 7.5, type: 'expense', date: '2026-12-02', ym: '2026-12', cat: 'u_3', desc: 'Gym', ts: 12, tags: ['sport'] },
  ],
  categories: [{ id: 3, label: 'Sport', emoji: '⚽', color: '#22C55E' }],
  accounts: [{ id: 1, name: 'Zicht', type: 'zicht', startBalance: 100, balanceSet: true }, { id: 2, name: 'Spaar', type: 'spaar', startBalance: 0 }],
  recurring: [{ id: 1, amount: 30, type: 'expense', cat: 'u_3', desc: 'Abo', freq: 'monthly', dayOfMonth: 31, lastDate: '2026-12-31', uid: 'r1' }],
  goals: [{ id: 1, label: 'Sport', type: 'category', catId: 'u_3', amount: 50, active: true, dateFrom: null, dateTo: null, accountId: null }],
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
  const b = L.parseBackup({ schema: 2, transactions: [], accounts: [], recurring: [], goals: [], categories: [{ id: 1, label: 'X', emoji: 'x', color: 'red;"><script>' }] });
  expect(b.data.categories[0].color).toBe('#6B7280');
});

test('dezelfde back-up samenvoegen geeft geen dubbels', () => {
  expect(L.mergeData(DATA, roundtrip(DATA).data, T)).toEqual(DATA);
});

test('samenvoegen hernummert categorieën en rekeningen en past verwijzingen aan', () => {
  const cur = Object.assign({}, EMPTY, {
    categories: [{ id: 3, label: 'Huisdier', emoji: '🐾', color: '#EF4444' }],
    accounts: [{ id: 9, name: 'Mijn zicht', type: 'zicht', startBalance: 5 }, { id: 2, name: 'Vakantie', type: 'spaar', startBalance: 0 }],
  });
  const m = L.mergeData(cur, DATA, T);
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
  const m = L.mergeData(Object.assign({}, EMPTY, { accounts: [{ id: 1, name: 'Zichtrekening', type: 'zicht', startBalance: 0 }] }), DATA, T);
  expect(m.accounts[0]).toMatchObject({ id: 1, startBalance: 100, balanceSet: true });
});

describe('parseBackup weigert wat niet te vertrouwen is', () => {
  const ok = () => JSON.parse(JSON.stringify(L.buildBackup(DATA, {}, '2.1.0', 'nu')));
  test('nieuwere versie, ontbrekende lijst, verkeerde telling, twee zichtrekeningen', () => {
    expect(() => L.parseBackup({ ...ok(), schema: 99 })).toThrow('nieuwere versie');
    const zonder = ok(); delete zonder.accounts;
    expect(() => L.parseBackup(zonder)).toThrow('onvolledig');
    const afgekapt = ok(); afgekapt.transactions.pop();
    expect(() => L.parseBackup(afgekapt)).toThrow('onvolledig');
    const dubbel = ok(); dubbel.accounts.push({ id: 8, type: 'zicht', name: 'B' }); dubbel.counts.accounts++;
    expect(() => L.parseBackup(dubbel)).toThrow('twee zichtrekeningen');
    [[], 'tekst', 5, { transactions: 'x' }].forEach(v => expect(() => L.parseBackup(v)).toThrow('geldige'));
  });
  test('twee transacties met hetzelfde id blijven allebei bestaan', () => {
    const b = L.parseBackup({ transactions: [{ id: 1, amount: 1, date: T }, { id: 1, amount: 2, date: T }, { amount: 3, date: T }] });
    expect(b.data.transactions.map(t => t.amount)).toEqual([1, 2, 3]);
    expect(new Set(b.data.transactions.map(t => t.id)).size).toBe(3);
  });
  test('ongeldige regels in elke lijst worden geteld, onbekende velden genegeerd', () => {
    const b = L.parseBackup({ schema: 2, onbekend: 1, transactions: [{ id: 1, amount: 1, date: T, vreemd: '<b>' }],
      categories: [{ id: 1 }, 5], accounts: [{ id: 1, type: 'zicht', startBalance: 'abc' }, { id: 2, type: 'crypto' }],
      recurring: [{ id: 1, amount: 5 }, { id: 2, amount: 5, freq: 'weekly' }, { id: 3, amount: 5, freq: 'yearly', dayOfMonth: 1 }, { id: 4, amount: 5, freq: 'soms' }],
      goals: [{ id: 1, type: 'onzin', amount: 5 }, { id: 2, type: 'total', amount: 0 }, { id: 3, type: 'period', amount: 5 }] });
    expect(b.skipped).toBe(11);
    expect(b.data.transactions[0].vreemd).toBeUndefined();
  });
  test('back-up van 2.0.0 (schema 2) blijft bruikbaar', () => {
    const b = L.parseBackup({ schema: 2, transactions: [], categories: [], accounts: [{ id: 1, type: 'zicht', name: 'Z' }], goals: [],
      recurring: [{ id: 1, amount: 700, cat: 'wonen', desc: 'Huur', dayOfMonth: 1, lastProcessedYM: '2026-12', type: 'expense' }] });
    expect(b.data.recurring[0]).toMatchObject({ freq: 'monthly', lastDate: '2026-12-01' });
    expect(L.recurringDue(b.data.recurring[0], T)).toEqual([]);
  });
});

describe('samenvoegen boekt nooit dubbel', () => {
  const rent = { id: 1, amount: 750, type: 'expense', cat: 'wonen', desc: 'Huur', freq: 'monthly', dayOfMonth: 1 };
  const paid = (id, ym, more) => ({ id, amount: 750, type: 'expense', cat: 'wonen', desc: 'Huur', date: ym + '-01', ym, ts: id * 10, tags: [], auto: true, recurringId: 1, recurringPeriod: ym, ...more });
  const set = (transactions, recurring) => ({ ...EMPTY, transactions, recurring });

  test('toestel loopt achter op de back-up: de verst verwerkte periode telt', () => {
    const m = L.mergeData(set([], [{ ...rent, lastDate: '2026-10-01' }]), set([paid(1, '2026-11'), paid(2, '2026-12')], [{ ...rent, lastDate: '2026-12-01' }]), T);
    expect(m.transactions).toHaveLength(2);
    expect(L.recurringDue(m.recurring[0], T)).toEqual([]);
  });
  test('beide toestellen boekten dezelfde maand: één blijft over', () => {
    const cur = set([paid(1, '2026-12', { uid: 'a' })], [{ ...rent, lastDate: '2026-12-01' }]);
    expect(L.mergeData(cur, set([paid(7, '2026-12', { uid: 'b' })], cur.recurring), T).transactions).toHaveLength(1);
    const old = t => { const o = { ...t }; delete o.recurringId; delete o.recurringPeriod; return o; }; // boekingen van 2.0.0
    expect(L.mergeData(set([old(cur.transactions[0])], cur.recurring), set([old(paid(7, '2026-12'))], cur.recurring), T).transactions).toHaveLength(1);
  });
  test('verwijderde vaste betaling komt terug zonder oude maanden in te halen', () => {
    const m = L.mergeData(set([paid(1, '2026-11')], []), set([], [{ ...rent, lastDate: '2026-09-01' }]), '2026-12-15');
    expect(L.recurringDue(m.recurring[0], T)).toEqual([]);
    expect(L.nextRecurringDate(m.recurring[0], T)).toBe('2027-01-01');
  });
  test('huurprijs gewijzigd na de back-up: geen tweede huur, en de nieuwe prijs blijft', () => {
    const m = L.mergeData(set([], [{ ...rent, amount: 780, lastDate: '2026-12-01' }]), set([], [{ ...rent, lastDate: '2026-11-01' }]), T);
    expect(m.recurring).toHaveLength(1);
    expect(m.recurring[0]).toMatchObject({ amount: 780, lastDate: '2026-12-01' });
  });
  test('uitgave verbeterd na de back-up: de verbetering blijft, geen dubbel', () => {
    const t = { id: 3, amount: 10, type: 'expense', cat: 'overig', desc: 'x', date: T, ym: '2026-12', ts: 99, tags: [] };
    const m = L.mergeData(set([{ ...t, amount: 12 }], []), set([t], []), T);
    expect(m.transactions.map(x => x.amount)).toEqual([12]);
  });
  test('twee echte, identieke uitgaven blijven twee uitgaven', () => {
    const t = { amount: 3, type: 'expense', cat: 'overig', desc: 'Koffie', date: T, ym: '2026-12', tags: [] };
    expect(L.mergeData(EMPTY, set([{ ...t, id: 1, ts: 5 }, { ...t, id: 2, ts: 6 }], []), T).transactions).toHaveLength(2);
    expect(L.mergeData(set([{ ...t, id: 1, ts: 5 }], []), set([{ ...t, id: 1, ts: 77 }], []), T).transactions).toHaveLength(2);
  });
  test('boeking waarvan de vaste betaling ontbreekt, blijft bestaan zonder foute koppeling', () => {
    const m = L.mergeData(EMPTY, set([paid(1, '2026-12')], []), T);
    expect(m.transactions[0].recurringId).toBeUndefined();
  });
});

// ── Herinnering ──────────────────────────────────────────────────────────────

test('agendabestand herhaalt dagelijks op het gekozen uur', () => {
  const ics = L.buildReminderICS('20:30', T, 'https://x.be/');
  expect(ics).toContain('DTSTART:20261231T203000\r\n');
  expect(ics).toContain('RRULE:FREQ=DAILY');
  expect(ics).toContain('BEGIN:VALARM');
});

test('splitRemaining: te weinig, exact en te veel verdeeld', () => {
  expect(L.splitRemaining(10, [3.33, 3.33])).toBe(3.34);
  expect(L.splitRemaining(10, [3.33, 3.33, 3.34])).toBe(0);
  expect(L.splitRemaining(10, [6, 4.01])).toBe(-0.01);
  expect(L.splitRemaining(10, [NaN, 0, 4])).toBe(6);
});

test('newUid is uniek, ook op toestellen zonder crypto.randomUUID', () => {
  const real = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true });
  const ids = Array.from({ length: 500 }, () => L.newUid());
  Object.defineProperty(globalThis, 'crypto', real);
  expect(new Set(ids.concat(L.newUid())).size).toBe(501);
});

test('monthReport zet vaste betalingen van groot naar klein', () => {
  const auto = (id, amount) => ({ id, amount, type: 'expense', cat: 'wonen', desc: 'v' + id, date: '2026-12-0' + id, ym: '2026-12', auto: true });
  const r = L.monthReport([auto(1, 9.99), auto(2, 750), auto(3, 60)], '2026-12', T);
  expect(r.recurring.map(t => t.amount)).toEqual([750, 60, 9.99]);
  expect(r.recurringTotal.cur).toBe(819.99);
});

test('samenvoegen herkent ook transacties zonder tijdstip of uid', () => {
  const t = { id: 1, amount: 5, type: 'expense', cat: 'overig', desc: 'Koffie', date: '2026-12-01', ym: '2026-12', tags: [] };
  const cur = { ...EMPTY, transactions: [t] };
  expect(L.mergeData(cur, { ...EMPTY, transactions: [{ ...t, id: 9 }] }, T).transactions).toHaveLength(1);
  expect(L.mergeData(cur, { ...EMPTY, transactions: [{ ...t, id: 9, amount: 5.01 }] }, T).transactions).toHaveLength(2);
});
