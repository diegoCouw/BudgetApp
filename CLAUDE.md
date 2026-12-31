# CLAUDE.md — Prospero BudgetApp

> Context voor AI-assistenten. Werk dit bestand bij bij elke nieuwe functie, architectuurwijziging of todo-aanpassing.

Persoonlijke budget-app voor één gebruiker (Diego). Kern: elke dag zelf uitgaven ingeven, zien welke dagen ontbreken, budget en saldo opvolgen. Vanilla JS-PWA op GitHub Pages, alle gegevens lokaal in IndexedDB. **Geen server, geen bankkoppeling, geen externe verbindingen.** Die zijn bewust verwijderd: niet opnieuw invoeren.

## Verplichte werkwijze

- **Nooit direct naar `main` pushen.** Altijd branch (`feat/`, `fix/`, `chore/`) → PR → merge. De gebruiker beslist over de merge.
- Elke bugfix krijgt een regressietest. Nuttige tests, geen dekking om de dekking.
- Nooit geheimen of echte financiële gegevens in code, tests, logs of git.
- README en CLAUDE.md bijwerken als de inhoud verandert.
- Schermteksten in gewoon Nederlands, zonder technische woorden.
- Geen onnodige comments (alleen het waarom), geen extra abstracties buiten de taak.

## Leesvolgorde

`pwa/js/logic.js` (alle rekenregels) → `db.js` → `format.js` → `app.js` → `render.js` / `modal.js`. Structuur, rekenregels en publicatie staan in `README.md`.

Scripts zijn globaal, zonder modules, in deze volgorde: `version → format → logic → db → render → modal → update → app`. Een `module.exports`-blok onderaan dient enkel voor Jest.

## Datamodel

```
IndexedDB budget_v1, versie 2 (niet verhogen: nieuwe velden zijn optioneel)
txs         { id, uid, amount, type: expense|income|transfer, cat, date, ym, desc, ts, tags[],
              fromAccountId?, toAccountId?, splitId?, auto?, correction?, recurringId?, recurringPeriod? }
categories  { id, label, emoji, color, archived? }      cat in txs = 'u_' + id
accounts    { id, name, type: zicht|spaar, startBalance, balanceSet?, archived? }
recurring   { id, amount, type, cat, desc, freq: daily|weekly|monthly|yearly, dayOfMonth, weekday, month,
              startDate?, endDate?, paused?, fromAccountId?, toAccountId?, lastDate, lastProcessedYM? (vóór 2.1.0) }
goals       { id, label, type: total|category|period|savings|target, catId?, accountId?, amount, dateFrom?, dateTo?, active }

prospero_veiligheid   aparte database met de kopie van vóór de laatste import
localStorage          prospero_nospend { 'YYYY-MM-DD': true }, prospero_last_backup, prospero_backup_snooze,
                      prospero_seen_version, prospero_update*, budget_rollover, budget_notif, budget_theme
```

## Onveranderlijke regels

**Geld**
- Tel nooit bedragen op met `+`. Gebruik `toCents`, `sumAmounts`, `totalsOf`. Lees invoer met `parseAmount`, controleer met `isValidAmount`.
- Een overschrijving is nooit uitgave of inkomst. Een maandoverschot zit al in het saldo: nooit apart boeken.
- Er is precies één zichtrekening. Zonder bekend beginsaldo (`hasKnownBalance`): geen saldo en geen waarschuwing tonen.
- Meerdere transacties die samenhoren gaan via `addTxs` of `delTxs`: alles of niets.

**Database**
- `_write` slaagt pas bij `oncomplete`. Meld "opgeslagen" nooit eerder.
- Lees en schrijf in dezelfde transactie als het resultaat van de lezing afhangt.

**Vaste betalingen**
- Alleen `bookRecurring` boekt. Het leest de vaste betaling opnieuw binnen de schrijftransactie en bewaart boeking en `lastDate` samen.
- `periodOf(date, freq)` bepaalt de periode. Een periode ≤ die van `lastDate` komt nooit terug.

**Back-up** (`schema: 3`, 1 en 2 blijven leesbaar)
- Nieuw veld of nieuwe store? Pas `_norm…`, `parseBackup` en `mergeData` aan, met test.
- Import controleert alles vóór er iets geschreven wordt en bewaart eerst een veiligheidskopie.

**Weergave**
- Alles van de gebruiker gaat door `esc()`. Geen inline scripts of externe adressen: de CSP blokkeert ze en `npm run check` faalt.
- Gebruikte categorieën en rekeningen archiveren, nooit verwijderen. `getActiveCatList()` voor keuzelijsten.
- Een dag is ingevuld door een eigen transactie of "niets uitgegeven", niet door een automatische boeking.
- Bestanden bewaren via `saveFile()`, meldingen via `notify()` (iOS).
- `icons/icon.svg` is de bron van alle iconen; iOS gebruikt `icon-180.png`.

**Service worker** (getest in `e2e/update.spec.js`)
- Een nieuwe versie wordt nooit actief zonder "Update nu".
- `prospero-meta` bevat de verwijzing `{ version, cache }`. Verander dat formaat niet: oude en nieuwe `sw.js` moeten elkaar begrijpen. Serveer enkel uit die cache.
- `version.json`, `precache.json` en `sw.js` gaan altijd via het netwerk.
- `skipWaiting` enkel in `applyUpdate`. De tekst `'skipWaiting'` dient enkel voor de overstap vanaf versies vóór 2.0.0.
- `addRoutes(... 'fetch-event')` voorkomt dat Chromium `index.html` naast de service worker om ophaalt. Laat dat staan.

## Versie

Eén bron: `version` in `package.json`. De build maakt er `x.y.z+commit` van. Pas `pwa/js/version.js` en `pwa/sw.js` niet aan voor een release. Bovenaan `CHANGELOG.md` moet dezelfde versie staan. Zie `.claude/skills/bump-version.md`.

## Tests

`npm run lint`, `npm run check`, `npm run coverage`, `npm run build`, `npm run test:e2e`. De GitHub-taak **Tests** is verplicht op `main`; hernoem ze niet. `e2e` heeft de volledige git-geschiedenis nodig: de updatetest start vanaf de echte 2.0.0 (`7daa275`).

| Bestand | Inhoud |
|---|---|
| `tests/logic.test.js`, `format.test.js`, `db.test.js` | Rekenregels, weergave, database |
| `tests/invariants.test.js` | Willekeurige gegevens tegen vaste wetten (fast-check 3; versie 4 werkt niet met deze Jest) |
| `tests/integration.test.js` | Logica en database samen: herstel, idempotentie, storing halverwege |
| `tests/update.test.js`, `tests/sw.test.js` | Versies, changelog, build, haperende opslag |
| `e2e/app.spec.js`, `e2e/update.spec.js` | Scenario's en updates in Chromium en WebKit |

## Bekende beperkingen

- Gegevens staan op één toestel. App verwijderen op iOS wist ze.
- Meldingen verschijnen enkel als de app open is. De dagelijkse herinnering loopt via een agendabestand.
- Samenvoegen van een back-up kan een sindsdien verwijderde transactie terugbrengen.
- Back-ups zijn niet versleuteld.

## Todo

1. **Gebruiker:** oude Azure-, Neon- en Enable Banking-onderdelen en hun GitHub-secrets verwijderen. De app gebruikt ze niet meer; de code is weg. Verwijderen is definitief: nooit zelf doen zonder uitdrukkelijke vraag.
2. Maaltijdcheques apart opvolgen
3. PWA naar TypeScript
