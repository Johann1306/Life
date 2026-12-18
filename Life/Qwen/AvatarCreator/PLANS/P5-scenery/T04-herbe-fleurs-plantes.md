# T04 — Herbe basse, fleurs, plantes (instancing + vent)

## Objectif
Couvrir le sol d'une végétation basse animée : herbe (bruins/touffes), fleurs colorées, plantes
feuillues/buissons, disposées en touffes autour de la clairière, rendues en `InstancedMesh` et
animées par le vent (T02), posées sur le terrain (T01).

## Fichiers
- Créer `src/scenery/groundcover.js` : `export class GroundCover { constructor(scene,{seed,density}) ; regenerate(density) ; dispose() }`
  contenant les 3 types (herbe, fleurs, plantes/buissons) en InstancedMesh distincts.
- Modifier `src/main.js` : instancier après `Forest`, exposer `window.__scenery.groundcover`.

## Contenu
- **Herbe** : 1 InstancedMesh de "touffes" = 3 quads croisés (planes 0.25×0.35, `DoubleSide`,
  géométrie fusionnée) OU 1 blade `ConeGeometry(0.03, 0.3, 3)` aplati ; ~3000 instances max,
  teinte variée par `setColorAt` (2-3 verts de `PALETTE` de T01). `aWindWeight` : 0 base → 1 sommet,
  `stiffness` faible (herbe souple, oscillation rapide).
- **Fleurs** : 1 InstancedMesh par couleur de fleur (3-4 couleurs de `PALETTE`) ; fleur = tige fine
  (cyl 3 segments) + tête (icosaède r 0.05, 0 subdivision) fusionnés ; ~500 instances, groupées en
  touffes de 5-9 (bruit de regroupement : pas de distribution uniforme pure).
- **Plantes/buissons** : 1 InstancedMesh, buisson = 2-3 icosaèdes aplatis ; ~80 instances,
  placement préférentiel lisière de forêt / bord de clairière (distance 4..CLEARING_RADIUS+3).
- **Rochers** (optionnel si budget draw calls le permet) : 1 InstancedMesh icosaèdes déformés, ~30.
- Placement : `mulberry32(seed+type)`, `heightAt(x,z)` de `src/scenery/terrain.js` (T01) pour y ;
  rotation Y aléatoire ; échelle 0.7..1.3 ; herbe interdite dans le disque rayon 4 m (foule),
  fleurs tolérées dès 3 m.

## Contraintes
- Matériaux herbe/fleurs : `MeshStandardMaterial({ flatShading:true, roughness:0.9 })` patchés par
  `applyWind()` (T02) avec `swayScale` plus élevé que les arbres ; herbe `DoubleSide`,
  `castShadow = false`, `receiveShadow = true` (herbe) — pas d'ombre portée pour l'herbe (perf).
- Budget : ≤ 5 InstancedMesh au total (herbe, fleurs×N couleurs, buissons, rochers) → ≤ 7 draw calls.
- `StaticDrawUsage`, pas de mise à jour par frame côté CPU.
- Z-fighting : base de l'herbe à y = heightAt - 0.02 (légèrement enfoncée) ; si scintillement visible,
  `material.polygonOffset = true, polygonOffsetFactor = 1, polygonOffsetUnits = 1`.
- Ne pas modifier T01/T02/T03 (les consommer uniquement) ; ne pas modifier `src/editor/*`.

## Critères d'acceptation
- Herbe + fleurs + buissons visibles, absents du disque central 4 m ; pas de floating/sinking visible.
- 0 erreur console ; draw calls +≤ 8 vs T03.
- Vent : frétement visible de l'herbe (différence entre screenshots t=1s et t=3s à strength 1), figé à 0.
- `regenerate(0)` puis `regenerate(1)` sans erreur ni fuite (géométries disposées).

## Vérification
Voir `_commun.md` : `node tools/verify-browser.mjs P5-Scenery-T04 http://localhost:3000/ 3`.
