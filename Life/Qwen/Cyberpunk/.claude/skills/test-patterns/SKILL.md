---
name: test-patterns
description: "Tests du projet Cyberpunk Stickman Fighters : tests unitaires node (tests/math.unit.mjs), e2e navigateur headless (tests/e2e.mjs, puppeteer-core), comment lancer et étendre. Charger avant d'écrire ou de modifier un test."
---

# Patterns de test

## Principes
- Zéro framework de test : scripts `.mjs` Node, assertions maison (`check` / `ok`), code de
  sortie 0 si tout passe, 1 sinon.
- DevDependencies autorisées : `puppeteer-core` uniquement pour l'e2e (Chrome/Edge déjà
  installés, aucun téléchargement de navigateur).
- Rapports dans `tests/reports/` (gitignoré) : `e2e-report.txt`, `screenshot.png`.

## Commandes
```bash
npm test            # math.unit puis e2e
npm run test:math  # unitaires src/core/Math.ts
npm run test:e2e   # build prod + navigateur headless
npm run build       # tsc --noEmit strict + vite build
CHROME_PATH="C:/chemin/chrome.exe" node tests/e2e.mjs   # navigateur explicite
```

## tests/math.unit.mjs (unitaire, T-002)
- Compile un harnais TS qui importe `src/core/Math.ts` (via `tsc` en dossier temporaire),
  puis exécute les assertions dans Node : présence des exports, clamp/lerp aux bornes,
  easings à t=0/0.5/1, approach monotone, distance, rand dans l'intervalle.
- Pattern à réutiliser pour un module pur (`StateMachine`, `Hitbox`, `Combo`) :
  nouveau fichier `tests/<module>.unit.mjs`, compiler le module source vers un dossier
  temporaire, importer par `pathToFileURL`, assertions, exit code.

## tests/e2e.mjs (bout en bout, Phase 1)
Étapes : (1) `npm run build` sans erreur ; (2) `vite preview` servi ; (3) Puppeteer ouvre la
page : 0 `console.error`, 0 page error, `document.title`, canvas `#game` 1280×720 centré,
pixels non-fond au centre (titre dessiné) ; (4) 2 s de mesure : canvas redessiné en continu,
FPS ~60 ; (5) serveur dev `vite` chargé sans erreur.

## Étendre pour les prochaines tâches
- Chaque feature ajoute un bloc `[n] ...` dans `tests/e2e.mjs` : simulation d'entrées via
  `page.keyboard` (P1 A/D/W/S, P2 flèches/pavé num), lecture de l'état exposé par le jeu
  (ex. `window.__game` ou attributs du canvas), attentes `page.waitForFunction`, capture
  `screenshot.png` pour les étapes visuelles.
- Garder l'e2e déterministe : pas de dépendance au timing réel hors mesure FPS ; utiliser des
  attentes sur condition, jamais `sleep` fixe long.
- Ajouter le nouveau test unitaire à `npm test` en éditant le script `test` de `package.json`
  (uniquement si la tâche le prévoit) et le référencer dans `.claude/TASKS.json`.
- Critère d'acceptation d'une tâche = au moins une assertion e2e correspondante.

## tests/visual-capture.mjs (boucle visuelle, agent visual-tester)
- Lance build prod + `vite preview`, navigateur headless, captures PNG dans `tests/reports/visual/`.
- `--times 500,1500,3000` (instants ms, pour analyser une animation), `--keys "d,w,ArrowUp"`
  (entrées simulées, une capture après chacune), `--hold 300`, `--no-build`, `--out dossier`.
- Écrit `report.json` (consoleErrors, pageErrors, captures) ; exit 0 si propre.
- Utilisé par l'agent `visual-tester` : APPROVED, ou REJECTED + `fix_request` renvoyé au coder.
