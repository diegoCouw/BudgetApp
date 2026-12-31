var _db;

function openDB() {
  return new Promise(function (res, rej) {
    var r = indexedDB.open('budget_v1', 2);
    r.onupgradeneeded = function (e) {
      var db = e.target.result;
      if (e.oldVersion < 1) {
        var store = db.createObjectStore('txs', { keyPath: 'id', autoIncrement: true });
        store.createIndex('ym', 'ym', { unique: false });
      }
      if (e.oldVersion < 2) {
        db.createObjectStore('categories', { keyPath: 'id', autoIncrement: true });
        db.createObjectStore('accounts',   { keyPath: 'id', autoIncrement: true });
        db.createObjectStore('recurring',  { keyPath: 'id', autoIncrement: true });
        db.createObjectStore('goals',      { keyPath: 'id', autoIncrement: true });
      }
    };
    r.onsuccess = function (e) { _db = e.target.result; res(_db); };
    r.onerror   = function (e) { rej(e.target.error); };
  });
}

// ── Lezen en schrijven ──────────────────────────────────────────────────────
function _read(storeName, run) {
  return new Promise(function (res, rej) {
    var r = run(_db.transaction(storeName, 'readonly').objectStore(storeName));
    r.onsuccess = function () { res(r.result); };
    r.onerror   = function (e) { rej(e.target.error); };
  });
}

// Meldt pas succes als alles echt vastligt. Bij volle opslag slaagt een losse aanvraag soms nog,
// waarna de browser de hele transactie terugdraait: dat moet de gebruiker weten.
// `run(tx)` mag een functie teruggeven die achteraf het resultaat levert.
function _write(storeNames, run) {
  return new Promise(function (res, rej) {
    var tx = _db.transaction(storeNames, 'readwrite');
    var result;
    tx.oncomplete = function () { res(typeof result === 'function' ? result() : undefined); };
    tx.onerror    = function (e) { rej(e.target.error); };
    tx.onabort    = function () { rej(tx.error || new Error('Opslaan afgebroken')); };
    try { result = run(tx); }
    catch (e) { try { tx.abort(); } catch (_) {} rej(e); }
  });
}

function getAllRecords(storeName) {
  return _read(storeName, function (s) { return s.getAll(); });
}

function addRecord(storeName, data) {
  return _write(storeName, function (tx) {
    var r = tx.objectStore(storeName).add(data);
    return function () { return r.result; };
  });
}

function putRecord(storeName, data) {
  return _write(storeName, function (tx) {
    var r = tx.objectStore(storeName).put(data);
    return function () { return r.result; };
  });
}

function delRecord(storeName, id) {
  return _write(storeName, function (tx) { tx.objectStore(storeName).delete(id); });
}

// ── Transacties ─────────────────────────────────────────────────────────────
function getTxsByYM(y, m) {
  return _read('txs', function (s) { return s.index('ym').getAll(ymKey(y, m)); });
}

function getAllTxs() { return getAllRecords('txs'); }

function getTxsByDateRange(from, to) {
  return getAllTxs().then(function (all) {
    return all.filter(function (t) { return t.date >= from && t.date <= to; });
  });
}

function addTx(data) { return addRecord('txs', data); }

// Alles of niets: een opgesplitste uitgave kan nooit half bewaard zijn
function addTxs(list) {
  return _write('txs', function (tx) {
    var reqs = list.map(function (t) { return tx.objectStore('txs').add(t); });
    return function () { return reqs.map(function (r) { return r.result; }); };
  });
}

function delTx(id) { return delRecord('txs', id); }

function delTxs(ids) {
  return _write('txs', function (tx) { ids.forEach(function (id) { tx.objectStore('txs').delete(id); }); });
}

function updateTx(id, data) {
  return putRecord('txs', Object.assign({}, data, { id: id })).then(function () {});
}

function clearAllTxs() {
  return _write('txs', function (tx) { tx.objectStore('txs').clear(); });
}

// ── Alles in één keer (back-up en import) ───────────────────────────────────
var DATA_STORES = { transactions: 'txs', categories: 'categories', accounts: 'accounts',
                    recurring: 'recurring', goals: 'goals' };

// Eén transactie, zodat de back-up een momentopname is en geen mengeling
function readAllData() {
  return new Promise(function (res, rej) {
    var keys = Object.keys(DATA_STORES), out = {};
    var tx   = _db.transaction(keys.map(function (k) { return DATA_STORES[k]; }), 'readonly');
    keys.forEach(function (k) {
      var r = tx.objectStore(DATA_STORES[k]).getAll();
      r.onsuccess = function () { out[k] = r.result; };
    });
    tx.oncomplete = function () { res(out); };
    tx.onerror    = function (e) { rej(e.target.error); };
  });
}

// Mislukt er iets, dan blijft de bestaande data volledig staan.
function replaceAllData(data) {
  var keys = Object.keys(DATA_STORES);
  return _write(keys.map(function (k) { return DATA_STORES[k]; }), function (tx) {
    keys.forEach(function (k) {
      var store = tx.objectStore(DATA_STORES[k]);
      store.clear();
      data[k].forEach(function (rec) { store.put(rec); });
    });
  });
}

// ── Vaste betalingen boeken ─────────────────────────────────────────────────
// Leest de vaste betaling opnieuw binnen dezelfde transactie. De browser voert zulke transacties
// na elkaar uit, dus twee open vensters kunnen dezelfde periode nooit allebei boeken.
// Geeft het aantal nieuwe boekingen terug.
function bookRecurring(id, today) {
  return _write(['txs', 'recurring'], function (tx) {
    var txs = tx.objectStore('txs'), store = tx.objectStore('recurring'), booked = 0;
    store.get(id).onsuccess = function (e) {
      var item = e.target.result;
      var due  = item ? recurringDue(item, today) : [];
      if (!due.length) return;
      due.forEach(function (d) {
        // Extra zekerheid, bv. na een import: staat deze periode er al, dan niet nog eens boeken
        txs.index('ym').getAll(d.date.slice(0, 7)).onsuccess = function (ev) {
          var exists = ev.target.result.some(function (t) { return t.recurringId === id && t.recurringPeriod === d.period; });
          if (exists) return;
          txs.add(recurringTx(item, d, Date.now()));
          booked++;
        };
      });
      store.put(Object.assign({}, item, { lastDate: due[due.length - 1].date }));
    };
    return function () { return booked; };
  });
}

// ── Veiligheidskopie vóór een import ────────────────────────────────────────
// Aparte database: het schema van de gewone gegevens verandert niet.
function _safetyStore(mode, run) {
  return new Promise(function (res, rej) {
    var o = indexedDB.open('prospero_veiligheid', 1);
    o.onupgradeneeded = function () { o.result.createObjectStore('kopie'); };
    o.onerror   = function () { rej(o.error); };
    o.onsuccess = function () {
      var db = o.result, tx = db.transaction('kopie', mode), r = run(tx.objectStore('kopie'));
      tx.oncomplete = function () { db.close(); res(r.result); };
      tx.onabort = tx.onerror = function () { db.close(); rej(tx.error || new Error('Veiligheidskopie mislukt')); };
    };
  });
}
function saveSafetyCopy(backup) { return _safetyStore('readwrite', function (s) { return s.put(backup, 'laatste'); }); }
function loadSafetyCopy()       { return _safetyStore('readonly',  function (s) { return s.get('laatste'); }); }
function clearSafetyCopy()      { return _safetyStore('readwrite', function (s) { return s.delete('laatste'); }); }

// Node.js / Jest exports — no effect in browser (module is undefined there)
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    openDB, getAllRecords, addRecord, putRecord, delRecord,
    getTxsByYM, getAllTxs, getTxsByDateRange,
    addTx, addTxs, updateTx, delTx, delTxs, clearAllTxs,
    readAllData, replaceAllData, bookRecurring,
    saveSafetyCopy, loadSafetyCopy, clearSafetyCopy, _setDB: function (db) { _db = db; },
  };
}
