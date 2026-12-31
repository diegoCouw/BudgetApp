# bump-version — Nieuwe versie van Prospero

De versie heeft één bron: `version` in `package.json`. De build voegt de commit toe. Pas `pwa/js/version.js` en `pwa/sw.js` niet aan.

| Increment | Wanneer |
|---|---|
| `major` | Grote herwerking |
| `minor` | Nieuwe feature zichtbaar voor de gebruiker |
| `patch` | Bugfix |

## Procedure

1. `npm version x.y.z --no-git-tag-version`
2. Zet bovenaan `CHANGELOG.md` een blok `## [x.y.z] - JJJJ-MM-DD` met regels in gewone taal. De app toont ze in het updatevenster. Technische details onder `### Technisch`.
3. Controleer met `npm run lint`, `npm run check`, `npm test` en `npm run build`. Bij wijzigingen aan schermen, `sw.js` of `update.js` ook `npm run test:e2e`.
4. Vermeld de versie in de commit: `feat: korte omschrijving (vx.y.z)`

Geen nieuwe versie nodig bij enkel documentatie of tests.
