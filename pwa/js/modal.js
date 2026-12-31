var _selCat = 'overig';
var _closeTimer = null;
var _modalLocked  = false; // tijdens een update kan het venster niet dicht
var _onModalClose = null;

function lockModal(on) { _modalLocked = on; }
function setModalClose(fn) { _onModalClose = fn; }

// ── Modal open/close ─────────────────────────────────────────────────────────
function showModal() {
  var ov = document.getElementById('moverlay');
  var sh = document.getElementById('msheet');
  sh.scrollTop = 0;
  if (_closeTimer) { clearTimeout(_closeTimer); _closeTimer = null; }
  else if (!ov.hidden) return; // al open: enkel de inhoud is vervangen
  ov.hidden = false;
  ov.style.opacity = '0';
  sh.style.transform = 'translateY(100%)';
  requestAnimationFrame(function () {
    requestAnimationFrame(function () {
      ov.style.transition  = 'opacity .25s';
      sh.style.transition  = 'transform .3s cubic-bezier(.32,.72,0,1)';
      ov.style.opacity     = '1';
      sh.style.transform   = 'translateY(0)';
    });
  });
}

function closeModal() {
  if (_modalLocked) return;
  var onClose = _onModalClose;
  _onModalClose = null;
  if (onClose) onClose();
  var ov = document.getElementById('moverlay');
  var sh = document.getElementById('msheet');
  ov.style.opacity   = '0';
  sh.style.transform = 'translateY(100%)';
  if (_closeTimer) clearTimeout(_closeTimer);
  _closeTimer = setTimeout(function () {
    _closeTimer = null;
    ov.hidden = true;
    ov.style.transition = '';
    sh.style.transition = '';
    setTimeout(showQueuedUpdate, 600);
  }, 300);
}

// ── Kleine bouwstenen ────────────────────────────────────────────────────────
var _toastTimer = null;
function toast(msg) {
  var el = document.getElementById('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(function () { el.hidden = true; }, 2600);
}

function _catButtons(selected) {
  // Een gearchiveerde categorie blijft kiesbaar zolang deze transactie ze gebruikt
  return getCatList().filter(function (c) { return !c.archived || c.id === selected; }).map(function (c) {
    var short = c.label.length > 9 ? c.label.slice(0, 8) + '…' : c.label;
    return '<button class="cat-btn' + (c.id === selected ? ' sel' : '') + '" data-cat="' + c.id + '" type="button">' +
      '<span class="emo">' + esc(c.emoji) + '</span><span>' + esc(short) + '</span></button>';
  }).join('');
}

function _wireCatGrid(gridId, onPick) {
  var grid = document.getElementById(gridId);
  if (!grid) return;
  grid.addEventListener('click', function (e) {
    var btn = e.target.closest('.cat-btn');
    if (!btn) return;
    grid.classList.remove('err');
    grid.querySelectorAll('.cat-btn').forEach(function (b) { b.classList.toggle('sel', b === btn); });
    onPick(btn.dataset.cat);
  });
}

function _parseTags(s) {
  return (s || '').split(',').map(function (t) { return t.trim(); }).filter(Boolean);
}

// Verwijderen met een tweede tik als bevestiging
function _wireDelete(id, onConfirm) {
  var btn = document.getElementById(id);
  if (!btn) return;
  var armed = false;
  btn.addEventListener('click', async function () {
    if (!armed) { armed = true; btn.textContent = 'Zeker? Tik nogmaals om te verwijderen'; return; }
    btn.disabled = true;
    await onConfirm();
  });
}

// Saldo na deze uitgave als dat onder nul gaat, anders null
async function _negativeAfter(accountId, amount) {
  var acc = _accounts.find(function (a) { return a.id === accountId; });
  if (!acc || !hasKnownBalance(acc)) return null;
  var after = round2(calcAccountBalance(acc, await getAllTxs(), todayISO()) - amount);
  return after < 0 ? after : null;
}

// ── Add transaction ───────────────────────────────────────────────────────────
function openAdd(opts) {
  opts = opts || {};
  var accs  = _accounts;
  var zicht = accs.find(function (a) { return a.type === 'zicht'; });
  var spaar = accs.find(function (a) { return a.type === 'spaar'; });
  var f = _emptyForm(opts.date || todayISO());
  var allTxs   = [];
  var saving   = false;
  var warned   = null; // bedrag waarvoor de saldowaarschuwing al getoond is

  function _emptyForm(date) {
    return { type: 'expense', amt: '', date: date, desc: '', tags: '', cat: null, split: false,
             splits: [{ cat: 'overig', amount: '' }, { cat: 'overig', amount: '' }],
             from: zicht ? zicht.id : null, to: spaar ? spaar.id : null };
  }

  function val(id, fallback) {
    var el = document.getElementById(id);
    return el ? el.value : fallback;
  }

  // Bewaart wat al ingevuld is vóór het formulier opnieuw opgebouwd wordt
  function read() {
    f.amt  = val(f.type === 'transfer' ? 'trans-amt' : 'amt-in', f.amt);
    f.date = val('date-in', f.date);
    f.desc = val('desc-in', f.desc);
    f.tags = val('tags-in', f.tags);
    f.from = Number(val('trans-from', f.from)) || null;
    f.to   = Number(val('trans-to', f.to)) || null;
  }

  function build() {
    var isExpense  = f.type === 'expense';
    var isTransfer = f.type === 'transfer';
    var noAccounts = isTransfer && accs.length < 2;
    var quick      = isExpense && !f.split ? frequentEntries(allTxs, todayISO(), 8) : [];

    document.getElementById('mcontent').innerHTML =
      '<h2 class="mtitle">Transactie toevoegen</h2>' +
      '<div class="type-toggle">' +
        '<button id="tt-expense" class="' + (isExpense ? 'active' : '') + '" type="button">↓ Uitgave</button>' +
        '<button id="tt-income"  class="' + (f.type === 'income' ? 'active' : '') + '" type="button">↑ Inkomst</button>' +
        '<button id="tt-transfer" class="' + (isTransfer ? 'active' : '') + '" type="button">⇄ Overschrijving</button>' +
      '</div>' +
      (quick.length
        ? '<div class="quick-row" aria-label="Vaak gebruikt">' + quick.map(function (q, i) {
            return '<button class="quick" data-i="' + i + '" type="button">' + esc(catById(q.cat).emoji) + ' ' + esc(q.desc) +
              '<b>' + eur(q.amount) + '</b></button>';
          }).join('') + '</div>'
        : '') +
      (isTransfer ? _buildTransferForm(f, noAccounts) : _buildTxForm(f)) +
      (isExpense && f.split ? _buildSplitRows(f.splits, getActiveCatList()) : '') +
      (isExpense ? '<button class="btn-ghost" id="split-toggle" type="button" style="margin-top:0;">' +
        (f.split ? '✕ Opdelen annuleren' : '⊕ Opdelen over categorieën') + '</button>' : '') +
      (noAccounts ? '' :
        '<div class="form-actions"><div class="form-err" id="form-err" role="alert"></div><div class="btns">' +
        '<button class="btn-ghost" id="save-next-btn" type="button">Opslaan en volgende</button>' +
        '<button class="btn-primary" id="save-btn" type="button">Opslaan</button></div></div>');

    ['expense', 'income', 'transfer'].forEach(function (type) {
      document.getElementById('tt-' + type).addEventListener('click', function () {
        if (f.type === type) return;
        read(); f.type = type; build(); focusAmount();
      });
    });

    document.querySelectorAll('.quick').forEach(function (b) {
      b.addEventListener('click', function () {
        var q = quick[Number(b.dataset.i)];
        read(); f.amt = String(q.amount); f.desc = q.desc; f.cat = q.cat; build();
      });
    });

    _wireCatGrid('cg', function (cat) { f.cat = cat; });
    _wireDateChips();

    // Ken je deze omschrijving al, dan staat de categorie meteen goed
    var descIn = document.getElementById('desc-in');
    if (isExpense && !f.split) descIn.addEventListener('change', function () {
      var cat = f.cat ? null : suggestCat(descIn.value, allTxs);
      if (!cat) return;
      read(); f.cat = catById(cat).id; build();
    });

    if (document.getElementById('split-toggle')) {
      document.getElementById('split-toggle').addEventListener('click', function () {
        read();
        f.split = !f.split;
        if (f.split && f.cat) f.splits[0].cat = f.cat;
        build();
      });
    }
    if (isExpense && f.split) _wireSplitRows(f.splits, function () { read(); build(); });

    if (!noAccounts) {
      document.getElementById('save-btn').addEventListener('click', function () { save(false); });
      document.getElementById('save-next-btn').addEventListener('click', function () { save(true); });
    }
  }

  function focusAmount() {
    setTimeout(function () {
      var inp = document.getElementById('amt-in') || document.getElementById('trans-amt');
      if (inp) inp.focus();
    }, 80);
  }

  function fail(msg, focusId) {
    document.getElementById('form-err').textContent = msg;
    var el = focusId && document.getElementById(focusId);
    if (el) el.focus();
  }

  // Zet het formulier om in transacties, of toont wat er nog ontbreekt
  function collect() {
    read();
    var amount = parseAmount(f.amt);
    var base   = { date: f.date, ym: (f.date || '').slice(0, 7), desc: f.desc.trim(), ts: Date.now(), type: f.type, tags: _parseTags(f.tags) };
    if (!(amount > 0)) {
      document.getElementById('amtwrap').style.borderColor = 'var(--danger)';
      return fail('Vul een bedrag in.', f.type === 'transfer' ? 'trans-amt' : 'amt-in');
    }
    if (!isValidISO(f.date)) return fail('Kies een datum.', 'date-in');

    if (f.type === 'transfer') {
      if (f.from === f.to) return fail('Kies twee verschillende rekeningen.');
      return [Object.assign(base, { amount: amount, cat: 'transfer', desc: base.desc || 'Overschrijving', fromAccountId: f.from, toAccountId: f.to })];
    }
    if (f.type === 'income') return [Object.assign(base, { amount: amount, cat: 'inkomst' })];

    if (f.split) {
      var rows = f.splits.map(function (s) { return { cat: s.cat, amount: parseAmount(s.amount) }; })
                         .filter(function (s) { return s.amount > 0; });
      if (Math.abs(sumAmounts(rows) - amount) > 0.005) return fail('De verdeling klopt nog niet met het totaalbedrag.');
      return rows.map(function (s, i) { return Object.assign({}, base, { amount: s.amount, cat: s.cat, ts: base.ts + i }); });
    }
    if (!f.cat) {
      document.getElementById('cg').classList.add('err');
      return fail('Kies een categorie.');
    }
    return [Object.assign(base, { amount: amount, cat: f.cat })];
  }

  async function save(next) {
    if (saving) return;
    var txs = collect();
    if (!txs) return;
    saving = true;
    try {
      var total = sumAmounts(txs);
      var accId = f.type === 'transfer' ? f.from : (f.type === 'expense' && zicht ? zicht.id : null);
      var after = accId && warned !== total ? await _negativeAfter(accId, total) : null;
      if (after !== null) {
        warned = total;
        fail('Je saldo wordt dan ' + eur(after) + '. Tik nogmaals om toch op te slaan.');
        return;
      }
      for (var i = 0; i < txs.length; i++) txs[i].id = await addTx(txs[i]);

      var p = f.date.split('-').map(Number);
      curY = p[0]; curM = p[1] - 1;
      if (next) {
        allTxs = await getAllTxs();
        var day = sumAmounts(allTxs.filter(function (t) { return t.date === f.date && isExpenseTx(t); }));
        toast(eur(total) + ' opgeslagen. Uitgaven die dag: ' + eur(day));
        var type = f.type;
        f = _emptyForm(f.date); f.type = type; warned = null;
        build();
        document.getElementById('msheet').scrollTop = 0;
        focusAmount();
      } else {
        closeModal();
        toast(eur(total) + ' opgeslagen');
      }
      await render();
    } catch (e) {
      console.warn('opslaan:', e);
      fail('Opslaan is mislukt. Probeer opnieuw.');
    } finally {
      saving = false;
    }
  }

  getAllTxs().then(function (txs) {
    allTxs = txs;
    build();
    showModal();
    focusAmount();
  });
}

function _dateField(date) {
  var today = todayISO(), yest = addDays(today, -1);
  return '<div class="field"><div class="field-lbl">Datum</div><div class="date-row">' +
    '<button class="date-chip' + (date === today ? ' sel' : '') + '" data-d="' + today + '" type="button">Vandaag</button>' +
    '<button class="date-chip' + (date === yest  ? ' sel' : '') + '" data-d="' + yest  + '" type="button">Gisteren</button>' +
    '<input class="form-in" type="date" id="date-in" aria-label="Datum" value="' + date + '"></div></div>';
}

function _wireDateChips() {
  var input = document.getElementById('date-in');
  var chips = document.querySelectorAll('.date-chip');
  if (!input) return;
  function sync() { chips.forEach(function (c) { c.classList.toggle('sel', c.dataset.d === input.value); }); }
  chips.forEach(function (c) { c.addEventListener('click', function () { input.value = c.dataset.d; sync(); }); });
  input.addEventListener('change', sync);
}

function _buildSplitRows(splits, allCats) {
  var rows = splits.map(function (s, i) {
    var opts = allCats.map(function (c) {
      return '<option value="' + c.id + '"' + (c.id === s.cat ? ' selected' : '') + '>' +
        esc(c.emoji) + ' ' + esc(c.label) + '</option>';
    }).join('');
    return '<div class="split-row" data-idx="' + i + '">' +
      '<span class="amt-sign" style="margin-left:0;">€</span>' +
      '<input class="split-amt form-in" type="number" inputmode="decimal" step="0.01" min="0" ' +
        'placeholder="0,00" value="' + esc(s.amount + '') + '" style="width:90px;flex:0 0 90px;">' +
      '<select class="split-cat form-in" style="flex:1;min-width:0;">' + opts + '</select>' +
      (splits.length > 2
        ? '<button class="icon-btn-sm split-del" data-idx="' + i + '" type="button">✕</button>'
        : '<span style="width:32px;flex:0 0 32px;"></span>') +
    '</div>';
  }).join('');

  return '<div id="split-section">' +
    '<div class="field-lbl" style="margin-top:12px;">Verdeling</div>' +
    rows +
    '<button class="btn-ghost" id="split-add-row" type="button" style="margin-top:4px;font-size:13px;">+ Rij toevoegen</button>' +
    '<div id="split-remaining" style="font-size:13px;text-align:center;margin-top:6px;color:var(--muted);"></div>' +
  '</div>';
}

function _wireSplitRows(splits, rebuild) {
  function readAndUpdate() {
    document.querySelectorAll('.split-row').forEach(function (row) {
      var idx = Number(row.dataset.idx);
      var amt = row.querySelector('.split-amt');
      var cat = row.querySelector('.split-cat');
      if (amt) splits[idx].amount = amt.value;
      if (cat) splits[idx].cat    = cat.value;
    });
    updateRemaining();
  }

  function updateRemaining() {
    var amtIn = document.getElementById('amt-in');
    var total = parseFloat((amtIn ? amtIn.value : '0').replace(',', '.')) || 0;
    var used  = splits.reduce(function (s, r) { return s + (parseFloat(r.amount) || 0); }, 0);
    var rem   = Math.round((total - used) * 100) / 100;
    var el    = document.getElementById('split-remaining');
    if (!el) return;
    if (Math.abs(rem) < 0.005) {
      el.textContent = '✓ Volledig verdeeld';
      el.style.color = '#22C55E';
    } else {
      el.textContent = 'Nog te verdelen: ' + eur(rem < 0 ? 0 : rem) + (rem < 0 ? ' (te veel)' : '');
      el.style.color = rem < 0 ? 'var(--danger)' : 'var(--muted)';
    }
  }

  document.querySelectorAll('.split-amt, .split-cat').forEach(function (el) {
    el.addEventListener('input', readAndUpdate);
    el.addEventListener('change', readAndUpdate);
  });

  document.querySelectorAll('.split-del').forEach(function (btn) {
    btn.addEventListener('click', function () {
      readAndUpdate();
      splits.splice(Number(this.dataset.idx), 1);
      rebuild();
    });
  });

  var addBtn = document.getElementById('split-add-row');
  if (addBtn) {
    addBtn.addEventListener('click', function () {
      readAndUpdate();
      splits.push({ cat: 'overig', amount: '' });
      rebuild();
    });
  }

  var amtIn = document.getElementById('amt-in');
  if (amtIn) amtIn.addEventListener('input', updateRemaining);

  updateRemaining();
}

function _buildTxForm(f) {
  var isExpense = f.type === 'expense';
  return '<div class="amt-wrap" id="amtwrap">' +
      '<span class="amt-sign">€</span>' +
      '<input id="amt-in" type="number" inputmode="decimal" aria-label="Bedrag" placeholder="0,00" step="0.01" min="0" value="' + esc(f.amt) + '">' +
    '</div>' +
    (isExpense && !f.split ? '<div class="field-lbl">Categorie</div><div class="cat-grid" id="cg">' + _catButtons(f.cat) + '</div>' : '') +
    '<div class="field">' +
      '<div class="field-lbl">' + (isExpense ? 'Omschrijving' : 'Bron') + ' (optioneel)</div>' +
      '<input class="form-in" type="text" id="desc-in" placeholder="' + (isExpense ? 'Bijv. bakker' : 'Bijv. loon') + '" maxlength="80" value="' + esc(f.desc) + '">' +
    '</div>' +
    _dateField(f.date) +
    '<div class="field">' +
      '<div class="field-lbl">Tags (optioneel, kommagescheiden)</div>' +
      '<input class="form-in" type="text" id="tags-in" placeholder="Bijv. vakantie, werk" maxlength="120" value="' + esc(f.tags) + '">' +
    '</div>';
}

function _buildTransferForm(f, noAccounts) {
  if (noAccounts) {
    return '<div style="padding:14px;text-align:center;color:var(--muted);font-size:14px;">' +
      'Voeg eerst een spaarrekening toe via Instellingen → Rekeningen.</div>';
  }
  function opts(sel) {
    return _accounts.map(function (a) {
      return '<option value="' + a.id + '"' + (a.id === sel ? ' selected' : '') + '>' + esc(a.name) + '</option>';
    }).join('');
  }
  return '<div class="amt-wrap" id="amtwrap">' +
      '<span class="amt-sign">€</span>' +
      '<input id="trans-amt" type="number" inputmode="decimal" aria-label="Bedrag" placeholder="0,00" step="0.01" min="0" value="' + esc(f.amt) + '">' +
    '</div>' +
    '<div class="field"><div class="field-lbl">Van</div><select class="form-in" id="trans-from">' + opts(f.from) + '</select></div>' +
    '<div class="field"><div class="field-lbl">Naar</div><select class="form-in" id="trans-to">' + opts(f.to) + '</select></div>' +
    _dateField(f.date) +
    '<div class="field"><div class="field-lbl">Omschrijving (optioneel)</div>' +
      '<input class="form-in" type="text" id="desc-in" placeholder="Bijv. sparen" maxlength="80" value="' + esc(f.desc) + '"></div>';
}

// ── Eén dag bekijken ──────────────────────────────────────────────────────────
async function openDay(date) {
  var txs      = await getTxsByDateRange(date, date);
  var total    = sumAmounts(txs.filter(isExpenseTx));
  var noSpend  = !!getNoSpend()[date];
  var isFuture = date > todayISO();

  document.getElementById('mcontent').innerHTML =
    '<h2 class="mtitle" style="margin-bottom:4px;">' + fmtDay(date).replace(/^./, function (c) { return c.toUpperCase(); }) + '</h2>' +
    '<p class="hint" style="margin:0 0 16px;">' +
      (total ? 'Uitgegeven: ' + eur(total) : (noSpend ? 'Niets uitgegeven ✓' : 'Nog geen uitgaven ingegeven')) + '</p>' +
    (txs.length ? '<div class="card" id="day-list" style="margin-bottom:12px;">' + txs.map(txHTML).join('') + '</div>' : '') +
    '<button class="btn-primary" id="day-add" type="button">+ Uitgave toevoegen</button>' +
    (total || isFuture ? '' : '<button class="btn-ghost" id="day-none" type="button">' +
      (noSpend ? 'Markering "niets uitgegeven" wissen' : 'Niets uitgegeven deze dag') + '</button>');

  if (txs.length) bindTxClicks(document.getElementById('day-list'), txs);
  document.getElementById('day-add').addEventListener('click', function () { openAdd({ date: date }); });
  if (document.getElementById('day-none')) {
    document.getElementById('day-none').addEventListener('click', async function () {
      setNoSpend(date, !noSpend);
      closeModal();
      await render();
    });
  }
  showModal();
}

// ── Transaction detail ────────────────────────────────────────────────────────
function openDetail(id, txs) {
  var tx = txs.find(function (t) { return t.id === id; });
  if (!tx) return;

  var isIncome   = tx.type === 'income';
  var isTransfer = tx.type === 'transfer';
  var c;
  if (isIncome)        c = { emoji: '💰', label: 'Inkomst',       color: '#22C55E' };
  else if (isTransfer) c = { emoji: '⇄',         label: 'Overschrijving', color: '#6366F1' };
  else                 c = catById(tx.cat);

  _renderDetail(tx, c, false);
  showModal();
}

function _renderDetail(tx, c, confirming) {
  var isIncome   = tx.type === 'income';
  var isTransfer = tx.type === 'transfer';

  var confirmBlock = confirming
    ? '<div style="margin-top:16px;padding:14px;background:var(--danger-t);border-radius:14px;font-size:14px;color:var(--danger);text-align:center;margin-bottom:4px;">Weet je zeker dat je deze transactie wil verwijderen?</div>' +
      '<button class="btn-danger" id="confirm-del">' +
        '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M9 6V4h6v2"/></svg>' +
        'Ja, verwijderen</button>' +
      '<button class="btn-ghost" id="cancel-del">Annuleren</button>'
    : (!isTransfer
        ? '<button class="btn-ghost" id="edit-btn" style="margin-bottom:8px;">' +
            '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>' +
            'Bewerken</button>'
        : '') +
      '<button class="btn-danger" id="del-btn">' +
        '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M9 6V4h6v2"/></svg>' +
        'Verwijderen</button>';

  var amtClass  = isIncome ? ' income' : (isTransfer ? ' transfer-amt' : '');
  var amtPrefix = isIncome ? '+' : '';

  var transferInfo = '';
  if (isTransfer && typeof _accounts !== 'undefined') {
    var fromAcc = _accounts.find(function (a) { return a.id === tx.fromAccountId; });
    var toAcc   = _accounts.find(function (a) { return a.id === tx.toAccountId; });
    if (fromAcc && toAcc) {
      transferInfo = '<div class="detail-row">' + esc(fromAcc.name) + ' → ' + esc(toAcc.name) + '</div>';
    }
  }

  document.getElementById('mcontent').innerHTML =
    '<h2 class="mtitle">Transactie</h2>' +
    '<div class="detail-hero">' +
      '<div class="detail-icon" style="background:' + c.color + '1a">' + esc(c.emoji) + '</div>' +
      '<div>' +
        '<div class="detail-cat">' + esc(c.label) + '</div>' +
        '<div class="detail-amt' + amtClass + '">' + amtPrefix + eur(tx.amount) + '</div>' +
      '</div>' +
    '</div>' +
    (tx.desc ? '<div class="detail-row"><strong>' + esc(tx.desc) + '</strong></div>' : '') +
    transferInfo +
    '<div class="detail-row">' + fmtDay(tx.date) + '</div>' +
    confirmBlock;

  if (confirming) {
    document.getElementById('confirm-del').addEventListener('click', async function () {
      await delTx(tx.id);
      closeModal();
      await render();
    });
    document.getElementById('cancel-del').addEventListener('click', function () {
      _renderDetail(tx, c, false);
    });
  } else {
    if (!isTransfer && document.getElementById('edit-btn')) {
      document.getElementById('edit-btn').addEventListener('click', function () {
        openEdit(tx);
      });
    }
    document.getElementById('del-btn').addEventListener('click', function () {
      _renderDetail(tx, c, true);
    });
  }
}

// ── Edit transaction ──────────────────────────────────────────────────────────
function openEdit(tx) {
  var isExpense = (tx.type || 'expense') === 'expense';
  _selCat = isExpense ? catById(tx.cat).id : tx.cat;

  function buildEditForm(confirming, pendingData) {
    var html = '<h2 class="mtitle">Transactie bewerken</h2>';

    if (confirming && pendingData) {
      html +=
        '<div style="margin:0 0 16px;padding:14px;background:var(--surface2,var(--surface));border-radius:14px;font-size:14px;">' +
          '<div style="font-weight:600;margin-bottom:4px;">Wijziging opslaan?</div>' +
          '<div style="color:var(--muted);">' + eur(pendingData.amount) + ' · ' + fmtDay(pendingData.date) + '</div>' +
        '</div>' +
        '<button class="btn-primary" id="confirm-edit-btn">Ja, opslaan</button>' +
        '<button class="btn-ghost" id="cancel-confirm-btn" style="margin-top:8px;">Terug</button>';

      document.getElementById('mcontent').innerHTML = html;

      document.getElementById('confirm-edit-btn').addEventListener('click', async function () {
        await updateTx(tx.id, pendingData);
        closeModal();
        await render();
      });
      document.getElementById('cancel-confirm-btn').addEventListener('click', function () {
        buildEditForm(false, pendingData);
      });
      return;
    }

    var v = pendingData || tx;
    html +=
      '<div class="amt-wrap" id="amtwrap">' +
        '<span class="amt-sign">€</span>' +
        '<input id="amt-in" type="number" inputmode="decimal" placeholder="0,00" step="0.01" min="0" value="' + v.amount + '" aria-label="Bedrag">' +
      '</div>' +
      (isExpense ? '<div class="field-lbl">Categorie</div><div class="cat-grid" id="cg">' + _catButtons(_selCat) + '</div>' : '') +
      '<div class="field"><div class="field-lbl">Datum</div>' +
        '<input class="form-in" type="date" id="date-in" value="' + v.date + '">' +
      '</div>' +
      '<div class="field"><div class="field-lbl">Omschrijving (optioneel)</div>' +
        '<input class="form-in" type="text" id="desc-in" placeholder="Bijv. bakker" maxlength="80" value="' + esc(v.desc || '') + '">' +
      '</div>' +
      '<div class="field"><div class="field-lbl">Tags (optioneel, kommagescheiden)</div>' +
        '<input class="form-in" type="text" id="tags-in" placeholder="Bijv. vakantie, werk" maxlength="120" value="' + esc((v.tags || []).join(', ')) + '">' +
      '</div>' +
      '<button class="btn-primary" id="save-edit-btn">Bewerken</button>';

    document.getElementById('mcontent').innerHTML = html;

    _wireCatGrid('cg', function (cat) { _selCat = cat; });

    document.getElementById('save-edit-btn').addEventListener('click', function () {
      var amount   = parseFloat(document.getElementById('amt-in').value.replace(',', '.'));
      var date     = document.getElementById('date-in').value;
      var desc     = (document.getElementById('desc-in') || {}).value || '';
      desc = desc.trim ? desc.trim() : desc;
      var tagsRaw2 = document.getElementById('tags-in') ? document.getElementById('tags-in').value : '';
      var tags2    = tagsRaw2.split(',').map(function (s) { return s.trim(); }).filter(Boolean);

      if (!amount || amount <= 0) {
        document.getElementById('amtwrap').style.borderColor = 'var(--danger)';
        document.getElementById('amt-in').focus(); return;
      }
      if (!date) return;

      buildEditForm(true, Object.assign({}, tx, {
        amount: round2(amount), cat: _selCat, date: date, ym: date.slice(0, 7), desc: desc, tags: tags2,
      }));
    });
  }

  buildEditForm(false, null);
  showModal();
}

// ── Rollover dialog ───────────────────────────────────────────────────────────
function openRollover(surplus, prevYm, onDone) {
  var spaarAccs = (typeof _accounts !== 'undefined' ? _accounts : [])
    .filter(function (a) { return a.type === 'spaar'; });

  function markDone(action) {
    try {
      var stored = JSON.parse(localStorage.getItem('budget_rollover') || '{}');
      stored[prevYm] = action;
      localStorage.setItem('budget_rollover', JSON.stringify(stored));
    } catch (e) {}
    closeModal();
    if (typeof onDone === 'function') onDone();
  }

  function buildMain() {
    var mnlName = prevYm.split('-');
    var label   = mnlName[1] ? (MNL[Number(mnlName[1]) - 1] || prevYm) + ' ' + mnlName[0] : prevYm;

    var spaarHtml = spaarAccs.length
      ? spaarAccs.map(function (a) {
          return '<button class="btn-ghost rollover-spaar" data-id="' + a.id +
            '" style="margin-top:8px;">' + esc(a.name) + '</button>';
        }).join('')
      : '<div style="color:var(--muted);font-size:13px;margin-top:4px;">Geen spaarrekeningen aangemaakt.</div>';

    document.getElementById('mcontent').innerHTML =
      '<h2 class="mtitle">Maandoverschot ' + esc(label) + '</h2>' +
      '<div style="text-align:center;font-size:28px;font-weight:700;color:var(--accent);margin:8px 0 20px;">' + eur(surplus) + '</div>' +
      '<p style="font-size:14px;color:var(--muted);margin:0 0 16px;line-height:1.5;">Je hield vorige maand geld over. Het staat al in het saldo van je zichtrekening. Wil je het daar laten of sparen?</p>' +
      '<button class="btn-primary" id="rollover-keep">Laten staan</button>' +
      '<div style="margin:12px 0 4px;font-size:13px;font-weight:600;color:var(--muted);">Naar spaarrekening</div>' +
      spaarHtml +
      '<button class="btn-ghost" id="rollover-later" style="margin-top:16px;">Later beslissen, ik moet nog uitgaven ingeven</button>';

    // Geen transactie: het overschot zit al in het saldo en zou anders dubbel tellen
    document.getElementById('rollover-keep').addEventListener('click', function () { markDone('keep'); });
    document.getElementById('rollover-later').addEventListener('click', closeModal);

    document.querySelectorAll('.rollover-spaar').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var toId   = Number(this.dataset.id);
        var zicht  = (typeof _accounts !== 'undefined' ? _accounts : [])
          .find(function (a) { return a.type === 'zicht'; });
        if (!zicht) { markDone('ignore'); return; }
        var today  = todayISO();
        var parts  = today.split('-').map(Number);
        await addTx({
          amount: Math.round(surplus * 100) / 100,
          cat:    'transfer',
          date:   today,
          ym:     ymKey(parts[0], parts[1] - 1),
          desc:   'Overschot ' + prevYm,
          ts:     Date.now(),
          type:   'transfer',
          fromAccountId: zicht.id,
          toAccountId:   toId,
        });
        markDone('spaar_' + toId);
        await render();
      });
    });
  }

  buildMain();
  showModal();
}

// ── Bestanden bewaren ─────────────────────────────────────────────────────────
// Op iPhone/iPad opent het deelmenu ("Bewaar in Bestanden"), elders een download.
// Geeft false terug als het bewaren geannuleerd is.
async function saveFile(name, content, type) {
  var blob  = new Blob([content], { type: type });
  var isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) ||
              (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (isIOS && navigator.canShare) {
    var file = new File([blob], name, { type: type });
    if (navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return true; }
      catch (e) { if (e.name === 'AbortError') return false; }
    }
  }
  var url = URL.createObjectURL(blob);
  var a   = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
  return true;
}

function _readJSON(key) {
  try { return JSON.parse(localStorage.getItem(key) || '{}'); } catch (_) { return {}; }
}

async function exportBackup() {
  try {
    var data     = await readAllData();
    var settings = { nospend: getNoSpend(), rollover: _readJSON('budget_rollover') };
    var json     = JSON.stringify(buildBackup(data, settings, APP_VERSION, new Date().toISOString()), null, 2);
    if (!await saveFile('prospero-backup-' + todayISO() + '.json', json, 'application/json')) return false;
    try { localStorage.setItem('prospero_last_backup', todayISO()); } catch (_) {}
    toast('Back-up gemaakt');
    return true;
  } catch (e) {
    console.warn('back-up:', e);
    toast('Back-up maken is mislukt');
    return false;
  }
}

async function exportCSV() {
  var txs     = await getAllTxs();
  var TYPE_NL = { expense: 'Uitgave', income: 'Inkomst', transfer: 'Overschrijving' };
  function q(s) { return '"' + String(s).replace(/"/g, '""') + '"'; }
  var rows = ['Datum;Type;Categorie;Omschrijving;Tags;Bedrag'];
  txs.sort(function (a, b) { return b.date.localeCompare(a.date) || b.id - a.id; }).forEach(function (t) {
    var type = t.type || 'expense';
    rows.push([t.date.split('-').reverse().join('/'), TYPE_NL[type],
      q(type === 'expense' ? catById(t.cat).label : TYPE_NL[type]), q(t.desc || ''), q((t.tags || []).join(', ')),
      t.amount.toFixed(2).replace('.', ',')].join(';'));
  });
  await saveFile('prospero-' + todayISO() + '.csv', '\uFEFF' + rows.join('\r\n'), 'text/csv'); // BOM voor Excel nl-BE
}

// ── Settings ──────────────────────────────────────────────────────────────────
function _settingsLink(id, icon, title, sub) {
  return '<div class="settings-link" id="' + id + '" role="button" tabindex="0">' +
    '<div>' +
      '<div style="font-size:15px;font-weight:500;">' + icon + ' ' + title + '</div>' +
      '<div style="font-size:13px;color:var(--muted);margin-top:2px;">' + sub + '</div>' +
    '</div>' +
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 18 15 12 9 6"/></svg>' +
  '</div>';
}

function openSettings() {
  var lastBackup = null;
  try { lastBackup = localStorage.getItem('prospero_last_backup'); } catch (_) {}

  document.getElementById('mcontent').innerHTML =
    '<h2 class="mtitle">Instellingen</h2>' +
    '<div class="card" style="margin-bottom:20px;"><div style="padding:0 16px;">' +
      '<div class="settings-row"><span>Versie</span><span>' + APP_VERSION + '</span></div>' +
      '<div class="settings-row"><span>Gegevens</span><span>Alleen op dit toestel</span></div>' +
      '<div class="settings-row"><span>Laatste back-up</span><span>' + (lastBackup ? lastBackup.split('-').reverse().join('/') : 'Nog geen') + '</span></div>' +
    '</div></div>' +

    '<p class="field-lbl">Beheer</p>' +
    _settingsLink('link-goals',     '🎯', 'Doelstellingen',   'Budgetten en spaardoelen') +
    _settingsLink('link-cats',      '🏷️', 'Categorieën', 'Eigen categorieën beheren') +
    _settingsLink('link-accounts',  '🏦', 'Rekeningen',       'Saldo instellen en controleren') +
    _settingsLink('link-recurring', '🔄', 'Domicilieringen',  'Vaste betalingen en inkomsten') +
    _settingsLink('link-reminder',  '⏰', 'Dagelijkse herinnering', 'Elke avond je uitgaven ingeven') +

    '<p class="field-lbl" style="margin-top:20px;">Back-up</p>' +
    '<button class="btn-primary" id="export-btn">Back-up maken</button>' +
    '<button class="btn-ghost" id="import-btn">Back-up terugzetten</button>' +
    '<button class="btn-ghost" id="export-csv-btn">Exporteren voor Excel (CSV)</button>' +
    '<input type="file" id="import-file" accept=".json,application/json" style="display:none">' +
    '<div id="import-preview"></div>' +

    '<p class="field-lbl" style="margin-top:20px;">Budgetmeldingen</p>' +
    (function () {
      if (!('Notification' in window)) return '<div class="hint">Meldingen werken pas als de app op je beginscherm staat.</div>';
      var perm = Notification.permission;
      if (perm === 'granted')
        return '<div class="update-feedback ok" style="margin-bottom:8px;">Meldingen ingeschakeld ✓</div>' +
               '<button class="btn-ghost" id="notif-test-btn" style="font-size:13px;">Stuur testmelding</button>';
      if (perm === 'denied')
        return '<div class="update-feedback err">Meldingen geblokkeerd. Sta ze toe via de instellingen van je toestel.</div>';
      return '<button class="btn-ghost" id="notif-enable-btn">Meldingen inschakelen</button>' +
             '<div class="hint">Je ziet een melding als je in de app 80% van een budget bereikt.</div>';
    })() +
    '<div id="notif-feedback"></div>' +

    '<p class="field-lbl" style="margin-top:20px;">Updates</p>' +
    (_update
      ? '<div class="update-feedback ok" style="margin-bottom:10px;">Versie ' + esc(_update.version) + ' staat klaar.</div>' +
        '<button class="btn-primary" id="show-upd-btn">Bekijk update</button>'
      : '') +
    '<button class="btn-ghost" id="check-upd-btn">Controleer op updates</button>' +
    '<div id="upd-feedback" role="status" aria-live="polite"></div>';

  if (document.getElementById('notif-enable-btn')) {
    document.getElementById('notif-enable-btn').addEventListener('click', async function () {
      var fb = document.getElementById('notif-feedback');
      try {
        if (await Notification.requestPermission() === 'granted') { openSettings(); return; }
        fb.innerHTML = '<div class="update-feedback err" style="margin-top:8px;">Toestemming geweigerd.</div>';
      } catch (e) {
        fb.innerHTML = '<div class="update-feedback err" style="margin-top:8px;">Kan geen toestemming vragen.</div>';
      }
    });
  }
  if (document.getElementById('notif-test-btn')) {
    document.getElementById('notif-test-btn').addEventListener('click', function () {
      notify('Prospero', 'Meldingen werken! 🎉', 'test').catch(function () { toast('Melding sturen is mislukt'); });
    });
  }

  [['link-goals', openGoalsSettings], ['link-cats', openCatsSettings], ['link-accounts', openAccountsSettings],
   ['link-recurring', openRecurringSettings], ['link-reminder', openReminderSettings]].forEach(function (l) {
    var el = document.getElementById(l[0]);
    el.addEventListener('click', function () { l[1](); });
    el.addEventListener('keydown', function (e) { if (e.key === 'Enter') l[1](); });
  });

  if (_update) document.getElementById('show-upd-btn').addEventListener('click', openUpdate);
  document.getElementById('check-upd-btn').addEventListener('click', async function () {
    var btn = this, fb = document.getElementById('upd-feedback');
    btn.textContent = 'Bezig…'; btn.disabled = true; fb.innerHTML = '';
    var result = await checkForUpdate();
    if (document.getElementById('check-upd-btn') !== btn) return; // intussen een ander scherm geopend
    if (result === 'available') { openUpdate(); return; }
    btn.textContent = 'Controleer op updates'; btn.disabled = false;
    var MSG = {
      uptodate: 'Je hebt de nieuwste versie ✓',
      offline:  'Geen internet. Probeer het later opnieuw.',
      error:    'De controle is mislukt. Probeer het later opnieuw.',
      dev:      'Dit is een ontwikkelversie. Updates werken alleen op de gepubliceerde app.',
    };
    fb.innerHTML = '<div class="update-feedback ' + (result === 'uptodate' ? 'ok' : 'err') + '">' + MSG[result] + '</div>';
  });

  document.getElementById('export-btn').addEventListener('click', async function () {
    if (await exportBackup()) { await render(); openSettings(); }
  });
  document.getElementById('export-csv-btn').addEventListener('click', function () {
    exportCSV().catch(function () { toast('Exporteren is mislukt'); });
  });
  document.getElementById('import-btn').addEventListener('click', function () {
    document.getElementById('import-file').click();
  });
  document.getElementById('import-file').addEventListener('change', async function (e) {
    var file = e.target.files[0];
    if (!file) return;
    try { _previewImport(parseBackup(JSON.parse(await file.text()))); }
    catch (_) {
      document.getElementById('import-preview').innerHTML =
        '<div class="update-feedback err">Dit is geen geldige Prospero-back-up.</div>';
    }
    e.target.value = '';
  });

  showModal();
}

function _previewImport(backup) {
  var d     = backup.data;
  var dates = d.transactions.map(function (t) { return t.date; }).sort();
  document.getElementById('import-preview').innerHTML =
    '<div style="margin-top:16px;padding:14px;background:var(--bg);border:1px solid var(--border);border-radius:14px;">' +
      '<div style="font-size:14px;line-height:1.5;">' +
        '<strong>' + d.transactions.length + ' transacties</strong>' +
        (dates.length ? '<br><span style="color:var(--muted);">' + dates[0] + ' t/m ' + dates[dates.length - 1] + '</span>' : '') +
        '<br><span style="color:var(--muted);">' + (backup.full
          ? 'Doelstellingen: ' + d.goals.length + ' · eigen categorieën: ' + d.categories.length + ' · rekeningen: ' + d.accounts.length + ' · domicilieringen: ' + d.recurring.length
          : 'Oude back-up: bevat alleen transacties') + '</span>' +
        (backup.skipped ? '<br><span style="color:var(--danger);">' + backup.skipped + ' onleesbare transacties worden overgeslagen</span>' : '') +
      '</div>' +
      '<button class="btn-ghost" id="merge-btn">Samenvoegen met wat er al staat</button>' +
      '<button class="btn-danger" id="replace-btn">Alles vervangen</button>' +
      '<div id="import-fb"></div>' +
    '</div>';

  document.getElementById('merge-btn').addEventListener('click', function () { _doImport(backup, false); });
  document.getElementById('replace-btn').addEventListener('click', function () {
    document.getElementById('import-fb').innerHTML =
      '<div style="margin-top:10px;padding:12px;background:var(--danger-t);border-radius:10px;font-size:13px;color:var(--danger);text-align:center;">' +
        (backup.full ? 'Al je huidige gegevens worden gewist.' : 'Al je huidige transacties worden gewist.') + ' Doorgaan?</div>' +
      '<button class="btn-danger" id="confirm-replace">Ja, vervangen</button>' +
      '<button class="btn-ghost" id="cancel-replace">Annuleren</button>';
    document.getElementById('confirm-replace').addEventListener('click', function () { _doImport(backup, true); });
    document.getElementById('cancel-replace').addEventListener('click', function () { document.getElementById('import-fb').innerHTML = ''; });
  });
}

async function _doImport(backup, replace) {
  try {
    var cur  = await readAllData();
    var data = !replace ? mergeData(cur, backup.data)
      : (backup.full ? backup.data : Object.assign({}, cur, { transactions: backup.data.transactions }));
    await replaceAllData(data);
    try {
      ['nospend', 'rollover'].forEach(function (k) {
        var key = k === 'nospend' ? 'prospero_nospend' : 'budget_rollover';
        if (!backup.full) return;
        localStorage.setItem(key, JSON.stringify(Object.assign(replace ? {} : _readJSON(key), backup.settings[k])));
      });
      if (backup.exported && !localStorage.getItem('prospero_last_backup')) localStorage.setItem('prospero_last_backup', backup.exported);
    } catch (_) {}
    await loadState();
    closeModal();
    toast('Back-up teruggezet');
    await render();
  } catch (e) {
    console.warn('import:', e);
    document.getElementById('import-fb').innerHTML =
      '<div class="update-feedback err">Terugzetten is mislukt. Je gegevens zijn niet gewijzigd.</div>';
  }
}

// ── Dagelijkse herinnering ────────────────────────────────────────────────────
function openReminderSettings() {
  document.getElementById('mcontent').innerHTML =
    _backBtn() +
    '<h2 class="mtitle">Dagelijkse herinnering</h2>' +
    '<div class="field"><div class="field-lbl">Tijdstip</div><input class="form-in" type="time" id="rem-time" value="20:00"></div>' +
    '<button class="btn-primary" id="rem-btn">Zet in mijn agenda</button>' +
    '<p class="hint">Je krijgt een agendabestand dat elke dag op dit uur een melding geeft. Open het en kies "Voeg toe".</p>' +
    '<p class="hint">Liever zonder agenda? Maak in de app Herinneringen een herinnering "Uitgaven ingeven" en laat die dagelijks herhalen.</p>';
  document.getElementById('back-btn').addEventListener('click', openSettings);
  document.getElementById('rem-btn').addEventListener('click', function () {
    var time = document.getElementById('rem-time').value || '20:00';
    var url  = location.href.split('#')[0];
    saveFile('prospero-herinnering.ics', buildReminderICS(time, todayISO(), url), 'text/calendar')
      .catch(function () { toast('Bestand maken is mislukt'); });
  });
}

// ── Lijstscherm: tik op een rij om te bewerken ────────────────────────────────
function _renderList(title, rows, emptyText, addText, onOpen, onAdd) {
  document.getElementById('mcontent').innerHTML =
    _backBtn() + '<h2 class="mtitle">' + title + '</h2>' +
    (rows.length ? '' : '<div style="text-align:center;color:var(--muted);padding:20px 0;font-size:14px;">' + emptyText + '</div>') +
    rows.map(function (r, i) {
      return '<button class="settings-item" data-i="' + i + '" type="button">' +
        '<div><div class="settings-item-label">' + r.label + '</div><div class="settings-item-sub">' + r.sub + '</div></div>' +
        (r.right || '<span style="color:var(--subtle);">›</span>') + '</button>';
    }).join('') +
    '<button class="btn-primary" id="add-item-btn" style="margin-top:16px;">' + addText + '</button>';
  document.getElementById('back-btn').addEventListener('click', openSettings);
  document.getElementById('add-item-btn').addEventListener('click', onAdd);
  document.querySelectorAll('#mcontent .settings-item').forEach(function (b) {
    b.addEventListener('click', function () { onOpen(Number(b.dataset.i)); });
  });
  document.getElementById('msheet').scrollTop = 0;
}

// ── Goals settings ────────────────────────────────────────────────────────────
var GOAL_TYPES = { total: 'Totaal maandbudget', category: 'Budget per categorie', savings: 'Sparen per maand', period: 'Budget voor een periode' };

async function openGoalsSettings() {
  var goals = await getAllRecords('goals');
  _renderList('Doelstellingen', goals.map(function (g) {
    return { label: esc(g.label), sub: GOAL_TYPES[g.type] + (g.type === 'category' ? ' · ' + esc(catById(g.catId).label) : '') + ' · ' + eur(g.amount) };
  }), 'Nog geen doelstellingen.', '+ Doelstelling toevoegen',
  function (i) { openGoalForm(goals[i]); }, function () { openGoalForm(null); });
}

function openGoalForm(goal) {
  var g = Object.assign({ type: 'total', label: '', amount: '', catId: null, dateFrom: '', dateTo: '', active: true }, goal);

  function build() {
    document.getElementById('mcontent').innerHTML =
      _backBtn() +
      '<h2 class="mtitle">Doelstelling ' + (goal ? 'bewerken' : 'toevoegen') + '</h2>' +
      '<div class="field"><div class="field-lbl">Type</div><select class="form-in" id="goal-type">' +
        Object.keys(GOAL_TYPES).map(function (t) { return '<option value="' + t + '"' + (t === g.type ? ' selected' : '') + '>' + GOAL_TYPES[t] + '</option>'; }).join('') +
      '</select></div>' +
      '<div class="field"><div class="field-lbl">Naam</div>' +
        '<input class="form-in" type="text" id="goal-label" placeholder="Bijv. boodschappen" maxlength="40" value="' + esc(g.label) + '"></div>' +
      (g.type === 'category'
        ? '<div class="field"><div class="field-lbl">Categorie</div><select class="form-in" id="goal-cat">' +
            getCatList().filter(function (c) { return !c.archived || c.id === g.catId; }).map(function (c) {
              return '<option value="' + c.id + '"' + (c.id === g.catId ? ' selected' : '') + '>' + esc(c.emoji + ' ' + c.label) + '</option>';
            }).join('') + '</select></div>'
        : '') +
      '<div class="field"><div class="field-lbl">Bedrag (€)</div>' +
        '<input class="form-in" type="number" id="goal-amount" inputmode="decimal" step="0.01" min="0" placeholder="0,00" value="' + esc(g.amount) + '"></div>' +
      (g.type === 'period'
        ? '<div class="field"><div class="field-lbl">Van</div><input class="form-in" type="date" id="goal-from" value="' + esc(g.dateFrom || '') + '"></div>' +
          '<div class="field"><div class="field-lbl">Tot en met</div><input class="form-in" type="date" id="goal-to" value="' + esc(g.dateTo || '') + '"></div>'
        : '') +
      '<div class="form-err" id="form-err" role="alert"></div>' +
      '<button class="btn-primary" id="save-goal-btn">Opslaan</button>' +
      (goal ? '<button class="btn-danger" id="del-btn">Verwijderen</button>' : '');

    function read() {
      function v(id, d) { var el = document.getElementById(id); return el ? el.value : d; }
      g.label = v('goal-label', '').trim(); g.amount = v('goal-amount', ''); g.catId = v('goal-cat', g.catId);
      g.dateFrom = v('goal-from', g.dateFrom); g.dateTo = v('goal-to', g.dateTo);
    }

    document.getElementById('back-btn').addEventListener('click', openGoalsSettings);
    document.getElementById('goal-type').addEventListener('change', function () { read(); g.type = this.value; build(); });
    document.getElementById('save-goal-btn').addEventListener('click', async function () {
      read();
      var amount = parseAmount(g.amount), err = '';
      if (!g.label) err = 'Geef een naam.';
      else if (!(amount > 0)) err = 'Vul een bedrag in.';
      else if (g.type === 'period' && !(g.dateFrom && g.dateTo && g.dateFrom <= g.dateTo)) err = 'Kies een geldige periode.';
      if (err) { document.getElementById('form-err').textContent = err; return; }
      var rec = Object.assign({}, g, { amount: amount, catId: g.type === 'category' ? g.catId : null,
        period: g.type === 'period' ? 'custom' : 'monthly',
        dateFrom: g.type === 'period' ? g.dateFrom : null, dateTo: g.type === 'period' ? g.dateTo : null });
      await putRecord('goals', rec);
      await render();
      openGoalsSettings();
    });
    _wireDelete('del-btn', async function () { await delRecord('goals', goal.id); await render(); openGoalsSettings(); });
  }
  build();
}

// ── Categories settings ───────────────────────────────────────────────────────
function openCatsSettings() {
  var own = _userCats.filter(function (c) { return !c.archived; });
  _renderList('Categorieën', own.map(function (c) {
    return { label: esc(c.emoji) + ' ' + esc(c.label), sub: 'Eigen categorie',
             right: '<span style="width:14px;height:14px;border-radius:50%;background:' + esc(c.color) + '"></span>' };
  }), 'Nog geen eigen categorieën.', '+ Categorie toevoegen',
  function (i) { openCatForm(own[i]); }, function () { openCatForm(null); });

  document.querySelector('#mcontent .mtitle').insertAdjacentHTML('afterend',
    '<p class="field-lbl">Ingebouwd</p><div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:20px;">' +
      CATS.map(function (c) {
        return '<div style="padding:6px 10px;background:var(--bg);border:1px solid var(--border);border-radius:10px;font-size:13px;">' + c.emoji + ' ' + esc(c.label) + '</div>';
      }).join('') + '</div><p class="field-lbl">Eigen</p>');
}

function openCatForm(cat) {
  var selColor = cat ? cat.color : CAT_COLORS[0];
  document.getElementById('mcontent').innerHTML =
    _backBtn() +
    '<h2 class="mtitle">Categorie ' + (cat ? 'bewerken' : 'toevoegen') + '</h2>' +
    '<div class="field"><div class="field-lbl">Naam</div>' +
      '<input class="form-in" type="text" id="cat-label" placeholder="Bijv. sport" maxlength="20" value="' + esc(cat ? cat.label : '') + '"></div>' +
    '<div class="field"><div class="field-lbl">Emoji</div>' +
      '<input class="form-in" type="text" id="cat-emoji" placeholder="🏃" maxlength="8" style="font-size:24px;text-align:center;" value="' + esc(cat ? cat.emoji : '') + '"></div>' +
    '<div class="field"><div class="field-lbl">Kleur</div><div class="color-grid">' +
      CAT_COLORS.map(function (col) {
        return '<div class="color-swatch' + (col === selColor ? ' sel' : '') + '" style="background:' + col + '" data-color="' + col + '"></div>';
      }).join('') + '</div></div>' +
    '<div class="form-err" id="form-err" role="alert"></div>' +
    '<button class="btn-primary" id="save-cat-btn">Opslaan</button>' +
    (cat ? '<button class="btn-danger" id="del-btn">Verwijderen</button>' +
      '<p class="hint">Oude transacties houden deze categorie. Je kunt ze alleen niet meer kiezen.</p>' : '');

  document.getElementById('back-btn').addEventListener('click', openCatsSettings);
  document.querySelectorAll('.color-swatch').forEach(function (sw) {
    sw.addEventListener('click', function () {
      selColor = sw.dataset.color;
      document.querySelectorAll('.color-swatch').forEach(function (s) { s.classList.toggle('sel', s === sw); });
    });
  });
  document.getElementById('save-cat-btn').addEventListener('click', async function () {
    var label = document.getElementById('cat-label').value.trim();
    var emoji = document.getElementById('cat-emoji').value.trim();
    var taken = getActiveCatList().some(function (c) { return c.label.toLowerCase() === label.toLowerCase() && (!cat || c.id !== cat.id); });
    if (!label || !emoji || taken) {
      document.getElementById('form-err').textContent = taken ? 'Deze categorie bestaat al.' : 'Vul een naam en een emoji in.';
      return;
    }
    var rec = { label: label, emoji: emoji, color: selColor };
    if (cat) rec.id = cat.dbId;
    await putRecord('categories', rec);
    await loadState(); await render(); openCatsSettings();
  });
  _wireDelete('del-btn', async function () {
    var data = await readAllData();
    var used = data.transactions.concat(data.recurring).some(function (t) { return t.cat === cat.id; }) ||
               data.goals.some(function (g) { return g.catId === cat.id; });
    // In gebruik? Dan archiveren, zodat oude cijfers blijven kloppen.
    if (used) await putRecord('categories', { id: cat.dbId, label: cat.label, emoji: cat.emoji, color: cat.color, archived: true });
    else await delRecord('categories', cat.dbId);
    await loadState(); await render(); openCatsSettings();
  });
}

// ── Accounts settings ─────────────────────────────────────────────────────────
async function openAccountsSettings() {
  var allTx = await getAllTxs();
  var accs  = _accounts.slice();
  _renderList('Rekeningen', accs.map(function (a) {
    var known = hasKnownBalance(a);
    var bal   = calcAccountBalance(a, allTx, todayISO());
    return { label: esc(a.name), sub: a.type === 'zicht' ? 'Zichtrekening' : 'Spaarrekening',
             right: '<span style="font-weight:700;font-size:15px;white-space:nowrap;color:' +
               (!known ? 'var(--accent)' : bal >= 0 ? '#22C55E' : 'var(--danger)') + '">' + (known ? eur(bal) : 'Saldo instellen') + '</span>' };
  }), 'Geen rekeningen gevonden.', '+ Spaarrekening toevoegen',
  function (i) { openAccountForm(accs[i], true); }, function () { openAccountForm(null, true); });
}

async function openAccountForm(acc, fromSettings) {
  var allTx = await getAllTxs();
  var today = todayISO();
  var known = acc && hasKnownBalance(acc);
  var bal   = acc ? calcAccountBalance(acc, allTx, today) : 0;
  var canBook = known && acc.type === 'zicht';

  document.getElementById('mcontent').innerHTML =
    (fromSettings ? _backBtn() : '') +
    '<h2 class="mtitle">' + (acc ? esc(acc.name) : 'Spaarrekening toevoegen') + '</h2>' +
    (known ? '<p class="hint" style="margin:-12px 0 16px;">Volgens Prospero: <strong>' + eur(bal) + '</strong></p>' : '') +
    '<div class="field"><div class="field-lbl">Naam</div>' +
      '<input class="form-in" type="text" id="acc-name" placeholder="Bijv. spaarboekje" maxlength="40" value="' + esc(acc ? acc.name : '') + '"></div>' +
    '<div class="field"><div class="field-lbl">Saldo bij je bank vandaag (€)</div>' +
      '<input class="form-in" type="number" id="acc-balance" step="0.01" placeholder="0,00" value="' + (known ? bal : '') + '"></div>' +
    '<div class="form-err" id="form-err" role="alert"></div>' +
    '<button class="btn-primary" id="save-acc-btn">Opslaan</button>' +
    (canBook ? '<button class="btn-ghost" id="book-diff-btn" hidden></button>' : '') +
    (acc ? '<p class="hint" id="acc-hint">' + (known
        ? 'Kijk in je bankapp en vul het echte saldo in. Zo zie je of je iets vergeten bent.'
        : 'Vul in wat er nu op je rekening staat. Je vroegere uitgaven in Prospero blijven kloppen.') + '</p>' : '') +
    (acc && acc.type === 'spaar' ? '<button class="btn-danger" id="del-btn">Verwijderen</button>' : '');

  var balIn = document.getElementById('acc-balance');
  function diff() { var v = parseAmount(balIn.value); return isNaN(v) ? 0 : round2(v - bal); }
  async function done() {
    await loadState(); await render();
    if (fromSettings) openAccountsSettings(); else closeModal();
  }

  if (fromSettings) document.getElementById('back-btn').addEventListener('click', openAccountsSettings);

  if (canBook) balIn.addEventListener('input', function () {
    var d = diff(), btn = document.getElementById('book-diff-btn');
    btn.hidden = !d;
    btn.textContent = 'Verschil van ' + eur(Math.abs(d)) + ' boeken als ' + (d < 0 ? 'uitgave' : 'inkomst');
    document.getElementById('acc-hint').textContent = d
      ? 'Er is ' + eur(Math.abs(d)) + ' verschil. "Opslaan" past alleen je saldo aan. Boeken telt het mee in deze maand.'
      : 'Je saldo klopt met Prospero.';
  });

  document.getElementById('save-acc-btn').addEventListener('click', async function () {
    var name = document.getElementById('acc-name').value.trim();
    var real = parseAmount(balIn.value);
    if (!name || (isNaN(real) && balIn.value !== '')) { document.getElementById('form-err').textContent = 'Vul een naam en een geldig saldo in.'; return; }
    var rec = Object.assign({ type: 'spaar', startBalance: 0 }, acc, { name: name });
    if (!isNaN(real)) { rec.startBalance = startBalanceFor(rec, acc ? allTx : [], real, today); rec.balanceSet = true; }
    await putRecord('accounts', rec);
    await done();
  });

  if (canBook) document.getElementById('book-diff-btn').addEventListener('click', async function () {
    var d = diff();
    if (!d) return;
    this.disabled = true;
    await addTx({ amount: Math.abs(d), type: d < 0 ? 'expense' : 'income', cat: d < 0 ? 'overig' : 'inkomst', date: today,
                  ym: today.slice(0, 7), desc: 'Saldocorrectie', ts: Date.now(), tags: [], correction: true });
    await done();
  });

  _wireDelete('del-btn', async function () {
    if (Math.abs(bal) > 0.004) {
      document.getElementById('form-err').textContent = 'Schrijf eerst het saldo (' + eur(bal) + ') over naar een andere rekening.';
      document.getElementById('del-btn').disabled = false;
      return;
    }
    await delRecord('accounts', acc.id);
    await done();
  });
  showModal();
}

// ── Recurring payments ────────────────────────────────────────────────────────
async function openRecurringSettings() {
  var items = await getAllRecords('recurring');
  _renderList('Domicilieringen', items.map(function (r) {
    var isInc = r.type === 'income';
    var c     = isInc ? { emoji: '💰', label: 'Inkomst' } : catById(r.cat);
    return { label: esc(c.emoji) + ' ' + esc(r.desc || c.label), sub: (isInc ? '+' : '-') + eur(r.amount) + ' · dag ' + r.dayOfMonth + ' van de maand' };
  }), 'Geen vaste betalingen.', '+ Vaste betaling toevoegen',
  function (i) { openRecurringForm(items[i]); }, function () { openRecurringForm(null); });
}

function openRecurringForm(item) {
  var r = Object.assign({ type: 'expense', amount: '', cat: null, desc: '', dayOfMonth: '1' }, item);
  var start = null; // null = zelf laten bepalen op basis van de dag

  function build() {
    var isInc = r.type === 'income';
    document.getElementById('mcontent').innerHTML =
      _backBtn() +
      '<h2 class="mtitle">Vaste betaling ' + (item ? 'bewerken' : 'toevoegen') + '</h2>' +
      '<div class="type-toggle">' +
        '<button class="' + (isInc ? '' : 'active') + '" id="rec-type-exp" type="button">Uitgave</button>' +
        '<button class="' + (isInc ? 'active' : '') + '" id="rec-type-inc" type="button">Inkomst</button>' +
      '</div>' +
      '<div class="amt-wrap" id="amtwrap-rec"><span class="amt-sign">€</span>' +
        '<input id="rec-amount" type="number" inputmode="decimal" aria-label="Bedrag" placeholder="0,00" step="0.01" min="0" value="' + esc(r.amount) + '"></div>' +
      (isInc ? '' : '<div class="field-lbl">Categorie</div><div class="cat-grid" id="cg-rec">' + _catButtons(r.cat) + '</div>') +
      '<div class="field"><div class="field-lbl">Omschrijving</div>' +
        '<input class="form-in" type="text" id="rec-desc" placeholder="' + (isInc ? 'Bijv. loon' : 'Bijv. huur') + '" maxlength="80" value="' + esc(r.desc || '') + '"></div>' +
      '<div class="field"><div class="field-lbl">Dag van de maand (1–31)</div>' +
        '<input class="form-in" type="number" inputmode="numeric" id="rec-day" min="1" max="31" value="' + esc(r.dayOfMonth) + '">' +
        '<p class="hint">Heeft een maand minder dagen, dan telt de laatste dag.</p></div>' +
      (item ? '' : '<div class="field"><div class="field-lbl">Eerste keer boeken</div><select class="form-in" id="rec-start">' +
        '<option value="this">Deze maand</option><option value="next">Volgende maand</option></select></div>') +
      '<div class="form-err" id="form-err" role="alert"></div>' +
      '<button class="btn-primary" id="save-rec-btn">Opslaan</button>' +
      (item ? '<button class="btn-danger" id="del-btn">Verwijderen</button><p class="hint">Wat al geboekt is, blijft staan.</p>' : '');

    function read() {
      r.amount = document.getElementById('rec-amount').value;
      r.desc   = document.getElementById('rec-desc').value.trim();
      r.dayOfMonth = document.getElementById('rec-day').value;
    }
    function setType(t) { read(); r.type = t; build(); }

    document.getElementById('back-btn').addEventListener('click', openRecurringSettings);
    document.getElementById('rec-type-exp').addEventListener('click', function () { setType('expense'); });
    document.getElementById('rec-type-inc').addEventListener('click', function () { setType('income'); });
    _wireCatGrid('cg-rec', function (cat) { r.cat = cat; });

    var startEl = document.getElementById('rec-start');
    if (startEl) {
      // Dag al voorbij? Dan heb je hem deze maand wellicht zelf al ingegeven.
      var auto = function () {
        startEl.value = start || (Number(document.getElementById('rec-day').value) < Number(todayISO().slice(8)) ? 'next' : 'this');
      };
      auto();
      document.getElementById('rec-day').addEventListener('input', auto);
      startEl.addEventListener('change', function () { start = startEl.value; });
    }

    document.getElementById('save-rec-btn').addEventListener('click', async function () {
      read();
      var amount = parseAmount(r.amount), day = Number(r.dayOfMonth), err = '';
      if (!(amount > 0)) err = 'Vul een bedrag in.';
      else if (r.type === 'expense' && !r.cat) err = 'Kies een categorie.';
      else if (!(day >= 1 && day <= 31 && day % 1 === 0)) err = 'Kies een dag van 1 tot 31.';
      if (err) { document.getElementById('form-err').textContent = err; return; }
      this.disabled = true;
      var rec = Object.assign({}, r, { amount: amount, dayOfMonth: day, cat: r.type === 'income' ? 'inkomst' : r.cat });
      if (!item) rec.lastProcessedYM = startEl.value === 'next' ? todayISO().slice(0, 7) : null;
      await putRecord('recurring', rec);
      await processRecurring();
      await render();
      openRecurringSettings();
    });
    _wireDelete('del-btn', async function () { await delRecord('recurring', item.id); openRecurringSettings(); });
  }
  build();
  if (r.cat === 'inkomst') r.cat = null;
}

// ── Helper: back button HTML ──────────────────────────────────────────────────
function _backBtn() {
  return '<button class="btn-ghost" id="back-btn" type="button" style="width:auto;padding:8px 14px;margin:0 0 16px;">← Terug</button>';
}

// ── What's new dialog ─────────────────────────────────────────────────────────
function openWhatsNew(version, items) {
  document.getElementById('mcontent').innerHTML =
    '<h2 class="mtitle">Nieuw in versie ' + esc(version) + '</h2>' +
    '<ul class="upd-list">' + items.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' +
    '<button class="btn-primary" id="whats-new-ok">Top, begrepen!</button>';
  document.getElementById('whats-new-ok').addEventListener('click', closeModal);
  showModal();
}

// ── Swipe-to-dismiss ──────────────────────────────────────────────────────────
(function () {
  var startY = 0;
  var startScroll = 0;
  var active = false;

  function getEls() {
    return {
      sh: document.getElementById('msheet'),
      ov: document.getElementById('moverlay')
    };
  }

  document.addEventListener('touchstart', function (e) {
    var els = getEls();
    if (!els.sh || !els.ov || els.ov.hidden || _modalLocked) return;
    if (!els.sh.contains(e.target)) return;
    startY = e.touches[0].clientY;
    startScroll = els.sh.scrollTop;
    active = true;
  }, { passive: true });

  document.addEventListener('touchmove', function (e) {
    if (!active) return;
    var els = getEls();
    if (!els.sh || !els.ov) return;
    var dy = e.touches[0].clientY - startY;
    if (dy > 0 && startScroll === 0) {
      els.sh.style.transition = 'none';
      els.sh.style.transform  = 'translateY(' + dy + 'px)';
      els.ov.style.transition = 'none';
      els.ov.style.opacity    = String(Math.max(0, 1 - dy / 300));
    }
  }, { passive: true });

  document.addEventListener('touchend', function (e) {
    if (!active) return;
    active = false;
    var els = getEls();
    if (!els.sh || !els.ov) return;
    var dy = e.changedTouches[0].clientY - startY;
    if (dy > 100 && startScroll === 0) {
      closeModal();
    } else {
      els.sh.style.transition = 'transform .3s cubic-bezier(.32,.72,0,1)';
      els.sh.style.transform  = 'translateY(0)';
      els.ov.style.transition = 'opacity .25s';
      els.ov.style.opacity    = '1';
    }
  }, { passive: true });
})();
