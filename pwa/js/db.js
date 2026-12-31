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

// ── Generic CRUD ────────────────────────────────────────────────────────────
function getAllRecords(storeName) {
  return new Promise(function (res, rej) {
    var r = _db.transaction(storeName, 'readonly').objectStore(storeName).getAll();
    r.onsuccess = function () { res(r.result); };
    r.onerror   = function (e) { rej(e.target.error); };
  });
}

function addRecord(storeName, data) {
  return new Promise(function (res, rej) {
    var r = _db.transaction(storeName, 'readwrite').objectStore(storeName).add(data);
    r.onsuccess = function () { res(r.result); };
    r.onerror   = function (e) { rej(e.target.error); };
  });
}

function putRecord(storeName, data) {
  return new Promise(function (res, rej) {
    var r = _db.transaction(storeName, 'readwrite').objectStore(storeName).put(data);
    r.onsuccess = function () { res(r.result); };
    r.onerror   = function (e) { rej(e.target.error); };
  });
}

function delRecord(storeName, id) {
  return new Promise(function (res, rej) {
    var r = _db.transaction(storeName, 'readwrite').objectStore(storeName).delete(id);
    r.onsuccess = function () { res(); };
    r.onerror   = function (e) { rej(e.target.error); };
  });
}

// ── Transactions ────────────────────────────────────────────────────────────
function getTxsByYM(y, m) {
  var ym = ymKey(y, m);
  return new Promise(function (res, rej) {
    var r = _db.transaction('txs', 'readonly')
               .objectStore('txs').index('ym').getAll(ym);
    r.onsuccess = function () { res(r.result); };
    r.onerror   = function (e) { rej(e.target.error); };
  });
}

function getAllTxs() {
  return new Promise(function (res, rej) {
    var r = _db.transaction('txs', 'readonly').objectStore('txs').getAll();
    r.onsuccess = function () { res(r.result); };
    r.onerror   = function (e) { rej(e.target.error); };
  });
}

function getTxsByDateRange(from, to) {
  return new Promise(function (res, rej) {
    var r = _db.transaction('txs', 'readonly').objectStore('txs').getAll();
    r.onsuccess = function () {
      res(r.result.filter(function (t) { return t.date >= from && t.date <= to; }));
    };
    r.onerror = function (e) { rej(e.target.error); };
  });
}

function addTx(data) {
  return new Promise(function (res, rej) {
    var r = _db.transaction('txs', 'readwrite').objectStore('txs').add(data);
    r.onsuccess = function () { res(r.result); };
    r.onerror   = function (e) { rej(e.target.error); };
  });
}

function delTx(id) {
  return new Promise(function (res, rej) {
    var r = _db.transaction('txs', 'readwrite').objectStore('txs').delete(id);
    r.onsuccess = function () { res(); };
    r.onerror   = function (e) { rej(e.target.error); };
  });
}

function updateTx(id, data) {
  return new Promise(function (res, rej) {
    var rec = Object.assign({}, data, { id: id });
    var r = _db.transaction('txs', 'readwrite').objectStore('txs').put(rec);
    r.onsuccess = function () { res(); };
    r.onerror   = function (e) { rej(e.target.error); };
  });
}

function clearAllTxs() {
  return new Promise(function (res, rej) {
    var r = _db.transaction('txs', 'readwrite').objectStore('txs').clear();
    r.onsuccess = function () { res(); };
    r.onerror   = function (e) { rej(e.target.error); };
  });
}

// ── Alles in één keer (back-up, import, domicilieringen) ─────────────────────
var DATA_STORES = { transactions: 'txs', categories: 'categories', accounts: 'accounts',
                    recurring: 'recurring', goals: 'goals' };

async function readAllData() {
  var out = {};
  for (var key in DATA_STORES) out[key] = await getAllRecords(DATA_STORES[key]);
  return out;
}

// Eén transactie: mislukt er iets, dan blijft de bestaande data volledig staan.
function replaceAllData(data) {
  return new Promise(function (res, rej) {
    var keys = Object.keys(DATA_STORES);
    var tx   = _db.transaction(keys.map(function (k) { return DATA_STORES[k]; }), 'readwrite');
    tx.oncomplete = function () { res(); };
    tx.onerror    = function (e) { rej(e.target.error); };
    tx.onabort    = function () { rej(tx.error || new Error('Opslaan afgebroken')); };
    try {
      keys.forEach(function (k) {
        var store = tx.objectStore(DATA_STORES[k]);
        store.clear();
        data[k].forEach(function (rec) { store.put(rec); });
      });
    } catch (e) { tx.abort(); }
  });
}

// Boekingen en "laatst verwerkt" samen opslaan, zodat er nooit dubbel geboekt wordt.
function bookRecurring(item, txs) {
  return new Promise(function (res, rej) {
    var tx = _db.transaction(['txs', 'recurring'], 'readwrite');
    txs.forEach(function (t) { tx.objectStore('txs').add(t); });
    tx.objectStore('recurring').put(item);
    tx.oncomplete = function () { res(); };
    tx.onerror    = function (e) { rej(e.target.error); };
  });
}

// Node.js / Jest exports — no effect in browser (module is undefined there)
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    openDB, getAllRecords, addRecord, putRecord, delRecord,
    getTxsByYM, getAllTxs, getTxsByDateRange,
    addTx, updateTx, delTx, clearAllTxs,
    readAllData, replaceAllData, bookRecurring,
  };
}
