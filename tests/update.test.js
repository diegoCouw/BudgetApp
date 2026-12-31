'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { parseVersion, compareVersions, changesSince } = require('../pwa/js/logic.js');
const { build, parseChangelog } = require('../scripts/build.js');

const ROOT = path.join(__dirname, '..');

// ── Versies vergelijken ──────────────────────────────────────────────────────

test('parseVersion leest nummers en commit en weigert onzin', () => {
  expect(parseVersion('1.2.3+abc1234')).toEqual({ nums: [1, 2, 3], commit: 'abc1234' });
  expect(parseVersion('1.2.3').commit).toBe('');
  ['', null, '1.2', 'v1.2.3', '1.2.3+<b>'].forEach(v => expect(parseVersion(v)).toBeNull());
});

test('compareVersions vergelijkt als getal en negeert de commit', () => {
  expect(compareVersions('1.10.0', '1.9.9')).toBeGreaterThan(0);
  expect(compareVersions('2.0.0+aaa', '2.0.0+bbb')).toBe(0);
  expect(compareVersions('1.0.0', '1.0.1')).toBeLessThan(0);
});

test('changesSince geeft alles na de huidige versie, nieuwste eerst', () => {
  const log = ['1.0.0', '1.2.0', '1.10.0', '1.1.0'].map(version => ({ version, changes: ['x'] }));
  expect(changesSince(log, '1.1.0+abc').map(c => c.version)).toEqual(['1.10.0', '1.2.0']);
  expect(changesSince(log, '1.10.0+zzz')).toEqual([]);
});

// ── Changelog ────────────────────────────────────────────────────────────────

test('parseChangelog leest versies, slaat Technisch en andere koppen over', () => {
  const log = parseChangelog('# Log\n## [2.0.0] - 2026-12-31\n\n- **Nieuw** `ding`\n- lang\n  vervolg\n### Technisch\n- geheim\n## [develop] — oud\n- nee\n## [1.0.0] - 2026-13-45\n- nee\n## [0.9.0] - 2026-01-01\r\n### Nieuw\n- ja\n');
  expect(log).toEqual([
    { version: '2.0.0', date: '2026-12-31', changes: ['Nieuw ding', 'lang vervolg'] },
    { version: '0.9.0', date: '2026-01-01', changes: ['ja'] },
  ]);
});

test('CHANGELOG.md bevat de huidige versie uit package.json', () => {
  const version = require('../package.json').version;
  const entry = parseChangelog(fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8')).find(e => e.version === version);
  expect(entry && entry.changes.length).toBeGreaterThan(0);
});

// ── Build ────────────────────────────────────────────────────────────────────

describe('build', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prospero-'));
  const opts = { src: path.join(ROOT, 'pwa'), out: path.join(dir, 'dist'), version: '3.1.4', commit: 'abc1234', changelog: '## [3.1.4] - 2027-01-01\n- Iets nieuws\n' };
  const json = f => JSON.parse(fs.readFileSync(path.join(opts.out, f), 'utf8'));

  test('zet de volledige versie in app, version.json en precache.json', () => {
    build(opts);
    expect(fs.readFileSync(path.join(opts.out, 'js/version.js'), 'utf8')).toContain('"3.1.4+abc1234"');
    expect(json('version.json')).toMatchObject({ version: '3.1.4+abc1234', changelog: [{ version: '3.1.4', date: '2027-01-01', changes: ['Iets nieuws'] }] });
    expect(isNaN(Date.parse(json('version.json').builtAt))).toBe(false);
    expect(json('precache.json').version).toBe('3.1.4+abc1234');
  });

  test('precache.json bevat elk bestand met de juiste hash, zonder de drie netwerkbestanden', () => {
    build(opts);
    const files = json('precache.json').files;
    const urls = files.map(f => f.url);
    expect(urls).toEqual(expect.arrayContaining(['index.html', 'manifest.json', 'css/app.css', 'js/app.js', 'js/version.js', 'icons/icon-180.png']));
    ['sw.js', 'version.json', 'precache.json'].forEach(f => expect(urls).not.toContain(f));
    files.forEach(f => expect(crypto.createHash('sha256').update(fs.readFileSync(path.join(opts.out, f.url))).digest('hex')).toBe(f.hash));
    const html = fs.readFileSync(path.join(opts.out, 'index.html'), 'utf8');
    [...html.matchAll(/(?:src|href)="((?!https?:)[^"#]+)"/g)].forEach(m => expect(urls).toContain(m[1]));
  });

  test('faalt als de versie in de changelog ontbreekt of ongeldig is', () => {
    expect(() => build({ ...opts, version: '3.2.0' })).toThrow('CHANGELOG.md mist versie 3.2.0');
    expect(() => build({ ...opts, changelog: '## [3.1.4] - 2027-01-01\n### Technisch\n- x\n' })).toThrow('CHANGELOG.md mist');
    expect(() => build({ ...opts, version: '3.1' })).toThrow('MAJOR.MINOR.PATCH');
  });
});
