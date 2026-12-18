# Contexte commun (rappel pour tous les briefs P5-Scenery)

Projet : `C:\Users\johan\git\Life\Life\Qwen\AvatarCreator` (Windows, Git Bash). App 3D statique
"AvatarCreator" : three.js **0.180.0** via import map CDN (`index.html`), vanilla ESM, zéro build,
zéro asset externe — tout est procédural, style low-poly (`flatShading:true`, `roughness:0.9`).
Serveur : `node serve.js` (port 3000). Boucle de rendu : `src/main.js` `tick()`.

## Fichiers existants à connaître
- `src/main.js` : scène (`background 0x1a1a2e`, `Fog(0x1a1a2e,10,30)`), caméra `PerspectiveCamera(50, a, 0.1, 100)`,
  `PixelRenderer`, `setupLighting`, `OrbitControlsMinimal`, `ControlPanel`, sol `PlaneGeometry(20,20)` y=0,
  foule `Crowd` (rayon 3.5), boucle `tick()` : `controls.update(); animator.update(t,dt); face.update(t,dt); renderer.render(scene,camera)`.
- `src/core/renderer.js` : `PixelRenderer.render()` dessine la scène dans une RT puis un quad post-process
  (dither/quantize/sobel/exposition). Ne pas y toucher sauf indication.
- `src/core/lighting.js` : `setupLighting(scene)` → `{hemi, key, rim}` ; key DirectionalLight avec ombres
  (shadow camera ±5, far 30, mapSize 1024).
- `src/avatar/builder.js` : helper `mat(color)` = `MeshStandardMaterial({flatShading:true, roughness:0.9, metalness:0})`,
  `box()`, `cyl()`, `pivot()` — réutiliser ce style.
- `src/avatar/random.js` : `mulberry32(seed)` RNG déterministe, `range(rng,min,max)`, `pick(rng,arr)` (non exportés
  sauf mulberry32 — recopier range/pick localement si besoin).
- `src/avatar/crowd.js` : classe `Crowd` avec `regenerate()` + dispose — pattern à copier pour les systèmes scenery.
- `src/editor/widgets.js` : `section(title,{collapsible})` → `sec.body`, `slider(label,min,max,step,value,onInput)`,
  `select(label,options,onChange)`, `toggle`, `colorInput`, `numberInput`, `button` (toutes ont `setValue`).
- `src/editor/ui.js` : `ControlPanel` assemble les sections dans son constructeur ; `forEachMaterial(scene,fn)`
  applique roughness/metalness/emissive à tous les `MeshStandardMaterial` de la scène (piège pour le ciel/soleil).
- `JOURNAL.md` : tableau d'avancement.

## Contraintes communes
1. Aucun asset externe (pas de texture, pas de GLTF, pas de CDN hors three).
2. Ne pas casser : post-process pixel, ombres/animation avatar+foule, sliders existants du panneau.
3. Placement aléatoire déterministe via `mulberry32` avec un seed scenery dédié.
4. Zone claire autour de l'origine : rien de végétal haut (arbre) à moins de 5 m du centre ;
   herbe/fleurs tolérés partout sauf disque rayon 4 m (pour ne pas traverser la foule).
5. ESM : `import * as THREE from 'three';` en tête de chaque fichier.

## Vérification obligatoire (chaque sous-tâche)
```bash
cd /c/Users/johan/git/Life/Life/Qwen/AvatarCreator
# 1. Syntaxe ESM de chaque fichier créé/modifié :
for f in src/scenery/XXX.js src/main.js; do node --check --input-type=module < "$f" || echo "KO $f"; done
# 2. Serveur (si pas déjà lancé) : node serve.js  (arrière-plan)
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/src/main.js
# 3. Navigateur headless (Edge via puppeteer-core) :
node tools/verify-browser.mjs P5-Scenery-Txx http://localhost:3000/ 3
cat screenshots/P5-Scenery-Txx-report.json   # "errors" doit être []
```
Lire les 3 screenshots `screenshots/P5-Scenery-Txx-*.png` et confirmer visuellement le résultat attendu.
Ne pas modifier `JOURNAL.md` (le parent le met à jour). Ne pas committer.
