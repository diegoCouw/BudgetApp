// ── Global state (var so render.js / modal.js can access) ──────────────
var curY          = new Date().getFullYear();
var curM          = new Date().getMonth();
var activeV       = 'home';
var _accounts     = [];    // loaded at boot, shared with modal.js

// ── Navigation ──────────────────────────────────────────────────────────
function switchView(v) {
  activeV = v;
  _listMax = LIST_STEP;
  document.getElementById('main').scrollTop = 0;
  document.querySelectorAll('.view').forEach(function (el) {
    el.classList.remove('active');
  });
  document.getElementById('view-' + v).classList.add('active');
  document.querySelectorAll('.nb').forEach(function (b) {
    b.classList.toggle('active', b.dataset.v === v);
    if (b.dataset.v === v) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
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

  document.addEventListener('keydown', trapFocus);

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
  prevNext('s-prev', 's-next');

  // Zoeken en filteren
  var F = {
    'f-scope': ['scope'], 'f-type': ['type'], 'f-account': ['accountId', Number], 'f-sort': ['sort'],
    't-from': ['from'], 't-to': ['to'],
    'f-min': ['min', function (v) { return parseAmount(v) || 0; }], 'f-max': ['max', function (v) { return parseAmount(v) || 0; }],
  };
  function applyFilter() {
    _listMax = LIST_STEP;
    document.getElementById('f-range').hidden = txFilter.scope !== 'range';
    renderTransacties();
  }
  Object.keys(F).forEach(function (id) {
    document.getElementById(id).addEventListener('change', function () {
      txFilter[F[id][0]] = F[id][1] ? F[id][1](this.value) : this.value;
      applyFilter();
    });
  });
  document.getElementById('t-search').addEventListener('input', function () { txFilter.q = this.value; applyFilter(); });
  document.getElementById('t-filter-toggle').addEventListener('click', function () {
    var fields = document.getElementById('t-filter-fields');
    fields.hidden = !fields.hidden;
    this.setAttribute('aria-expanded', String(!fields.hidden));
    // Rekeningen kunnen intussen gewijzigd zijn
    document.getElementById('f-account').innerHTML = '<option value="0">Alle rekeningen</option>' + _accounts.map(function (a) {
      return '<option value="' + a.id + '"' + (a.id === txFilter.accountId ? ' selected' : '') + '>' + esc(a.name) + '</option>';
    }).join('');
  });
  document.getElementById('t-filter-clear').addEventListener('click', function () {
    txFilter = { scope: 'month', q: '', type: '', accountId: 0, from: '', to: '', min: 0, max: 0, sort: 'date-desc' };
    document.getElementById('t-search').value = '';
    Object.keys(F).forEach(function (id) {
      var v = txFilter[F[id][0]];
      document.getElementById(id).value = id === 'f-account' ? '0' : (v || '');
    });
    applyFilter();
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
    // 'no_surplus' komt van vóór 2.1.0 en is geen antwoord: je kunt vorige maand intussen aangevuld hebben
    if (stored[prevYm] && stored[prevYm] !== 'no_surplus') return;

    var surplus = totalsOf((await getAllTxs()).filter(function (t) { return t.ym === prevYm; })).net;

    if (surplus > 0 && document.getElementById('moverlay').hidden) openRollover(surplus, prevYm);
  } catch (e) { console.warn('checkRollover:', e && e.name); }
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
    var curYm   = today.slice(0, 7);
    var all     = await getAllTxs();

    for (var i = 0; i < active.length; i++) {
      var goal = active[i];
      if (isSavingGoal(goal)) continue;
      var spent = goalValue(goal, all, _accounts, curYm, today);
      var pct   = goalProgress(goal, spent).pct;
      // Eén melding bij 80% en nog één bij overschrijding
      var level = spent > goal.amount ? 'over' : (pct >= 80 ? 'bijna' : null);
      var key   = 'g' + goal.id + '_' + (goal.type === 'period' ? goal.dateFrom : curYm) + '_' + level;
      if (!level || stored[key]) continue;

      stored[key] = true;
      await notify(level === 'over' ? 'Budget overschreden!' : 'Budget bijna op (' + pct + '%)',
        goal.label + ': ' + eur(spent) + ' van ' + eur(goal.amount), key);
    }
    localStorage.setItem('budget_notif', JSON.stringify(stored));
  } catch (e) { console.warn('checkNotifications:', e && e.name); }
}

// ── Vaste betalingen ────────────────────────────────────────────────────
// Boekt alles wat vervallen is, ook van perioden waarin de app niet geopend werd.
// bookRecurring zorgt dat elke periode hoogstens één keer geboekt wordt.
async function processRecurring() {
  var booked = 0;
  try {
    var items = await getAllRecords('recurring');
    for (var i = 0; i < items.length; i++) booked += await bookRecurring(items[i].id, todayISO());
  } catch (e) {
    console.warn('processRecurring:', e && e.name);
    toast('Vaste betalingen boeken is mislukt. Ze worden later opnieuw geprobeerd.');
  }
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

// De app blijft op iPhone dagen open staan, of staat ook in een ander venster open.
// Bij terugkeer daarom alles opnieuw lezen, behalve als er net iets ingevuld wordt.
var _bootDay = todayISO();
async function onVisible() {
  if (document.visibilityState !== 'visible' || !document.getElementById('moverlay').hidden) return;
  var today = todayISO();
  if (today !== _bootDay) {
    var old = _bootDay.split('-').map(Number);
    _bootDay = today;
    if (curY === old[0] && curM === old[1] - 1) {
      curY = new Date().getFullYear(); curM = new Date().getMonth();
    }
    await processRecurring();
  }
  await loadState();
  await render();
}

// ── Boot ────────────────────────────────────────────────────────────────
function showBootError(e) {
  console.warn('start mislukt:', e && e.name);
  document.getElementById('main').innerHTML = '<div class="empty" role="alert"><div class="empty-icon" aria-hidden="true">⚠️</div>' +
    '<h3>Je gegevens kunnen nu niet geopend worden</h3>' +
    '<p>Er is niets gewist. Sluit andere vensters van Prospero en probeer opnieuw. Lukt het niet, herstart dan je toestel.</p>' +
    '<button class="btn-primary" id="boot-retry" type="button">Opnieuw proberen</button></div>';
  document.getElementById('boot-retry').addEventListener('click', function () { location.reload(); });
}

var _booted = false; // true zodra er bij het opstarten geen venster meer vanzelf opent

(async function () {
  initTheme();
  try {
    await openDB();
    await loadState();
    await processRecurring();
    wire();
    await render();
  } catch (e) { showBootError(e); initUpdates(); return; }
  try { localStorage.removeItem('prospero_jwt'); } catch (_) {} // restant van de bankkoppeling
  document.addEventListener('visibilitychange', onVisible);
  if (!await checkWhatsNew()) await checkRollover();
  _booted = true;
  initUpdates();
  // Vraagt de browser om de lokale data niet op te ruimen bij plaatsgebrek
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
})();
