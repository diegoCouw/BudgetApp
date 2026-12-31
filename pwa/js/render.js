function donutSVG(segs, total) {
  var r = 68, cx = 90, cy = 90, sw = 20, C = 2 * Math.PI * r, sz = 180;
  var out = '<svg width="' + sz + '" height="' + sz + '" viewBox="0 0 ' + sz + ' ' + sz + '" style="overflow:visible">';
  out += '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="var(--border)" stroke-width="' + sw + '"/>';

  if (total > 0) {
    var offset = 0;
    segs.forEach(function (s) {
      var dash = (s.amount / total) * C;
      var gap  = C - dash;
      out += '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none"' +
             ' stroke="' + s.color + '" stroke-width="' + sw + '"' +
             ' stroke-dasharray="' + dash.toFixed(2) + ' ' + gap.toFixed(2) + '"' +
             ' stroke-dashoffset="' + (-offset).toFixed(2) + '"' +
             ' transform="rotate(-90 ' + cx + ' ' + cy + ')"/>';
      offset += dash;
    });
  }

  var lbl = total > 0 ? eur(total) : '€ 0,00';
  out += '<text x="' + cx + '" y="' + (cy - 7) + '" text-anchor="middle"' +
         ' font-family="Space Grotesk,sans-serif" font-weight="700" font-size="18" fill="var(--fg)">' + esc(lbl) + '</text>';
  out += '<text x="' + cx + '" y="' + (cy + 13) + '" text-anchor="middle"' +
         ' font-family="Inter,sans-serif" font-size="12" fill="var(--muted)">deze maand</text>';
  return out + '</svg>';
}

// ── Transactie in een lijst ──────────────────────────────────────────────────
function accountById(id) { return _accounts.find(function (a) { return a.id === id; }) || null; }
function accountName(id) {
  var a = id ? accountById(id) : _accounts.find(function (x) { return x.type === 'zicht'; });
  return a ? a.name : 'Verwijderde rekening';
}

function txMeta(tx) {
  if (isIncomeTx(tx))         return { emoji: '💰', label: 'Inkomst', color: '#22C55E' };
  if (tx.type === 'transfer') return { emoji: '⇄', label: 'Overschrijving', color: '#6366F1' };
  return catById(tx.cat);
}
function txLabel(tx) { return txMeta(tx).label; }

// showDate: voor lijsten die niet per dag gegroepeerd zijn
function txHTML(tx, showDate) {
  var isTransfer = tx.type === 'transfer';
  var c   = txMeta(tx);
  var sub = [isTransfer ? accountName(tx.fromAccountId) + ' → ' + accountName(tx.toAccountId) : c.label];
  if (tx.auto)       sub.push('automatisch');
  if (tx.splitId)    sub.push('opgedeeld');
  if (showDate === true) sub.unshift(fmtShort(tx.date));

  var tagsHtml = (tx.tags && tx.tags.length)
    ? '<div class="tx-tags">' + tx.tags.map(function (t) { return '<span class="tx-tag">' + esc(t) + '</span>'; }).join('') + '</div>'
    : '';

  return '<div class="tx" data-id="' + tx.id + '" role="button" tabindex="0">' +
    '<div class="tx-icon" style="background:' + c.color + '1a" aria-hidden="true">' + esc(c.emoji) + '</div>' +
    '<div class="tx-info">' +
      '<div class="tx-desc">' + esc(tx.desc || c.label) + '</div>' +
      '<div class="tx-cat">' + esc(sub.join(' · ')) + '</div>' +
      tagsHtml +
    '</div>' +
    '<div class="tx-amt' + (isIncomeTx(tx) ? ' income' : isTransfer ? ' transfer-amt' : '') + '">' + (isIncomeTx(tx) ? '+' : '') + eur(tx.amount) + '</div>' +
  '</div>';
}

function bindTxClicks(el, txs) {
  el.querySelectorAll('.tx').forEach(function (item) {
    var id = Number(item.dataset.id);
    item.addEventListener('click', function () { openDetail(id, txs); });
    item.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(id, txs); }
    });
  });
}

// ── Doelstellingen ───────────────────────────────────────────────────────────
async function renderGoalsSection(allTxs) {
  var goals = (await getAllRecords('goals')).filter(function (g) { return g.active; });
  var el    = document.getElementById('h-goals');
  if (!goals.length) { el.innerHTML = ''; return; }

  var today = todayISO(), ym = ymKey(curY, curM);
  el.innerHTML = '<p class="section-label">Doelstellingen</p>' + goals.map(function (g) {
    var value = goalValue(g, allTxs, _accounts, ym, today);
    if (value === null) {
      return '<div class="goal-card"><div class="goal-label">' + esc(g.label) + '</div>' +
        '<div class="hint">Voeg inkomsten toe om te zien hoeveel je deze maand spaart.</div></div>';
    }
    var p = goalProgress(g, value), info = [];
    if (g.type === 'period') info.push(fmtShort(g.dateFrom) + ' t/m ' + fmtShort(g.dateTo));
    if (g.type === 'target') info.push('Saldo van ' + accountName(g.accountId));
    if (g.type === 'target' && g.dateTo) info.push('tegen ' + fmtShort(g.dateTo));
    var left = isSavingGoal(g)
      ? (p.left > 0 ? 'Nog ' + eur(p.left) + ' te gaan' : 'Bereikt ✓')
      : (p.left >= 0 ? 'Nog ' + eur(p.left) + ' over' : eur(-p.left) + ' te veel uitgegeven');

    return '<div class="goal-card">' +
      '<div class="goal-header"><div>' +
        '<div class="goal-label">' + esc(g.label) + '</div>' +
        (info.length ? '<div class="goal-info">' + esc(info.join(' · ')) + '</div>' : '') +
        '<div class="goal-amounts">' + (isSavingGoal(g) ? 'Gespaard: ' : '') + eur(value) + ' / ' + eur(g.amount) + '</div>' +
      '</div><span class="goal-pct ' + p.cls + '">' + p.pct + '%</span></div>' +
      '<div class="goal-track"><div class="goal-fill ' + p.cls + '" style="width:' + p.width.toFixed(1) + '%"></div></div>' +
      '<div class="goal-left">' + left + '</div>' +
    '</div>';
  }).join('');
}

// ── Dagelijks bijhouden ─────────────────────────────────────────────────────
function getNoSpend() {
  try { return JSON.parse(localStorage.getItem('prospero_nospend') || '{}'); } catch (_) { return {}; }
}

function setNoSpend(date, on) {
  var all = getNoSpend();
  if (on) all[date] = true; else delete all[date];
  try { localStorage.setItem('prospero_nospend', JSON.stringify(all)); } catch (_) {}
}

function renderDays(allTxs) {
  var el    = document.getElementById('h-days');
  var today = todayISO();
  if (ymKey(curY, curM) !== today.slice(0, 7)) { el.innerHTML = ''; return; }

  var noSpend = getNoSpend();
  var days    = dayStrip(allTxs, noSpend, today, 7);
  var streak  = trackingStreak(allTxs, noSpend, today);
  var MARK    = { filled: '✓', none: '0', missing: '?', today: '+', before: '·' };
  var SPOKEN  = { filled: 'ingevuld', none: 'niets uitgegeven', missing: 'nog in te vullen', today: 'nog in te vullen', before: 'geen gegevens' };
  var zicht   = _accounts.find(function (a) { return a.type === 'zicht'; });

  el.innerHTML = '<div class="card days-card">' +
    '<div class="days-head">' +
      '<span class="days-today"><small>Vandaag</small>' + eur(days[6].total) + '</span>' +
      (streak > 1 ? '<span class="days-streak">🔥 ' + streak + ' dagen op rij</span>' : '') +
    '</div>' +
    '<div class="days-row">' + days.map(function (d) {
      var p    = d.date.split('-').map(Number);
      var name = new Date(p[0], p[1] - 1, p[2]).toLocaleDateString('nl-BE', { weekday: 'short' }).replace('.', '');
      return '<button class="day-btn ' + d.status + (d.date === today ? ' is-today' : '') + '" data-date="' + d.date + '" type="button"' +
        ' aria-label="' + fmtDay(d.date) + ', ' + SPOKEN[d.status] + '">' +
        '<span class="d-name">' + name + '</span>' +
        '<span class="d-mark">' + MARK[d.status] + '</span>' +
        '<span class="d-amt">' + (d.total ? '€ ' + Math.round(d.total) : '') + '</span>' +
      '</button>';
    }).join('') + '</div>' +
    (zicht ? '<button class="days-foot" id="h-balance" type="button"><span>' + esc(zicht.name) + '</span>' +
      (hasKnownBalance(zicht)
        ? '<strong>' + eur(calcAccountBalance(zicht, allTxs, today)) + '</strong>'
        : '<span style="color:var(--accent);font-weight:600;">Saldo instellen</span>') + '</button>' : '') +
  '</div>';

  el.querySelectorAll('.day-btn').forEach(function (b) {
    b.addEventListener('click', function () { openDay(b.dataset.date); });
  });
  if (zicht) document.getElementById('h-balance').addEventListener('click', function () { openAccountForm(zicht); });
}

// Herinnert aan een back-up: na 15 transacties zonder, daarna elke 30 dagen.
function renderBackupNotice(allTxs) {
  var el = document.getElementById('h-notice');
  var today = todayISO(), last = null, snooze = null;
  try {
    last   = localStorage.getItem('prospero_last_backup');
    snooze = localStorage.getItem('prospero_backup_snooze');
  } catch (_) {}
  var due = last ? last <= addDays(today, -30) : allTxs.length >= 15;
  if (!due || (snooze && snooze > today)) { el.innerHTML = ''; return; }

  el.innerHTML = '<div class="notice"><span>' +
    (last ? 'Je laatste back-up is van ' + fmtDay(last) + '.' : 'Je hebt nog geen back-up. Je gegevens staan alleen op dit toestel.') +
    '</span><button class="later" id="bk-later" type="button">Later</button><button id="bk-now" type="button">Back-up</button></div>';
  document.getElementById('bk-later').addEventListener('click', function () {
    try { localStorage.setItem('prospero_backup_snooze', addDays(today, 7)); } catch (_) {}
    el.innerHTML = '';
  });
  document.getElementById('bk-now').addEventListener('click', async function () {
    if (await exportBackup()) renderBackupNotice(allTxs);
  });
}

async function renderHome() {
  var allTxs = await getAllTxs();
  renderBackupNotice(allTxs);
  renderDays(allTxs);
  document.getElementById('h-mlabel').textContent = MNL[curM] + ' ' + curY;

  var ym   = ymKey(curY, curM);
  var txs  = allTxs.filter(function (t) { return t.ym === ym; });
  var tot  = totalsOf(txs);
  var segs = totalsByCat(txs.filter(isExpenseTx));

  document.getElementById('h-donut').innerHTML =
    (tot.income > 0
      ? '<div class="net-row">' +
          '<div><span>Inkomsten</span><strong>' + eur(tot.income) + '</strong></div>' +
          '<div><span>Netto</span><strong class="' + (tot.net >= 0 ? 'pos' : 'neg') + '">' + signed(tot.net) + '</strong></div>' +
        '</div>'
      : '') +
    donutSVG(segs, tot.expense) +
    (segs.length
      ? '<div class="cat-legend">' + segs.map(function (s) {
          return '<div class="leg-item"><div class="leg-dot" style="background:' + s.color + '"></div>' +
            '<span class="leg-name">' + esc(s.label) + '</span><span class="leg-amt">' + eur(s.amount) + '</span></div>';
        }).join('') + '</div>'
      : '');

  await renderGoalsSection(allTxs);

  var recentEl = document.getElementById('h-recent');
  var recent   = filterTxs(txs, {}, txLabel).slice(0, 5);
  recentEl.innerHTML = recent.length
    ? '<div class="card">' + recent.map(txHTML).join('') + '</div>'
    : '<div class="empty"><div class="empty-icon" aria-hidden="true">💰</div>' +
      '<h3>Nog geen transacties</h3><p>Tik op + om je eerste transactie te registreren.</p></div>';
  bindTxClicks(recentEl, txs);
}

// ── Transacties ──────────────────────────────────────────────────────────────
var LIST_STEP = 100;               // zoveel tegelijk tonen: ook na jaren blijft de lijst vlot
var _listMax  = LIST_STEP;
var txFilter  = { scope: 'month', q: '', type: '', accountId: 0, from: '', to: '', min: 0, max: 0, sort: 'date-desc' };

function isFiltering() {
  var f = txFilter;
  return !!(f.scope !== 'month' || f.q.trim() || f.type || f.accountId || f.min || f.max || f.sort !== 'date-desc');
}

async function renderTransacties() {
  var f   = txFilter;
  var all = await getAllTxs();
  var crit = { q: f.q, type: f.type, min: f.min, max: f.max, sort: f.sort };
  if (f.scope === 'range') { crit.from = f.from; crit.to = f.to; }
  if (f.scope === 'month') { var ym = ymKey(curY, curM); all = all.filter(function (t) { return t.ym === ym; }); }
  var found = filterTxs(all, crit, txLabel, accountById(f.accountId));

  document.getElementById('t-mlabel').textContent = f.scope === 'month' ? MNL[curM] + ' ' + curY : (f.scope === 'all' ? 'Alle maanden' : 'Eigen periode');
  document.getElementById('t-prev').disabled = document.getElementById('t-next').disabled = f.scope !== 'month';
  document.getElementById('t-filter-toggle').classList.toggle('active', isFiltering());

  var tot = totalsOf(found);
  document.getElementById('t-summary').textContent = found.length
    ? found.length + (found.length === 1 ? ' transactie' : ' transacties') + ' · uit ' + eur(tot.expense) + ' · in ' + eur(tot.income)
    : '';

  var listEl = document.getElementById('t-list');
  if (!found.length) {
    listEl.innerHTML = '<div class="empty"><div class="empty-icon" aria-hidden="true">🧾</div>' +
      '<h3>' + (isFiltering() ? 'Geen resultaten' : 'Geen transacties') + '</h3>' +
      '<p>' + (isFiltering() ? 'Pas je zoekterm of filters aan.' : 'Tik op + om een transactie toe te voegen.') + '</p></div>';
    return;
  }

  var shown = found.slice(0, _listMax);
  if (/^amount/.test(f.sort)) {
    listEl.innerHTML = '<div class="card">' + shown.map(function (t) { return txHTML(t, true); }).join('') + '</div>';
  } else {
    var groups = [];
    shown.forEach(function (t) {
      var last = groups[groups.length - 1];
      if (last && last.date === t.date) last.items.push(t); else groups.push({ date: t.date, items: [t] });
    });
    // Dagtotaal over alle gevonden transacties, ook die nog niet getoond zijn
    var perDay = {};
    found.filter(isExpenseTx).forEach(function (t) { (perDay[t.date] = perDay[t.date] || []).push(t); });
    listEl.innerHTML = groups.map(function (g) {
      return '<div class="day-group"><div class="day-header"><span>' + fmtDay(g.date) + '</span>' +
        '<span class="day-total">' + (perDay[g.date] ? eur(sumAmounts(perDay[g.date])) : '') + '</span></div>' +
        '<div class="card">' + g.items.map(txHTML).join('') + '</div></div>';
    }).join('');
  }
  bindTxClicks(listEl, found);

  if (found.length > shown.length) {
    listEl.insertAdjacentHTML('beforeend', '<button class="btn-ghost" id="t-more" type="button">Toon meer (nog ' + (found.length - shown.length) + ')</button>');
    document.getElementById('t-more').addEventListener('click', function () { _listMax += LIST_STEP; renderTransacties(); });
  }
}

// ── Maandrapport ─────────────────────────────────────────────────────────────
function signed(n) { return (n > 0 ? '+' : '') + eur(n); }

function changeText(c) {
  if (!c.diff) return 'evenveel';
  return signed(c.diff) + (c.pct === null ? '' : ' (' + (c.pct > 0 ? '+' : '') + c.pct + '%)');
}

function _tile(label, value, sub, cls) {
  return '<div class="tile"><span class="tile-lbl">' + label + '</span><strong' + (cls ? ' class="' + cls + '"' : '') + '>' + value + '</strong>' +
    '<span class="tile-sub">' + sub + '</span></div>';
}

async function renderStats() {
  var all   = await getAllTxs();
  var ym    = ymKey(curY, curM);
  var r     = monthReport(all, ym, todayISO(), function (id) { return catById(id).id; });
  var prevName = MNL[Number(r.prevYM.slice(5)) - 1].toLowerCase();
  document.getElementById('s-mlabel').textContent = MNL[curM] + ' ' + curY;
  var el = document.getElementById('s-body');

  if (!r.count && !r.hasPrev) {
    el.innerHTML = '<div class="empty"><div class="empty-icon" aria-hidden="true">📊</div><h3>Nog niets te tonen</h3>' +
      '<p>Dit rapport vult zich zodra je transacties ingeeft voor deze maand.</p></div>' + _seriesHTML(all, ym);
    return;
  }

  function vs(c) { return r.hasPrev ? changeText(c) + ' t.o.v. ' + prevName : 'geen gegevens in ' + prevName; }
  var top = r.cats[0] && r.cats[0].cur > 0 ? r.cats[0] : null;
  var insights = [];
  if (top) insights.push('Het meeste geld ging naar <strong>' + esc(catById(top.id).label) + '</strong>: ' + eur(top.cur) + ' (' + Math.round(top.cur / r.expense.cur * 100) + '% van je uitgaven).');
  if (r.riser)  insights.push('Sterkst gestegen: <strong>' + esc(catById(r.riser.id).label) + '</strong>, ' + changeText(r.riser) + '.');
  if (r.faller) insights.push('Sterkst gedaald: <strong>' + esc(catById(r.faller.id).label) + '</strong>, ' + changeText(r.faller) + '.');
  if (r.top[0] && r.top[0].amount >= r.expense.cur * 0.25 && r.expense.cur > 0) {
    insights.push('Eén uitgave springt eruit: <strong>' + esc(r.top[0].desc || txLabel(r.top[0])) + '</strong> van ' + eur(r.top[0].amount) + '.');
  }
  if (r.corrections) insights.push('Hierin zit ' + eur(r.corrections) + ' aan geboekte saldoverschillen.');

  var maxCat = Math.max.apply(null, r.cats.map(function (c) { return Math.max(c.cur, c.prev); }).concat([0.01]));

  el.innerHTML =
    (r.running ? '<p class="hint report-note">Deze maand loopt nog. De vergelijking met ' + prevName + ' is voorlopig.</p>' : '') +
    '<div class="tiles">' +
      _tile('Uitgaven', eur(r.expense.cur), vs(r.expense)) +
      _tile('Inkomsten', eur(r.income.cur), vs(r.income)) +
      _tile('Netto', signed(r.net.cur), vs(r.net), r.net.cur >= 0 ? 'pos' : 'neg') +
      _tile('Gemiddeld per dag', eur(r.perDay), 'over ' + r.days + (r.days === 1 ? ' dag' : ' dagen')) +
      _tile('Duurste dag', r.topDay ? eur(r.topDay.total) : '—', r.topDay ? fmtShort(r.topDay.date) : 'geen uitgaven') +
      _tile('Transacties', String(r.count), 'deze maand') +
    '</div>' +
    (insights.length ? '<div class="card insights"><ul>' + insights.map(function (t) { return '<li>' + t + '</li>'; }).join('') + '</ul></div>' : '') +

    (r.cats.length
      ? '<p class="section-label">Per categorie</p><div class="card"><div class="cmp-list" id="s-cats">' +
          (r.hasPrev ? '<div class="legend"><span><i class="k-cur"></i>' + MNL[curM] + '</span><span><i class="k-prev"></i>' + MNL[Number(r.prevYM.slice(5)) - 1] + '</span></div>' : '') +
          r.cats.map(function (c) {
            var m = catById(c.id);
            return '<div class="cmp" data-cat="' + esc(c.id) + '"><div class="cmp-head"><span>' + esc(m.emoji) + ' ' + esc(m.label) + '</span><strong>' + eur(c.cur) + '</strong></div>' +
              '<div class="cmp-bar cur" style="width:' + (c.cur / maxCat * 100).toFixed(1) + '%"></div>' +
              (r.hasPrev ? '<div class="cmp-bar prev" style="width:' + (c.prev / maxCat * 100).toFixed(1) + '%"></div>' +
                '<div class="cmp-sub">' + prevName + ': ' + eur(c.prev) + ' · ' + changeText(c) + '</div>' : '') +
            '</div>';
          }).join('') + '</div></div>'
      : '') +

    (r.top.length ? '<p class="section-label">Grootste uitgaven</p><div class="card" id="s-top">' + r.top.map(function (t) { return txHTML(t, true); }).join('') + '</div>' : '') +
    (r.recurring.length
      ? '<p class="section-label">Vaste betalingen</p><p class="hint">Samen ' + eur(r.recurringTotal.cur) + (r.hasPrev ? ', ' + changeText(r.recurringTotal) + ' t.o.v. ' + prevName : '') + '.</p>' +
        '<div class="card" id="s-rec">' + r.recurring.map(function (t) { return txHTML(t, true); }).join('') + '</div>'
      : '') +
    _seriesHTML(all, ym);

  ['s-top', 's-rec'].forEach(function (id) {
    var box = document.getElementById(id);
    if (box) bindTxClicks(box, all);
  });
}

function _seriesHTML(all, ym) {
  var series = monthSeries(all, ym, 6);
  var max    = Math.max.apply(null, series.map(function (m) { return Math.max(m.income, m.expense); }).concat([0.01]));
  return '<p class="section-label">Laatste 6 maanden</p><div class="card"><div class="cmp-list" id="s-monthly">' +
    '<div class="legend"><span><i class="k-exp"></i>Uitgaven</span><span><i class="k-inc"></i>Inkomsten</span></div>' +
    series.map(function (m) {
      return '<div class="cmp" data-ym="' + m.ym + '"><div class="cmp-head"><span>' + MNL[Number(m.ym.slice(5)) - 1] + ' ' + m.ym.slice(0, 4) + '</span></div>' +
        '<div class="ser"><div class="cmp-bar exp" style="width:' + (m.expense / max * 100).toFixed(1) + '%"></div><span>' + eur(m.expense) + '</span></div>' +
        '<div class="ser"><div class="cmp-bar inc" style="width:' + (m.income / max * 100).toFixed(1) + '%"></div><span>' + eur(m.income) + '</span></div></div>';
    }).join('') +
    '<p class="hint" id="s-avg">Gemiddeld ' + eur(averageExpense(series)) + ' uitgaven per maand, zonder lege maanden.</p></div></div>';
}
