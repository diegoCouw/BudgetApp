// Bouwt pwa/ naar dist/: zet de volledige versie in de app en maakt version.json en precache.json.
// Gebruik: npm run build
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
// Deze drie gaan altijd rechtstreeks via het netwerk en horen dus niet in de precache
const NOT_PRECACHED = ['sw.js', 'version.json', 'precache.json'];

// "## [x.y.z] - JJJJ-MM-DD" met lijstregels. Wat onder "### Technisch" staat, ziet de gebruiker niet.
function parseChangelog(text) {
  const entries = [];
  let entry = null, hidden = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^## /.test(line)) {
      const m = /^## \[(\d+\.\d+\.\d+)\] - (\d{4}-\d{2}-\d{2})\s*$/.exec(line);
      entry = m && !isNaN(Date.parse(m[2])) ? { version: m[1], date: m[2], changes: [] } : null;
      hidden = false;
      if (entry) entries.push(entry);
    } else if (/^### /.test(line)) {
      hidden = /^### Technisch/i.test(line);
    } else if (entry && !hidden && /^[-*] /.test(line)) {
      entry.changes.push(line.slice(2).replace(/\*\*|`/g, '').trim());
    } else if (entry && !hidden && entry.changes.length && /^\s{2,}\S/.test(line)) {
      entry.changes[entry.changes.length - 1] += ' ' + line.trim();
    }
  }
  return entries;
}

function listFiles(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    if (e.name.startsWith('.')) return [];
    const full = path.join(dir, e.name);
    return e.isDirectory() ? listFiles(full, base) : [path.relative(base, full).split(path.sep).join('/')];
  }).sort();
}

const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');

function build({ src, out, version, commit, changelog, builtAt = new Date().toISOString() }) {
  if (!/^\d+\.\d+\.\d+$/.test(version || '')) throw new Error(`"version" in package.json is geen MAJOR.MINOR.PATCH: ${version}`);
  if (!/^[0-9a-f]{7}$/.test(commit || '')) throw new Error(`Ongeldige commit-hash: ${commit}`);
  const entries = parseChangelog(changelog);
  const current = entries.find(e => e.version === version);
  if (!current || !current.changes.length) {
    throw new Error(`CHANGELOG.md mist versie ${version}. Voeg "## [${version}] - JJJJ-MM-DD" toe met minstens één regel "- ...".`);
  }

  const full = `${version}+${commit}`;
  fs.rmSync(out, { recursive: true, force: true });
  fs.cpSync(src, out, { recursive: true });
  fs.writeFileSync(path.join(out, 'js', 'version.js'),
    '// Gemaakt door scripts/build.js — niet zelf aanpassen\n' +
    `var APP_VERSION = ${JSON.stringify(full)};\nvar APP_CHANGELOG = ${JSON.stringify(entries)};\n`);

  // Kenmerk om te kunnen nagaan dat index.html en de scripts van dezelfde versie zijn
  const indexPath = path.join(out, 'index.html');
  const html = fs.readFileSync(indexPath, 'utf8');
  if (!html.includes('<html lang="nl">')) throw new Error('index.html: <html lang="nl"> niet gevonden');
  fs.writeFileSync(indexPath, html.replace('<html lang="nl">', `<html lang="nl" data-version="${full}">`));

  const files = listFiles(out).filter(f => !NOT_PRECACHED.includes(f))
    .map(url => ({ url, hash: sha256(fs.readFileSync(path.join(out, url))) }));
  fs.writeFileSync(path.join(out, 'precache.json'), JSON.stringify({ version: full, files }, null, 2) + '\n');
  fs.writeFileSync(path.join(out, 'version.json'), JSON.stringify({ version: full, builtAt, changelog: entries }, null, 2) + '\n');
  return { version: full, files: files.length };
}

if (require.main === module) {
  try {
    const commit = (process.env.GITHUB_SHA || execSync('git rev-parse HEAD', { cwd: ROOT }).toString()).trim().slice(0, 7);
    const r = build({ src: path.join(ROOT, 'pwa'), out: path.join(ROOT, 'dist'), commit,
      version: JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version,
      changelog: fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8') });
    console.log(`Prospero ${r.version} gebouwd: ${r.files} bestanden`);
  } catch (e) {
    console.error('BUILD MISLUKT: ' + e.message);
    process.exit(1);
  }
}

module.exports = { build, parseChangelog };
