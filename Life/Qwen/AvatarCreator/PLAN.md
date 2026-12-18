# PLAN — Avatar Creator 3D pixelisé stylé

Objectif : application HTML autonome de création d'avatars 3D animés, style rétro-pixelisé
modernisé (recette Valheim : low-poly + éclairage moderne + post-process pixel), avec
générateur aléatoire au démarrage, animations (marche ⇄ idle, visage vivant), éditeur complet,
et export GLB + JSON réutilisable ailleurs.

## Décisions actées
- **Export** : GLB/glTF (three.js GLTFExporter) + JSON "avatar spec" (format maison compact).
- **Code** : mix — Qwen4 (LM Studio, API OpenAI-compatible `http://localhost:1234/v1`) propose,
  Claude valide/corrige/intègre. Sous-agents **strictement séquentiels**.
- **Stack** : Vanilla JS ES modules + three.js via CDN (import map). Zéro build.
  Test : serveur statique (`npx serve` ou équivalent) car les modules ES exigent http://.
- **Rendu** : low-poly (pièces rigides façon Valheim) + post-process pixelate (rendu en
  demi-résolution, upscaling nearest-neighbor, dithering, contours).

## Architecture des fichiers
```
AvatarCreator/
  index.html            — import map three.js, canvas, conteneur UI
  PLAN.md               — ce fichier
  src/
    main.js             — bootstrap : scène, boucle, orchestration
    core/
      renderer.js       — WebGLRenderer + pipeline post-process pixel (RT basse rés + upscale)
      lighting.js       — lumières : hémisphérique + directionnelle ombres + rim light + bloom léger
      controls.js       — orbite caméra simple (souris)
    avatar/
      schema.js         — schéma AvatarSpec (source de vérité, versionné) + validation/défauts
      builder.js        — AvatarSpec → hiérarchie de meshes low-poly (pièces rigides sur pivots)
      parts.js          — fabriques de pièces : têtes, cheveux, yeux, oreilles, nez, bouches, corps, vêtements
      palette.js        — palettes de couleurs cohérentes (teintes Valheim : terre, lin, fer...)
      random.js         — générateur aléatoire d'AvatarSpec (seedé, reproductible)
    animation/
      rig.js            — squelette logique : pivots nommés (hips, spine, head, arms, legs, jaw, eyelids)
      clips.js          — clips procéduraux : walk, idle (courbes sinusoïdales sur pivots)
      face.js           — clignement (aléatoire), regard (saccades vers caméra/hasard), tête, bouche (parle)
      animator.js       — machine à états : blend walk⇄idle, orchestration des animations faciales
    editor/
      ui.js             — panneau latéral : onglets (Corps, Visage, Cheveux, Vêtements, Couleurs)
      widgets.js        — sliders, color pickers, sélecteurs de forme, boutons aléatoire
    io/
      export.js         — export GLB (GLTFExporter + clips) + export JSON spec (fichier + copie presse-papier)
      import.js         — rechargement JSON spec / GLB → reconstruction avatar
  assets/               — (optionnel plus tard) textures pixel art générées procéduralement
```

## Schéma AvatarSpec (format d'export JSON — cœur du projet)
```jsonc
{
  "version": 1,
  "seed": 12345,
  "body": {
    "height": 1.0,            // multiplicateur de taille
    "build": 1.0,            // largesse
    "proportions": { "head": 1.0, "torso": 1.0, "legs": 1.0, "arms": 1.0 },
    "colors": { "skin": "#c9a07a", "hair": "#3b2a1e", "eyes": "#4a7fb5",
                 "outfitPrimary": "#6b4f35", "outfitSecondary": "#a89a7c" }
  },
  "face": {
    "eyes": { "shape": "round|narrow|sparkle|tired", "size": 1.0, "spacing": 1.0 },
    "eyebrows": { "shape": "none|flat|angled|thick", "angle": 0 },
    "nose": { "shape": "none|button|pointy|long" },
    "mouth": { "shape": "smile|neutral|frown|open|teeth" },
    "ears": { "shape": "none|round|pointy|long" },
    "beard": { "shape": "none|stubble|full" }
  },
  "hair": { "style": "bald|short|long|bun|mohawk|hood", "color": "#..." },
  "outfit": { "top": "tunic|armor|robe|none", "legs": "pants|skirt|none",
              "accessory": "none|belt|cape|scarf|hat" },
  "animations": { "walk": true, "idle": true, "face": true }
}
```
Principe : **toute l'apparence = une donnée JSON pure**. Le GLB exporté embarque la spec en
metadata (extra `gltf.extensions` / userData) + les clips d'animation, donc un avatar est
réutilisable des deux façons : maillage 3D standard (Blender/Unity/Godot) ou spec JSON
(régénérer avec le même builder dans n'importe quel projet web).

## Rig & animations (procédural, pas de skinning complexe)
- Pièces rigides attachées à des `Object3D` pivots nommés (style Roblox/Valheim) —
  animation = rotation/translation de pivots → export GLB propre via `AnimationClip`
  généré par échantillonnage des pivots (keyframes quaternion/position).
- **Walk** : balancier jambes (sin, phase opposée), bras opposés, rebond hanches, léger
  tangage tête. **Idle** : respiration (scale spine), micro-sway, pause bras.
- **Visage** : clignement (timer pseudo-aléatoire 2–6 s), saccades oculaires (regard vers
  caméra parfois, sinon erratique), mouvement de tête (look-at lent + bruit), bouche
  (mode "parle" : ouverture sinusoïdale déclenchable).
- Blend walk⇄idle par fondu linéaire de poses (pas de blend tree lourd : interpolation
  de valeurs de pivots, suffisant et exportable).

## Post-process pixel (style)
1. Rendu scène dans `WebGLRenderTarget` basse résolution (facteur ~4, nearest filter).
2. Pass fullscreen : upscale nearest + dithering ordered (Bayer 4x4) + quantization palette
   optionnelle + contour (Sobel sur luminance) → canvas affiché.
3. Ombres : shadow map PCF douce directionnelle ; rim light bleutée ; bloom très léger.

## Phases de construction (chaque phase = 1+ sous-agent séquentiel)
- **P0 — Scaffold** : index.html + import map three.js, renderer, caméra orbite, sol,
  éclairage, boucle render, post-process pixelate minimal. *Critère : scène 3D stylée visible.*
- **P1 — Spec + corps aléatoire** : schema.js, palette.js, random.js, builder.js (corps
  basique : tête, torse, bras, jambes), rig.js. *Critère : avatar aléatoire low-poly animé
  par respiration idle.*
- **P2 — Animations corps** : clips.js walk/idle, animator.js, switch au clic/touche.
  *Critère : marche ⇄ idle fluide.*
- **P3 — Visage vivant** : parts.js (variétés yeux/cheveux/bouches/oreilles/nez), face.js.
  *Critère : clignement, regard, tête, bouche actifs.*
- **P4 — Éditeur** : ui.js + widgets.js, tous les champs de la spec éditables en direct,
  bouton "aléatoire", seed visible. *Critère : on peut tout modifier à la main.*
- **P5 — Export/Import** : export.js (GLB + JSON), import.js, presse-papier, fichier
  téléchargeable. *Critère : un avatar exporté se recharge à l'identique.*
- **P6 — Polish** : vêtements/accessoires, bloom, contours renforcés, perf, README.

## Protocole sous-agents (contrainte 128k tokens Qwen)
- Un sous-agent = une phase (ou une demi-phase si fichier > 400 lignes).
- Brief autonome : objectif, liste fichiers+chemins, extrait du schéma pertinent,
  contraintes (ES modules, three.js via CDN, pas de build), format de sortie
  (conclusion + fichiers + commande de vérification, jamais de dump).
- Chaîne : le sous-agent rédige un prompt technique → l'envoie à Qwen4
  (`POST /v1/chat/completions`, modèle chargé dans LM Studio, `max_tokens` ≥ 8000) →
  récupère le code → Claude valide (syntaxe, cohérence spec) → intègre → vérifie avec
  une commande (chargement module / headless check).
- Journal d'avancement : `JOURNAL.md` (phase, statut, chemin Qwen utilisé, vérifications).
- **Validation navigateur (après chaque phase Px)** : agent custom `browser-verify`
  (`.claude/agents/browser-verify.md`) → script `tools/verify-browser.mjs` (Edge headless via
  puppeteer-core, serveur port 3000) → captures `screenshots/<PHASE>-{1,2,3}.png` +
  `<PHASE>-report.json` (erreurs console). L'agent analyse les images et corrige si besoin,
  puis met à jour JOURNAL.md. LM Studio est toujours actif : jamais de test de dispo.

## Risques / limites connues
- three.js par CDN impose d'épingler une version (r180+) ; GLTFExporter importé du même CDN.
- Pas de blend shapes : la bouche/les yeux sont des pièces séparées animées (cohérent avec
  le style low-poly, et exporte bien en GLB).
- Le post-process pixel à la Valheim exacte (ombres volumétriques, Herdalr-style) sera
  approximé ; on vise le look, pas le clone.