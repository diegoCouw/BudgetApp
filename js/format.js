var CATS = [
  { id: 'boodschappen',  label: 'Boodschappen',  emoji: '🛒', color: '#0D9488' },
  { id: 'restaurant',    label: 'Uit eten',       emoji: '🍽️', color: '#F59E0B' },
  { id: 'transport',     label: 'Transport',      emoji: '🚗', color: '#3B82F6' },
  { id: 'wonen',         label: 'Wonen',          emoji: '🏠', color: '#8B5CF6' },
  { id: 'kleding',       label: 'Kleding',        emoji: '👕', color: '#EC4899' },
  { id: 'entertainment', label: 'Entertainment',  emoji: '🎬', color: '#F97316' },
  { id: 'gezondheid',    label: 'Gezondheid',     emoji: '💊', color: '#10B981' },
  { id: 'overig',        label: 'Overig',         emoji: '📦', color: '#94A3B8' },
];

var CMAP = (function () {
  var m = {};
  CATS.forEach(function (c) { m[c.id] = c; });
  return m;
})();

// User-defined categories, loaded from IndexedDB at startup by app.js
// Each entry: { id: 'u_N', dbId: N, label, emoji, color, archived }
var _userCats = [];

function getCatList() {
  return CATS.concat(_userCats);
}

// Voor keuzelijsten: gearchiveerde categorieën blijven enkel zichtbaar in oude transacties
function getActiveCatList() {
  return getCatList().filter(function (c) { return !c.archived; });
}

function getCatMap() {
  var m = {};
  getCatList().forEach(function (c) { m[c.id] = c; });
  return m;
}

function catById(id) {
  return getCatMap()[id] || CMAP['overig'];
}

// Totaal per categorie, grootste eerst. Onbekende categorieën tellen mee bij Overig,
// zodat de verdeling altijd optelt tot het totaal.
function totalsByCat(expenses) {
  var m = {};
  expenses.forEach(function (t) {
    var id = catById(t.cat).id;
    m[id] = (m[id] || 0) + Math.round(t.amount * 100); // in centen
  });
  return getCatList()
    .filter(function (c) { return m[c.id]; })
    .map(function (c) { return Object.assign({}, c, { amount: m[c.id] / 100 }); })
    .sort(function (a, b) { return b.amount - a.amount; });
}

// Fixed palette for user category colors
var CAT_COLORS = [
  '#EF4444', '#F97316', '#F59E0B', '#22C55E',
  '#14B8A6', '#3B82F6', '#8B5CF6', '#EC4899',
  '#06B6D4', '#10B981', '#6366F1', '#6B7280',
];

var MNL = [
  'Januari', 'Februari', 'Maart', 'April', 'Mei', 'Juni',
  'Juli', 'Augustus', 'September', 'Oktober', 'November', 'December'
];

var _numFmt = new Intl.NumberFormat('nl-BE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function eur(n) {
  return (n < 0 ? '-' : '') + '€ ' + _numFmt.format(Math.abs(n));
}

function ymKey(y, m) {
  return y + '-' + String(m + 1).padStart(2, '0');
}

function todayISO() {
  var d = new Date();
  return d.getFullYear() + '-' +
    String(d.getMonth() + 1).padStart(2, '0') + '-' +
    String(d.getDate()).padStart(2, '0');
}

function fmtDay(iso) {
  var parts = iso.split('-').map(Number);
  return new Date(parts[0], parts[1] - 1, parts[2])
    .toLocaleDateString('nl-BE', { weekday: 'long', day: 'numeric', month: 'long' });
}

function fmtShort(iso) {
  var parts = iso.split('-').map(Number);
  return new Date(parts[0], parts[1] - 1, parts[2])
    .toLocaleDateString('nl-BE', { day: 'numeric', month: 'short', year: 'numeric' });
}

function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Node.js / Jest exports — no effect in browser (module is undefined there)
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { CATS, CMAP, _userCats: function() { return _userCats; },
    setUserCats: function (c) { _userCats = c; },
    getCatList, getActiveCatList, getCatMap, catById, totalsByCat, CAT_COLORS, MNL, eur, ymKey, todayISO, fmtDay, fmtShort, esc  };
}
