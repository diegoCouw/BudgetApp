// ── Updates: controleren, tonen en na bevestiging installeren ─────────────────
var swReg            = null;
var UPDATE_INTERVAL  = 3 * 60 * 60 * 1000;
var UPDATE_STALL_MS  = 30 * 1000;  // zo lang zonder voortgang = mislukt
var _update          = null;       // inhoud van version.json als die afwijkt van deze versie
var _checking        = null;
var _updateQueued    = false;      // venster tonen zodra de gebruiker klaar is

function _lsGet(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }
function _lsSet(k, v) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (_) {} }

function isDevVersion() { return /\+dev$/.test(APP_VERSION); }

async function registerSW() {
  if (!('serviceWorker' in navigator) || isDevVersion()) return;
  try { swReg = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }); }
  catch (e) { console.warn('Service worker registreren mislukt:', e); }
}

// ── Controleren ──────────────────────────────────────────────────────────────
// Geeft 'uptodate' | 'available' | 'offline' | 'error' | 'dev'
function checkForUpdate() {
  _checking = _checking || _doCheck().finally(function () { _checking = null; });
  return _checking;
}

async function _doCheck() {
  if (isDevVersion()) return 'dev';
  if (navigator.onLine === false) return 'offline';
  var abort = new AbortController();
  var timer = setTimeout(function () { abort.abort(); }, 15000);
  try {
    var res = await fetch('./version.json?t=' + Date.now(), { cache: 'no-store', signal: abort.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    var info = await res.json();
    if (!parseVersion(info.version) || !Array.isArray(info.changelog)) throw new Error('version.json is ongeldig');
    _lsSet('prospero_update_checked', String(Date.now()));
    _setUpdate(info.version === APP_VERSION ? null : info);
    return _update ? 'available' : 'uptodate';
  } catch (e) {
    console.info('Updatecontrole mislukt:', e.message);
    return navigator.onLine === false ? 'offline' : 'error';
  } finally {
    clearTimeout(timer);
  }
}

function _setUpdate(info) {
  _update = info;
  // Ook offline en na heropenen zichtbaar in Instellingen
  _lsSet('prospero_update', info ? JSON.stringify(info) : null);
  document.getElementById('settings-btn').classList.toggle('has-update', !!info);
}

async function autoCheck() {
  if (await checkForUpdate() !== 'available') return; // offline of mislukt: stil, later opnieuw
  if (_lsGet('prospero_update_later') === _update.version) return;
  _updateQueued = true;
  showQueuedUpdate();
}

// Wordt ook opgeroepen telkens een venster sluit
function showQueuedUpdate() {
  if (!_updateQueued || !_update || !_isIdle()) return;
  openUpdate();
}

function _isIdle() {
  var el = document.activeElement;
  return document.visibilityState === 'visible' && document.getElementById('moverlay').hidden &&
         !(el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName));
}

function initUpdates() {
  try {
    var saved = JSON.parse(_lsGet('prospero_update') || 'null');
    _setUpdate(saved && saved.version !== APP_VERSION ? saved : null);
  } catch (_) { _setUpdate(null); }

  if (_lsGet('prospero_just_updated') === APP_VERSION) toast('Bijgewerkt naar versie ' + APP_VERSION.split('+')[0]);
  _lsSet('prospero_just_updated', null);

  registerSW();
  autoCheck();
  window.addEventListener('online', autoCheck);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible') return;
    var age = Date.now() - Number(_lsGet('prospero_update_checked') || 0);
    if (age > UPDATE_INTERVAL || age < 0) autoCheck();
  });
  // Stond de gebruiker te typen toen de update gevonden werd: tonen zodra dat klaar is
  document.addEventListener('focusout', function () { setTimeout(showQueuedUpdate, 600); });
}

// ── Updatevenster ────────────────────────────────────────────────────────────
function openUpdate() {
  var info = _update;
  if (!info) return;
  _updateQueued = false;
  var changes = changesSince(info.changelog, APP_VERSION);
  var cmp     = compareVersions(info.version, APP_VERSION);

  document.getElementById('mcontent').innerHTML =
    '<h2 class="mtitle">Update beschikbaar</h2>' +
    '<div class="card" style="margin-bottom:16px;"><div style="padding:0 16px;">' +
      '<div class="settings-row"><span>Jouw versie</span><span id="upd-cur">' + esc(APP_VERSION) + '</span></div>' +
      '<div class="settings-row"><span>Nieuwe versie</span><span id="upd-new">' + esc(info.version) + '</span></div>' +
    '</div></div>' +
    '<div id="upd-changes">' + (changes.length
      ? changes.map(function (c) {
          return '<p class="field-lbl">Versie ' + esc(c.version) + '</p><ul class="upd-list">' +
            c.changes.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>';
        }).join('')
      : '<p class="hint" style="margin:0 0 16px;">' +
          (cmp < 0 ? 'Een eerdere versie wordt teruggezet.' : 'Kleine verbeteringen achter de schermen.') + '</p>') +
    '</div>' +
    '<div id="upd-status" role="status" aria-live="polite"></div>' +
    '<div class="btns-2"><button class="btn-ghost" id="upd-later" type="button">Later</button>' +
      '<button class="btn-primary" id="upd-now" type="button">Update nu</button></div>';

  // Wegtikken of wegvegen telt als "Later"
  setModalClose(function () { _lsSet('prospero_update_later', info.version); });
  document.getElementById('upd-later').addEventListener('click', closeModal);
  document.getElementById('upd-now').addEventListener('click', function () { _runUpdate(info); });
  showModal();
}

async function _runUpdate(info) {
  var now    = document.getElementById('upd-now');
  var later  = document.getElementById('upd-later');
  var status = document.getElementById('upd-status');
  now.disabled = later.disabled = true;
  lockModal(true);
  status.innerHTML = '<div class="upd-bar"><div id="upd-fill"></div></div><p class="hint" id="upd-text">Update voorbereiden…</p>';

  try {
    await _installVersion(info.version, function (done, total) {
      document.getElementById('upd-fill').style.width = (done / total * 100).toFixed(0) + '%';
      document.getElementById('upd-text').textContent = 'Downloaden: ' + done + ' van ' + total;
    });
    _lsSet('prospero_seen_version', info.version.split('+')[0]);
    _lsSet('prospero_just_updated', info.version);
    location.reload();
  } catch (e) {
    console.warn('Update mislukt:', e.message);
    lockModal(false);
    status.innerHTML = '<div class="update-feedback err" id="upd-error">' +
      (navigator.onLine === false ? 'Geen internet. ' : 'De update is niet gelukt. ') +
      'Je huidige versie blijft gewoon werken.</div>';
    now.disabled = later.disabled = false;
    now.textContent = 'Opnieuw proberen';
    // Misschien staat er intussen al een nieuwere versie klaar
    if (await checkForUpdate() === 'available' && _update.version !== info.version && document.getElementById('upd-now') === now) openUpdate();
  }
}

// Laat de service worker alles downloaden en controleren. Lukt pas als de verwijzing om is.
async function _installVersion(version, onProgress) {
  if (!('serviceWorker' in navigator)) return; // zonder service worker volstaat herladen
  var reg = swReg || await navigator.serviceWorker.getRegistration();
  if (!reg) return;
  // Is ook sw.js zelf gewijzigd, dan voert de nieuwe de update uit
  try { await reg.update(); } catch (_) {}
  if (reg.installing) await _waitForState(reg.installing, ['installed', 'activated', 'redundant'], 15000);
  var worker  = reg.waiting || reg.active;
  if (!worker) throw new Error('geen service worker');
  var waiting = worker === reg.waiting;

  await _askWorker(worker, version, onProgress);
  if (waiting) await _waitForState(worker, ['activated', 'redundant'], 5000);
}

function _waitForState(worker, states, ms) {
  return new Promise(function (resolve) {
    function check() { if (states.indexOf(worker.state) !== -1) { clearTimeout(t); resolve(); } }
    var t = setTimeout(resolve, ms);
    worker.addEventListener('statechange', check);
    check();
  });
}

function _askWorker(worker, version, onProgress) {
  return new Promise(function (resolve, reject) {
    var id      = Date.now() + '-' + Math.random();
    var channel = new MessageChannel();
    var over    = false, timer;

    // Na afloop telt geen enkel bericht meer, ook niet als het nog onderweg was
    function finish(fn, value) {
      if (over) return;
      over = true;
      clearTimeout(timer);
      channel.port1.onmessage = null;
      channel.port1.close();
      fn(value);
    }
    function arm() {
      clearTimeout(timer);
      timer = setTimeout(function () {
        worker.postMessage({ type: 'CANCEL_UPDATE', id: id });
        finish(reject, new Error('geen voortgang'));
      }, UPDATE_STALL_MS);
    }
    channel.port1.onmessage = function (e) {
      var m = e.data;
      if (over || !m || m.id !== id) return;
      if (m.type === 'PROGRESS') { arm(); onProgress(m.done, m.total); }
      else if (m.type === 'DONE') finish(resolve);
      else if (m.type === 'FAILED') finish(reject, new Error(m.reason));
    };
    arm();
    worker.postMessage({ type: 'APPLY_UPDATE', id: id, version: version }, [channel.port2]);
  });
}

// ── Wat is nieuw (eerste keer openen na de overstap van een versie vóór 2.0.0) ─
async function checkWhatsNew() {
  var cur  = APP_VERSION.split('+')[0];
  var seen = _lsGet('prospero_seen_version');
  if (isDevVersion() || seen === cur) return false;
  _lsSet('prospero_seen_version', cur);
  if (!seen && !(await getAllTxs()).length) return false; // nieuwe gebruiker
  // Wie al iets aan het invullen is, wordt niet onderbroken: dan volgt het bij de volgende start
  if (!document.getElementById('moverlay').hidden) { _lsSet('prospero_seen_version', seen || ''); return true; }
  var changes = seen ? changesSince(APP_CHANGELOG, seen) : APP_CHANGELOG.filter(function (c) { return c.version === cur; });
  if (!changes.length) return false;
  openWhatsNew(cur, changes.reduce(function (a, c) { return a.concat(c.changes); }, []));
  return true;
}
