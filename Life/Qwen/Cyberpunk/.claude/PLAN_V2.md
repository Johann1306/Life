# PLAN V2 — Cyberpunk Stickman Fighters : refonte complète

## Constat (audit franc)

Le projet actuel (TypeScript, ~7 500 lignes, 25 tests) a une architecture solide mais un
**résultat de jeu mauvais**. Causes racines identifiées :

| # | Problème | Cause technique |
|---|----------|-----------------|
| 1 | Animations molles, "3 variantes du même coup" | Poses trop proches, blending exponentiel trop lent, pas de pose "impact" exagérée |
| 2 | Combat lent | Frames de startup longues, pas de dash, pas de cancel, hitbox courte, pas de mobilité |
| 3 | Pas spectaculaire | Particules trop petites, pas de slow-mo, pas de zoom punch, pas de flash coloré, pas d'aura |
| 4 | Proportions hors-sujet | Braisons/cuisses trop courts vs torse, tête mal reliée |
| 5 | Pas d'aide touches | Aide statique sous le canvas, pas de panneau in-game ni de remapping |
| 6 | IA fade | Un seul pattern aléatoire, pas de lecture de l'adversaire, pas de difficulté |
| 7 | Pas de fun | Pas de feedback "juicy" : pas de hitstop variable, pas de KO cinématique, pas de combo counter stylé, pas d'audio punchy |

Références analysées : `Life/Qwen/Stickman/index_Claude.html` (Claude) et
`index_Gemini.html` (Gemini). Points à voler (sans copier le code) :
- Claude : pose par frame d'attaque (windup → hit), traînées de membres, ghosts, caméra zoom dynamique, combo counter, hitstop.
- Gemini : poses clés nommées et très exagérées, double-tap dash, squash/stretch, écharpe/traîne dynamique, HUD HTML stylé, timer de round.

## Décision de V2

**Réécriture du cœur du jeu, en gardant le build Vite/TS et les tests unitaires.**
On ne garde que ce qui sert le gameplay : boucle à pas fixe, input, math, squelette.
On réécrit : poses, moves, IA, combat feel, effets, HUD, scène de combat.

Objectif mesurable : à la fin, un joueur doit sentir **vitesse, poids et explosion** à chaque coup.

---

## V2.1 — Proportions du stickman (squelette)

- Échelle : tête 14 px, torse 52 px, bras 2×26 px, jambes 2×34 px (torse = 1,9× la longueur d'un avant-bras).
- Tête reliée au cou par un segment court (pas flottante).
- Épaules larges (2 points d'ancrage), bassin large (2 points) → silhouette lisible.
- Squash/stretch global (sx, sy) piloté par la pose : atterrisage, dash, KO.
- Contrainte : test unitaire `skeleton.unit.mjs` vérifie les longueurs de segments (±1 px).

## V2.2 — Animations : système de clips

- Chaque move a **3 poses clés obligatoires** : `windup` (anticipation exagérée, corps enroulé),
  `strike` (extension maximale, overshoot), `recover` (retour amorti).
- Blending **non linéaire** : sortie de pose rapide (ease-out cubic) sur startup, snap sur l'actif.
- Overshoot : la pose strike dépasse la cible de 15 % puis revient (spring sur 4 frames).
- Idle : respiration + garde montante/descendante, pas un sin simple.
- Marche : cycle 4 poses (contact, passing, contact inversé, passing) + bob du bassin.
- Réactions : hitstun (tête en arrière, bras ballants), knockdown (rotation corps complet), KO (corps au sol + rebond).
- Traînées : chaque membre rapide laisse une traînée lumineuse (position des 3 frames précédentes, composite `lighter`).
- Ghosts : 3 copies fantômes du squelette pendant dash et finisher.

## V2.3 — Combat rapide et varié

Frame data cible (à 60 fps, frames) :

| Move | Startup | Actif | Recovery | Dégâts | Knockback | Notes |
|------|---------|-------|----------|--------|-----------|-------|
| Jab (poing 1) | 3 | 3 | 6 | 4 | faible | chainable |
| Croisé (poing 2) | 4 | 4 | 9 | 7 | moyen | chainable |
| Uppercut (poing 3) | 6 | 5 | 16 | 14 | lancement | launch + juggle |
| Balayage (pied bas) | 5 | 4 | 10 | 6 | basse | brise garde basse |
| Pied élevé (pied 2) | 6 | 5 | 12 | 9 | moyen | anti-air |
| Roundhouse (pied 3) | 8 | 6 | 18 | 16 | projection | spin complet |
| Dash attack | 4 | 6 | 14 | 10 | poussée | double-tap |
| Saut attack | 3 | jusqu'atter. | 8 | 8 | — | air kick |
| Spécial (projectile) | 12 | 2 | 20 | 18 | — | coût 50 jauge |
| Rush (super) | 8 | 10 | 24 | 30 | cinematic | coût 100 jauge |

- **Dash** : double-tap direction, 8 frames à vitesse 12 px/f, invulnérable frame 1-4, cooldown 30 f.
- **Cancel** : un coup touché peut être annulé dès le frame actif+1 par la chaîne suivante (buffer 10 f).
- **Juggle** : un launch permet 1 coup aérien de plus avant que la cible tombe.
- **Parry** : garde tenue dans les 4 premiers frames = parry (stun attaquant 20 f, jauge +20).
- **Chip damage** : garde = 20 % dégâts, blockstun 8 f.
- **Hitstop variable** : 2 f (jab) → 6 f (finisher) → 14 f (KO) + slow-mo 0,3× pendant 40 f au KO.

## V2.4 — Effets spectaculaires

- Impact : étoile blanche + anneau de choc coloré + 20-60 étincelles directionnelles + flash radial.
- Super slow-mo + zoom punch (×1,25) + flash plein écran coloré sur finisher et KO.
- Aura du combattant quand jauge ≥ 50 (halo pulsé au sol + particules montantes).
- Projectile : orbe multi-couches (cœur blanc, halo coloré, rayons rotatifs), traînée de particules.
- Sol : fissures néon qui s'illuminent sous les pieds à l'impact (décale 20 f).
- Arène : parallaxe 3 couches (skyline lointain, buildings moyens, néons proches), pluie de données,
  reflet au sol inversé des combattants, scanlines légères, vignette.
- Combo counter : texte géant qui grossit et tremble, couleur du combo.

## V2.5 — Audio

- SFX procéduraux (Web Audio) : whoosh (noise filtré), impact (square burst + lowpass sweep),
  block (click métallique), KO (sub drop + reverse cymbal), dash (pitch riser).
- BGM : boucle synthwave générée procéduralement (basse + arpège), tempo monte pendant les combos.

## V2.6 — HUD et aide touches

- HUD dessiné sur canvas (pas de DOM pour le combat) : barres de vie avec dégât différé (barre ambre),
  jauge spéciale, pips de rounds, timer 99, nom des combattants, compteur de combo.
- **Panneau d'aide touches** :
  - Écran titre : tableau des touches J1/J2 avec touches stylées (kbd).
  - En jeu : touche `H` affiche/masque un panneau semi-transparent ; `F1` aussi.
  - Pause (`Échap`/`P`) : menu avec aide touches, choix de difficulté, retour menu, rejouer.
- Détection de mode 2 joueurs automatique : si J2 appuie sur une touche avant le début, bascule en 2P.

## V2.7 — IA

- 3 difficultés (Facile / Normal / Insane) choisies au menu et en pause.
- IA par machine à états avec "intention" (approcher, harceler, zone, défendre, punir) réévaluée toutes les 10-40 f.
- Lecture : blocage si attaque détectée (probabilité selon difficulté), esquive par dash, punition si l'adversaire est en recovery.
- Anti-rush : l'IA recule si acculée, utilise le spécial à distance, le rush quand jauge pleine.
- Insane : parry, juggle, combo complet régulier.

## V2.bis — Défense (règle utilisateur, figée)

- La défense se fait **uniquement en reculant** (pas de touche de garde dédiée).
- **Défense haute** : reculer. Joueur 1 (à gauche) : touche `Q`. Joueur 2 (à droite) : touche équivalente symétrique (touche de recul côté opposé).
- **Défense basse** : reculer + se baisser. Joueur 1 : `Q` + `S`.
- **Aucune autre touche associée à la défense** (pas de touche de block séparée, ni de garde sur place).
- À implémenter : InputMap (retirer toute touche block dédiée), Fighter (état guard dérivé de « recul » + « recul+crouch »), IA, panneau d'aide touches.

## V2.8 — Game feel global

- Caméra : zoom dynamique selon distance (comme référence Claude), shake directionnel, hitstop global.
- Screen flash coloré (couleur du joueur qui frappe) sur coups lourds.
- "Freeze frame" de 2 frames au premier contact d'un combo.
- Knockback avec friction au sol, rebond au sol pour KO (vy=5 puis settle).

---

## Ordre d'implémentation (pipeline séquentiel, une tâche = une fenêtre neuve)

Chaque tâche : Explorer (si besoin) → Planner → Coder → Reviewer → commit `Phase V2.x`.
Mise à jour de `.claude/TASKS.json` après chaque tâche. Tests unitaires mis à jour/ajoutés.

| Phase | Contenu | Fichiers principaux | Test |
|-------|---------|---------------------|------|
| V2.0 | Scaffold : supprimer ce qui est mort, config de base, palette, constantes de frame data | config/, core/Loop, core/Game | build + tests existants |
| V2.1 | Squelette proportionné + squash/stretch | animation/Skeleton, Pose | skeleton.unit |
| V2.2 | Système de clips + toutes les poses (idle, walk, jump, 3×poing, 3×pied, dash, hit, ko, spécial) | animation/Clip, Animator, Pose | pose-clip, animator |
| V2.3 | MoveSet complet (frame data du tableau ci-dessus) + combos + cancel + buffer | combat/Move, MoveSet, Combo | moveset, combo |
| V2.4 | Combat feel : hitstop variable, juggle, parry, knockback, KO | combat/CombatSystem, entities/Fighter | fighter, combat |
| V2.5 | Dash, double-tap, invulnérabilité, saut attack | entities/Fighter, core/Input | input, fighter |
| V2.6 | Effets : particules directionnelles, anneaux, flash, zoom punch, slow-mo, traînées, ghosts | effects/* | particles, shake-flash, neon-glow |
| V2.7 | Arène : parallaxe, reflet, pluie, fissures | scenes/Arena | arena |
| V2.8 | IA 3 difficultés + lecture | ai/AIController | ai-controller |
| V2.9 | Audio procédural | audio/* | audio |
| V2.10 | HUD canvas + panneau d'aide (titre, H, pause) + menu pause | ui/HUD, scenes/MenuScene, FightScene | hud, fight-scene |
| V2.11 | Écrans : titre, intro round, KO, résultat, rejouer | scenes/*, main.ts | result-scene, e2e |
| V2.12 | Polish final : équilibrage frame data, perf (60 fps mesuré), e2e visuel | tous | e2e |

## Critères d'acceptation globaux

1. `npm run build` sans erreur TS, `npm test` vert.
2. 60 fps stables avec 2 combattants + 200 particules (mesuré en e2e headless).
3. Un combo poing×3 se fait en moins de 0,6 s et projette l'adversaire.
4. Le panneau d'aide est visible depuis le titre, en jeu (H) et en pause.
5. L'IA "Insane" gagne au moins 50 % des rounds contre un joueur moyen.
6. Comparatif visuel captures d'écran avant/après : animation lisible, impacts explosifs.
