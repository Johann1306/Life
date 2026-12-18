# PLAN P5 — Décor "petit coin de paradis" (scenery)

Fonctionnalité : décor 3D procédural autour de la scène existante — sol herbeux, arbres/forêt,
herbe basse, plantes et fleurs, ciel + soleil + nuages, montagnes enneigées au fond, végétation
animée par un vent procédural (intensité/direction réglables).

## État de l'architecture existante (constats utiles aux sous-tâches)
- three.js **0.180.0** chargé par import map CDN (`index.html`) : `import * as THREE from 'three'`.
  Zéro build, zéro asset externe. Style low-poly : `MeshStandardMaterial({ flatShading:true, roughness:0.9 })`
  (helper `mat()` dans `src/avatar/builder.js`).
- `src/main.js` : crée `PixelRenderer`, `THREE.Scene` (background `0x1a1a2e`, `THREE.Fog(0x1a1a2e, 10, 30)`),
  caméra `PerspectiveCamera(50, aspect, 0.1, 100)`, `setupLighting(scene)`, `OrbitControlsMinimal`,
  `ControlPanel`, un sol `PlaneGeometry(20,20)` à y=0 (`receiveShadow`), 2 props de test, l'avatar, la foule.
  Boucle `tick()` : `controls.update()` → `animator.update(t,dt)` → `face.update(t,dt)` → `renderer.render(scene,camera)`.
- `src/core/renderer.js` : rendu de la scène dans une `WebGLRenderTarget` puis quad post-process
  (dither/quantize/sobel). Tout matériau de la scène passe par ce pipeline ; un `ShaderMaterial`
  custom doit rester compatible (pas de `gl_FragColor` en sortie de scène attendu en linéaire, three gère
  le tonemapping/colorspace par matériau).
- `src/core/lighting.js` : HemisphereLight + DirectionalLight clé (ombres, shadow camera ±5, far 30) + rim.
- `src/avatar/crowd.js` : foule = N `Group` complets (PAS d'InstancedMesh), cercle de rayon 3.5 m,
  `regenerate()` vide/reconstruit avec dispose. ~20 persos × ~20 meshes → déjà beaucoup de draw calls.
- `src/avatar/random.js` exporte `mulberry32(seed)` : RNG déterministe à réutiliser pour tout placement.
- `src/editor/widgets.js` : fabriques `section(title,{collapsible})` (retourne `sec` avec `sec.body`),
  `slider(label,min,max,step,value,onInput)`, `select`, `toggle`, `colorInput`, `numberInput`, `button`
  (toutes exposent `setValue`). `src/editor/ui.js` : `ControlPanel` assemble les sections dans son
  constructeur (`panel.append(this.#avatarSection(), this.#renderSection(), ...)`) ; pattern debounce
  `#onCrowdCount` (setTimeout 150 ms) pour les sliders coûteux.
- `JOURNAL.md` : tableau `| Phase | Contenu | Statut | Source code | Vérification |` — ligne P5 à mettre à jour
  (actuellement "P5 | Export GLB + JSON / import | à faire" : cette fonctionnalité décor sera taguée **P5-Scenery**
  pour ne pas entrer en conflit avec la ligne P5 existante).

## Décisions transverses (valables pour toutes les sous-tâches)
1. **Nouveau dossier `src/scenery/`** ; chaque sous-système expose une classe/fonction avec
   `constructor(scene, opts)`, `update(t, dt, wind)` et `dispose()` — même contrat que `Crowd`.
2. **Vent = module unique** (`src/scenery/wind.js`) : un objet d'uniforms partagé
   `{ uTime, uWindStrength, uWindDir, uWindGust }` injecté dans les matériaux de végétation via
   `material.onBeforeCompile` (patch du vertex shader three standard). Pas de CPU par instance.
3. **Instancing** : arbres, herbe, fleurs, plantes → `InstancedMesh` (1 draw call par type/variété).
   Le vent se fait par déformation au sommet (weight ∝ hauteur locale), jamais en déplaçant la base.
4. **Placement déterministe** : `mulberry32(seedScenery)` ; zone claire (clearing) de rayon ≥ 5 m autour
   de l'origine (foule ≤ rayon 3.5 + marge) ; densité réglable via un seed + multiplicateur.
5. **Ne pas casser** : post-process `PixelRenderer`, ombres des avatars, animation avatar/foule,
   sliders "Matériaux" du panneau (ils traversent TOUS les `MeshStandardMaterial` de la scène — voir risques).
6. **Vérification de chaque sous-tâche** : `node --check --input-type=module < <fichier>` sur chaque fichier
   .js créé/modifié, puis navigateur headless : `node tools/verify-browser.mjs P5-Scenery-Txx http://localhost:3000/ 3`
   (depuis la racine du projet, serveur `node serve.js` lancé) → lire `screenshots/P5-Scenery-Txx-report.json`
   (errors doit être vide) et les 3 PNG.

## Ordre d'exécution et dépendances
```
T01 (sol/terrain)  ──┬─► T03 (arbres/forêt) ──┐
T02 (vent)  ─────────┤                         ├─► T07 (panneau) ─► T08 (perf + vérif finale)
                      └─► T04 (herbe/fleurs/plantes) ┘
T05 (ciel/soleil/nuages)  [indépendant, après T01 pour la cohérence fog]
T06 (montagnes enneigées) [après T01/T05 : dépend du choix fog & camera far]
```
Ordre imposé (sous-agents strictement séquentiels) : **T01 → T02 → T03 → T04 → T05 → T06 → T07 → T08**.
T05 et T06 ne dépendent pas de T03/T04 mais sont planifiés après pour respecter la séquentialité ;
T07 intègre tout, T08 optimise/valide.

## Critères d'acceptation globaux
- [ ] Vue par défaut de la caméra : sol herbeux, arbres en forêt autour d'une clairière, herbe basse,
      fleurs/plantes dispersées, ciel dégradé + soleil + nuages, chaîne de montagnes enneigées à l'horizon.
- [ ] Vent visible : la végétation frémit ; sliders Intensité 0 → 0 = végétation figée, direction modifiable
      en temps réel (inclinaison cohérente entre arbres/herbe/fleurs).
- [ ] 0 erreur console ; pas de warning shader three ; avatar + foule toujours animés et visibles.
- [ ] Post-process inchangé : Pixel/Dither/Sobel/Quantization/Exposition continuent de fonctionner.
- [ ] FPS : ≥ 30 fps en headless swiftshader n'est pas requis, mais pas de chute < 10 fps sur machine réelle
      à 60 persos + décor complet ; draw calls scène ≤ ~120 (compté via `renderer.renderer.info.render.calls`).
- [ ] Pas de fuite : `dispose()` de chaque système libère géométries/matériaux/instancedMesh ;
      régénération densité × 3 sans croissance mémoire.
- [ ] JOURNAL.md : ligne P5-Scenery mise à jour (Contenu, Statut, Source code, Vérification).

## Risques et mitigations
| Risque | Impact | Mitigation |
|---|---|---|
| **Fog existante `Fog(10,30)` + caméra far 100** : tout > 30 m est noyé dans la couleur de fond ; montagnes invisibles | décor plat, montagnes absentes | T01/T06 : basculer sur `FogExp2` densité faible OU garder `Fog` mais matériaux montagnes `fog:false` + brouillard "peint" dans le vertex ; tester les deux, documenter le choix dans T06 |
| **Sliders Matériaux du panneau** (`forEachMaterial` dans `ui.js`) appliquent roughness/metalness/emissive à TOUS les matériaux de scène, y compris ciel/soleil/nuages/montagnes | ciel qui devient métallique/roughness modifié | T07 : marquer les matériaux décor "immuable" (`material.userData.locked = true`) et filtrer dans `forEachMaterial`, OU les créer en `MeshBasicMaterial`/`ShaderMaterial` non concernés ; T07 doit auditer |
| **Post-process custom** : un `ShaderMaterial` de végétation (si CPU) ou un `onBeforeCompile` qui casse la compilation | écran noir / erreurs shader | utiliser `onBeforeCompile` sur `MeshStandardMaterial` (préserve lighting + fog + shadows + colorspace) plutôt que ShaderMaterial brut ; vérifier `report.json.errors` à chaque Txx |
| **Ombres** : key light shadow camera ±5 / far 30 ; arbres hors zone sans ombre, ou ombres floues/absentes | forêt sans relief | T03/T08 : arbres proches (r<12) `castShadow=true`, foliage instanced `castShadow=true` (coûteux) ou faux "blob" ; documenter ; ne pas élargir la shadow camera sans mesurer |
| **Z-fighting** herbe/sol, plan de sol 20×20 vs nouveau terrain, nuages/montagnes coplanaires | scintillement | T01 : sol existant remplacé (pas superposé) ; herbe instancée avec base à y=0 et `polygonOffset` si besoin ; T06 montagnes en `renderOrder` bas + `depthWrite` adapté |
| **Perf GPU (16 Go VRAM partagée)** : trop d'instances, trop de draw calls, PMREM regénéré à chaque slider | chute FPS | T08 : budget par type (arbres ≤ 150 instances, herbe ≤ 4000, fleurs ≤ 600), 1 InstancedMesh par variété, frustumCulled, `instanceMatrix.setUsage(StaticDrawUsage)`, pas de PMREM par frame |
| **CDN three.js** : import map jsdelivr → nécessite Internet ; une version different de 0.180 pourrait changer le shader chunk à patcher | patch vent cassé | patcher via `#include <begin_vertex>` / chunks stables ; vérifier la version épinglée 0.180.0 ; si patch fragile, fallback CPU documenté dans T02 |
| **Foule non instanciée** (déjà ~400 draw calls) : le décor aggrave | FPS | T08 mesure `info.render.calls` avant/après ; instanciation de la foule HORS périmètre (noter dans JOURNAL comme piste P6) |
| **Caméra cadrée sur le visage au démarrage** (radius 0.6) : le décor est hors champ par défaut | screenshots de vérif vides | T07/T08 : prise de vue "zoom-out" supplémentaire dans la vérification (script puppeteer custom ou wheel) |

## Convention de nommage des briefs
`Txx-nom.md` dans ce dossier. Chaque brief est autonome : le sous-agent développeur n'y trouve que
les informations nécessaires. Briefs :
- `T01-sol-terrain.md`
- `T02-vent.md`
- `T03-arbres-foret.md`
- `T04-herbe-fleurs-plantes.md`
- `T05-ciel-soleil-nuages.md`
- `T06-montagnes-neige.md`
- `T07-panneau-reglages.md`
- `T08-perf-verification.md`
