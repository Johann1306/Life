# T01 — Sol / terrain herbeux (base du décor)

## Objectif
Remplacer le sol plat actuel par un terrain low-poly procédural "petit coin de paradis" :
une clairière herbeuse douce autour de la scène, un léger relief (collines basses) vers l'extérieur,
et une base commune (seed scenery + palette décor) réutilisée par toutes les tâches suivantes.

## Fichiers
- Créer `src/scenery/config.js` : constantes exportées — `SCENERY_SEED` (défaut 20261218),
  `CLEARING_RADIUS = 5`, `CROWD_RADIUS = 3.5`, `GROUND_SIZE = 60`, `PALETTE` (couleurs décor :
  herbe claire/foncée, écorce, feuillage ×3, fleur ×4, roche, neige, ciel haut/bas, brume).
  Hex en chaînes `#rrggbb` comme `src/avatar/palette.js`.
- Créer `src/scenery/terrain.js` : `export class Terrain { constructor(scene,{seed}) ; get heightAt(x,z) ; dispose() }`.
- Modifier `src/main.js` : retirer le `ground` actuel (`new THREE.Mesh(new THREE.PlaneGeometry(20,20), ...)`)
  et le remplacer par `const terrain = new Terrain(scene, { seed: SCENERY_SEED }); scene.add(terrain.group)`.
  Ajouter `terrain.update?.(t, dt)` dans `tick()` uniquement si nécessaire (sinon ne rien appeler).

## Contraintes techniques
- Style low-poly : `MeshStandardMaterial({ color, flatShading:true, roughness:1 })` (voir `mat()` dans
  `src/avatar/builder.js`). Pas de texture.
- Terrain : `PlaneGeometry(GROUND_SIZE, GROUND_SIZE, 48, 48)` tourné à -PI/2, vertex y déplacé par une
  fonction de hauteur douce : `h = 0` dans le disque rayon CLEARING_RADIUS (transition smoothstep jusqu'à
  ~1.2 m de relief à 25 m, bruit value-noise 2 octaves déterministe dérivé de `mulberry32`/hash de grille —
  PAS d'import de bibliothèque de bruit). `computeVertexNormals()` après déplacement. `receiveShadow = true`.
- `heightAt(x,z)` doit être une fonction pure (même formule que la géométrie) pour que les tâches
  suivantes posent arbres/herbe au sol : c'est le contrat public du module.
- Ne PAS toucher `src/core/renderer.js`, la fog (`Fog(0x1a1a2e,10,30)`) et la caméra dans cette tâche
  (la gestion fog/montagnes lointaines est faite en T06). Le terrain à 60 m sera donc noyé par la fog :
  c'est attendu et volontaire à ce stade.
- Ne pas modifier la foule (`src/avatar/crowd.js`) ni l'avatar.

## Critères d'acceptation
- Le sol plat 20×20 n'existe plus ; on voit une clairière plane rayon ~5 m puis un relief doux.
- L'avatar, la foule (rayon 3.5) et les props de test restent posés au sol (pas flottants ni enterrés
  dans le centre : h=0 dans la clairière).
- 0 erreur console ; `terrain.heightAt(0,0) === 0` ; `heightAt` déterministe (même seed → mêmes valeurs).
- Pas de z-fighting entre terrain et props.

## Vérification
Voir `_commun.md` (node --check sur `src/scenery/config.js`, `src/scenery/terrain.js`, `src/main.js`,
puis `node tools/verify-browser.mjs P5-Scenery-T01 http://localhost:3000/ 3`).
Contrôle visuel : la vue par défaut (gros plan visage) ne change pas ; ajouter temporairement un
contrôle console `window.__scenery = { terrain }` dans main.js pour vérifier `heightAt` via puppeteer
(optionnel, à retirer ensuite).
