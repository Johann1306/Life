# PLAN — Cyberpunk Stickman Fighters

## Contexte global (≤ 1000 tokens)

**Jeu** : jeu de combat 2D de type Mortal Kombat / Street Fighter avec des stickmen
(bonhommes en bâton) dans un univers cyberpunk. Ultra dynamique, explosif, intense, fun,
spectaculaire. Le poids doit être mis sur : animation fluide des combattants, coups,
effets de lumière, effets spéciaux (visuels et sonores), ambiance de la zone de combat.

**Stack** : HTML, TypeScript, CSS. Rendu sur Canvas 2D. Build via Vite.
Aucune dépendance runtime externe (performance temps réel critique).

**Modes** : solo (vs IA) et 2 joueurs en local sur un seul clavier.

**Combattants** : deux stickmen néon, un rouge-magenta et un cyan-jaune, même squelette,
palettes et styles visuels distincts.

**Contrôles par joueur** : déplacement, saut, crouch, 4 attaques (poing haut, poing bas,
pied haut, pied bas), 2 défenses (haute, basse), 1 spécial, 1 rush.

**Combos** : chaque attaque de base a une chaîne de 3 coups. La finalisation (3e coup) a
2 variantes, choisies par direction (forward = variante A agressive, back = variante B
défensive/reset). Soit 4 chaînes × 4 moves (2 base + 2 variantes finales) = 16 moves
d'attaque, plus 1 spécial et 1 rush = 18 moves au total.

**Résolution logique** : 1280×720, mise à l'échelle CSS pour remplir la fenêtre.

**Boucle** : physique à pas fixe 60 Hz (accumulateur), rendu sur requestAnimationFrame.

**Arborescence cible** :
src/
core/ Loop, Game, Math, Input, StateMachine
entities/ Fighter, Stickman, Projectile
combat/ Move, MoveSet, Hitbox, CombatSystem, Combo
animation/ Skeleton, Pose, Clip, Animator
effects/ ParticleSystem, ScreenShake, Flash, NeonGlow
audio/ AudioManager
scenes/ Scene, MenuScene, FightScene, ResultScene, Arena
ui/ HUD, InputMap
ai/ AIController
config/ GameConfig, Colors


**Contraintes de dev** : exécution strictement séquentielle (aucun sous-agent en
parallèle). Chaque tâche = une fenêtre de contexte neuve. Pipeline
Explorer → Planner → Coder → Reviewer pour chaque tâche. Mettre à jour
`.claude/TASKS.json` après chaque tâche.

## Décisions d'architecture clés

1. **Canvas 2D pur**, pas de DOM pour le combat, pas de framework réactif.
   Raison : 60 fps garantis avec particules + glow + screen shake, pas de GC spike.
2. **Animation squelettique** — chaque stickman a ~15 joints (head, neck, spine, hip,
   shoulders L/R, elbows L/R, hands L/R, hips L/R, knees L/R, feet L/R). Poses =
   snapshots de positions 2D relatives au hip. Animation = interpolation entre poses
   avec easing.
3. **Hitbox/hurtbox AABB** — rectangles alignés axes, suffisant pour des stickmen.
   Hurtbox segmentée en 3 zones : head (haute), torso (haute), legs (basse). Une
   attaque `level: high` touche head + torso ; une attaque `level: low` touche legs.
4. **Machine à états par combattant** — IDLE, WALK, CROUCH, JUMP, ATTACK, HITSTUN,
   BLOCKSTUN, RUSH, KO. Les attaques portent leurs propres sous-états
   startup / active / recovery.
5. **Système de combo par cancel windows** — chaque move a une fenêtre de cancel
   (startup + active + une partie du recovery) durant laquelle le coup suivant de la
   chaîne peut être entré. Choix de variante finale par direction (forward = A,
   back = B).
6. **Défense** — deux boutons dédiés (block_high, block_low). La résolution compare le
   niveau du bloc avec le niveau de l'attaque. Bon niveau = blockstun + chip 20 %.
   Mauvais niveau = dégâts pleins.
7. **Fixed timestep 60 Hz** — physique déterministe, indépendante du rendu.
8. **Glow néon** via `ctx.shadowBlur` + `globalCompositeOperation = 'lighter'`,
   double passe (halo + core). Pas de post-processing coûteux.
9. **Audio** via Web Audio API. SFX courts en `public/audio/` (ou procéduraux si
   possible). BGM : un thème menu, un thème combat.
10. **Collision entre combattants** — les deux fighters ne se traversent pas
    (push-out horizontal simple). Pas de collision verticale entre eux.

## Contrôles par défaut

- **P1** : A/D déplacement, W saut, S crouch, F poing haut, G poing bas,
  R pied haut, T pied bas, V block haut, B block bas, Espace spécial, Shift rush.
- **P2** : ←/→ déplacement, ↑ saut, ↓ crouch, Pavé 1 poing haut, Pavé 2 poing bas,
  Pavé 3 pied haut, Pavé 4 pied bas, Pavé 5 block haut, Pavé 6 block bas,
  Pavé 0 spécial, Pavé Entrée rush.

(Ces mappings sont centralisés dans `InputMap.ts` pour être modifiables en un seul
endroit.)

---

## État de la progression

| Phase | Tâches | État |
|---|---|---|
| 1 — Fondations | T-001 à T-004 | **DONE** (validé navigateur headless, 2026-12-20) |
| 2 — Input et état | T-005, T-006 | **DONE** (validé 2026-12-20) |
| 3 — Squelette et animation | T-007, T-008, T-009 | **DONE** (validé 2026-12-20) |
| 4 à 10 | T-010 à T-026 | TODO |

## Micro-tâches

### Phase 1 — Fondations

#### T-001 — Setup projet
- **Fichier(s) cible(s)** : `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/main.ts`
- **Dépendances** : aucune
- **Résumé de l'existant** : _(à remplir par l'Explorateur)_
- **Plan d'implémentation** : _(à remplir par le Planificateur)_
- **Critères d'acceptation** : `npm run dev` lance le serveur ; la page affiche un canvas 1280×720 centré avec le titre « Cyberpunk Stickman Fighters » ; aucune erreur console ; TS strict activé.
- **Résumé réel** : Setup Vite + TS strict (noUncheckedIndexedAccess, exactOptionalPropertyTypes), canvas #game 1280x720, favicon SVG inline, scripts dev/build/preview/test, e2e puppeteer-core (tests/e2e.mjs). Validé 2026-12-20 : 0 erreur console, 59.9 fps.
- **Statut** : DONE

#### T-002 — Utilitaires mathématiques
- **Fichier(s) cible(s)** : `src/core/Math.ts`
- **Dépendances** : T-001
- **Résumé de l'existant** : _(à remplir par l'Explorateur)_
- **Plan d'implémentation** : _(à remplir par le Planificateur)_
- **Critères d'acceptation** : exporte au minimum Vec2, clamp, lerp, easeInQuad, easeOutQuad, easeInOutQuad, easeInCubic, easeOutCubic, easeInOutCubic, easeOutBack, easeOutExpo, rand, randRange, approach, distance. Chaque fonction documentée JSDoc. Aucune dépendance externe.
- **Résumé réel** : src/core/Math.ts : Vec2 immuable, ops avec out-param, easings, rand, approach, distance. Testé par tests/math.unit.mjs.
- **Statut** : DONE

#### T-003 — Configuration centralisée
- **Fichier(s) cible(s)** : `src/config/GameConfig.ts`, `src/config/Colors.ts`
- **Dépendances** : T-001
- **Résumé de l'existant** : _(à remplir par l'Explorateur)_
- **Plan d'implémentation** : _(à remplir par le Planificateur)_
- **Critères d'acceptation** : toutes les constantes tunables y sont (résolution, gravité, vitesses, durées d'états, damages, knockbacks, timings d'animations, tailles de hitbox). Palette cyberpunk définie dans Colors.ts (cyan #0ff, magenta #f0f, jaune #ff0, violet, noir profond, etc.). Aucune constante magique ailleurs dans le code.
- **Résumé réel** : GameConfig.ts (14 sections as const) + Colors.ts (PALETTE, P1_PALETTE, P2_PALETTE).
- **Statut** : DONE

#### T-004 — Boucle de jeu à pas fixe
- **Fichier(s) cible(s)** : `src/core/Loop.ts`, `src/core/Game.ts`
- **Dépendances** : T-001, T-002
- **Résumé de l'existant** : _(à remplir par l'Explorateur)_
- **Plan d'implémentation** : _(à remplir par le Planificateur)_
- **Critères d'acceptation** : Loop = accumulateur 60 Hz avec clamp anti-spirale-de-la-mort, callbacks `update(dt)` et `render(alpha)`. Game = orchestrateur (init, loop, scène courante). FPS stable à 60, aucune dérive temporelle.
- **Résumé réel** : Loop.ts accumulateur 60 Hz (clamp MAX_STEPS_PER_FRAME, FPS glissant sans allocation), Game.setScene, interface Scene, TitleScene.
- **Statut** : DONE

### Phase 2 — Input et état

#### T-005 — Input manager multi-joueurs
- **Fichier(s) cible(s)** : `src/core/Input.ts`, `src/ui/InputMap.ts`
- **Dépendances** : T-002, T-003, T-004
- **Résumé de l'existant** : Rien : aucun module input, pas de DOM utilisé en dehors de main.ts/Game.ts.
- **Plan d'implémentation** : 1) `src/ui/InputMap.ts` : données seules (types PlayerId/ActionId, INPUT_MAP p1/p2 x 12 actions via `event.code`, PREVENT_DEFAULT_CODES, `codesFor`). 2) `src/core/Input.ts` : class Input(target = window), trois sets held/pressed/released par code, `e.repeat` ignoré, blur vide tout, `clearEdges()` consomme les edges, `destroy()`. 3) Câblage : Game possède `readonly input`, `clearEdges()` après `scene.update(dt)` dans le wrapper update, `reset()` dans stop() ; main.ts expose `window.__game`. 4) Tests : `tests/input.unit.mjs` (34 assertions, FakeTarget) + bloc clavier e2e (KeyF/Numpad1).
- **Critères d'acceptation** : P1 et P2 peuvent presser des touches simultanément sans interférence. Key repeat ignoré. API : `isHeld`, `justPressed`, `justReleased`. Edge detection ne dure qu'une frame. Mappings P1/P2 définis dans InputMap.ts.
- **Résumé réel** : Validé 2026-12-20 : tsc 0 erreur, unit 34 assertions PASS, e2e PASS (~60 fps). P1 rush = ShiftLeft/ShiftRight, P2 rush = NumpadEnter (≠ Enter).
- **Statut** : DONE

#### T-006 — Machine à états générique
- **Fichier(s) cible(s)** : `src/core/StateMachine.ts`
- **Dépendances** : T-002, T-004
- **Résumé de l'existant** : _(à remplir par l'Explorateur)_
- **Plan d'implémentation** : _(à remplir par le Planificateur)_
- **Critères d'acceptation** : FSM typée avec états, transitions, `onEnter`/`onUpdate`/`onExit`, durée d'état optionnelle, auto-transition en fin d'état. Exemples d'usage dans les commentaires. Peut définir un état de 12 frames qui transitionne automatiquement.
- **Résumé de l'existant** : Aucun FSM avant cette tâche ; `TIMING.fixedStepHz`/`fixedDt` (GameConfig) et `STATE_TIMING` existent déjà ; style de référence `src/core/Input.ts` et harnais `tests/input.unit.mjs`.
- **Plan d'implémentation** : 1) `src/core/StateMachine.ts` : `interface StateDef<S>` (enter/update/exit, duration en frames, next) + `class StateMachine<S extends string>` ; états = union de chaînes, pas de graphe déclaré, guard optionnel ; sémantique update(dt) : horloge en frames (`dt * TIMING.fixedStepHz`), tout `setState` différé à la fin du prochain update, auto-sortie `next ?? defaultState` quand `elapsed >= duration`, `update` du nouvel état non appelé pendant le step de transition, setState d'un état inconnu = throw (sauf `force`), `Map.get ?? emptyDef` (pas de `!`). 2) Exemple Fighter 4+3+5 = 12 frames en commentaire de tête. 3) `tests/statemachine.unit.mjs` (compilation tsc strict vers mkdtemp + 9 scénarios). 4) Câblage package.json + SKILL.md.
- **Statut** : DONE

### Phase 3 — Squelette et animation

#### T-007 — Squelette stickman
- **Fichier(s) cible(s)** : `src/animation/Skeleton.ts`
- **Dépendances** : T-002, T-003
- **Résumé de l'existant** : src/core/Math.ts (Vec2), GameConfig/Colors ; aucun code d'animation existant ; TitleScene seul écran.
- **Plan d'implémentation** : JointId (16 joints) défini dans GameConfig + section SKELETON (jointIds, proportions, defaultPose) ; Skeleton.ts exporte Skeleton, SkeletonStyle, defaultSkeleton(), drawSkeleton() (glow 2 passes lighter/source-over) ; démo dans TitleScene (scale 120, origin 200/500) ; tests/skeleton.unit.mjs.
- **Critères d'acceptation** : ~15 joints définis (head, neck, spine, hip, shoulders L/R, elbows L/R, hands L/R, hips L/R, knees L/R, feet L/R). Pose idle debout par défaut (~1.8 unités de haut, largeur d'épaules ~0.5). Fonction `draw(ctx, joints, style)` rendant les os en lignes et la tête en cercle, avec glow néon. Un stickman debout est visible à l'écran.
- **Statut** : DONE

#### T-008 — Système de poses et clips
- **Fichier(s) cible(s)** : `src/animation/Pose.ts`, `src/animation/Clip.ts`
- **Dépendances** : T-007
- **Résumé de l'existant** : Vec2 + easings (8 fonctions) dans src/core/Math.ts ; JointId/SKELETON/defaultPose dans GameConfig ; Skeleton.ts (T-007) ; pattern de test .mjs sans framework.
- **Plan d'implémentation** : Pose.ts = alias `Pose` de Skeleton + fabriques idlePose/armRaisedPose/clonePose (copies fraîches) ; Clip.ts = Easing, Keyframe {time,pose,easing}, Clip, sampleClip(clip,t,out?) (clamp [0,1], easing du keyframe gauche, lerp par joint, out en place) ; Clip reste en 0..1, la conversion secondes revient à l'Animator (T-009) ; tests/pose-clip.unit.mjs + script test:poseclip.
- **Critères d'acceptation** : Pose = Record<JointId, Vec2> relatif au hip. Clip = liste de keyframes `{time (0..1), pose, easing}`. Interpolation automatique avec easing. Type-safe sur les noms de joints. Peut interpoler idle → bras levé en 0.2 s.
- **Statut** : DONE (revue APPROVED, nits non bloquants : tunables bras levé → GameConfig, casts `as Keyframe`, pas de helper secondes→t)

#### T-009 — Animator
- **Fichier(s) cible(s)** : `src/animation/Animator.ts`
- **Dépendances** : T-008
- **Résumé de l'existant** : sampleClip(clip,t,out?) (T-008) ; easings + TIMING.fixedStepHz (GameConfig) ; aucun Animator ni section ANIMATION n'existait ; Clip sans durée → conversion secondes→t à charge de l'Animator.
- **Plan d'implémentation** : classe Animator (buffer courant stable, pas d'alloc par frame) ; play(clip, durationSec, loop, speed) → playBlend(..., ANIMATION.defaultBlendFrames) ; t = frames*speed/(durationSec*60), wrap si loop sinon clamp + finished ; blend N frames avec w = easeInOutQuad(frames_blend/N), blendFrom cloné une fois au play ; respiration procédurale sin sur head/neck/shoulderL/shoulderR ; tunables GameConfig.ANIMATION (transitionToAttack 3, transitionToIdle 8, defaultBlendFrames 3, breathAmplitude 0.02, breathPeriodHz 0.4) ; throws français sur speed/duration <= 0 ; tests/animator.unit.mjs + script test:animator.
- **Critères d'acceptation** : API `play(clip, loop, speed)`, `update(dt)`, `currentPose()`. Blend entre deux clips sur N frames. Boucle idle qui « respire ». Transition propre vers pose d'attaque en 3 frames, retour en 8 frames.
- **Statut** : DONE (revue APPROVED, nits non bloquants : tSec cumule indéfiniment, update avant play non documenté, respiration testée partiellement, atomicité des throws non assertée)

### Phase 4 — Fighter et rendu

#### T-010 — Entité Fighter (physique + état)
- **Fichier(s) cible(s)** : `src/entities/Fighter.ts`
- **Dépendances** : T-005, T-006
- **Résumé de l'existant** : `GameConfig` exposait PHYSICS (gravity, friction, walkSpeed, jumpVelocity, pushOutDistance/Factor, groundY, wallMargin), FIGHTER.maxHealth, STATE_TIMING (hitstun, rush) ; `StateMachine<S>` générique (setState différé) ; `PlayerId` dans `ui/InputMap`. Aucun Fighter.
- **Plan d'implémentation** : `src/entities/Fighter.ts` (FighterState, InputState, NEUTRAL_INPUT, class Fighter : FSM 9 états, auto-face, friction/gravité, push-out statique) ; tunables ajoutés à GameConfig (PHYSICS.airControl, PHYSICS.rushSpeed, STATE_TIMING.attackPlaceholder, STATE_TIMING.blockstunBase) ; `tests/fighter.unit.mjs` + script `test:fighter`.
- **Critères d'acceptation** : Fighter avec position, vélocité, facing (±1), santé 100, FSM (IDLE/WALK/CROUCH/JUMP/ATTACK/HITSTUN/BLOCKSTUN/RUSH/KO), gravité, friction. Méthodes `applyInput(inputState)`, `update(dt)`, `takeHit(damage, knockback, hitstun)`. Marche, saut, chute, knockback fonctionnels. Collision horizontale entre les deux fighters (push-out).
- **Résumé réel** : Fighter implémenté (tsc strict OK, `tests/fighter.unit.mjs` PASS : marche, saut/atterrissage, knockback/hitstun, KO, push-out + murs, facing auto, crouch, rush cooldown, reset). Knockback : `vx = -knockback.x * facing`. BLOCKSTUN déclaré mais jamais déclenché en T-010 (drapeau `blocking` seul). Corrections post-revue : (1) contrôle aérien ne met plus `vx` à 0 quand `dir === 0` (knockback/airFriction préservés, cible `walkSpeed * airControl` jamais dépassée) ; (2) `jump/rush/special` déclenchés sur front montant uniquement (`prevJump/prevRush/prevSpecial`, plus de bunny-hop en tenant saut) ; (3) re-hit pendant HITSTUN rafraîchit la durée (`setState('HITSTUN', true)` + `reset()`, sans changer l'API StateMachine).
- **Statut** : DONE (tests unitaires ; validation navigateur à la T-011)

#### T-011 — Rendu du stickman combattant
- **Fichier(s) cible(s)** : `src/entities/Stickman.ts`
- **Dépendances** : T-007, T-009, T-010
- **Résumé de l'existant** : `Fighter` expose `state` (9 états FSM), `blocking`, `facing`, `x`, `y`.
  `Animator` (play/update/currentPose, respiration sur tête/cou/épaules), `drawSkeleton(ctx, joints, style)`
  (glow additif + trait, save/restore propre), `SkeletonStyle` (`glowBlur` optionnel), `FIGHTER_PALETTES`.
- **Plan d'implémentation** : `RENDER.stickmanScale: 90` ; `src/entities/Stickman.ts` (table de clips gelée au
  chargement, Animator/style pré-alloués, `play` sur changement d'état ou de garde, miroir par transformation
  du contexte, hip à `y - 0.5*scale`) ; hook `?stickmen` dans `TitleScene` (2 fighters, input cyclique) ;
  `tests/stickman.unit.mjs` (script `test:stickman` dans la chaîne `test`).
- **Critères d'acceptation** : deux stickmen visibles, un rouge-magenta et un cyan-jaune, avec glow, positions et poses reflétant l'état Fighter. Le rendu se rafraîchit à chaque frame sans allocation excessive.
- **Statut** : DONE (tsc --noEmit OK ; npm test : unit + e2e PASS)

### Phase 5 — Combat

#### T-012 — Définition des moves
- **Fichier(s) cible(s)** : `src/combat/Move.ts`, `src/combat/MoveSet.ts`
- **Dépendances** : T-008, T-010
- **Résumé de l'existant** : aucun code de combat préexistant (T-008 ne fournit que les tunables GameConfig : DEFAULT/HEAVY/LIGHT_MOVE_TIMING, DAMAGE, KNOCKBACK, STATE_TIMING, TIMING.hitstop, HITBOX lightReach/heavyReach/attackHeight/bodyWidth/bodyHeight, FIGHTER.chipMultiplier).
- **Plan d'implémentation** : (1) GameConfig : DAMAGE.special, KNOCKBACK.special/rush, MOVE_CLIP_NAMES, MOVE_DAMAGE/KNOCKBACK/HITSTUN/HITSTOP/REACH/SFX, MOVE_DEFS par famille. (2) Move.ts : types MoveId (18), MoveLevel, ClipRef, HitboxSpec, Move (tout readonly). (3) MoveSet.ts : MOVE_TABLE/CHAIN_TABLE, hitboxFor, makeMove (deep-freeze, chip=damage*chipMultiplier, blockstun=base*mult, launcher ⟺ 3A), MOVES, MOVE_IDS, getMove, isChainable. (4) tests/moveset.unit.mjs + script test:moveset. (5) api-contracts.
- **Critères d'acceptation** : type Move = `{id, name, startup, active, recovery, damage, hitbox (relatif au fighter), hitstun, knockback, cancelInto: MoveId[], animation: ClipRef, sfx: string, level: 'high'|'low'}`. 18 moves définis : HP1, HP2, HP3A, HP3B, LP1, LP2, LP3A, LP3B, HK1, HK2, HK3A, HK3B, LK1, LK2, LK3A, LK3B, special, rush. Chaînes valides (cancelInto pointe vers le bon move suivant), timings cohérents (startup 4–10f, active 2–4f, recovery 8–16f).
- **Statut** : DONE

#### T-013 — Hitbox / hurtbox
- **Fichier(s) cible(s)** : `src/combat/Hitbox.ts`
- **Dépendances** : T-012
- **Résumé de l'existant** : T-012 fournit `Move`/`HitboxSpec`/`MoveLevel` (spec relative aux pieds, x avant, y négatif) ; `GameConfig.HITBOX` (bodyWidth 40, bodyHeight 120, headRadius 14, attackHeight 50) ; `MoveSet.MOVES` ; pattern de test CommonJS compilé en temp (`tests/moveset.unit.mjs`). Aucun module de détection n'existait.
- **Plan d'implémentation** : `src/combat/Hitbox.ts` (Node-importable, sans DOM) : types readonly `Box`, `HitZone`, `HurtboxSet`, `AttackState`, `HitboxSource` (structurel, satisfait par Fighter en T-014) ; `isActiveFrame` (fenêtre semi-ouverte `[startup, startup+active)`) ; `specToWorld` (bord gauche = facing 1 ? `src.x+s.x` : `src.x-s.x-s.w`, top `src.y+s.y`) ; `getActiveHitbox` ; `overlaps` (intersection ouverte) ; `buildHurtboxSet(x, feetY, facing)` (head `[feetY-bodyHeight-2r, feetY-bodyHeight]`, torso `[feetY-bodyHeight, feetY-attackHeight]`, legs `[feetY-attackHeight, feetY]`, largeur bodyWidth centrée) ; `checkHit` (low → legs, high → head/torso, ordre head, torso, legs). Test `tests/hitbox.unit.mjs`, script `test:hitbox`.
- **Critères d'acceptation** : types Box et HurtboxSet (head, torso, legs). `getActiveHitbox(fighter)` renvoie la hitbox active du move courant. `checkHit(hitbox, hurtboxes)` renvoie la zone touchée ou null, avec miroir X selon le facing. Attaque haute touche head+torso, attaque basse touche legs uniquement.
- **Statut** : DONE

#### T-014 — Résolution de combat
- **Fichier(s) cible(s)** : `src/combat/CombatSystem.ts`, `src/entities/Fighter.ts`, `tests/combat.unit.mjs`, `package.json`
- **Dépendances** : T-010, T-012, T-013
- **Résumé de l'existant** : T-012 fournit `Move`/`MOVES` figés (18 moves, chip = damage × 0.2) ; T-013 fournit `getActiveHitbox`/`buildHurtboxSet`/`checkHit` ; `Fighter` (T-010) expose FSM, `takeHit`, `InputState` ; `GameConfig` : `TIMING.hitstop`, `FIGHTER.chipMultiplier`, `STATE_TIMING.blockstunBase/rushInvuln`, `KNOCKBACK.blockedMultiplier`.
- **Plan d'implémentation** : `Fighter` : `InputState` += `punchHigh/punchLow/kickHigh/kickLow` (états tenus, fronts montants résolus par le CombatSystem), `blockLevel: 'high'|'low'|'none'` synchronisé à `applyInput`, verrou `inAttack` pendant un ATTACK ; `startAttack(move)` (durée startup+active+recovery, remplace attackPlaceholder) ; `takeBlockedHit(chip, knockback, blockstun)` (chip, recul × `blockedMultiplier`, BLOCKSTUN) ; `takeSelfDamage` (rush). `src/combat/CombatSystem.ts` : `class CombatSystem(fighters)` — `step(inputs)` ordre : gel hitstop → fronts montants des 4 boutons → advancement des frames → `applyInput`+`update` → détection RUSH (invulnérabilité) → résolution A→B puis B→A (un move ne touche qu'une fois) ; blocage ssi `victim.blocking && victim.blockLevel === move.level` → chip+BLOCKSTUN (`blocked:true`, pas de hitstop), sinon `takeHit`+hitstop global ; `onHit(HitEvent)`, `onKO` (une fois), `attackOf(f): AttackState`, `get hitstop`, `reset()`. Maps internes (compatible `noUncheckedIndexedAccess`). Moves jamais mutés. Test `tests/combat.unit.mjs`, script `test:combat`.
- **Critères d'acceptation** : détection par frame des hits entre les deux fighters. Application : damage, hitstun, knockback, hitstop 2–4 frames, déclenchement des effets (particules, shake, flash). Block correct : blockstun + chip 20 %. Block incorrect : dégâts pleins. Un coup porté déclenche hitstop, recul, perte de vie, effet visuel.
- **Statut** : DONE

#### T-015 — Système de combo
- **Fichier(s) cible(s)** : `src/combat/Combo.ts`, `src/combat/MoveSet.ts`, `src/combat/CombatSystem.ts`, `src/entities/Fighter.ts`, `src/config/GameConfig.ts`, `tests/combo.unit.mjs`, `package.json`
- **Dépendances** : T-012, T-014
- **Résumé de l'existant** : T-012 fournit `Move` figé avec `cancelInto: MoveId[]` et `CHAIN_TABLE` (HP1→HP2→HP3A/HP3B) ; T-014 fournit `CombatSystem.step` (fronts montants, hitstop, résolution des impacts, `attackOf`) et `Fighter.startAttack` (setState ATTACK, verrou `inAttack`). `StateMachine.setState(same)` est un no-op → re-entrée impossible sans `reset()` (qui applique le pending de façon synchrone).
- **Plan d'implémentation** : (1) GameConfig : `COMBO = { cancelRecoveryFrames: 6, comboTimeout: 90, groundHitstun: 8 } as const`. (2) MoveSet : `getComboFinisher(id, variant)` — A = `MOVES[id]`, B = move dérivé mémorisé (hitstun `COMBO.groundHitstun`, knockback nul), map figée. (3) `src/combat/Combo.ts` : `class ComboTracker` (count, canCancel fenêtre `[startup, startup+active+cancelRecoveryFrames)`, onHit/onDrop/update timeout/reset). (4) CombatSystem : cancel sur front montant pendant un ATTACK (`tryCancel`), `comboCountOf(f)`, drop sur whiff/timeout/HITSTUN/KO, `onHit` sur impact non bloqué. (5) Fighter.startAttack : `fsm.reset()` si déjà ATTACK (re-entrée). (6) `tests/combo.unit.mjs`, script `test:combo`.
- **Critères d'acceptation** : si un move est en cours et que le joueur entre le move suivant pendant la cancel window, transition automatique. Compteur de combo accessible. Combo drop si fenêtre ratée ou interruption. Variante finale choisie par direction : forward = A, back = B. Test : HP → HP → HP (x3) fonctionne ; variante A envoie en l'air (launcher), variante B laisse au sol avec hitstun court (reset).
- **Statut** : DONE

### Phase 6 — Effets

#### T-016 — Système de particules
- **Fichier(s) cible(s)** : `src/effects/ParticleSystem.ts`
- **Dépendances** : T-002, T-004
- **Résumé de l'existant** : _(à remplir par l'Explorateur)_
- **Plan d'implémentation** : _(à remplir par le Planificateur)_
- **Critères d'acceptation** : pool de 500 particules max. Types : spark (impact), trail (mouvement), ring (explosion), text (compteur combo), dust (atterrissage). API `spawnBurst(x, y, config)`. Update + render avec additive blending. 60 fps maintenu avec 300 particules actives.
- **Statut** : DONE (2026-12-21)

#### T-017 — Screen shake et flash
- **Fichier(s) cible(s)** : `src/effects/ScreenShake.ts`, `src/effects/Flash.ts`
- **Dépendances** : T-004
- **Résumé de l'existant** : _(à remplir par l'Explorateur)_
- **Plan d'implémentation** : _(à remplir par le Planificateur)_
- **Critères d'acceptation** : shake = intensité + décroissance exponentielle, appliqué à la caméra. Flash = overlay coloré bref (blanc sur impact lourd, rouge sur dégât). Impact frames = freeze visuel court sur coups lourds. Chaque coup lourd déclenche shake 4–8 px et flash blanc 2–3 frames. Pas de shake sur coups légers ni blocks.
- **Statut** : DONE (2026-12-21)

#### T-018 — Glow néon cyberpunk
- **Fichier(s) cible(s)** : `src/effects/NeonGlow.ts`
- **Dépendances** : T-003, T-016
- **Résumé de l'existant** : _(à remplir par l'Explorateur)_
- **Plan d'implémentation** : _(à remplir par le Planificateur)_
- **Critères d'acceptation** : helpers `drawNeonLine`, `drawNeonCircle`, `drawNeonText`, avec `shadowBlur` + composite `lighter` + double passe (halo + core). Palette cohérente avec Colors.ts. Le stickman a un halo néon crédible, les particules brillent, le HUD a un glow.
- **Statut** : DONE (2026-12-21)

### Phase 7 — Audio

#### T-019 — Audio manager
- **Fichier(s) cible(s)** : `src/audio/AudioManager.ts`
- **Dépendances** : T-003, T-004
- **Résumé de l'existant** : _(à remplir par l'Explorateur)_
- **Plan d'implémentation** : _(à remplir par le Planificateur)_
- **Critères d'acceptation** : chargement SFX + BGM, volumes master/sfx/bgm, pool de sources pour rejeu rapide. SFX attendus : punch_light, punch_heavy, kick_light, kick_heavy, block, special_cast, special_hit, ko, jump, land, dash, combo_tick, menu_move, menu_select. BGM : fight_theme, menu_theme. Aucun glitch au rejeu rapide.
- **Statut** : DONE (2026-12-21)

### Phase 8 — HUD

#### T-020 — HUD combat
- **Fichier(s) cible(s)** : `src/ui/HUD.ts`
- **Dépendances** : T-015, T-018
- **Résumé de l'existant** : NeonGlow (T-018) drawNeonLine/drawNeonText + NeonStyle ; Math clamp/lerp/easeOutBack/approach ; GameConfig ROUND {duration 99, roundsToWin 2} inutilisé, FIGHTER.maxHealth 100, COMBO.comboTimeout 90 ; Fighter.health public, CombatSystem.comboCountOf ; aucun FightScene (T-022) : HUD autonome, testable headless.
- **Plan d'implémentation** : pull sync(HudState) avec détection de changement + push notifyX pour les messages discrets ; update(dt) en secondes ; état pré-alloué au constructeur (BarState ghost delayed+drain, ComboState pop/fade, slot message unique) ; dégradés cacheés au 1er render ; section GameConfig HUD + PALETTE.hudTrack/hudGhost ; tests/hud.unit.mjs + script test:hud.
- **Critères d'acceptation** : barres de vie gauche/droite avec dégradé néon et animation de perte progressive, compteur de combo, timer de round, indicateur de round (best of 3), messages « FIGHT! », « K.O. », « PERFECT ». La vie décrémente avec effet visuel, le combo counter apparaît et disparaît proprement, le timer décompte.
- **Statut** : DONE (2026-12-21)

### Phase 9 — Scènes

#### T-021 — Scene + MenuScene
- **Fichier(s) cible(s)** : `src/scenes/Scene.ts`, `src/scenes/MenuScene.ts`
- **Dépendances** : T-005, T-018, T-019
- **Résumé de l'existant** : `Scene.ts` `{enter?, exit?, update(dt), render(alpha)}` suffisant (inchangé) ; TitleScene conservée derrière `?stickmen` ; NeonGlow drawNeonText/drawNeonLine ; AudioManager SFX menu_move/menu_select + BGM menu_theme ; InputMap sans actions menu ; aucun FightScene → transition par callbacks injectés.
- **Plan d'implémentation** : `MenuScene` (MenuItemId, MenuSceneOptions{onSelect,onQuit}) naviguant via les nouvelles actions InputMap menuUp/menuDown/menuConfirm/menuBack (mêmes codes P1/P2) ; titre néon pulsé/flottant, option sélectionnée scalée + glow magenta + chevron ; styles et Y pré-alloués ; `MENU` dans GameConfig, `menuIdle`/`menuSelected` dans Colors ; `main.ts` choisit TitleScene (`?stickmen`) sinon MenuScene ; tests/menu-scene.unit.mjs.
- **Critères d'acceptation** : interface Scene `{enter, exit, update, render}`. MenuScene : titre néon animé, options Solo / 2 Joueurs / Options / Quitter, navigation clavier, sélection avec glow. Transition vers FightScene. Échap revient au menu.
- **Statut** : DONE (2026-12-21) (revue APPROVED ; nits corrigés : idleAlpha appliqué, `globalThis.location` dans main.ts ; Échap→menu à câbler dans FightScene T-022)

#### T-022 — FightScene (intégration)
- **Fichier(s) cible(s)** : `src/scenes/FightScene.ts`
- **Dépendances** : T-011, T-014, T-015, T-016, T-017, T-019, T-020, T-021
- **Résumé de l'existant** : NeonGlow (T-018) drawNeonLine/drawNeonText ; GameConfig ROUND {duration 99, roundsToWin 2}, FIGHTER.maxHealth 100 ; Fighter.health public, CombatSystem (resolve + HitEvent) ; HUD autonome ; Arena (T-023) ; ParticleSystem/ScreenShake/Flash ; AudioManager ; MenuScene (T-021) avec onSelect('solo'|'twoPlayers') ; pas de FightScene avant cette tâche.
- **Plan d'implémentation** : classe `FightScene implements Scene` : 2 `Fighter` (±`FIGHT_SCENE.startOffsetPx`), `CombatSystem`, `HUD`, `Arena`, caméra parallaxe (lerp `camLerp`, bornée `camMaxOffset`) ; phases intro/fight/roundEnd/matchEnd ; boucle input → fighters → combat resolve (HitEvent → ParticleSystem, ScreenShake, Flash, SFX) → HUD (objet d'état réutilisé) ; victoire KO ou timer 0 (meilleur de `ROUND.roundsToWin`) ; `onMatchEnd(MatchResult)` appelé exactement une fois, `onBack` après `matchEndDelayFrames` ; Échap → onBack une seule fois puis gel ; zéro allocation par frame ; `FIGHT_SCENE` dans GameConfig ; câblage main.ts solo/twoPlayers → FightScene, onBack → menu ; tests/fight-scene.unit.mjs (33 assertions) ; correctif perf MenuScene (sprites néon offscreen cacheés) pour garder l'e2e à ~60 fps.
- **Critères d'acceptation** : scène principale instanciant 2 fighters, CombatSystem, HUD, Arena, caméra. Boucle : input → fighter update → combat resolve → effects → HUD. Conditions de victoire (KO ou timer 0), passage à ResultScene.
- **Statut** : DONE (2026-12-21) (revue APPROVED ; npm test 1053 OK / 0 FAIL ; e2e 60.2 fps)

#### T-023 — Arène cyberpunk
- **Fichier(s) cible(s)** : `src/scenes/Arena.ts`
- **Dépendances** : T-018
- **Résumé de l'existant** : aucun décor existant ; NeonGlow (drawNeonLine/drawNeonText), GameConfig RESOLUTION/PHYSICS.groundY/RENDER.glowBlur, Colors PALETTE ; stickmen dans la bande y ≈ 458..620+ ; pas de PRNG partagé (mulberry32 local à Arena).
- **Plan d'implémentation** : classe `Arena` (rendable pur) : ciel dégradé + skyline lointaine/proche seedée (PRNG mulberry32 `ARENA.seed`, fenêtres sous budget), panneaux holographiques clignotants (table pré-calculée), pluie de néon pool `Float64Array` (2 passes stroke cyan/magenta), sol réfléchissant, horizon néon seul `shadowBlur` ; wrap positif, gradients créés une fois, zéro allocation par frame ; `ARENA` dans GameConfig, `arena*` dans Colors ; tests/arena.unit.mjs.
- **Critères d'acceptation** : background en couches (parallaxe légère) : skyline néon, pluie de néon, panneaux holographiques, sol réfléchissant, ambiance sombre avec sources colorées. Animations mineures (clignotement, défilement lent). Coût de rendu < 1 ms par frame, aucun clipping avec les stickmen.
- **Statut** : DONE (2026-12-21) (revue APPROVED ; npm test 1020 OK / 0 FAIL)

### Phase 10 — Solo et polish

#### T-024 — IA adversaire (mode solo)
- **Fichier(s) cible(s)** : `src/ai/AIController.ts`
- **Dépendances** : T-010, T-015
- **Résumé de l'existant** : _(à remplir par l'Explorateur)_
- **Plan d'implémentation** : _(à remplir par le Planificateur)_
- **Critères d'acceptation** : contrôleur IA qui pilote le fighter 2 : approche, attaque, block, retraite, combo basique. Difficulté paramétrable (easy/normal/hard) via probabilités et temps de réaction. L'IA se déplace, attaque, block parfois, ne reste pas collée au joueur. Challenge crédible en normal.
- **Statut** : DONE (2026-12-22) (revue APPROVED ; npm test 22 suites OK ; nits non bloquants : behavior evade jamais entré, reset non-live ne vide pas comboIndex, check 16c sensible aux seeds)

#### T-025 — ResultScene et flux complet
- **Fichier(s) cible(s)** : `src/scenes/ResultScene.ts`
- **Dépendances** : T-021, T-022
- **Résumé de l'existant** : _(à remplir par l'Explorateur)_
- **Plan d'implémentation** : _(à remplir par le Planificateur)_
- **Critères d'acceptation** : écran de résultat avec « WINNER / PLAYER 1 / PLAYER 2 », boutons Rejouer / Menu, animation néon. Flux complet Menu → Fight → Result → Menu. Un round complet se joue, le gagnant s'affiche, on peut rejouer ou revenir au menu sans fuite mémoire.
- **Statut** : DONE (2026-12-22) (revue APPROVED ; ResultScene.ts néon pre-rasterisé, nav circulaire P1/P2, fired guard ; tests/result-scene.unit.mjs 31 assertions, cycle complet KO réel ; npm test + e2e OK)

#### T-026 — Polish et tuning final
- **Fichier(s) cible(s)** : `src/config/GameConfig.ts` + retouches ponctuelles
- **Dépendances** : T-022, T-023, T-024, T-025
- **Résumé de l'existant** : _(à remplir par l'Explorateur)_
- **Plan d'implémentation** : _(à remplir par le Planificateur)_
- **Critères d'acceptation** : passe de tuning sur timings, vitesses, dégâts, effets. Passe de bug fixing. Ajout de juice (hitstop plus marqué, particules plus généreuses, sons plus punchy). Le jeu « sent » bon : les coups ont du poids, les combos sont gratifiants, le jeu est fun en solo et à 2.
- **Statut** : DONE (2026-12-22) (revue APPROVED ; hitstop [3,6], DAMAGE.special 14, particules +40%, SFX jump/land/combo_tick/special_cast branchés, dust à l'atterrissage, trail RUSH, WebAudio punchifié ; npm test + e2e OK)

---

## Règles d'exécution

1. Les tâches s'exécutent **strictement dans l'ordre T-001 → T-026**.
2. Chaque tâche utilise une **fenêtre de contexte neuve** (pas de réutilisation du contexte de la tâche précédente).
3. Pipeline par tâche : **Explorer → Planner → Coder → Reviewer**.
4. **Jamais deux sous-agents en parallèle.** Un seul agent actif à la fois.
5. Après chaque tâche, mettre à jour `.claude/TASKS.json` (statut, résumé, plan, review).
6. En cas de `REJECTED` du Reviewer, relancer le Coder avec le feedback structuré dans une nouvelle fenêtre.
7. Les skills `code-conventions`, `test-patterns`, `api-contracts` sont auto-chargés par correspondance de description. Les remplir avec le contenu réel du projet avant T-001.