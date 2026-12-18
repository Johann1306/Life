# T03 — Arbres + forêt (placement, variétés, instancing, vent)

## Objectif
Peupler l'extérieur de la clairière d'une forêt low-poly : 3-4 variétés d'arbres (feuillus,
conifères, arbre "paradis" stylisé), placées de façon déterministe, rendues en `InstancedMesh`,
animées par le vent (T02), sans empiéter sur la foule ni l'avatar.

## Fichiers
- Créer `src/scenery/trees.js` : fabriques de géométries d'arbres (variétés) + `buildTreeGeometry(variant)`
  renvoyant `{ trunk: BufferGeometry, foliage: BufferGeometry, windWeight: Float32Array }`.
- Créer `src/scenery/forest.js` : `export class Forest { constructor(scene,{seed,density}) ; regenerate(density) ; setWind({strength,directionDeg}) ; dispose() }`.
- Modifier `src/main.js` : instancier `Forest` après le `Crowd`, ajouter au groupe scène, exposer
  `window.__scenery = { ...(window.__scenery||{}), forest }` (debug).

## Placement (contrat)
- Utiliser `mulberry32(seed)` de `src/avatar/random.js` et `heightAt(x,z)` de `src/scenery/terrain.js` (T01)
  pour poser chaque arbre au sol (y = heightAt).
- Distribution : anneau `[CLEARING_RADIUS+1 .. 26]` (config T01), placement par rejet :
  échantillonnage polaire + distance minimale entre arbres (~1.6 m, grille de hachage spatial simple),
  densité = multiplicateur 0..1 → 0 arbre à 0, ~150 arbres à 1.
- Variétés : mélange pondéré (feuillus rond 50%, conifère 30%, arbre étalé 20%) ; variation de
  hauteur/rotation/teinte par instance (`InstancedMesh.setColorAt` avec teintes dérivées de la palette).
- Géométrie low-poly : trunk = `CylinderGeometry(rTop, rBottom, h, 5..6)`, feuillage = 1 à 3
  `IcosahedronGeometry(r, 0)` / `ConeGeometry(r, h, 6..7)` empilés, fusionnés dans UNE géométrie
  par variété (fusion manuelle des attributs position/normal ou `BufferGeometryUtils.mergeGeometries`
  importé depuis `three/addons/utils/BufferGeometryUtils.js` — disponible via l'import map
  `three/addons/` dans `index.html`).
- `aWindWeight` : 0 à la base du trunk, croissant jusqu'à 1 au sommet du feuillage
  (attribute `InstancedBufferAttribute` float, voir T02 pour le format).
- Matériaux : `MeshStandardMaterial({ flatShading:true, roughness:0.9 })` patchés par
  `applyWind()` de `src/scenery/wind.js` (T02). Trunk : `castShadow = true` ; feuillage :
  `castShadow = true` seulement si le nombre d'instances ≤ 80 (sinon false, noter dans un commentaire).

## Contraintes
- 1 `InstancedMesh` par variété × composant (trunk/foliage) → ≤ 8 draw calls pour toute la forêt.
- `instanceMatrix.setUsage(THREE.StaticDrawUsage)` ; `frustumCulled` laissé à true sur le mesh global
  (bounding sphere calculée).
- Pas d'arbre à moins de `CLEARING_RADIUS` m de l'origine ; pas d'arbre qui traverse un avatar de foule
  (rayon foule 3.5 < CLEARING_RADIUS, OK par construction).
- Ne pas modifier `src/avatar/crowd.js`, `src/core/renderer.js`, `src/editor/*` (T07 s'en charge).
- `regenerate(density)` doit disposer (geometry.dispose, material.dispose, remove de la scène) avant de reconstruire.

## Critères d'acceptation
- Forêt visible autour de la clairière ; clairière intacte (aucun trunk < 5 m du centre).
- 0 erreur console, 0 warning shader ; `renderer.renderer.info.render.calls` augmente de ≤ 10
  (mesure console `window.__scenery` ou via puppeteer evaluate).
- Vent : à strength 0 arbres figés entre 2 screenshots distants ; à strength 1, inclinaison visible et
  cohérente (même direction pour tous, phase différente par instance).
- Déterminisme : même seed → mêmes positions (hash des matrices identique entre 2 chargements).

## Vérification
Voir `_commun.md` : `node tools/verify-browser.mjs P5-Scenery-T03 http://localhost:3000/ 3`.
Vue par défaut = gros plan visage : ajouter une prise zoomée hors champ (optionnel : script puppeteer
temporaire envoyant un wheel pour dézoomer, ou contrôler `window.__scenery` pour éloigner la caméra).
