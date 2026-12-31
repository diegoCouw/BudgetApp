// ── Pure rekenlogica — geen DOM, geen database. Getest in tests/logic.test.js ──

// ── Datums ──────────────────────────────────────────────────────────────────
function _pad2(n) { return String(n).padStart(2, '0'); }

function addDays(iso, n) {
  var p = iso.split('-').map(Number);
  var d = new Date(p[0], p[1] - 1, p[2] + n);
  return d.getFullYear() + '-' + _pad2(d.getMonth() + 1) + '-' + _pad2(d.getDate());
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

// ── Bedragen ────────────────────────────────────────────────────────────────
function round2(n) { return Math.round(n * 100) / 100; }

function parseAmount(v) {
  var n = parseFloat(String(v === null || v === undefined ? '' : v).replace(/\s/g, '').replace(',', '.'));
  return isFinite(n) ? round2(n) : NaN;
}

function isExpenseTx(t) { return (t.type || 'expense') === 'expense'; }

function sumAmounts(txs) {
  return round2(txs.reduce(function (s, t) { return s + t.amount; }, 0));
}

// ── Rekeningen ──────────────────────────────────────────────────────────────
// Transacties na `today` tellen nog niet mee: het saldo is dat van vandaag.
function calcAccountBalance(account, txs, today) {
  var bal = account.startBalance || 0;
  txs.forEach(function (t) {
    if (today && t.date > today) return;
    if (t.type === 'transfer') {
      if (t.fromAccountId === account.id) bal -= t.amount;
      if (t.toAccountId   === account.id) bal += t.amount;
    } else if (account.type === 'zicht') {
      bal += t.type === 'income' ? t.amount : -t.amount;
    }
  });
  return round2(bal);
}

// Zolang het beginsaldo niet is ingevuld zegt het berekende saldo niets.
function hasKnownBalance(account) {
  return account.type !== 'zicht' || !!account.balanceSet || !!account.startBalance;
}

function startBalanceFor(account, txs, realBalance, today) {
  return round2((account.startBalance || 0) + realBalance - calcAccountBalance(account, txs, today));
}

// ── Domicilieringen ─────────────────────────────────────────────────────────
// Geeft elke boeking die nog ontbreekt, ook van gemiste maanden (max. 12 terug).
function recurringDue(item, today) {
  var curYM = today.slice(0, 7);
  var ym    = item.lastProcessedYM ? shiftYM(item.lastProcessedYM, 1) : curYM;
  var oldest = shiftYM(curYM, -12);
  if (ym < oldest) ym = oldest;
  var due = [];
  while (ym <= curYM) {
    var date = ym + '-' + _pad2(Math.min(item.dayOfMonth, daysInMonth(ym)));
    if (date > today) break;
    due.push({ date: date, ym: ym });
    ym = shiftYM(ym, 1);
  }
  return due;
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
function goalProgress(goal, spent) {
  var pct = goal.amount > 0 ? spent / goal.amount * 100 : 0;
  var cls;
  if (goal.type === 'savings') {
    pct = Math.max(pct, 0);
    cls = pct >= 70 ? 'ok' : (pct >= 40 ? 'warn' : 'over');
  } else {
    cls = spent > goal.amount ? 'over' : (pct >= 70 ? 'warn' : 'ok');
  }
  return { pct: Math.round(pct), width: Math.min(pct, 100), cls: cls };
}

// ── Back-up ─────────────────────────────────────────────────────────────────
var BACKUP_SCHEMA = 2;
var TX_TYPES = ['expense', 'income', 'transfer'];

function buildBackup(data, settings, version, exportedAt) {
  return {
    app: 'prospero', schema: BACKUP_SCHEMA, version: version, exported: exportedAt,
    transactions: data.transactions, categories: data.categories, accounts: data.accounts,
    recurring: data.recurring, goals: data.goals, settings: settings || {},
  };
}

function normalizeTx(t) {
  if (!t || typeof t !== 'object') return null;
  var amount = parseAmount(t.amount);
  var type   = t.type || 'expense';
  if (!(amount > 0) || !isValidISO(String(t.date)) || TX_TYPES.indexOf(type) === -1) return null;
  var out = {
    amount: amount, type: type, date: t.date, ym: t.date.slice(0, 7),
    cat:  String(t.cat || (type === 'income' ? 'inkomst' : type === 'transfer' ? 'transfer' : 'overig')),
    desc: String(t.desc || ''),
    ts:   Number(t.ts) || 0,
    tags: Array.isArray(t.tags) ? t.tags.map(String) : [],
  };
  if (Number(t.id) > 0) out.id = Number(t.id);
  if (type === 'transfer') { out.fromAccountId = Number(t.fromAccountId); out.toAccountId = Number(t.toAccountId); }
  if (t.auto)       out.auto = true;
  if (t.correction) out.correction = true;
  return out;
}

function _records(list, valid) {
  return (Array.isArray(list) ? list : []).filter(function (r) {
    return r && typeof r === 'object' && Number(r.id) > 0 && valid(r);
  });
}

// Gooit een fout bij een onleesbaar bestand. `full` = bevat alles, niet enkel transacties.
function parseBackup(obj) {
  if (!obj || !Array.isArray(obj.transactions)) throw new Error('Geen geldige back-up');
  var txs = obj.transactions.map(normalizeTx).filter(Boolean);
  var day = String(obj.exported || '').slice(0, 10);
  var res = { full: Number(obj.schema) >= 2, exported: isValidISO(day) ? day : null, skipped: obj.transactions.length - txs.length,
              data: { transactions: txs, categories: [], accounts: [], recurring: [], goals: [] }, settings: {} };
  if (!res.full) return res;
  res.data.categories = _records(obj.categories, function (c) { return c.label; }).map(function (c) {
    return Object.assign({}, c, { color: /^#[0-9A-Fa-f]{6}$/.test(c.color) ? c.color : '#6B7280' });
  });
  res.data.accounts  = _records(obj.accounts,  function (a) { return a.type === 'zicht' || a.type === 'spaar'; });
  res.data.recurring = _records(obj.recurring, function (r) { return r.amount > 0 && r.dayOfMonth >= 1 && r.dayOfMonth <= 31; });
  res.data.goals     = _records(obj.goals,     function (g) { return g.amount > 0; });
  res.settings = obj.settings && typeof obj.settings === 'object' ? obj.settings : {};
  return res;
}

function _nextId(list) {
  return list.reduce(function (m, r) { return Math.max(m, r.id || 0); }, 0) + 1;
}

// Voegt een back-up toe aan de bestaande data. Dubbels worden overgeslagen en
// verwijzingen naar categorieën en rekeningen krijgen het juiste nieuwe id.
function mergeData(cur, inc) {
  var out = {};
  ['transactions', 'categories', 'accounts', 'recurring', 'goals'].forEach(function (k) { out[k] = cur[k].slice(); });

  function mapInto(store, same) {
    var ids = {};
    inc[store].forEach(function (rec) {
      var hit = cur[store].find(function (c) { return same(c, rec); });
      if (hit) { ids[rec.id] = hit.id; return; }
      var copy = Object.assign({}, rec, { id: _nextId(out[store]) });
      ids[rec.id] = copy.id;
      out[store].push(copy);
    });
    return ids;
  }
  var catIds = mapInto('categories', function (a, b) { return a.label.toLowerCase() === b.label.toLowerCase(); });
  var accIds = mapInto('accounts',   function (a, b) { return a.type === b.type && (a.type === 'zicht' || a.name === b.name); });

  // Verse installatie: neem het ingestelde saldo van de zichtrekening over
  var incZ = inc.accounts.find(function (a) { return a.type === 'zicht' && hasKnownBalance(a); });
  out.accounts = out.accounts.map(function (a) {
    return a.type === 'zicht' && incZ && !hasKnownBalance(a) ? Object.assign({}, incZ, { id: a.id }) : a;
  });

  function mapCat(cat) {
    var m = /^u_(\d+)$/.exec(cat || '');
    return m && catIds[m[1]] ? 'u_' + catIds[m[1]] : cat;
  }
  function add(store, rec, key) {
    var k = key(rec);
    if (cur[store].some(function (c) { return key(c) === k; })) return;
    out[store].push(Object.assign({}, rec, { id: _nextId(out[store]) }));
  }

  inc.transactions.forEach(function (t) {
    var rec = Object.assign({}, t, { cat: mapCat(t.cat) });
    if (t.type === 'transfer') {
      rec.fromAccountId = accIds[t.fromAccountId] || t.fromAccountId;
      rec.toAccountId   = accIds[t.toAccountId]   || t.toAccountId;
    }
    add('transactions', rec, function (x) {
      return [x.date, x.amount, x.type || 'expense', x.cat, x.desc || '', x.ts || 0].join('|');
    });
  });
  inc.recurring.forEach(function (r) {
    add('recurring', Object.assign({}, r, { cat: mapCat(r.cat) }), function (x) {
      return [x.type || 'expense', x.amount, x.dayOfMonth, x.cat, x.desc || ''].join('|');
    });
  });
  inc.goals.forEach(function (g) {
    add('goals', Object.assign({}, g, { catId: mapCat(g.catId) }), function (x) {
      return [x.type, x.label, x.amount, x.catId || '', x.dateFrom || '', x.dateTo || ''].join('|');
    });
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
  module.exports = { addDays, shiftYM, daysInMonth, isValidISO, round2, parseAmount, isExpenseTx, sumAmounts,
    calcAccountBalance, hasKnownBalance, startBalanceFor, recurringDue, dayStrip, trackingStreak,
    frequentEntries, suggestCat, goalProgress, buildBackup, normalizeTx, parseBackup, mergeData, buildReminderICS,
    parseVersion, compareVersions, changesSince };
}
