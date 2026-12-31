'use strict';
// Financiële regels die altijd moeten kloppen, getest op duizenden willekeurige situaties.

const fc = require('fast-check');
const L = require('../pwa/js/logic.js');

const RUNS = { numRuns: 1000 };
const T = '2026-12-31';
const cents = fc.oneof(fc.integer({ min: 1, max: 99 }), fc.integer({ min: 1, max: 1000000 }), fc.integer({ min: 1, max: 99999999999 }));
const day   = fc.integer({ min: 0, max: 1500 }).map(n => L.addDays('2024-01-01', n));
const ACCS  = [{ id: 1, type: 'zicht', name: 'Zicht' }, { id: 2, type: 'spaar', name: 'A' }, { id: 3, type: 'spaar', name: 'B' }];
const pair  = fc.constantFrom([1, 2], [2, 1], [1, 3], [3, 1], [2, 3], [3, 2]);

const tx = fc.record({ c: cents, date: day, type: fc.constantFrom('expense', 'income', 'transfer'), cat: fc.constantFrom('wonen', 'overig', 'u_1', 'eten'), p: pair, auto: fc.boolean() })
  .map(r => ({ amount: r.c / 100, date: r.date, ym: r.date.slice(0, 7), type: r.type, desc: '', tags: [], auto: r.auto,
    cat: r.type === 'expense' ? r.cat : r.type === 'income' ? 'inkomst' : 'transfer',
    ...(r.type === 'transfer' ? { fromAccountId: r.p[0], toAccountId: r.p[1] } : {}) }));
const txs = fc.array(tx, { maxLength: 40 }).map(l => l.map((t, i) => ({ ...t, id: i + 1, ts: 1000 + i, uid: 'u' + i })));
const starts = fc.tuple(fc.integer({ min: -1e7, max: 1e9 }), fc.integer({ min: 0, max: 1e9 }), fc.integer({ min: 0, max: 1e9 }))
  .map(s => ACCS.map((a, i) => ({ ...a, startBalance: s[i] / 100, balanceSet: true })));
const C = n => Math.round(n * 100);
const bigSum = (list, f) => list.reduce((s, t) => s + BigInt(C(f(t))), 0n); // onafhankelijke controleberekening

test('bedragen: elk bedrag in centen overleeft invoeren, tonen en opnieuw inlezen', () => {
  fc.assert(fc.property(cents, c => {
    const nl = (c / 100).toFixed(2).replace('.', ',');
    expect(C(L.parseAmount(nl))).toBe(c);
    expect(L.parseAmount(String(c / 100))).toBe(c / 100);
  }), RUNS);
});

test('optellen is exact, in elke volgorde', () => {
  fc.assert(fc.property(txs, list => {
    const s = L.sumAmounts(list);
    expect(BigInt(C(s))).toBe(bigSum(list, t => t.amount));
    expect(L.sumAmounts(list.slice().reverse())).toBe(s);
  }), RUNS);
});

test('saldo = beginsaldo + inkomsten − uitgaven ± overschrijvingen, voor elke rekening', () => {
  fc.assert(fc.property(starts, txs, (accs, list) => {
    accs.forEach(a => {
      let want = BigInt(C(a.startBalance));
      list.forEach(t => {
        const c = BigInt(C(t.amount));
        if (t.type === 'transfer') want += (t.toAccountId === a.id ? c : 0n) - (t.fromAccountId === a.id ? c : 0n);
        else if (a.id === 1) want += t.type === 'income' ? c : -c;
      });
      expect(BigInt(C(L.calcAccountBalance(a, list)))).toBe(want);
    });
  }), RUNS);
});

test('een overschrijving verandert het totale vermogen, de uitgaven en de inkomsten nooit', () => {
  fc.assert(fc.property(starts, txs, cents, pair, day, (accs, list, c, [from, to], date) => {
    const more = list.concat({ id: 999, amount: c / 100, type: 'transfer', cat: 'transfer', date, ym: date.slice(0, 7), fromAccountId: from, toAccountId: to });
    expect(L.netWorth(accs, more)).toBe(L.netWorth(accs, list));
    expect(L.totalsOf(more)).toEqual(L.totalsOf(list));
    const a = L.monthReport(list, date.slice(0, 7), T), b = L.monthReport(more, date.slice(0, 7), T);
    expect([b.expense, b.income, b.cats, b.top, b.topDay]).toEqual([a.expense, a.income, a.cats, a.top, a.topDay]);
    const goal = { type: 'total', amount: 1 };
    expect(L.goalValue(goal, more, accs, date.slice(0, 7), T)).toBe(L.goalValue(goal, list, accs, date.slice(0, 7), T));
  }), RUNS);
});

test('vermogen = som van de beginsaldi + inkomsten − uitgaven', () => {
  fc.assert(fc.property(starts, txs, (accs, list) => {
    const tot = L.totalsOf(list);
    expect(C(L.netWorth(accs, list))).toBe(accs.reduce((s, a) => s + C(a.startBalance), 0) + C(tot.income) - C(tot.expense));
  }), RUNS);
});

test('een opgesplitste uitgave is pas geldig als de delen samen exact het totaal zijn', () => {
  fc.assert(fc.property(fc.array(cents, { minLength: 2, maxLength: 12 }), fc.integer({ min: 1, max: 500 }), (parts, off) => {
    const total = parts.reduce((s, c) => s + c, 0) / 100, list = parts.map(c => c / 100);
    expect(L.splitRemaining(total, list)).toBe(0);
    expect(C(L.splitRemaining((C(total) + off) / 100, list))).toBe(off);
    expect(L.splitRemaining(total, [list[0] + off / 100].concat(list.slice(1)))).toBeLessThan(0);
  }), RUNS);
});

test('wijzigen telt één keer, verwijderen maakt het effect volledig ongedaan', () => {
  fc.assert(fc.property(starts, txs, tx, tx, (accs, list, a, b) => {
    const before = accs.map(x => L.calcAccountBalance(x, list));
    const withA  = list.concat({ ...a, id: 999 });
    const edited = withA.map(t => (t.id === 999 ? { ...b, id: 999 } : t));
    const fresh  = list.concat({ ...b, id: 999 });
    expect(accs.map(x => L.calcAccountBalance(x, edited))).toEqual(accs.map(x => L.calcAccountBalance(x, fresh)));
    expect(accs.map(x => L.calcAccountBalance(x, edited.filter(t => t.id !== 999)))).toEqual(before);
  }), RUNS);
});

test('rapport: categorieën, maanden en dagen tellen samen op tot het totaal', () => {
  fc.assert(fc.property(txs, day, (list, d) => {
    const ym = d.slice(0, 7), r = L.monthReport(list, ym, T);
    expect(r.cats.reduce((s, c) => s + C(c.cur), 0)).toBe(C(r.expense.cur));
    expect(r.cats.reduce((s, c) => s + C(c.prev), 0)).toBe(C(r.expense.prev));
    expect(C(r.net.cur)).toBe(C(r.income.cur) - C(r.expense.cur));
    if (r.topDay) expect(C(r.topDay.total)).toBeLessThanOrEqual(C(r.expense.cur));
    [r.expense, r.income, ...r.cats].forEach(c => expect(c.pct === null || Number.isFinite(c.pct)).toBe(true));
    const all = L.monthSeries(list, '2028-02', 50);
    expect(all.reduce((s, m) => s + C(m.expense), 0)).toBe(C(L.totalsOf(list).expense));
  }), RUNS);
});

test('budget: een opgesplitste uitgave belast elk budget enkel met haar eigen deel', () => {
  fc.assert(fc.property(cents, cents, (a, b) => {
    const list = [{ amount: a / 100, cat: 'wonen' }, { amount: b / 100, cat: 'eten' }].map(t => ({ ...t, type: 'expense', date: T, ym: '2026-12' }));
    const v = g => C(L.goalValue(g, list, [], '2026-12', T));
    expect(v({ type: 'category', catId: 'wonen' })).toBe(a);
    expect(v({ type: 'category', catId: 'eten' })).toBe(b);
    expect(v({ type: 'total' })).toBe(a + b);
  }), RUNS);
});

test('echt saldo invullen: het berekende saldo komt er exact op uit', () => {
  fc.assert(fc.property(starts, txs, fc.integer({ min: -1e9, max: 1e9 }), (accs, list, real) => {
    const a = { ...accs[0] };
    a.startBalance = L.startBalanceFor(a, list, real / 100, T);
    expect(C(L.calcAccountBalance(a, list, T))).toBe(real);
  }), RUNS);
});

// ── Vaste betalingen ─────────────────────────────────────────────────────────
const recurring = fc.record({ freq: fc.constantFrom('daily', 'weekly', 'monthly', 'yearly'), dayOfMonth: fc.integer({ min: 1, max: 31 }),
  month: fc.integer({ min: 1, max: 12 }), weekday: fc.integer({ min: 1, max: 7 }), startDate: day,
  endDate: fc.option(day, { nil: null }) }).map(r => ({ id: 1, amount: 5, type: 'expense', lastDate: null, ...r }));

// Speelt na dat de app op willekeurige dagen geopend wordt
function simulate(item, days) {
  let it = { ...item };
  const booked = [];
  days.slice().sort().forEach(d => {
    const due = L.recurringDue(it, d);
    due.forEach(x => booked.push({ ...x, openedOn: d }));
    if (due.length) it = { ...it, lastDate: due[due.length - 1].date };
  });
  return booked;
}

test('vaste betaling: elke periode hoogstens één keer, hoe vaak en wanneer je de app ook opent', () => {
  fc.assert(fc.property(recurring, fc.array(day, { minLength: 1, maxLength: 25 }), (r, days) => {
    const booked = simulate(r, days.concat(days)); // elke dag ook twee keer openen
    expect(new Set(booked.map(b => b.period)).size).toBe(booked.length);
    booked.forEach(b => {
      expect(b.date <= b.openedOn).toBe(true);
      expect(b.date >= r.startDate && (!r.endDate || b.date <= r.endDate)).toBe(true);
    });
  }), RUNS);
});

test('vaste betaling: zelden of dagelijks openen geeft exact dezelfde boekingen', () => {
  fc.assert(fc.property(recurring, fc.array(day, { maxLength: 25 }), (r, days) => {
    const end = L.addDays('2024-01-01', 1090); // binnen de 3 jaar die ingehaald wordt
    const often = days.filter(d => d <= end).concat(end);
    const strip = l => l.map(b => b.date);
    expect(strip(simulate(r, often))).toEqual(strip(simulate(r, [end])));
  }), RUNS);
});

test('vaste betaling: dag, weekdag of maand wijzigen geeft nooit twee boekingen in één periode', () => {
  fc.assert(fc.property(recurring, recurring, day, day, (r, other, d1, d2) => {
    const [a, b] = [d1, d2].sort();
    const first = L.recurringDue(r, a);
    const changed = { ...r, dayOfMonth: other.dayOfMonth, weekday: other.weekday, month: other.month, lastDate: first.length ? first[first.length - 1].date : null };
    const periods = first.concat(L.recurringDue(changed, b)).map(x => x.period);
    if (first.length) expect(new Set(periods).size).toBe(periods.length);
  }), RUNS);
});

// ── Back-up ──────────────────────────────────────────────────────────────────
const dataset = fc.tuple(starts, txs, cents).map(([accounts, transactions, c]) => ({
  accounts: accounts.map(a => ({ id: a.id, name: a.name, type: a.type, startBalance: a.startBalance, balanceSet: true })),
  transactions: transactions.map(t => { const o = { ...t }; if (!o.auto) delete o.auto; return o; }),
  categories: [{ id: 1, label: 'Sport', emoji: '⚽', color: '#22C55E' }], recurring: [],
  goals: [{ id: 1, label: 'B', type: 'total', amount: c / 100, active: true, catId: null, dateFrom: null, dateTo: null, accountId: null }],
}));
const viaFile = d => L.parseBackup(JSON.parse(JSON.stringify(L.buildBackup(d, {}, '2.1.0', T)))).data;
const EMPTY = { transactions: [], categories: [], accounts: [], recurring: [], goals: [] };

test('back-up: exporteren en terugzetten geeft exact dezelfde gegevens', () => {
  fc.assert(fc.property(dataset, d => { expect(viaFile(d)).toEqual(d); }), RUNS);
});

test('samenvoegen in een lege app behoudt elk saldo, en nog eens samenvoegen verandert niets', () => {
  fc.assert(fc.property(dataset, d => {
    const once = L.mergeData(EMPTY, viaFile(d), T);
    d.accounts.forEach((a, i) => expect(L.calcAccountBalance(once.accounts[i], once.transactions)).toBe(L.calcAccountBalance(a, d.transactions)));
    expect(L.mergeData(once, viaFile(d), T)).toEqual(once);
  }), { numRuns: 300 });
});

test('een willekeurig beschadigd bestand wordt geweigerd of levert enkel geldige bedragen op', () => {
  fc.assert(fc.property(fc.jsonValue(), fc.array(fc.jsonValue(), { maxLength: 5 }), (any, list) => {
    [any, { transactions: list }, { schema: 2, transactions: list, accounts: list, categories: list, recurring: list, goals: list }].forEach(v => {
      let b;
      try { b = L.parseBackup(v); } catch (e) { expect(e.message).toMatch(/back-up/i); return; }
      b.data.transactions.forEach(t => { expect(L.isValidAmount(t.amount) && L.isValidISO(t.date)).toBe(true); });
    });
  }), RUNS);
});

test('filteren verliest of verdubbelt nooit een transactie', () => {
  fc.assert(fc.property(txs, day, fc.constantFrom('date-desc', 'date-asc', 'amount-desc', 'amount-asc'), (list, d, sort) => {
    const f = o => L.filterTxs(list, { sort, ...o }, t => t.cat);
    expect(f({}).length).toBe(list.length);
    expect(f({ to: d }).length + f({ from: L.addDays(d, 1) }).length).toBe(list.length);
    expect(f({ type: 'expense' }).length + f({ type: 'income' }).length + f({ type: 'transfer' }).length).toBe(list.length);
  }), RUNS);
});
