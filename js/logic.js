// ── Pure rekenlogica — geen DOM, geen database. Getest in tests/ ─────────────
// Bedragen staan in euro met hoogstens 2 decimalen. Optellen gebeurt altijd in
// hele centen, zodat afrondingsfouten zich nooit opstapelen.

// ── Datums ──────────────────────────────────────────────────────────────────
function _pad2(n) { return String(n).padStart(2, '0'); }

function addDays(iso, n) {
  var p = iso.split('-').map(Number);
  var d = new Date(p[0], p[1] - 1, p[2] + n);
  return String(d.getFullYear()).padStart(4, '0') + '-' + _pad2(d.getMonth() + 1) + '-' + _pad2(d.getDate());
}

function shiftYM(ym, n) {
  var p = ym.split('-').map(Number);
  var d = new Date(p[0], p[1] - 1 + n, 1);
  return d.getFullYear() + '-' + _pad2(d.getMonth() + 1);
}

function daysInMonth(ym) {
  var p = ym.split('-').map(Number);
  return new Date(p[0], p[1], 0).getDate();
}

function isValidISO(iso) {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) && addDays(iso, 0) === iso;
}

function weekdayOf(iso) { // 1 = maandag … 7 = zondag
  var p = iso.split('-').map(Number);
  return new Date(p[0], p[1] - 1, p[2]).getDay() || 7;
}

function _maxISO(a, b) { return !a ? b : (!b || a > b ? a : b); }

// ── Bedragen ────────────────────────────────────────────────────────────────
var MAX_AMOUNT = 999999999.99;

function toCents(n) { return Math.round(n * 100); }
function round2(n)  { return toCents(n) / 100; }

// Leest invoer cijfer per cijfer: "1.005" wordt 1,01 en niet 1,00 zoals bij parseFloat.
function parseAmount(v) {
  var s = String(v === null || v === undefined ? '' : v).replace(/[\s€\u00a0]/g, '');
  var comma = s.lastIndexOf(','), dot = s.lastIndexOf('.');
  if (comma !== -1 && dot !== -1) {
    var thousands = comma > dot ? '.' : ',';            // 1.234,56 of 1,234.56
    s = s.split(thousands).join('');
  } else if (/^-?\d{1,3}(\.\d{3}){2,}$/.test(s)) {
    s = s.split('.').join('');                          // 1.234.567
  }
  var m = /^(-?)(\d*)(?:[.,](\d*))?$/.exec(s);
  if (!m || !(m[2] || m[3])) return NaN;
  var dec   = (m[3] || '') + '000';
  var cents = Number(m[2] || 0) * 100 + Number(dec.slice(0, 2)) + (dec[2] >= '5' ? 1 : 0);
  return cents === 0 ? 0 : (m[1] ? -cents : cents) / 100;
}

function isValidAmount(n) { return n > 0 && n <= MAX_AMOUNT; }

function isExpenseTx(t) { return (t.type || 'expense') === 'expense'; }
function isIncomeTx(t)  { return t.type === 'income'; }

function sumAmounts(txs) {
  return txs.reduce(function (s, t) { return s + toCents(t.amount); }, 0) / 100;
}

function totalsOf(txs) {
  var income = sumAmounts(txs.filter(isIncomeTx)), expense = sumAmounts(txs.filter(isExpenseTx));
  return { income: income, expense: expense, net: round2(income - expense) };
}

// Wat er nog te verdelen is; de delen moeten samen exact het totaal zijn
function splitRemaining(total, parts) {
  return (toCents(total) - parts.reduce(function (s, p) { return s + (p > 0 ? toCents(p) : 0); }, 0)) / 100;
}

function newUid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
}

// ── Rekeningen ──────────────────────────────────────────────────────────────
// Inkomsten en uitgaven lopen via de zichtrekening. Een overschrijving verplaatst enkel geld.
// Transacties na `today` tellen nog niet mee: het saldo is dat van vandaag.
function calcAccountBalance(account, txs, today) {
  var bal = toCents(account.startBalance || 0);
  txs.forEach(function (t) {
    if (today && t.date > today) return;
    var c = toCents(t.amount);
    if (t.type === 'transfer') {
      if (t.fromAccountId === account.id) bal -= c;
      if (t.toAccountId   === account.id) bal += c;
    } else if (account.type === 'zicht') {
      bal += isIncomeTx(t) ? c : -c;
    }
  });
  return bal / 100;
}

function netWorth(accounts, txs, today) {
  return accounts.reduce(function (s, a) { return s + toCents(calcAccountBalance(a, txs, today)); }, 0) / 100;
}

// Zolang het beginsaldo niet is ingevuld zegt het berekende saldo niets.
function hasKnownBalance(account) {
  return account.type !== 'zicht' || !!account.balanceSet || !!account.startBalance;
}

function startBalanceFor(account, txs, realBalance, today) {
  return round2((account.startBalance || 0) + realBalance - calcAccountBalance(account, txs, today));
}

function touchesAccount(t, account) {
  if (t.type === 'transfer') return t.fromAccountId === account.id || t.toAccountId === account.id;
  return account.type === 'zicht';
}

// ── Vaste betalingen ────────────────────────────────────────────────────────
// Elke boeking hoort bij één periode van één vaste betaling (recurringId + recurringPeriod).
// Een periode die al verwerkt is, komt nooit terug: ook niet na wijzigen of verwijderen.
var RECURRING_LOOKBACK_DAYS = 1096; // hoogstens 3 jaar inhalen

function periodOf(date, freq) {
  if (freq === 'yearly') return date.slice(0, 4);
  if (freq === 'weekly') return addDays(date, 1 - weekdayOf(date)); // maandag van die week
  if (freq === 'daily')  return date;
  return date.slice(0, 7);
}

// Vult ontbrekende velden aan; vaste betalingen van vóór 2.1.0 zijn altijd maandelijks
function recurringView(item) {
  return Object.assign({}, item, {
    freq:     item.freq || 'monthly',
    lastDate: item.lastDate || (item.lastProcessedYM ? item.lastProcessedYM + '-01' : null),
  });
}

function _occurrences(r, from, until) {
  var out = [], d, ym, y;
  function clamp(m) { return m + '-' + _pad2(Math.min(r.dayOfMonth, daysInMonth(m))); }
  if (r.freq === 'daily' || r.freq === 'weekly') {
    d = r.freq === 'daily' ? from : addDays(from, (r.weekday - weekdayOf(from) + 7) % 7);
    for (; d <= until; d = addDays(d, r.freq === 'daily' ? 1 : 7)) out.push(d);
  } else if (r.freq === 'yearly') {
    for (y = Number(from.slice(0, 4)); y <= Number(until.slice(0, 4)); y++) out.push(clamp(y + '-' + _pad2(r.month)));
  } else {
    for (ym = from.slice(0, 7); ym <= until.slice(0, 7); ym = shiftYM(ym, 1)) out.push(clamp(ym));
  }
  return out.filter(function (o) { return o >= from && o <= until; });
}

// Alle boekingen die vandaag nog ontbreken, ook van perioden waarin de app niet geopend is
function recurringDue(item, today) {
  var r = recurringView(item);
  if (r.paused) return [];
  var from  = _maxISO(addDays(today, -RECURRING_LOOKBACK_DAYS), r.startDate);
  if (!r.lastDate && !r.startDate) from = today.slice(0, 7) + '-01';
  var until = r.endDate && r.endDate < today ? r.endDate : today;
  var last  = r.lastDate ? periodOf(r.lastDate, r.freq) : '';
  return _occurrences(r, from, until)
    .map(function (d) { return { date: d, period: periodOf(d, r.freq) }; })
    .filter(function (o) { return o.period > last; });
}

function nextRecurringDate(item, today) {
  var r = recurringView(item);
  if (r.paused) return null;
  var last  = r.lastDate ? periodOf(r.lastDate, r.freq) : '';
  var from  = _maxISO(today, r.startDate);
  var until = addDays(from, 800);
  if (r.endDate && r.endDate < until) until = r.endDate;
  return _occurrences(r, from, until).find(function (d) { return periodOf(d, r.freq) > last; }) || null;
}

function recurringTx(item, due, ts) {
  var type = item.type || 'expense';
  var tx = {
    amount: item.amount, type: type, date: due.date, ym: due.date.slice(0, 7),
    cat:  type === 'income' ? 'inkomst' : type === 'transfer' ? 'transfer' : (item.cat || 'overig'),
    desc: item.desc || '', ts: ts, tags: [], auto: true, uid: newUid(),
    recurringId: item.id, recurringPeriod: due.period,
  };
  if (type === 'transfer') { tx.fromAccountId = item.fromAccountId; tx.toAccountId = item.toAccountId; }
  return tx;
}

// Na een andere frequentie of een pauze begint het pas opnieuw vanaf vandaag: niets wordt ingehaald
function recurringRestart(item, today) {
  return Object.assign({}, item, { startDate: _maxISO(item.startDate, today) });
}
function recurringNewFreq(item, today) {
  return Object.assign({}, item, { lastDate: item.lastDate || item.lastProcessedYM ? today : null });
}

// ── Dagelijks bijhouden ─────────────────────────────────────────────────────
// Automatisch geboekte transacties bewijzen niet dat je de dag zelf hebt ingevuld.
function _trackedDates(txs, noSpend) {
  var set = {};
  Object.keys(noSpend || {}).forEach(function (d) { if (noSpend[d]) set[d] = 'none'; });
  txs.forEach(function (t) { if (!t.auto && !t.correction) set[t.date] = 'filled'; });
  return set;
}

function dayStrip(txs, noSpend, today, count) {
  var tracked = _trackedDates(txs, noSpend);
  var first   = Object.keys(tracked).sort()[0] || today;
  var days    = [];
  for (var i = (count || 7) - 1; i >= 0; i--) {
    var date = addDays(today, -i);
    days.push({
      date:   date,
      total:  sumAmounts(txs.filter(function (t) { return t.date === date && isExpenseTx(t); })),
      status: tracked[date] || (date === today ? 'today' : (date < first ? 'before' : 'missing')),
    });
  }
  return days;
}

function trackingStreak(txs, noSpend, today) {
  var tracked = _trackedDates(txs, noSpend);
  var d = tracked[today] ? today : addDays(today, -1);
  var n = 0;
  while (tracked[d]) { n++; d = addDays(d, -1); }
  return n;
}

// ── Snel invoeren ───────────────────────────────────────────────────────────
function frequentEntries(txs, today, limit) {
  var from = addDays(today, -120);
  var map  = {};
  txs.forEach(function (t) {
    if (!isExpenseTx(t) || t.auto || t.correction || !t.desc || t.date < from) return;
    var key = t.desc.trim().toLowerCase() + '|' + t.cat;
    var e   = map[key] || (map[key] = { desc: t.desc, cat: t.cat, amount: t.amount, count: 0, last: '', ts: 0 });
    e.count++;
    if (t.date > e.last || (t.date === e.last && (t.ts || 0) >= e.ts)) {
      e.last = t.date; e.ts = t.ts || 0; e.amount = t.amount; e.desc = t.desc;
    }
  });
  return Object.keys(map).map(function (k) { return map[k]; })
    .sort(function (a, b) { return b.count - a.count || b.last.localeCompare(a.last) || b.ts - a.ts; })
    .slice(0, limit || 6);
}

function suggestCat(desc, txs) {
  var q = (desc || '').trim().toLowerCase();
  if (!q) return null;
  var best = null;
  txs.forEach(function (t) {
    if (!isExpenseTx(t) || (t.desc || '').trim().toLowerCase() !== q) return;
    if (!best || t.date > best.date || (t.date === best.date && (t.ts || 0) > (best.ts || 0))) best = t;
  });
  return best ? best.cat : null;
}

// ── Doelstellingen ──────────────────────────────────────────────────────────
// Een doel is enkel een berekening. Het verandert nooit een saldo.
var GOAL_KINDS = ['total', 'category', 'period', 'savings', 'target'];

// Wat er voor dit doel al uitgegeven of gespaard is, in de maand `ym`.
// 'savings' geeft null zolang er die maand geen inkomsten zijn: dan valt er niets te berekenen.
function goalValue(goal, txs, accounts, ym, today) {
  if (goal.type === 'target') {
    var acc = accounts.find(function (a) { return a.id === goal.accountId; });
    return acc ? calcAccountBalance(acc, txs, today) : 0;
  }
  if (goal.type === 'period') {
    return sumAmounts(txs.filter(function (t) { return isExpenseTx(t) && t.date >= goal.dateFrom && t.date <= goal.dateTo; }));
  }
  var month = txs.filter(function (t) { return t.ym === ym; });
  if (goal.type === 'category') return sumAmounts(month.filter(function (t) { return isExpenseTx(t) && t.cat === goal.catId; }));
  var tot = totalsOf(month);
  if (goal.type === 'savings') return tot.income ? tot.net : null;
  return tot.expense;
}

function isSavingGoal(goal) { return goal.type === 'savings' || goal.type === 'target'; }

function goalProgress(goal, value) {
  var pct = goal.amount > 0 ? value / goal.amount * 100 : 0;
  var cls;
  if (isSavingGoal(goal)) {
    pct = Math.max(pct, 0);
    cls = pct >= 70 ? 'ok' : (pct >= 40 ? 'warn' : 'over');
    if (goal.type === 'target') cls = pct >= 100 ? 'ok' : 'warn';
  } else {
    cls = value > goal.amount ? 'over' : (pct >= 80 ? 'warn' : 'ok');
  }
  // Naar beneden afronden: 99,6% is nog niet "bereikt"
  return { pct: Math.floor(pct + 1e-9), width: Math.min(pct, 100), cls: cls, left: round2(goal.amount - value) };
}

// ── Transacties zoeken en filteren ──────────────────────────────────────────
// labelOf(tx) geeft de naam die de gebruiker ziet (categorie, "Inkomst" of "Overschrijving")
function filterTxs(txs, f, labelOf, account) {
  var q = (f.q || '').trim().toLowerCase();
  var out = txs.filter(function (t) {
    if (f.type && (t.type || 'expense') !== f.type) return false;
    if (f.from && t.date < f.from) return false;
    if (f.to   && t.date > f.to)   return false;
    if (f.min > 0 && toCents(t.amount) < toCents(f.min)) return false;
    if (f.max > 0 && toCents(t.amount) > toCents(f.max)) return false;
    if (account && !touchesAccount(t, account)) return false;
    if (!q) return true;
    return [t.desc || '', labelOf(t)].concat(t.tags || []).some(function (s) { return s.toLowerCase().indexOf(q) !== -1; });
  });
  var sort = f.sort || 'date-desc';
  var dir  = /asc$/.test(sort) ? 1 : -1;
  return out.sort(function (a, b) {
    var d = /^amount/.test(sort) ? toCents(a.amount) - toCents(b.amount) : a.date.localeCompare(b.date);
    return d * dir || b.date.localeCompare(a.date) || (b.id || 0) - (a.id || 0);
  });
}

// ── Maandrapport ────────────────────────────────────────────────────────────
// pct is null als er niets zinvols te berekenen valt (vorige maand was 0)
function change(cur, prev) {
  return { cur: cur, prev: prev, diff: round2(cur - prev), pct: prev > 0 ? Math.round((cur - prev) / prev * 100) : null };
}

// catOf vertaalt een categorie-id, zodat onbekende categorieën onder Overig vallen
function monthReport(txs, ym, today, catOf) {
  catOf = catOf || function (c) { return c; };
  var prevYM   = shiftYM(ym, -1);
  var month    = txs.filter(function (t) { return t.ym === ym; });
  var previous = txs.filter(function (t) { return t.ym === prevYM; });
  var expenses = month.filter(isExpenseTx), prevExp = previous.filter(isExpenseTx);
  var now = totalsOf(month), before = totalsOf(previous);
  var running = ym === today.slice(0, 7);
  var days    = running ? Number(today.slice(8)) : daysInMonth(ym);
  var elapsed = running ? expenses.filter(function (t) { return t.date <= today; }) : expenses;

  function group(list, keyOf) {
    var m = {};
    list.forEach(function (t) { var k = keyOf(t); m[k] = (m[k] || 0) + toCents(t.amount); });
    return m;
  }
  var perDay = group(expenses, function (t) { return t.date; });
  var topDay = Object.keys(perDay).sort(function (a, b) { return perDay[b] - perDay[a] || a.localeCompare(b); })[0];

  var catNow = group(expenses, function (t) { return catOf(t.cat); }), catPrev = group(prevExp, function (t) { return catOf(t.cat); });
  var cats = Object.keys(Object.assign({}, catNow, catPrev)).map(function (id) {
    return Object.assign({ id: id }, change((catNow[id] || 0) / 100, (catPrev[id] || 0) / 100));
  }).sort(function (a, b) { return b.cur - a.cur || b.prev - a.prev; });

  function auto(list) { return list.filter(function (t) { return t.auto; }); }
  function pick(best) {
    return cats.reduce(function (m, c) { return best(c) > 0 && (!m || best(c) > best(m)) ? c : m; }, null);
  }

  return {
    ym: ym, prevYM: prevYM, running: running, hasPrev: previous.length > 0,
    income: change(now.income, before.income), expense: change(now.expense, before.expense),
    net: { cur: now.net, prev: before.net, diff: round2(now.net - before.net), pct: null },
    count: month.length, days: days, perDay: round2(sumAmounts(elapsed) / days),
    topDay: topDay ? { date: topDay, total: perDay[topDay] / 100 } : null,
    top: expenses.filter(function (t) { return !t.auto && !t.correction; })
      .sort(function (a, b) { return toCents(b.amount) - toCents(a.amount) || b.date.localeCompare(a.date); }).slice(0, 5),
    recurring: auto(expenses).sort(function (a, b) { return toCents(b.amount) - toCents(a.amount); }),
    recurringTotal: change(sumAmounts(auto(expenses)), sumAmounts(auto(prevExp))),
    corrections: sumAmounts(expenses.filter(function (t) { return t.correction; })),
    cats: cats,
    riser:  previous.length ? pick(function (c) { return c.diff; })  : null,
    faller: previous.length ? pick(function (c) { return -c.diff; }) : null,
  };
}

function monthSeries(txs, ym, count) {
  var out = [];
  for (var i = count - 1; i >= 0; i--) {
    var m = shiftYM(ym, -i);
    out.push(Object.assign({ ym: m }, totalsOf(txs.filter(function (t) { return t.ym === m; }))));
  }
  return out;
}

// Gemiddelde uitgaven, enkel over maanden waarin iets geregistreerd is
function averageExpense(series) {
  var used = series.filter(function (m) { return m.income || m.expense; });
  return used.length ? round2(used.reduce(function (s, m) { return s + m.expense; }, 0) / used.length) : 0;
}

// ── Export voor Excel ───────────────────────────────────────────────────────
// Aparte kolommen per soort: een som over "Uitgave" telt nooit een overschrijving mee.
function buildCSV(txs, labelOf, accountName) {
  function text(s) {
    s = String(s).replace(/[\r\n]+/g, ' ');
    if (/^[=+\-@\t]/.test(s)) s = "'" + s;   // anders voert Excel het uit als formule
    return '"' + s.replace(/"/g, '""') + '"';
  }
  var rows = ['Datum;Type;Categorie;Omschrijving;Tags;Van rekening;Naar rekening;Uitgave;Inkomst;Overschrijving'];
  var NL = { expense: 'Uitgave', income: 'Inkomst', transfer: 'Overschrijving' };
  txs.slice().sort(function (a, b) { return b.date.localeCompare(a.date) || (b.id || 0) - (a.id || 0); }).forEach(function (t) {
    var type = t.type || 'expense', amt = t.amount.toFixed(2).replace('.', ',');
    rows.push([
      t.date.split('-').reverse().join('/'), NL[type], text(labelOf(t)), text(t.desc || ''), text((t.tags || []).join(', ')),
      text(type === 'income' ? '' : accountName(type === 'transfer' ? t.fromAccountId : null)),
      text(type === 'expense' ? '' : accountName(type === 'transfer' ? t.toAccountId : null)),
      type === 'expense' ? amt : '', type === 'income' ? amt : '', type === 'transfer' ? amt : '',
    ].join(';'));
  });
  return '\uFEFF' + rows.join('\r\n') + '\r\n'; // BOM: anders toont Excel é en € fout
}

// ── Back-up ─────────────────────────────────────────────────────────────────
var BACKUP_SCHEMA = 3;
var BACKUP_LISTS  = ['transactions', 'categories', 'accounts', 'recurring', 'goals'];
var TX_TYPES = ['expense', 'income', 'transfer'];
var FREQS    = ['daily', 'weekly', 'monthly', 'yearly'];

function buildBackup(data, settings, version, exportedAt) {
  var out = { app: 'prospero', schema: BACKUP_SCHEMA, version: version, exported: exportedAt, counts: {} };
  BACKUP_LISTS.forEach(function (k) { out.counts[k] = data[k].length; });
  BACKUP_LISTS.forEach(function (k) { out[k] = data[k]; });
  out.settings = settings || {};
  return out;
}

function _str(v, max) { return String(v === null || v === undefined ? '' : v).slice(0, max || 200); }
function _date(v)     { return isValidISO(String(v)) ? String(v) : null; }
function _id(v)       { return Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null; }
function _isObj(v)    { return !!v && typeof v === 'object' && !Array.isArray(v); }

function normalizeTx(t) {
  if (!_isObj(t)) return null;
  var amount = parseAmount(t.amount);
  var type   = t.type || 'expense';
  if (!isValidAmount(amount) || !_date(t.date) || TX_TYPES.indexOf(type) === -1) return null;
  var out = {
    amount: amount, type: type, date: t.date, ym: t.date.slice(0, 7),
    cat:  _str(t.cat || (type === 'income' ? 'inkomst' : type === 'transfer' ? 'transfer' : 'overig'), 40),
    desc: _str(t.desc), ts: Number(t.ts) || 0,
    tags: Array.isArray(t.tags) ? t.tags.map(function (x) { return _str(x, 120); }) : [],
  };
  if (_id(t.id)) out.id = _id(t.id);
  if (type === 'transfer') {
    out.fromAccountId = _id(t.fromAccountId); out.toAccountId = _id(t.toAccountId);
  }
  if (t.auto)       out.auto = true;
  if (t.correction) out.correction = true;
  if (t.uid)        out.uid = _str(t.uid, 80);
  if (t.splitId)    out.splitId = _str(t.splitId, 80);
  if (_id(t.recurringId) && t.recurringPeriod) { out.recurringId = _id(t.recurringId); out.recurringPeriod = _str(t.recurringPeriod, 10); }
  return out;
}

function _normCategory(c) {
  if (!_isObj(c) || !_id(c.id) || !_str(c.label).trim()) return null;
  var out = { id: _id(c.id), label: _str(c.label, 40), emoji: _str(c.emoji, 16) || '🏷️', color: /^#[0-9A-Fa-f]{6}$/.test(c.color) ? c.color : '#6B7280' };
  if (c.archived) out.archived = true;
  return out;
}

function _normAccount(a) {
  if (!_isObj(a) || !_id(a.id) || (a.type !== 'zicht' && a.type !== 'spaar')) return null;
  var start = a.startBalance === undefined || a.startBalance === null ? 0 : parseAmount(a.startBalance);
  if (isNaN(start)) return null; // een fout beginsaldo stilletjes op 0 zetten zou elk saldo vervalsen
  var out = { id: _id(a.id), name: _str(a.name, 60) || 'Rekening', type: a.type, startBalance: start };
  if (a.balanceSet) out.balanceSet = true;
  if (a.archived)   out.archived = true;
  return out;
}

function _normRecurring(r) {
  if (!_isObj(r) || !_id(r.id)) return null;
  var amount = parseAmount(r.amount), type = r.type || 'expense', freq = r.freq || 'monthly';
  if (!isValidAmount(amount) || TX_TYPES.indexOf(type) === -1 || FREQS.indexOf(freq) === -1) return null;
  function int(v, lo, hi) { v = Number(v); return Number.isInteger(v) && v >= lo && v <= hi ? v : null; }
  var out = { id: _id(r.id), amount: amount, type: type, cat: _str(r.cat || 'overig', 40), desc: _str(r.desc), freq: freq };
  if (freq === 'monthly' || freq === 'yearly') { out.dayOfMonth = int(r.dayOfMonth, 1, 31); if (!out.dayOfMonth) return null; }
  if (freq === 'yearly') { out.month = int(r.month, 1, 12); if (!out.month) return null; }
  if (freq === 'weekly') { out.weekday = int(r.weekday, 1, 7); if (!out.weekday) return null; }
  if (type === 'transfer') { out.fromAccountId = _id(r.fromAccountId); out.toAccountId = _id(r.toAccountId); }
  out.lastDate = _date(r.lastDate) || (/^\d{4}-\d{2}$/.test(r.lastProcessedYM || '') ? r.lastProcessedYM + '-01' : null);
  if (_date(r.startDate)) out.startDate = r.startDate;
  if (_date(r.endDate))   out.endDate = r.endDate;
  if (r.paused) out.paused = true;
  if (r.uid)    out.uid = _str(r.uid, 80);
  return out;
}

function _normGoal(g) {
  if (!_isObj(g) || !_id(g.id) || GOAL_KINDS.indexOf(g.type) === -1) return null;
  var amount = parseAmount(g.amount);
  if (!isValidAmount(amount)) return null;
  if (g.type === 'period' && !(_date(g.dateFrom) && _date(g.dateTo) && g.dateFrom <= g.dateTo)) return null;
  return { id: _id(g.id), label: _str(g.label, 60), type: g.type, amount: amount, active: g.active !== false,
    catId: g.type === 'category' ? _str(g.catId, 40) : null,
    dateFrom: g.type === 'period' ? g.dateFrom : null,
    dateTo:   g.type === 'period' || g.type === 'target' ? _date(g.dateTo) : null,
    accountId: g.type === 'target' ? _id(g.accountId) : null };
}

function _nextId(list) {
  return list.reduce(function (m, r) { return Math.max(m, r.id || 0); }, 0) + 1;
}

// Gooit een fout met een uitleg voor de gebruiker als het bestand niet te vertrouwen is.
// `full` = bevat alles, niet enkel transacties.
function parseBackup(obj) {
  if (!_isObj(obj) || !Array.isArray(obj.transactions)) throw new Error('Dit is geen geldige Prospero-back-up.');
  var schema = Number(obj.schema) || 1;
  if (schema > BACKUP_SCHEMA) throw new Error('Deze back-up komt van een nieuwere versie. Werk de app eerst bij.');
  var full = schema >= 2;
  if (full) BACKUP_LISTS.forEach(function (k) {
    var ok = Array.isArray(obj[k]) && (!_isObj(obj.counts) || obj.counts[k] === obj[k].length);
    if (!ok) throw new Error('Deze back-up is onvolledig of beschadigd.');
  });

  var day = _str(obj.exported).slice(0, 10), skipped = 0;
  function clean(list, norm) {
    var seen = {};
    return (list || []).map(norm).filter(function (r) {
      if (!r || (norm !== normalizeTx && seen[r.id])) { skipped++; return false; }
      seen[r.id] = true;
      return true;
    });
  }
  var data = {
    transactions: clean(obj.transactions, normalizeTx),
    categories: full ? clean(obj.categories, _normCategory) : [],
    accounts:   full ? clean(obj.accounts,   _normAccount)  : [],
    recurring:  full ? clean(obj.recurring,  _normRecurring) : [],
    goals:      full ? clean(obj.goals,      _normGoal)     : [],
  };
  // Twee zichtrekeningen zouden elke uitgave dubbel tellen
  var zicht = data.accounts.filter(function (a) { return a.type === 'zicht'; });
  if (zicht.length > 1) throw new Error('Deze back-up bevat twee zichtrekeningen en is beschadigd.');
  // Zelfde id twee keer: beide bewaren, anders overschrijft de tweede de eerste
  var used = {}, next = _nextId(data.transactions);
  data.transactions.forEach(function (t) {
    if (!t.id || used[t.id]) t.id = next++;
    used[t.id] = true;
  });
  return { full: full, exported: isValidISO(day) ? day : null, skipped: skipped, data: data,
           settings: full && _isObj(obj.settings) ? obj.settings : {} };
}

// Herkent dezelfde transactie, ook als ze na de back-up gewijzigd is.
// Transacties van vóór 2.1.0 hebben geen uid: id + tijdstip van invoer is op één toestel uniek.
function _uidOf(t) { return t.uid || (t.id && t.ts ? 'L' + t.id + '-' + t.ts : null); }

// Voegt een back-up toe aan de bestaande data. Wat er al is, blijft zoals het is.
function mergeData(cur, inc, today) {
  var out = {};
  BACKUP_LISTS.forEach(function (k) { out[k] = cur[k].slice(); });

  function mapInto(store, same, prepare) {
    var ids = {};
    inc[store].forEach(function (rec) {
      var hit = cur[store].find(function (c) { return same(c, rec); });
      if (!hit) {
        hit = Object.assign({}, prepare ? prepare(rec) : rec, { id: _nextId(out[store]) });
        out[store].push(hit);
      }
      ids[rec.id] = hit.id;
    });
    return ids;
  }
  function low(s) { return (s || '').trim().toLowerCase(); }
  function mapCat(cat) {
    var m = /^u_(\d+)$/.exec(cat || '');
    return m && catIds[m[1]] ? 'u_' + catIds[m[1]] : cat;
  }
  function mapAccounts(rec) {
    var o = Object.assign({}, rec);
    ['fromAccountId', 'toAccountId', 'accountId'].forEach(function (k) { if (o[k]) o[k] = accIds[o[k]] || o[k]; });
    return o;
  }

  var catIds = mapInto('categories', function (a, b) { return low(a.label) === low(b.label); });
  var accIds = mapInto('accounts',   function (a, b) { return a.type === b.type && (a.type === 'zicht' || low(a.name) === low(b.name)); });
  // Verse installatie: neem het ingestelde saldo van de zichtrekening over
  var incZ = inc.accounts.find(function (a) { return a.type === 'zicht' && hasKnownBalance(a); });
  out.accounts = out.accounts.map(function (a) {
    return a.type === 'zicht' && incZ && !hasKnownBalance(a) ? Object.assign({}, incZ, { id: a.id }) : a;
  });

  // Vaste betalingen: de verst verwerkte periode telt, anders wordt ze na het samenvoegen opnieuw geboekt
  function sameRecurring(a, b) {
    if (a.uid && b.uid) return a.uid === b.uid;
    var va = recurringView(a), vb = recurringView(b);
    if ((va.type || 'expense') !== (vb.type || 'expense') || low(va.desc) !== low(vb.desc)) return false;
    return a.id === b.id || (va.amount === vb.amount && va.freq === vb.freq);
  }
  var recIds = mapInto('recurring', sameRecurring, function (r) {
    var rec = mapAccounts(Object.assign({}, r, { cat: mapCat(r.cat) }));
    // Zijn er al transacties, dan kan de gebruiker gemiste perioden zelf ingegeven hebben: niets inhalen
    return cur.transactions.length ? recurringRestart(rec, today) : rec;
  });
  out.recurring = out.recurring.map(function (c) {
    var twin = inc.recurring.find(function (r) { return recIds[r.id] === c.id; });
    if (!twin) return c;
    var a = recurringView(c), b = recurringView(twin);
    return b.freq === a.freq && b.lastDate && b.lastDate > (a.lastDate || '') ? Object.assign({}, c, { lastDate: b.lastDate }) : c;
  });

  function fullKey(t)  { return [t.date, toCents(t.amount), t.type || 'expense', t.cat, t.desc || '', t.ts || 0].join('|'); }
  function autoKey(t)  { return [t.date, toCents(t.amount), t.type || 'expense', t.cat, t.desc || ''].join('|'); }
  function recKey(t)   { return t.recurringId ? t.recurringId + '|' + t.recurringPeriod : null; }
  var have = { uid: {}, full: {}, auto: {}, rec: {} };
  cur.transactions.forEach(function (t) {
    if (_uidOf(t)) have.uid[_uidOf(t)] = true; else have.full[fullKey(t)] = true;
    if (t.auto) have.auto[autoKey(t)] = true;
    if (recKey(t)) have.rec[recKey(t)] = true;
  });
  var nextTx = _nextId(cur.transactions);
  inc.transactions.forEach(function (t) {
    var rec = mapAccounts(Object.assign({}, t, { cat: mapCat(t.cat) }));
    if (t.recurringId) {
      if (recIds[t.recurringId]) rec.recurringId = recIds[t.recurringId];
      else { delete rec.recurringId; delete rec.recurringPeriod; } // de vaste betaling zelf bestaat niet meer
    }
    var uid = _uidOf(t);
    if (uid ? have.uid[uid] : have.full[fullKey(rec)]) return;
    if (recKey(rec) && have.rec[recKey(rec)]) return;
    if (rec.auto && have.auto[autoKey(rec)]) return;
    if (uid) rec.uid = uid;
    rec.id = nextTx++;
    out.transactions.push(rec);
  });

  inc.goals.forEach(function (g) {
    var rec = mapAccounts(Object.assign({}, g, { catId: mapCat(g.catId) }));
    var dup = cur.goals.some(function (c) { return c.type === rec.type && low(c.label) === low(rec.label) && (c.catId || null) === (rec.catId || null); });
    if (!dup) out.goals.push(Object.assign(rec, { id: _nextId(out.goals) }));
  });
  return out;
}

// ── Herinnering als agenda-bestand ──────────────────────────────────────────
function buildReminderICS(time, today, url) {
  var hm    = time.replace(':', '') + '00';
  var stamp = today.replace(/-/g, '');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Prospero//NL', 'BEGIN:VEVENT',
    'UID:dagelijkse-herinnering@prospero', 'DTSTAMP:' + stamp + 'T000000Z',
    'DTSTART:' + stamp + 'T' + hm, 'DURATION:PT5M', 'RRULE:FREQ=DAILY',
    'SUMMARY:Uitgaven ingeven in Prospero', 'URL:' + url,
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Uitgaven ingeven in Prospero', 'TRIGGER:PT0M', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
}

// ── Versies ─────────────────────────────────────────────────────────────────
function parseVersion(v) {
  var m = /^(\d+)\.(\d+)\.(\d+)(?:\+([0-9a-z]+))?$/.exec(v || '');
  return m ? { nums: [Number(m[1]), Number(m[2]), Number(m[3])], commit: m[4] || '' } : null;
}

// Vergelijkt enkel de nummers: de commit zegt niets over de volgorde
function compareVersions(a, b) {
  var x = parseVersion(a), y = parseVersion(b);
  for (var i = 0; i < 3; i++) if (x.nums[i] !== y.nums[i]) return x.nums[i] - y.nums[i];
  return 0;
}

function changesSince(changelog, current) {
  return changelog.filter(function (c) { return parseVersion(c.version) && compareVersions(c.version, current) > 0; })
    .sort(function (a, b) { return compareVersions(b.version, a.version); });
}

// Node.js / Jest exports — no effect in browser (module is undefined there)
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { addDays, shiftYM, daysInMonth, isValidISO, weekdayOf, MAX_AMOUNT, toCents, round2, parseAmount, isValidAmount,
    isExpenseTx, isIncomeTx, sumAmounts, totalsOf, splitRemaining, newUid,
    calcAccountBalance, netWorth, hasKnownBalance, startBalanceFor, touchesAccount,
    periodOf, recurringView, recurringDue, nextRecurringDate, recurringTx, recurringRestart, recurringNewFreq,
    dayStrip, trackingStreak, frequentEntries, suggestCat, goalValue, isSavingGoal, goalProgress,
    filterTxs, change, monthReport, monthSeries, averageExpense, buildCSV,
    BACKUP_SCHEMA, buildBackup, normalizeTx, parseBackup, mergeData, buildReminderICS,
    parseVersion, compareVersions, changesSince };
}
