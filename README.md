# Prospero

[![CI / Deploy](https://github.com/diegoCouw/BudgetApp/actions/workflows/ci.yml/badge.svg)](https://github.com/diegoCouw/BudgetApp/actions/workflows/ci.yml)

Persoonlijke budget-app voor één gebruiker. Je geeft zelf je uitgaven in, ziet welke dagen nog ontbreken, en volgt je saldo, budgetten en maandrapport op.

- **Alles staat op je toestel.** Geen account, geen server, geen bankkoppeling, geen verbinding met derden.
- **Werkt zonder internet** zodra de app één keer geopend is.
- **Adres:** [https://diegocouw.github.io/BudgetApp/](https://diegocouw.github.io/BudgetApp/)

---

## Installeren op iPhone

1. Open het adres in **Safari**.
2. Tik op het deel-icoon (vierkantje met pijl omhoog).
3. Kies **Zet op beginscherm**.

> **Opgelet:** verwijder je de app van je beginscherm of wis je de websitegegevens, dan ben je je gegevens kwijt. Maak altijd eerst een back-up.

---

## Wat de app doet

| Onderdeel | Werking |
|---|---|
| **Overzicht** | Uitgaven van vandaag, de laatste 7 dagen met ontbrekende dagen, saldo, verdeling per categorie, doelen |
| **Invoeren** | Uitgave, inkomst of overschrijving. Een uitgave kun je opsplitsen over categorieën; de delen moeten samen exact het totaal zijn |
| **Vaste betalingen** | Elke dag, week, maand of jaar, met begin- en einddatum en pauze. Ook automatisch sparen |
| **Transacties** | Zoeken, filteren op periode, soort, rekening en bedrag, sorteren |
| **Rapport** | Per maand: totalen, vergelijking met vorige maand, categorieën, grootste uitgaven, vaste betalingen, laatste 6 maanden |
| **Doelen** | Budget per maand, categorie of periode; spaardoel per maand of een bedrag op een spaarrekening |
| **Back-up en export** | Volledige back-up (JSON) en een lijst voor Excel (CSV) |

---

## Rekenregels

- Bedragen worden altijd in **hele centen** opgeteld. Een halve cent wordt naar boven afgerond.
- **Saldo** = beginsaldo + inkomsten − uitgaven ± overschrijvingen, tot en met vandaag. Transacties in de toekomst tellen nog niet mee.
- Er is **één zichtrekening**. Alle inkomsten en uitgaven lopen daarover. Spaarrekeningen veranderen enkel door overschrijvingen.
- Een **overschrijving** is nooit een uitgave of inkomst en verandert je totale vermogen niet.
- Een **opgesplitste uitgave** wordt bewaard als één boeking per deel, allemaal tegelijk of geen enkele.
- Een **saldocorrectie** telt mee als gewone uitgave of inkomst, met een duidelijke naam. Zo blijft het saldo kloppen.
- Een **doel** is enkel een berekening. Het verplaatst nooit geld.
- **Gemiddeld per dag** in een lopende maand deelt door het aantal dagen tot vandaag.

### Vaste betalingen

Elke automatische boeking hoort bij één periode van één vaste betaling. Een verwerkte periode wordt nooit opnieuw geboekt: niet na herladen, niet met twee open vensters, niet na het samenvoegen van een back-up en ook niet als je de boeking verwijdert.
Open je de app maanden niet, dan worden alle gemiste boekingen op de juiste datum toegevoegd, tot 3 jaar terug.
Dag 29, 30 of 31 wordt de laatste dag in kortere maanden. Na een pauze wordt niets ingehaald.

---

## Back-up en herstel

**Maken:** Instellingen → Back-up maken. Op iPhone kies je daarna "Bewaar in Bestanden". De app herinnert je er regelmatig aan.

**Terugzetten:** Instellingen → Back-up terugzetten. De app controleert eerst het hele bestand en toont wat erin zit.

- **Samenvoegen** voegt toe wat ontbreekt en maakt geen dubbels. Een uitgave die je na de back-up verwijderde, kan terugkomen.
- **Alles vervangen** maakt het toestel gelijk aan de back-up.

Een beschadigde of onvolledige back-up, of één uit een nieuwere versie, wordt geweigerd en verandert niets. Een geslaagde import kun je ongedaan maken via Instellingen.

> Het bestand is **niet versleuteld**. Bewaar het op een plek die je vertrouwt.

**Excel:** de export is een CSV-bestand met aparte kolommen voor uitgave, inkomst en overschrijving. Dubbelklikken volstaat bij een Belgische of Nederlandse instelling. De export is geen back-up.

---

## Updates

Een nieuwe versie wordt nooit vanzelf actief.

1. De app kijkt bij het openen of er een nieuwe versie is, of via Instellingen → Controleer op updates.
2. Je ziet wat er verandert en kiest "Update nu" of "Later".
3. Elk bestand wordt gedownload en gecontroleerd (SHA-256). Pas als alles klopt, schakelt de app over. Anders blijft de oude versie werken.

Je gegevens blijven bij een update altijd staan.

---

## Ontwikkelen

Vereist: Node 22. De app zelf gebruikt geen externe pakketten.

```bash
npm ci
npm run lint          # stijl en fouten
npm run check         # geen geheimen, externe servers of backend; versie en manifest
npm test              # rekenregels, invarianten, integratie, database, versies
npm run coverage      # idem, faalt onder de minimale dekking
npm run build         # maakt dist/
npx playwright install chromium webkit   # eenmalig
npm run test:e2e      # de app in echte browsers
```

```
pwa/                  De app
  index.html, sw.js, manifest.json, css/, fonts/, icons/
  js/format.js        Bedragen, datums en categorieën tonen
  js/logic.js         Alle rekenregels, zonder scherm of database
  js/db.js            Lokale database (IndexedDB)
  js/render.js        Overzicht, transacties en rapport
  js/modal.js         Invoeren, instellingen, back-up
  js/update.js        Updates tonen en installeren
  js/app.js           Opstarten
scripts/              build.js, check-repo.js, verify-live.js
tests/                Jest
e2e/                  Playwright: app.spec.js (gebruik) en update.spec.js (updates)
docs/                 Auditrapport
```

---

## Publiceren

```
branch  →  pull request  →  alle controles groen  →  merge naar main  →  publicatie  →  controle van de live site
```

Nooit rechtstreeks naar `main` pushen.

**Nieuwe versie:** `npm version 2.2.0 --no-git-tag-version` en bovenaan `CHANGELOG.md` een blok `## [2.2.0] - 2027-01-10` met regels in gewone taal. De app toont die regels. Ontbreekt het blok, dan mislukt de build.

| Increment | Wanneer |
|---|---|
| `major` | Grote herwerking |
| `minor` | Nieuwe functie |
| `patch` | Bugfix |

**GitHub Actions** (`.github/workflows/ci.yml`):

| Taak | Controleert |
|---|---|
| Lint, syntax en veiligheid | Syntax, ESLint, repositorycontrole, kwetsbaarheden |
| Unit, invarianten en integratie | Alle Jest-tests met dekkingsgrens, ook in andere tijdzones |
| Playwright (chromium, webkit) | Volledige scenario's, offline, back-up, Excel, updates |
| Build | De bestanden die gepubliceerd worden |
| **Tests** | Faalt als één van de vorige niet slaagde. Verplicht vóór een merge |
| Deploy productie | Enkel op `main` en enkel na **Tests** |
| Controle van de live site | Versie en hash van elk gepubliceerd bestand |

**Terugdraaien:** zet de oude code terug en geef een **hoger** versienummer. Toestellen gaan nooit terug naar een lager nummer.

---

## Problemen oplossen

| Probleem | Oplossing |
|---|---|
| Oude versie blijft staan | Normaal tot je op "Update nu" tikt |
| Oud icoon op het beginscherm | iOS vernieuwt het niet. Maak een back-up, verwijder de app, zet ze opnieuw op het beginscherm en zet de back-up terug |
| Saldo klopt niet met de bank | Instellingen → Rekeningen → vul je echte saldo in |
| "De opslag van je toestel is vol" | Er is niets opgeslagen. Maak plaats vrij en probeer opnieuw |
| De app start niet | Herlaad de pagina. Wis geen websitegegevens zonder back-up |
