# T07 — Intégration panneau de réglages (section "Décor")

## Objectif
Exposer dans le panneau latéral une section repliable "Décor" : vent, densité de végétation,
seed, ciel — avec régénération différée (pattern debounce existant) — et corriger les effets de bord
des sliders globaux sur les matériaux du décor.

## Fichiers
- Modifier `src/editor/ui.js` :
  - nouveau `#scenerySection()` (même style que `#envSection`/`#cameraSection`), ajouté dans le
    constructeur : `panel.append(..., this.#scenerySection())` ;
  - `forEachMaterial(scene, fn)` : ignorer les matériaux avec `userData.locked === true`
    (ciel/soleil/nuages/montagnes posés en T05/T06) ;
  - constructeur : accepter une nouvelle option `scenery` (objet `{ forest, groundcover, sky, mountains, wind }`)
    passée par `src/main.js`.
- Modifier `src/main.js` : construire l'objet scenery (Terrain, Forest, GroundCover, Sky, Mountains)
  et le passer au `ControlPanel`.

## Widgets (fabriques de `src/editor/widgets.js`)
- `slider('Vent : intensité', 0, 1, 0.01, wind.getWindState().strength, v => setWind({strength:v}))`
- `slider('Vent : direction', 0, 360, 1, deg, v => setWind({directionDeg:v}))`
- `slider('Vent : rafales', 0, 1, 0.01, ..., v => setWind({gust:v}))`
- `slider('Densité : arbres', 0, 1, 0.05, ..., debounce 150 ms → forest.regenerate(n))`
  (copier le pattern `#onCrowdCount` de `ui.js` : `clearTimeout` + `setTimeout(150)`)
- `slider('Densité : herbe/fleurs', 0, 1, 0.05, ..., debounce → groundcover.regenerate(n))`
- `slider('Densité : nuages', 0, 1, 0.05, ..., debounce → sky.setCloudDensity(n))` (si Sky expose ce setter ;
  sinon l'ajouter dans `src/scenery/sky.js`)
- `numberInput('Seed décor', seed, v => regenerateAll(v))` + `button('🎲 Décor aléatoire', ...)`
- `toggle('Montagnes', true, v => mountains.group.visible = v)` ; `toggle('Ciel', true, ...)`
- `colorInput('Teinte horizon', ...)` relié à `sky.setColors` (optionnel).

## Contraintes
- Utiliser UNIQUEMENT les fabriques de `src/editor/widgets.js` (pas de DOM brut) ; section repliable
  (`section('Décor', { collapsible: true })`) comme la section Avatar.
- Ne pas toucher aux sections existantes sauf `forEachMaterial` (filtre locked).
- Régénérations lourdes (arbres/herbe) uniquement via debounce ; ne jamais régénérer à chaque `input`.
- Pas de régression : tous les widgets existants (P4 : 29 widgets) doivent toujours fonctionner.

## Critères d'acceptation
- Section "Décor" présente, repliable, widgets fonctionnels.
- Vent intensité 0 → végétation figée (2 screenshots identiques) ; 1 → frémissement visible.
- Direction 0 vs 180 → inclinaison opposée (arbres + herbe).
- Densité arbres 0 → forêt vide, 1 → forêt complète ; pas d'erreur console, pas de fuite (mémoire stable
  après 5 régénérations).
- Slider "Roughness"/"Metalness" Matériaux : le ciel/soleil/nuages/montagnes ne changent plus.
- Sliders Rendu (Pixel, Sobel, Quantization) toujours effectifs sur le décor.

## Vérification
Voir `_commun.md` : `node tools/verify-browser.mjs P5-Scenery-T07 http://localhost:3000/ 3`.
Test interactif étendu recommandé : script puppeteer jetable qui bouge chaque slider de la section Décor
et capture l'état (`window.__scenery` + `renderer.renderer.info.render`).
