# T02 — Vent procédural (module partagé, uniforms + patch shader)

## Objectif
Créer le module de vent unique qui animera TOUTE la végétation des tâches suivantes (arbres, herbe,
fleurs, plantes) : un objet d'uniforms partagé `{ uTime, uWindStrength, uWindDir, uWindGust }` et un
helper qui injecte la déformation au sommet dans n'importe quel `MeshStandardMaterial` three.js,
y compris pour `InstancedMesh`.

## Fichiers
- Créer `src/scenery/wind.js` :
  - `export const windUniforms = { uTime:{value:0}, uWindStrength:{value:0.35}, uWindDir:{value:new THREE.Vector2(1,0)}, uWindGust:{value:0.5} };`
  - `export function updateWind(t, dt)` : met à jour `uTime` ; calcule une rafale lente
    (`gust = 0.5 + 0.5*sin(t*0.37) * sin(t*0.13+1.7)` borné 0..1) écrite dans `uWindGust`.
  - `export function applyWind(material, { heightAxis = 'y', stiffness = 1, swayScale = 1 } = {})` :
    patche `material.onBeforeCompile` pour déformer le vertex.
  - `export function setWind({ strength, directionDeg, gust })` : setters (strength 0..1, directionDeg 0..360).
  - `export function getWindState()` : lecture (pour T07).
- Modifier `src/main.js` : importer `updateWind`, `windUniforms` ; appeler `updateWind(t, dt)` dans `tick()`
  AVANT `renderer.render(scene, camera)` (juste après `face.update`).

## Pattern de patch (à respecter)
Utiliser `material.onBeforeCompile = (shader) => { shader.uniforms.uTime = windUniforms.uTime; ... ; shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n uniform float uTime; uniform float uWindStrength; uniform vec2 uWindDir; uniform float uWindGust; attribute float aWindWeight; varying float vWindW;`) ... }` puis
- injecter l'attribute `aWindWeight` (float par instance, 0 à la base, 1 au sommet) via
  `geometry.setAttribute('aWindWeight', new THREE.InstancedBufferAttribute(...))` côté géométrie
  (T03/T04 fourniront l'attribute ; wind.js ne fait que la consommer et documenter le format).
- Déformer après `#include <begin_vertex>` : `transformed.xz += windOffset(position, transformed)` avec
  oscillation `sin(uTime * freq + phase(worldXZ))` amortie par `uWindStrength * (0.4 + 0.6*uWindGust)`,
  direction `uWindDir`, amplitude ∝ `aWindWeight` et `swayScale`, raideur `stiffness` (arbres raides,
  herbe souple). Ne jamais déplacer la base (weight 0).
- Pour les `InstancedMesh`, la phase doit varier par instance : utiliser `instanceMatrix` (disponible
  dans le vertex shader three quand `USE_INSTANCING`) ou l'attribute `aWindWeight` comme phase
  (hash de sa valeur). Documenter le choix dans un commentaire.
- IMPORTANT : `material.customProgramCacheKey = () => 'wind' + stiffness + swayScale` pour éviter que
  three réutilise le programme non patché d'un autre matériau identique.
- Préserver lighting/fog/shadows : on patche un `MeshStandardMaterial` existant (jamais un ShaderMaterial brut).

## Contraintes
- Aucune dépendance hors three. Pas de CPU par instance (pas de boucle JS sur des matrices chaque frame).
- `uWindStrength = 0` → végétation parfaitement figée (test déterministe).
- Le module doit fonctionner même si aucun matériau n'est patché (pas d'erreur).
- Ne pas modifier `src/core/renderer.js`, ni l'animation avatar (`src/animation/*`).

## Critères d'acceptation
- `node --check --input-type=module < src/scenery/wind.js` OK ; 0 erreur console.
- Test unitaire node (script jetable hors du repo, exécuté avec `node -I`) :
  `setWind({strength:0})` → `getWindState().strength === 0` ; `setWind({directionDeg:90})` →
  `uWindDir ≈ (cos90, sin90)` ; `updateWind` fait évoluer `uTime` et `uWindGust` reste dans [0,1].
- Démonstration visuelle (temporaire, à garder ou retirer) : patcher le matériau du prop `box`/`sphere`
  de `src/main.js` avec `applyWind` + un `aWindWeight` simple ; sur 3 screenshots à t=1/3/6 s, le prop
  doit être incliné différemment. (Si le retrait rend le test impossible, laisser un matériau de test
  dans un groupe `windDebug` masqué.)

## Vérification
Voir `_commun.md` : `node tools/verify-browser.mjs P5-Scenery-T02 http://localhost:3000/ 3`.
