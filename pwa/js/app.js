// ── Global state (var so render.js / modal.js can access) ──────────────
var curY          = new Date().getFullYear();
var curM          = new Date().getMonth();
var activeV       = 'home';
var curDateFrom   = null;  // date range filter for transacties view
var curDateTo     = null;
var _accounts     = [];    // loaded at boot, shared with modal.js

// ── Navigation ──────────────────────────────────────────────────────────
function switchView(v) {
  activeV = v;
  document.querySelectorAll('.view').forEach(function (el) {
    el.classList.remove('active');
  });
  document.getElementById('view-' + v).classList.add('active');
  document.querySelectorAll('.nb').forEach(function (b) {
    b.classList.toggle('active', b.dataset.v === v);
  });
  render();
}

async function render() {
  if      (activeV === 'home')         await renderHome();
  else if (activeV === 'transacties')  await renderTransacties();
  else if (activeV === 'statistieken') await renderStats();
  checkNotifications();
}

// ── Theme ───────────────────────────────────────────────────────────────
function initTheme() {
  try {
    var t = localStorage.getItem('budget_theme');
    if (t) document.documentElement.setAttribute('data-theme', t);
  } catch (_) {}
}

function toggleTheme() {
  var root = document.documentElement;
  var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  root.setAttribute('data-theme', next);
  try { localStorage.setItem('budget_theme', next); } catch (_) {}
}

// ── Event wiring ────────────────────────────────────────────────────────
function wire() {
  // Bottom nav
  document.querySelectorAll('.nb').forEach(function (b) {
    b.addEventListener('click', function () { switchView(b.dataset.v); });
  });

  // FAB
  document.getElementById('fab').addEventListener('click', function () { openAdd(); });

  // Header buttons
  document.getElementById('theme-btn').addEventListener('click', toggleTheme);
  document.getElementById('settings-btn').addEventListener('click', openSettings);

  // Modal: close on backdrop click or Escape
  document.getElementById('moverlay').addEventListener('click', function (e) {
    if (e.target === e.currentTarget) closeModal();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !document.getElementById('moverlay').hidden) closeModal();
  });

  // Month navigation
  function prevNext(prevId, nextId) {
    document.getElementById(prevId).addEventListener('click', function () {
      curM--; if (curM < 0) { curM = 11; curY--; }
      render();
    });
    document.getElementById(nextId).addEventListener('click', function () {
      curM++; if (curM > 11) { curM = 0; curY++; }
      render();
    });
  }
  prevNext('h-prev', 'h-next');
  prevNext('t-prev', 't-next');

  // Date range filter
  document.getElementById('t-filter-toggle').addEventListener('click', function () {
    var fields = document.getElementById('t-filter-fields');
    var toggle = document.getElementById('t-filter-toggle');
    fields.hidden = !fields.hidden;
    toggle.classList.toggle('active', !fields.hidden);
  });
  document.getElementById('t-from').addEventListener('change', function () {
    curDateFrom = this.value || null;
    if (activeV === 'transacties') renderTransacties();
  });
  document.getElementById('t-to').addEventListener('change', function () {
    curDateTo = this.value || null;
    if (activeV === 'transacties') renderTransacties();
  });
  document.getElementById('t-filter-clear').addEventListener('click', function () {
    curDateFrom = null; curDateTo = null;
    document.getElementById('t-from').value = '';
    document.getElementById('t-to').value   = '';
    document.getElementById('t-filter-fields').hidden = true;
    document.getElementById('t-filter-toggle').classList.remove('active');
    if (activeV === 'transacties') renderTransacties();
  });
}

// ── Rollover checker ────────────────────────────────────────────────────
async function checkRollover() {
  try {
    var stored  = JSON.parse(localStorage.getItem('budget_rollover') || '{}');
    var today   = new Date();
    var prevM   = today.getMonth() === 0 ? 11 : today.getMonth() - 1;
    var prevY   = today.getMonth() === 0 ? today.getFullYear() - 1 : today.getFullYear();
    var prevYm  = ymKey(prevY, prevM);
    if (stored[prevYm]) return;

    var allTx   = await getAllTxs();
    var monthTx = allTx.filter(function (t) { return t.ym === prevYm; });
    var income  = monthTx.filter(function (t) { return t.type === 'income'; })
                         .reduce(function (s, t) { return s + t.amount; }, 0);
    var expense = monthTx.filter(function (t) { return (t.type || 'expense') === 'expense'; })
                         .reduce(function (s, t) { return s + t.amount; }, 0);
    var surplus = Math.round((income - expense) * 100) / 100;

    if (surplus <= 0) {
      stored[prevYm] = 'no_surplus';
      localStorage.setItem('budget_rollover', JSON.stringify(stored));
      return;
    }

    openRollover(surplus, prevYm);
  } catch (e) { console.warn('checkRollover:', e); }
}

// iOS kent enkel meldingen via de service worker; new Notification() faalt daar.
async function notify(title, body, tag) {
  var opts = { body: body, tag: tag, icon: 'icons/icon-192.png' };
  if (swReg && swReg.showNotification) await swReg.showNotification(title, opts);
  else new Notification(title, opts);
}

// ── Notifications ────────────────────────────────────────────────────────
async function checkNotifications() {
  try {
    if (!('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;

    var stored  = JSON.parse(localStorage.getItem('budget_notif') || '{}');
    var goals   = await getAllRecords('goals');
    var active  = goals.filter(function (g) { return g.active; });
    if (!active.length) return;

    var today   = todayISO();
    var now     = new Date();
    var curYm   = today.slice(0, 7);
    var txs     = await getTxsByYM(now.getFullYear(), now.getMonth());
    var expenses = txs.filter(function (t) { return (t.type || 'expense') === 'expense'; });
    var expTotal = expenses.reduce(function (s, t) { return s + t.amount; }, 0);

    for (var i = 0; i < active.length; i++) {
      var goal   = active[i];
      var key    = 'g' + goal.id + '_' + curYm;
      if (stored[key]) continue;

      var spent = 0;
      if (goal.type === 'category') {
        spent = expenses.filter(function (t) { return t.cat === goal.catId; })
                        .reduce(function (s, t) { return s + t.amount; }, 0);
      } else if (goal.type === 'total') {
        spent = expTotal;
      } else if (goal.type === 'period' && goal.dateFrom && goal.dateTo) {
        var rangeEnd = today > goal.dateTo ? goal.dateTo : today;
        var rTxs = await getTxsByDateRange(goal.dateFrom, rangeEnd);
        spent = rTxs.filter(function (t) { return (t.type || 'expense') === 'expense'; })
                    .reduce(function (s, t) { return s + t.amount; }, 0);
      } else { continue; }

      var pct = goal.amount > 0 ? spent / goal.amount * 100 : 0;
      if (pct < 80) continue;

      stored[key] = true;
      var title = pct >= 100 ? 'Budget overschreden!' : 'Budget bijna op (' + Math.round(pct) + '%)';
      var body  = goal.label + ': ' + eur(spent) + ' van ' + eur(goal.amount);

      await notify(title, body, key);
    }
    localStorage.setItem('budget_notif', JSON.stringify(stored));
  } catch (e) { console.warn('checkNotifications:', e); }
}

// ── Recurring payments processor ────────────────────────────────────────
// Geeft het aantal nieuwe boekingen terug.
async function processRecurring() {
  var booked = 0;
  try {
    var items = await getAllRecords('recurring');
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      var due  = recurringDue(item, todayISO());
      if (!due.length) continue;
      var type = item.type || 'expense';
      item.lastProcessedYM = due[due.length - 1].ym;
      await bookRecurring(item, due.map(function (d) {
        return { amount: item.amount, cat: type === 'income' ? 'inkomst' : (item.cat || 'overig'),
                 date: d.date, ym: d.ym, desc: item.desc || '', ts: Date.now(), type: type, tags: [], auto: true };
      }));
      booked += due.length;
    }
  } catch (e) { console.warn('processRecurring:', e); }
  if (booked) toast(booked === 1 ? '1 vaste betaling geboekt' : booked + ' vaste betalingen geboekt');
  return booked;
}

// ── State uit de database laden (boot en na import) ─────────────────────
async function loadState() {
  var cats = await getAllRecords('categories');
  _userCats = cats.map(function (c) {
    return { id: 'u_' + c.id, dbId: c.id, label: c.label, emoji: c.emoji, color: c.color, archived: !!c.archived };
  });
  _accounts = await getAllRecords('accounts');
  if (!_accounts.some(function (a) { return a.type === 'zicht'; })) {
    await addRecord('accounts', { name: 'Zichtrekening', type: 'zicht', startBalance: 0 });
    _accounts = await getAllRecords('accounts');
  }
}

// De app blijft op iPhone dagen open staan: bij een nieuwe dag alles verversen.
var _bootDay = todayISO();
async function onVisible() {
  if (document.visibilityState !== 'visible' || todayISO() === _bootDay) return;
  var old = _bootDay.split('-').map(Number);
  _bootDay = todayISO();
  if (curY === old[0] && curM === old[1] - 1) {
    curY = new Date().getFullYear(); curM = new Date().getMonth();
  }
  await processRecurring();
  await render();
}

// ── Boot ────────────────────────────────────────────────────────────────
(async function () {
  initTheme();
  await openDB();
  await loadState();
  await processRecurring();
  try { localStorage.removeItem('prospero_jwt'); } catch (_) {} // restant van de bankkoppeling
  wire();
  document.addEventListener('visibilitychange', onVisible);
  await render();
  if (!await checkWhatsNew()) await checkRollover();
  initUpdates();
  // Vraagt de browser om de lokale data niet op te ruimen bij plaatsgebrek
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
})();
