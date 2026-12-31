// Bewaakt de afspraken van dit project: lokaal, zonder server, zonder geheimen, met een geldige versie.
// Gebruik: npm run check
'use strict';

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { parseChangelog } = require('./build.js');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const errors = [];
const check = (ok, msg) => { if (!ok) errors.push(msg); };

const files = execSync('git ls-files --cached --others --exclude-standard', { cwd: ROOT }).toString().split('\n').filter(f => f && fs.existsSync(path.join(ROOT, f)));
const isText = f => !/\.(png|woff2|ico)$/.test(f);

// ── Geen geheimen ───────────────────────────────────────────────────────────
const SECRETS = [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\bAKIA[0-9A-Z]{16}\b/, /\bgh[pousr]_[A-Za-z0-9]{30,}\b/, /\bnpg_[A-Za-z0-9]{8,}\b/,
  /\bsk-[A-Za-z0-9_-]{30,}\b/, /postgres(ql)?:\/\/[^\s:]+:[^\s@]+@/, /AccountKey=[A-Za-z0-9+/=]{20,}/];
for (const f of files.filter(isText)) {
  const text = read(f);
  SECRETS.forEach(re => check(!re.test(text), `${f}: lijkt een geheime sleutel te bevatten (${re})`));
}
check(!files.some(f => /(^|\/)\.env|appsettings|\.pem$|\.pfx$/.test(f)), 'Er staat een configuratie- of sleutelbestand in de repository');
check(!files.some(f => /prospero-(backup|\d{4}).*\.(json|csv)$/.test(f)), 'Er staat een persoonlijke back-up of export in de repository');

// ── De app praat met niemand ────────────────────────────────────────────────
for (const f of files.filter(f => f.startsWith('pwa/') && isText(f) && !f.startsWith('pwa/fonts/'))) {
  const text = read(f);
  const urls = (text.match(/(?:https?:)?\/\/[a-z0-9-]+\.[a-z0-9.-]+/gi) || []).filter(u => !/www\.w3\.org/.test(u));
  check(!urls.length, `${f}: verwijst naar een externe server: ${urls.join(', ')}`);
  check(!/\beval\(|new Function\(|document\.write|XMLHttpRequest|sendBeacon|WebSocket|EventSource/.test(text), `${f}: bevat verboden code`);
}
const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(read('pwa/index.html'));
check(csp && /default-src 'none'/.test(csp[1]) && /script-src 'self';/.test(csp[1]) && /connect-src 'self'/.test(csp[1]), 'index.html: Content-Security-Policy ontbreekt of is versoepeld');

// ── De verwijderde server en bankkoppeling komen niet terug ─────────────────
check(!files.some(f => /^app\/|\.cs(proj)?$|Dockerfile|deploy-backend|daily-sync/.test(f)), 'Er staat opnieuw backend- of bankcode in de repository');

for (const f of files.filter(f => /^(pwa|\.github)\/.*\.(js|html|ya?ml)$/.test(f))) {
  check(!/daily-sync|bank\/sync|enablebanking|prospero_jwt|^\s*-?\s*schedule:|cron:/im.test(read(f)), `${f}: bevat opnieuw banksync of een automatische planning`);
}

// ── Versie en gegevensbestanden ─────────────────────────────────────────────
const pkg = JSON.parse(read('package.json'));
const lock = JSON.parse(read('package-lock.json'));
check(/^\d+\.\d+\.\d+$/.test(pkg.version), 'package.json: ongeldige versie');
check(lock.version === pkg.version && lock.packages[''].version === pkg.version, 'package-lock.json heeft een andere versie dan package.json');
check(!pkg.dependencies, 'De app hoort geen externe pakketten nodig te hebben ("dependencies" moet leeg zijn)');
const log = parseChangelog(read('CHANGELOG.md'));
check(log[0] && log[0].version === pkg.version, `CHANGELOG.md: de bovenste versie moet ${pkg.version} zijn`);
check(/\+dev'/.test(read('pwa/js/version.js')), 'pwa/js/version.js moet de placeholder bevatten; de build vult de versie in');

const manifest = JSON.parse(read('pwa/manifest.json'));
check(manifest.name === 'Prospero' && manifest.display === 'standalone' && manifest.start_url && manifest.scope, 'manifest.json is onvolledig');
for (const icon of manifest.icons) {
  const f = path.join(ROOT, 'pwa', icon.src);
  if (!fs.existsSync(f)) { errors.push(`manifest.json: ${icon.src} ontbreekt`); continue; }
  if (icon.type === 'image/png') {
    const png = fs.readFileSync(f);
    check(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}` === icon.sizes, `${icon.src}: afmeting klopt niet met manifest.json`);
  }
}
const html = read('pwa/index.html');
for (const m of html.matchAll(/(?:src|href)="([^"#]+)"/g)) check(fs.existsSync(path.join(ROOT, 'pwa', m[1])), `index.html: ${m[1]} bestaat niet`);

if (errors.length) {
  console.error('REPOSITORYCONTROLE MISLUKT\n' + errors.map(e => ' - ' + e).join('\n'));
  process.exit(1);
}
console.log(`Repositorycontrole in orde: ${files.length} bestanden, versie ${pkg.version}`);
