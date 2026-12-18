# T05 — Ciel, soleil, nuages

## Objectif
Remplacer le fond uni sombre (`scene.background = 0x1a1a2e`) par un ciel "petit coin de paradis" :
dôme dégradé procédural, disque de soleil cohérent avec la lumière clé, nuages low-poly dérivants.

## Fichiers
- Créer `src/scenery/sky.js` : `export class Sky { constructor(scene,{sunDirection}) ; update(t) ; setColors({top,horizon,sun}) ; dispose() }`.
- Modifier `src/main.js` : instancier `Sky` après le décor ; appeler `sky.update(t)` dans `tick()` ;
  synchroniser la direction du soleil avec `lights.key.position` (voir ci-dessous) ; exposer `window.__scenery.sky`.
- Modifier `src/core/lighting.js` (minimal) : exposer `setSunDirection(azDeg, elDeg)` qui repositionne
  `key` (même formule sphérique que `#lightSection` dans `src/editor/ui.js` : r=12) et renvoie la direction
  normalisée, pour que le soleil visible suive les sliders "Azimuth/Élévation clé" existants.

## Contenu
- **Dôme ciel** : `SphereGeometry(90, 24, 12)` BackSide, `ShaderMaterial` dégradé 3 bandes
  (zénith → horizon → teinte sous-horizon) + halo autour de la direction du soleil (dot(viewDir, sunDir)).
  `fog: false`, `depthWrite: false`, `renderOrder = -100`, `material.userData.locked = true`
  (flag anti-"Matériaux" du panneau, voir T07). Rayon 90 < camera far 100 : visible.
  Alternative acceptable si le ShaderMaterial pose problème de colorspace : `MeshBasicMaterial` vertex
  colors dégradées — documenter le choix.
- **Soleil** : disque `CircleGeometry` ou sprite billboard (plane + `MeshBasicMaterial`, `fog:false`,
  `depthTest:false` NON — garder depthTest pour être occludé par les arbres), placé à
  `sunDir * 85`, orienté vers la caméra (`onBeforeRender` lookAt ou quaternion copié depuis caméra).
- **Nuages** : 8-14 nuages low-poly = groupes de 3-5 icosaèdes (r 2..5, detail 0) aplatis en y,
  `MeshLambertMaterial`/`MeshStandardMaterial` blanc cassé `flatShading`, `fog:false`,
  placés à hauteur 25..45 sur un anneau rayon 40..80 ; dérive lente : dans `update(t)`, translation
  le long de `uWindDir` (wind T02) à vitesse ∝ `uWindStrength`, wrap quand > rayon max.
  1 InstancedMesh si ≥ 8 nuages (recommandé), sinon Group simple.
- **Cohérence fog** : NE PAS changer `scene.fog` ici (T06 s'en charge) ; mais vérifier que le dôme ne soit
  pas noyé : `fog:false` sur tous les matériaux ciel/soleil/nuages.
- Couleurs par défaut : zénith `#5a8fd0`, horizon `#f2d9b0`, soleil `#fff2c8` (ajuster à `PALETTE` T01).

## Contraintes
- Aucun asset ; pas de skybox cubemap ; pas de `scene.background` Texture.
- `scene.background` actuel (Color) : le laisser (il est occulté par le dôme) OU le mettre à null —
  choisir et documenter. Attention : `#envSection` de `src/editor/ui.js` lit `scene.background` pour le
  widget "Couleur fond" et le select "Fond" (fog) — ne pas le rendre null sans vérifier ce widget (T07).
- Le dôme doit rester derrière TOUT (renderOrder -100, depthWrite false) : aucun artefact sur l'avatar.
- Ne pas modifier `src/core/renderer.js` ; ne pas patcher le shader post-process.

## Critères d'acceptation
- Ciel dégradé visible au-dessus de l'horizon, soleil visible, nuages présents et dérivants
  (positions différentes entre screenshots t=1s et t=6s à vent non nul).
- 0 erreur console, 0 warning shader ; pas de flicker du dôme avec les montagnes/fog (T06 viendra).
- Slider "Azimuth/Élévation clé" du panneau : le soleil visible se déplace en conséquence.
- Ombres et rendu de l'avatar inchangés (comparer avec screenshot P4.1-default.png).

## Vérification
Voir `_commun.md` : `node tools/verify-browser.mjs P5-Scenery-T05 http://localhost:3000/ 3`.
