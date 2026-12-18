# T08 — Optimisation, budget draw calls, vérification finale + JOURNAL

## Objectif
Valider que le décor complet tient les budgets de performance, corriger les goulots d'étranglement
restants, figer les défauts, mettre à jour `JOURNAL.md` et produire les screenshots de référence.

## Fichiers
- Modifier si nécessaire : `src/scenery/*.js`, `src/main.js` (budgets, LOD, culling).
- Modifier `JOURNAL.md` : ajouter une ligne `P5-Scenery` au tableau
  `| Phase | Contenu | Statut | Source code | Vérification |` (ne pas toucher à la ligne "P5 | Export GLB" existante).
- Créer `screenshots/P5-Scenery-final-*.png` via le script de vérification.

## Budgets cibles (à mesurer, pas à supposer)
- Draw calls scène (`renderer.renderer.info.render.calls`) : ≤ 120 avec foule 20 + décor complet.
  Mesurer : avant décor (T00 état actuel), après chaque Txx, final. Si > 120 : réduire (fusionner
  variétés d'arbres, supprimer rochers, culler les nuages lointains).
- Triangles (`info.render.triangles`) : ≤ 400k.
- Instances : arbres ≤ 150, herbe ≤ 3000, fleurs ≤ 600, buissons ≤ 80.
- Mémoire : pas de croissance après 5 × `regenerate(1)` (mesurer `info.memory.geometries/textures`).
- FPS réel : mesurer sur machine réelle (pas swiftshader) via un compteur frame temporaire ou
  `performance.now()` dans `tick()` exposé sur `window`.

## Optimisations autorisées (dans l'ordre d'impact)
1. Fusionner les variétés d'arbres en un seul InstancedMesh par composant si draw calls trop élevés.
2. `instanceMatrix.setUsage(THREE.StaticDrawUsage)` partout ; `matrixAutoUpdate = false` sur les meshes statiques.
3. Ombres : foliage des arbres lointains (r > 15) sans `castShadow` ; herbe/fleurs `castShadow=false`.
4. LOD simple : si > 100 arbres, instancier une seconde variété "loin" plus pauvre (cône unique) —
   seulement si le budget n'est pas tenu sans cela.
5. NE PAS instancier la foule (hors périmètre ; noter en piste P6 dans JOURNAL).

## Vérification finale (obligatoire)
```bash
cd /c/Users/johan/git/Life/Life/Qwen/AvatarCreator
for f in src/scenery/*.js src/main.js src/editor/ui.js src/core/lighting.js; do node --check --input-type=module < "$f" || echo "KO $f"; done
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/src/main.js
node tools/verify-browser.mjs P5-Scenery-final http://localhost:3000/ 3
cat screenshots/P5-Scenery-final-report.json   # errors: [] ; warnings à lister
```
Puis lire les 3 screenshots et cocher la checklist globale de `PLAN.md` (critères d'acceptation globaux).

## Critères d'acceptation
- Checklist `PLAN.md` "Critères d'acceptation globaux" entièrement cochée (ou chaque non-atteint
  explicitement justifié dans le rapport final).
- `git status` : seuls les fichiers attendus sont modifiés/créés (`src/scenery/*`, `src/main.js`,
  `src/editor/ui.js`, `src/core/lighting.js`, `JOURNAL.md`, `PLANS/P5-scenery/*`, `screenshots/P5-Scenery-*`).
- Ligne JOURNAL.md P5-Scenery renseignée (Contenu, Statut ✅ fait, Source code, Vérification browser).

## Format de sortie du sous-agent
Conclusion (budgets mesurés : draw calls, triangles, instances, FPS), fichiers modifiés,
commandes de vérification exécutées + résultat. Pas de dump de code.
