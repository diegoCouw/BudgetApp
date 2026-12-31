# Audit Prospero 2.1.0

31 december 2026 · onderzocht: 2.0.0 (`7daa275`) · resultaat: branch `feat/audit-2.1.0`, [PR #59](https://github.com/diegoCouw/BudgetApp/pull/59)

**Eindoordeel: klaar met aandachtspunten.** De drie releasevoorwaarden zijn gehaald in de geautomatiseerde tests. Nog open: een proef op een echte iPhone en het opruimen van de oude clouddiensten.

| Releasevoorwaarde | Resultaat | Bewijs |
|---|---|---|
| Bedragen en saldi automatisch gecontroleerd, ook bij opsplitsen en overschrijven | Gehaald | 17 invarianttests op willekeurige gegevens, scenario's A, B, C en E in Chromium en WebKit |
| Geen dubbele boekingen, ook na maanden niet openen | Gehaald | Tien vensters die tegelijk drie openstaande maanden boekten, gaven precies drie boekingen; drie maanden afwezig ook; scenario D |
| Volledige export terug op een schone installatie zonder verlies | Gehaald | Alle opslag gewist, back-up teruggezet: gegevens identiek; scenario G |

---

## A. Algemene beoordeling

| Onderdeel | Vóór (2.0.0) | Na (2.1.0) |
|---|---|---|
| Financiële betrouwbaarheid | Onvoldoende: dubbele huur en stil gegevensverlies waren mogelijk | Goed |
| Technische kwaliteit | Redelijk: rekenregels stonden al apart, schrijven werd te vroeg bevestigd | Goed |
| Volledigheid | Beperkt: geen maandrapport, geen filters, overschrijvingen niet te bewerken | Goed voor dagelijks gebruik |
| Privacy | Goed, op lettertypes van Google na | Goed: geen enkele externe verbinding, en de browser blokkeert ze ook |
| Veiligheid | Redelijk | Goed: strikt beveiligingsbeleid, alle invoer wordt als tekst getoond. Back-ups zijn niet versleuteld |
| Gebruiksvriendelijkheid | Redelijk | Goed: grotere knoppen, bediening met toetsenbord, namen voor schermlezers |
| Offline | Goed | Goed |
| Onderhoudbaarheid | Matig: 12.843 regels ongebruikte code | Goed |

---

## B. Financiële audit

**Gecontroleerd:** invoer en afronding, optellen, saldo per rekening, totaal vermogen, opsplitsen, overschrijven, saldocorrectie, vaste betalingen, budgetten, spaardoelen, maandrapport, back-up, samenvoegen en Excel-export.

### Gevonden en hersteld

De fouten 1 tot 9 zijn eerst aangetoond op 2.0.0 en daarna opnieuw getest op 2.1.0.

| # | Fout | Vóór | Na |
|---|---|---|---|
| 1 | Twee vensters open op de vervaldag | Huur 2× geboekt | 1× |
| 2 | Back-up samenvoegen terwijl het toestel achterloopt | 2 maanden huur gaven 4 boekingen | 2 |
| 3 | Uitgave verbeterd na de back-up, daarna samenvoegen | Dubbele uitgave | 1 |
| 4 | Invoer `1.005` en `1.234,56` | 1,00 en 1,23 | 1,01 en 1.234,56 |
| 5 | Back-up met twee keer hetzelfde nummer | Eén transactie verdween zonder melding | Beide behouden |
| 6 | Back-up uit een nieuwere versie | Aanvaard, velden konden verdwijnen | Geweigerd |
| 7 | Doel van een onbekende soort in een back-up | Aanvaard | Overgeslagen en gemeld |
| 8 | Zoeken op "Overig" | Toonde ook inkomsten en overschrijvingen | Enkel Overig |
| 9 | Opslag van het toestel vol | "Opgeslagen", maar niets bewaard | Duidelijke fout, invoer blijft staan |
| 10 | Opgesplitste uitgave, onderbroken tijdens het bewaren | Kon half bewaard zijn | Alles of niets |
| 11 | Spaardoel bij een negatieve maand | Toonde € 0 | Toont het echte bedrag |
| 12 | "Niets uitgegeven" na het verwijderen van een latere uitgave | Kwam terug | Blijft weg |
| 13 | Back-up met twee zichtrekeningen | Zou elke uitgave dubbel tellen | Geweigerd |
| 14 | Uitgave ingevuld voor een dag in vorige maand | Overzicht sprong weg van deze maand | Blijft staan |
| 15 | App kan de gegevens niet openen | Leeg scherm | Uitleg en "Opnieuw proberen" |
| 16 | Vraag over het maandoverschot net na het openen | Kon je invoer overschrijven | Wacht tot de volgende keer |
| 17 | Vorige maand pas later aangevuld | Vraag over het overschot kwam nooit meer | Komt alsnog |
| 18 | Instellingen sluiten tijdens het maken van een back-up | Venster ging weer open | Blijft dicht |
| 19 | Safari: haperende opslag bij een koude start | App opende niet | Probeert opnieuw, anders uitleg |
| 20 | Meteen na het openen in een ander veld typen (hersteld in 2.1.1) | Cursor sprong naar het bedrag, tekst kwam in het verkeerde veld | Cursor blijft staan |

Fout 18, 19 en 20 kwamen pas aan het licht door de WebKit-tests op GitHub.

### Geteste wetten (willekeurige gegevens)

- Saldo = beginsaldo + inkomsten − uitgaven ± overschrijvingen, voor elke rekening
- Vermogen = som van de beginsaldi + inkomsten − uitgaven
- Een overschrijving verandert nooit het vermogen, de uitgaven of de inkomsten
- Een opsplitsing is pas geldig als de delen samen exact het totaal zijn
- Wijzigen telt één keer, verwijderen maakt het effect volledig ongedaan
- Categorieën, dagen en maanden tellen samen op tot het totaal
- Elke periode van een vaste betaling wordt hoogstens één keer geboekt; zelden of dagelijks openen geeft dezelfde boekingen
- Exporteren en terugzetten geeft exact dezelfde gegevens; twee keer samenvoegen verandert niets

**Vangen de tests echt fouten?** Tien opzettelijk ingebouwde rekenfouten werden alle tien ontdekt.

### Resterende risico's

- Er is één zichtrekening. Contant geld of een tweede zichtrekening kun je niet apart volgen.
- Samenvoegen kan een transactie terugbrengen die je na de back-up verwijderde. "Alles vervangen" doet dat niet.
- Gemiste vaste betalingen worden tot 3 jaar terug ingehaald, niet verder.

---

## C. Testresultaten

| Soort | Aantal | Lokaal | GitHub Actions |
|---|---|---|---|
| Unit (rekenregels 57, weergave 45, database 39, versies 8, service worker 3) | 152 | Geslaagd | Geslaagd |
| Financiële invarianten | 17 | Geslaagd | Geslaagd |
| Integratie (logica en database samen) | 10 | Geslaagd | Geslaagd |
| **Jest totaal** | **179** | **179 geslaagd, 0 mislukt, 0 overgeslagen** | **179 geslaagd, 0 mislukt, 0 overgeslagen** |
| Scenario's A tot I | 14 | Geslaagd (Chromium) | Geslaagd (Chromium en WebKit) |
| Scherm en randgevallen | 15 | Geslaagd (Chromium) | Geslaagd (Chromium en WebKit) |
| Updates en offline | 15 | Geslaagd (Chromium) | Geslaagd (Chromium en WebKit) |
| **Playwright totaal** | **44** | **44 geslaagd in Chromium** | **44 geslaagd per browser, zonder herhaling** |

- **Back-up en export** zitten verspreid over de Jest-tests en scenario G.
- **Tijdzones:** Jest slaagde lokaal in 5 tijdzones en op GitHub in 4.
- **WebKit** kon lokaal niet draaien. Die resultaten komen enkel van GitHub.
- **Eerste GitHub-run:** 1 test mislukte in Chromium en 2 in WebKit; 2 andere slaagden in WebKit pas bij de herhaling. Oorzaken: fout 18 en 19, en twee testfouten (lettertypes van de oude 2.0.0, en een WebKit-melding bij herladen). Daarna slaagde alles meteen.
- **Latere run:** scenario C slaagde in WebKit pas bij de herhaling. Uit 480 metingen bleek dat de testrobot soms (1 keer) tikte terwijl het venster nog openschoof. Er was niets opgeslagen en geen saldo was fout. De tests gebruiken nu "minder beweging".
- **Na de publicatie:** scenario F had in WebKit een herhaling nodig. In 90 herhaalde scenario's mislukten er 4, telkens door fout 20. De app weigerde het lege bedrag of bewaarde een uitgave zonder omschrijving; een saldo was nooit fout.

| Dekking | Regels | Vertakkingen |
|---|---|---|
| `logic.js` | 100% | 89% |
| `db.js` | 100% | 79% |
| `format.js` | 100% | 90% |

De schermbestanden zitten niet in dit cijfer; de Playwright-tests gebruiken ze wel.

**10.000 transacties** (Chromium, lokaal): overzicht 91 ms, rapport 60 ms, zoeken 74 ms.
**Excel:** het exportbestand is geopend in LibreOffice; datums en bedragen werden herkend. Niet getest in Excel zelf.

---

## D. Oude code

**Verwijderd (82 bestanden, 12.843 regels):** de ASP.NET-backend met tests, de Angular-basis, `AZURE.md` en `deploy-backend.yml`. De bankkoppeling en de dagelijkse synchronisatie waren al weg in 2.0.0.

**Aangepast:** README, CLAUDE.md, `.gitignore`, de workflow en de versie-instructies.

**Bewust behouden:**

| Onderdeel | Reden |
|---|---|
| Lezen van back-upschema 1 en 2 | Oude back-ups blijven bruikbaar |
| Opruimen van caches van vóór 2.0.0 | Toestellen die nog op een oude versie staan |
| Databaseversie 2 | Een nieuwe versie is niet nodig en zou terugkeren moeilijker maken |

**De app werkt volledig zelfstandig.** Elke Playwright-test faalt als de app met een andere server praat.

---

## E. Nieuwe functionaliteit

**Het maandrapport is geïmplementeerd**, voor elke maand: uitgaven, inkomsten, netto, gemiddelde per dag, duurste dag, vergelijking met vorige maand, sterkste stijger en daler, uitgaven per categorie, grootste uitgaven, vaste betalingen en de laatste 6 maanden. Getest met 6 unit tests, een invariant, een integratietest en scenario F, waaronder de directe aanpassing na een wijziging.

| Ook nieuw | Getest in |
|---|---|
| Vaste betalingen per dag, week of jaar, met einddatum en pauze; automatisch sparen | Unit, invarianten, scenario D |
| Zoeken en filteren over alle maanden | Unit, invariant, Playwright |
| Overschrijvingen bewerken | Scenario C |
| Spaardoel met bedrag en einddatum | Unit, scenario E |
| Import ongedaan maken | Scenario G |
| Excel-export met aparte kolommen | Unit, scenario G |

---

## F. GitHub Actions

Er is één workflow: `.github/workflows/ci.yml`. Rechten staan standaard op enkel lezen; alleen publiceren en branches opruimen mogen schrijven.

| Taak | Blokkeert publicatie |
|---|---|
| Lint, syntax, repositorycontrole en kwetsbaarheden | Ja |
| Unit, invarianten, integratie, dekkingsgrens, tijdzones | Ja |
| Playwright in Chromium en in WebKit | Ja |
| Build | Ja |
| **Tests** (verzamelt alles, ook verplicht vóór een merge) | Ja |
| Publicatie, daarna controle van elk bestand op de live site | – |

**Echt uitgevoerd op tijdelijke branches, met dezelfde taken en afhankelijkheden:**

| Proef | Tests | Publicatie |
|---|---|---|
| Alles in orde | Geslaagd | Uitgevoerd als proef (`--dry-run`) |
| Saldo opzettelijk 1 cent fout | Mislukt in Jest, Chromium en WebKit | **Overgeslagen** |
| Knop "Import ongedaan maken" opzettelijk stuk | Mislukt in Chromium en WebKit | **Overgeslagen** |
| Controle van de live site, tegen de huidige 2.0.0 | – | Geslaagd, 16 bestanden |

**Echte publicatie:** PR #59 is op 31 december 2026 gemerged. Alle tests slaagden, `2.1.0+89e4361` werd gepubliceerd en alle 19 bestanden op de live site klopten.

**Dagelijkse banksync:** de workflow is weg sinds PR #58. De laatste run was op 31 december om 14:51, vlak vóór die merge.

---

## G. Resterende aandachtspunten

**Door jou te doen**

1. Een back-up maken in de app vóór de update.
2. Proberen op je iPhone: updaten, back-up via het deelmenu en de agendaherinnering. Dat kan geen enkele test hier nabootsen.
3. Azure, Neon en Enable Banking opzeggen en de bijbehorende GitHub-secrets verwijderen. Verwijderen is definitief, dus dat is bewust niet voor jou gedaan.

**Beperkingen**

- Alles staat op één toestel. Zonder back-up is verlies van het toestel ook verlies van je gegevens.
- Back-ups zijn niet versleuteld.
- Budgetmeldingen verschijnen enkel als de app open is.
- Inkomsten hebben geen categorieën en kun je niet opsplitsen.
- Beheerders kunnen de verplichte controle op `main` omzeilen (GitHub-instelling).
- De hostnaam van de oude database staat nog in de git-geschiedenis. Er zijn geen wachtwoorden of sleutels gevonden.

---

## H. Eindbeoordeling

**Klaar met aandachtspunten.** De rekenkern, de vaste betalingen en de back-up zijn betrouwbaar genoeg voor dagelijks gebruik. Na een geslaagde proef op je iPhone wordt dat "klaar voor dagelijks gebruik".
