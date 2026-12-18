# T06 — Montagnes enneigées au fond (silhouettes lointaines, atmosphère)

## Objectif
Créer une chaîne de montagnes enneigées en fond de scène, visible à l'horizon, cohérente avec la
définition de profondeur (fog) et le ciel (T05), sans être noyée par la fog existante.

## Fichiers
- Créer `src/scenery/mountains.js` : `export class Mountains { constructor(scene,{seed}) ; regenerate(seed) ; dispose() }`.
- Modifier `src/main.js` : instancier après `Sky` ; exposer `window.__scenery.mountains`.
- Modifier `src/main.js` et/ou `src/editor/ui.js` (uniquement la fonction qui recrée la fog :
  `#envSection` → select "Fond") : adapter la fog pour que les montagnes soient lisibles (voir contraintes).

## Contenu
- **2 anneaux de silhouettes** : anneau proche (rayon ~55, hauteur 8..18, couleur roche/brume
  plus foncée) et anneau lointain (rayon ~80, hauteur 14..30, plus clair/bleuté = perspective
  atmosphérique peinte). Chaque silhouette : `ConeGeometry(r, h, 5..7)` déformé (vertex jitter
  déterministe `mulberry32`) ou `PlaneGeometry` strip en "crêtes" — low-poly, `flatShading`.
  Sommet enneigé : 2 matériaux (roche + neige) via groupe de matériaux sur la géométrie fusionnée,
  OU vertex colors (blanc au-dessus d'une altitude seuil, roche en dessous) — choisir vertex colors
  (1 matériau, 1 draw call par anneau).
- `fog: false` sur les matériaux des montagnes + `material.userData.locked = true` ; la teinte
  atmosphérique est "peinte" dans la couleur (anneau lointain plus clair), pas dans la fog.
- `renderOrder` : montagnes -50 (après dôme -100, avant scène) ; `depthWrite: true` pour être
  occludées par la forêt/terrain proches.
- **Fog** : la fog actuelle `Fog(0x1a1a2e, 10, 30)` (main.js) noierait tout > 30 m. Options, à trancher
  ici et à documenter dans le fichier :
  (a) `FogExp2(color, 0.018)` —推荐 si le rendu global le permet ;
  (b) garder `Fog` mais l'étendre (near 25, far 95) ;
  (c) garder la fog et ne rendre que le sol/forêt dans la brume.
  Tester (a) et (b) en headless, garder le meilleur, mettre à jour `#envSection` (select "Fond" et
  widget "Couleur fond") pour rester cohérent (il recrée `new THREE.Fog(...)` à la volée).

## Contraintes
- Montagnes > caméra far (100) ? Non : rayon ≤ 85 + hauteur ≤ 30, distance caméra-jusqu'au sommet < 100
  avec la caméra à radius ≤ 50 (slider "Distance max" = 50). Vérifier que rien n'est clippé.
- Ne pas modifier `src/core/renderer.js`. Ne pas casser le select "Fond" (uni/dégradé fog) du panneau.
- Déterminisme : même seed → mêmes crêtes.

## Critères d'acceptation
- Chaîne enneigée visible à l'horizon dans une vue dézoomée (orbite radius 20+), silhouettes nettes,
  pas de banding/brume plate, cohérence avec le ciel (T05) et la lumière clé.
- 0 erreur console ; draw calls +≤ 4.
- La forêt proche reste lisible (pas de mur de fog) ; l'avatar/foule inchangés.
- Select "Fond" du panneau (uni ↔ fog) toujours fonctionnel après changement de fog.

## Vérification
Voir `_commun.md` : `node tools/verify-browser.mjs P5-Scenery-T06 http://localhost:3000/ 3`.
Prise dézoomée requise : script puppeteer temporaire ou `window.__scenery` pour éloigner la caméra
(controls.radius = 25) avant capture.
