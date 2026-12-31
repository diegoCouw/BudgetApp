# Prospero

[![CI / Deploy](https://github.com/diegoCouw/BudgetApp/actions/workflows/ci.yml/badge.svg)](https://github.com/diegoCouw/BudgetApp/actions/workflows/ci.yml)

Persoonlijke budget- en spaartrackerapp voor één gebruiker. Alle gegevens staan lokaal op het apparaat (IndexedDB), zonder account of server.

**Kernfunctionaliteit:** elke dag zelf je uitgaven ingeven → zien welke dagen nog ontbreken → budget en saldo opvolgen.

**Productie (PWA):** [https://diegocouw.github.io/BudgetApp/](https://diegocouw.github.io/BudgetApp/)

---

## Monorepo-structuur

```
BudgetApp/
├── pwa/                        # Vanilla JS PWA — live op GitHub Pages
│   ├── index.html
│   ├── sw.js                   # Service worker: serveert enkel de actieve versie
│   ├── manifest.json
│   ├── css/app.css
│   ├── js/
│   │   ├── version.js          # Wordt bij elke build vervangen
│   │   ├── format.js           # Helpers: eur(), ymKey(), fmtDay(), esc(), categorieën
│   │   ├── logic.js            # Pure rekenlogica: saldo, domicilieringen, dagstrook, back-up
│   │   ├── db.js               # IndexedDB-wrapper (5 stores)
│   │   ├── render.js           # View-renderers (home, transacties, statistieken)
│   │   ├── modal.js            # Invoer, dagdetail, bewerken, instellingen, back-up
│   │   ├── update.js           # Updates controleren, tonen en installeren
│   │   └── app.js              # Boot, global state, service worker
│   └── icons/
│
├── app/
│   ├── frontend/               # Angular 22 + Capacitor (toekomstige native app — niet actief)
│   │
│   └── backend/                # ASP.NET Core 11 Minimal API — niet meer in gebruik sinds v2.0.0
│       ├── Endpoints/
│       │   ├── AuthEndpoints.cs    POST /auth/login
│       │   ├── BankEndpoints.cs    POST /bank/connect, GET /bank/callback,
│       │   │                       GET /bank/sync, GET /transactions,
│       │   │                       PATCH /transactions/{id}/category
│       │   ├── PushEndpoints.cs    POST /push/subscribe, DELETE /push/subscribe,
│       │   │                       POST /push/notify
│       │   └── HealthEndpoints.cs  GET /health, GET /health/db
│       ├── Services/
│       │   ├── TokenService.cs             JWT generatie (HS256, 60 min)
│       │   ├── EnableBankingService.cs     Enable Banking API-wrapper
│       │   ├── BankSessionStore.cs         Database-backed sessie store
│       │   └── PushNotificationService.cs  Web Push via VAPID
│       ├── Data/
│       │   ├── AppDbContext.cs         EF Core DbContext
│       │   └── Entities.cs            TransactionEntity, BankSessionEntity, PushSubscriptionEntity
│       ├── Migrations/                EF Core migrations (auto-apply bij deploy)
│       ├── Program.cs                 DI, CORS, JWT, auto-migrate
│       └── Dockerfile                 Multi-stage build, poort 8080
│
├── scripts/build.js            # Bouwt pwa/ → dist/ met versie, version.json en precache.json
├── e2e/                        # Playwright-tests van het updatesysteem
├── tests/                      # Jest unit tests voor pwa/js/
│   ├── format.test.js
│   ├── logic.test.js
│   ├── update.test.js
│   └── db.test.js
│
├── app/Prospero.slnx           # Visual Studio solution
└── .github/workflows/
    ├── ci.yml                  # Tests + deploy PWA naar GitHub Pages
    └── deploy-backend.yml      # Enkel handmatig: Docker build + deploy naar Azure
```

---

## PWA installeren op iPhone

1. Open [https://diegocouw.github.io/BudgetApp/](https://diegocouw.github.io/BudgetApp/) in **Safari**
2. Tik op het deel-icoon (vierkantje met pijltje omhoog)
3. Kies **"Voeg toe aan beginscherm"**
4. App opent voortaan als standalone app zonder adresbalk

> **Opgelet:** verwijder je de app van je beginscherm, dan kunnen je gegevens mee verdwijnen.
> Maak altijd eerst een back-up via Instellingen → Back-up maken.

---

## Back-up

Instellingen → **Back-up maken** bewaart alles in één JSON-bestand (op iPhone via het deelmenu → "Bewaar in Bestanden").
**Back-up terugzetten** laat je kiezen tussen samenvoegen (zonder dubbels) en alles vervangen.

---

## Omgevingen

| Branch | URL | Doel |
|---|---|---|
| `main` | `/BudgetApp/` | Productie — dagelijks gebruik |

Bij push naar `main` test, bouwt en publiceert de CI automatisch naar de branch `gh-pages`.

> **Deploy flow:** feature branch → PR naar `main` → merge → automatische deploy.

---

## Backend (niet meer in gebruik)

Tot v1.4 haalde een ASP.NET Core backend op Azure banktransacties op via Enable Banking en bewaarde die in Neon PostgreSQL.
Sinds v2.0.0 gebruikt de app die niet meer. De code staat nog in `app/backend/` voor het geval synchronisatie tussen toestellen
ooit nodig is; daarvoor ontbreken nog endpoints om transacties toe te voegen, te wijzigen en te verwijderen.
Zie [AZURE.md](AZURE.md) voor beheer en opruimen.

---

## Ontwikkelworkflow

```bash
# Nieuwe feature
git checkout -b feat/mijn-feature  # of fix/ of chore/

# Werk, commit, push
git add ...
git commit -m "feat: omschrijving"
git push origin feat/mijn-feature

# PR aanmaken naar main
gh pr create --title "feat: omschrijving" --base main

# CI draait tests → goedkeuren → merge
# Automatisch: deploy PWA
# Automatisch: branch verwijderd na merge
```

**Nooit direct naar `main` pushen** — altijd via PR.

---

## Een nieuwe versie publiceren

1. Verhoog de versie: `npm version 2.1.0 --no-git-tag-version` (past `package.json` en `package-lock.json` aan).
2. Zet bovenaan `CHANGELOG.md`:
   ```
   ## [2.1.0] - 2027-01-10

   - Wat er verandert, in gewone taal.
   ```
3. Commit op een branch, open een PR en merge naar `main`.

De CI voegt de commit toe (`2.1.0+abc1234`), test in Chromium en WebKit en publiceert. Ontbreekt de versie in de changelog, dan mislukt de build.
Laat je het nummer gelijk, dan toont de app "Kleine verbeteringen achter de schermen".
Een fout terugdraaien? Zet de oude code terug, maar geef een hoger nummer.

| Increment | Wanneer |
|---|---|
| `major` | Grote herwerking |
| `minor` | Nieuwe feature |
| `patch` | Bugfix |

---

## Tests

109 unit tests voor de PWA-logica (Jest + fake-indexeddb) + 61 backend tests (xUnit + WebApplicationFactory).

```bash
cd BudgetApp          # root van de repo
npm install           # eenmalig
npm test              # alle PWA tests
npm run coverage      # met coverage-rapport

# Updatesysteem in echte browsers
npx playwright install chromium webkit   # eenmalig
npm run test:e2e

# Backend tests
dotnet test app/backend.Tests/Prospero.Api.Tests.csproj -v minimal
dotnet test app/backend.Tests/Prospero.Api.Tests.csproj /p:CollectCoverage=true  # met coverage check (threshold 75%)
```

PWA coverage: `pwa/js/format.js`, `pwa/js/logic.js` en `pwa/js/db.js`.  
Backend coverage: alle endpoints en services, uitgezonderd EF Core migrations en gegenereerde bestanden.

---

## Architectuur PWA

### Global state (pwa/js/app.js)

```js
var curY          // Huidig geselecteerd jaar (Number)
var curM          // Huidig geselecteerde maand, 0-gebaseerd (Number)
var activeV       // Actieve view: 'home' | 'transacties' | 'statistieken'
```

Script-laadvolgorde: `version.js → format.js → logic.js → db.js → render.js → modal.js → update.js → app.js`

### IndexedDB (pwa/js/db.js)

Database: `budget_v1` (versie 2), 5 stores:

| Store | Sleutel | Beschrijving |
|---|---|---|
| `txs` | id (auto) | Transacties |
| `categories` | id (auto) | Eigen categorieën |
| `accounts` | id (auto) | Rekeningen |
| `recurring` | id (auto) | Domicilieringen |
| `goals` | id (auto) | Spaar- en budgetdoelen |

### Service Worker & Updates

Een nieuwe versie wordt nooit vanzelf actief.

1. De app haalt `version.json` op bij het openen, bij nieuw internet en bij terugkeer na meer dan 3 uur. Of via Instellingen → "Controleer op updates".
2. Is de versie anders, dan toont ze de wijzigingen met "Update nu" en "Later". Tijdens het invoeren wacht het venster tot je klaar bent.
3. Bij "Update nu" downloadt de service worker elk bestand in een nieuwe cache en controleert de SHA-256.
4. Klopt alles, dan zet hij de verwijzing naar de actieve versie om, ruimt de oude cache op en herlaadt de app. Klopt er iets niet, dan blijft de oude versie werken.

---

## Beveiliging

- Alle data staat lokaal op het apparaat (IndexedDB) — geen account, geen cloud-sync
- Service Worker serveert de app offline vanuit cache
- Een back-upbestand is niet versleuteld: bewaar het op een plek die je vertrouwt

---

## Problemen oplossen

**App toont oude versie:**  
Dat is normaal tot je op "Update nu" tikt. Instellingen → "Controleer op updates".  
Wis geen websitedata in Safari zonder back-up: daar staan ook je uitgaven in.
