---
name: api-contracts
description: "Interfaces publiques du projet Cyberpunk Stickman Fighters (Vec2/Math, Scene, Game, Loop, Input, InputMap, StateMachine, GameConfig, Palette, Move/MoveSet). Règle : toute nouvelle interface publique est documentée ici. Charger avant de modifier une API existante ou d'en ajouter une."
---

# Contrats d'interfaces publics

**Règle** : toute nouvelle interface publique (export utilisé par un autre module) est ajoutée
ici dans la même tâche, avec sa signature et son contrat. Les signatures ci-dessous reflètent le
code de la Phase 1 ; ne les changer ici qu'après avoir changé le code.

## src/core/Math.ts
- `type Vec2 = { x: number; y: number }` — vecteur 2D immuable (lecture seule par convention).
- `vec2(x, y): Vec2` — nouveau vecteur.
- `addVec2(out, a, b): Vec2`, `subVec2(out, a, b): Vec2`, `scaleVec2(out, a, s): Vec2` —
  écrivent dans `out` (peut être un vecteur interne réutilisé) et le retournent. Contrat :
  `out` est modifié en place ; ne jamais partager `out` entre deux appels simultanés.
- `clamp(value, min, max)`, `lerp(a, b, t)`.
- Easings `t ∈ [0,1] → [0,1]` : `easeInQuad`, `easeOutQuad`, `easeInOutQuad`,
  `easeInCubic`, `easeOutCubic`, `easeInOutCubic`, `easeOutBack` (dépasse >1), `easeOutExpo`.
- `rand(max): [0, max)`, `randRange(min, max)`, `approach(current, target, maxDelta)`
  (pas supérieur à `maxDelta`, s'arrête exactement sur `target`), `distance(ax, ay, bx, by)`.

## src/scenes/Scene.ts
- `interface Scene` : `enter?()`, `exit?()` (optionnels, appelés une fois par `Game.setScene`),
  `update(dt: number)` (pas fixe `TIMING.fixedDt`), `render(alpha: number)` (`alpha` = fraction
  du pas restant, 0..1). Une scène ne doit pas allouer dans `render`.

## src/core/Game.ts
- `class Game` : `readonly canvas`, `readonly ctx`, `readonly loop`.
  `constructor(canvas: HTMLCanvasElement)`, `start()`, `stop()`,
  `getScene(): Scene | null`, `setScene(scene: Scene | null)` — appelle `exit()` de l'ancienne,
  puis `enter()` de la nouvelle.

## src/ui/InputMap.ts
- `type PlayerId = 'p1' | 'p2'` — identifiant joueur.
- `type ActionId` — `'moveLeft' | 'moveRight' | 'jump' | 'crouch' | 'punchHigh' | 'punchLow' |
  `'kickHigh' | 'kickLow' | 'blockHigh' | 'blockLow' | 'special' | 'rush'`.
- `INPUT_MAP: Readonly<Record<PlayerId, Readonly<Record<ActionId, readonly string[]>>>>` — codes
  `event.code` par joueur/action (plusieurs codes possibles, ex. P1 rush = ShiftLeft+ShiftRight).
  P1 : KeyA/KeyD/KeyW/KeyS, KeyF/KeyG (punch), KeyR/KeyT (kick), KeyV/KeyB (block), Space, Shift.
  P2 : Arrow*, Numpad1..4 (attaque), Numpad5/6 (block), Numpad0 (special), NumpadEnter (rush).
  Module de données seules, sans DOM : importable sous Node.
- `PREVENT_DEFAULT_CODES: ReadonlySet<string>` — codes pour lesquels `Input` appelle
  `preventDefault` (Space, flèches, Shift, Numpad0..6, NumpadEnter).
- `codesFor(player, action): readonly string[]` — codes mappés (tableau vide si inconnu).

## src/core/Input.ts
- `class Input` : `constructor(target: EventTarget = window)`,
  `isHeld(player, action): boolean`, `justPressed(player, action): boolean`,
  `justReleased(player, action): boolean`, `clearEdges(): void`, `reset(): void`,
  `destroy(): void`.
  Contrat : état suivi par code physique (`event.code`), `e.repeat` ignoré, `blur` vide tout.
  **`clearEdges()` doit être appelé exactement 1× par pas de simulation** (jamais dans le rendu) ;
  un edge (`justPressed`/`justReleased`) ne dure donc qu'un update step. Le `Game` le fait dans son
  wrapper update, après `scene.update(dt)`. Les trois getters ne consomment pas.
  `Game.stop()` appelle `reset()` (l'Input reste câblé, réutilisable après `start()`).

## src/core/Loop.ts
- `class Loop` : `constructor(update: (dt: number) => void, render: (alpha: number) => void)`,
  `start()`, `stop()`, `isRunning(): boolean`, `getFps(): number`.
  Contrat : `update` appelé un nombre entier de fois par frame à pas fixe
  (`TIMING.fixedDt`), clampé à `MAX_STEPS_PER_FRAME` steps par frame (anti-spirale).

## src/core/StateMachine.ts
- `interface StateDef<S extends string>` : définition d'état, tout optionnel —
  `enter?: (from: S | null) => void`, `update?: (dt: number, elapsed: number) => void`,
  `exit?: (to: S) => void`, `duration?: number` (frames à 60 Hz, absent = infini),
  `next?: S` (cible si `duration` écoulée, sinon `defaultState`).
- `class StateMachine<S extends string>` : `constructor(initial: S, defaultState?: S)`
  (`defaultState` défaut = `initial`), `addState(name, def): this` (chaînable, remplace),
  `setState(next, force = false): void`, `canTransition(from, to): boolean`,
  `setGuard(guard: (from, to) => boolean): void`, `update(dt: number): void`,
  `reset(): void`, getters `current: S`, `elapsed: number` (secondes dans l'état),
  `isLast: boolean` (état sortant tout seul).
  Contrat : les états sont des chaînes (union), pas d'enum ; aucun graphe de transitions
  déclaré, tout est permis sauf refus du guard. `update(dt` avec `dt = TIMING.fixedDt`)
  incrémente l'horloge de `dt * 60` frames ; **tout `setState` est différé à la fin du
  prochain `update()`** (jamais deux bascules dans un step), y compris hors `update` ;
  un état duré (`elapsed >= duration`) sort auto vers `next ?? defaultState` en fin de step ;
  l'`update` du nouvel état n'est pas appelé pendant le step de la transition ;
  `setState(état courant)` = no-op ; `setState(état jamais déclaré)` = `throw` sauf
  `force = true` (alors définition vide) ; `force = true` court-circuite aussi le guard.
  L'`enter` de l'état initial (avec `from = null`) est déclenché paresseusement au premier
  `update()` ou premier `setState()`. `reset()` revient à `initial` en passant par une
  transition normale (exit puis enter).

## src/animation/Skeleton.ts
- `type Squash = { x: number; y: number }` — facteur d'échelle global (1 = neutre) ; `x` élargit,
  `y` étire ; appliqué autour de l'origine (`style.origin`, ici le hip) au rendu.
- `type Skeleton = Record<JointId, Vec2> & { squash?: Squash }` — pose du squelette, relatif au hip (0,0), y-down
  (tête vers y négatif, pieds vers y positif). 1 unité ≈ 1 unité logique ; `scale` (px/unité)
  est porté par le style, jamais par les joints. `squash` est **optionnel et absent par défaut**
  (pas de clé = neutre) : ne jamais l'écrire à `undefined` (`exactOptionalPropertyTypes`), utiliser `setSquash`.
- `interface/type SkeletonStyle` : `{ core, glow, lineWidth, scale, origin: Vec2, glowBlur? }` —
  style de rendu (couleurs néon, épaisseur, échelle px/unité, origine écran).
- `defaultSkeleton(): Skeleton` — copie fraîche de `SKELETON.defaultPose` (ne jamais exposer
  l'objet config directement, sinon mutation partagée).
- `drawSkeleton(ctx, joints, style): void` — os en lignes + tête en cercle, glow 2 passes
  (`lighter` halo puis `source-over` core), `save/restore` garanti. Si `joints.squash` vaut autre chose
  que `{1,1}`, un `translate/scale/translate` autour de `style.origin` est appliqué avant le tracé.
  `JointId` est défini dans GameConfig (16 ids : head, neck, spine, hip, shoulderL/R, elbowL/R,
  handL/R, hipL/R, kneeL/R, footL/R) ; `SKELETON.jointIds` est la liste canonique.
  `SKELETON.bones` compte 15 os (le premier est `['head','neck']` depuis V2.1) : ne pas compter sur
  les indices dans les tests, chercher par nom de joint.

## src/animation/Pose.ts
- `type Pose` = alias de `Skeleton` (repère hip (0,0), y négatif vers le haut, `squash` optionnel).
- `const NEUTRAL_SQUASH: Squash` — `{x:1, y:1}` gelé (lecture seule, jamais muté).
- `getSquash(pose: Pose): Squash` — `{1,1}` si la clé est absente ; **nouvel objet à chaque appel**
  (à comparer par valeur, pas par identité).
- `setSquash(pose: Pose, sx: number, sy: number): Pose` — écrit en place sur `pose` (crée la clé au
  premier appel), retourne `pose` ; `(1,1)` = neutre.
- `idlePose(): Pose` — copie fraîche de la pose idle par défaut.
- `armRaisedPose(): Pose` — idle avec bras levés (coudes/hands).
- `clonePose(pose: Pose): Pose` — copie profonde fraîche (jamais d'objet partagé), `squash` inclus
  (nouvel objet, mutation isolée de l'original).

## src/animation/Clip.ts
- `type Easing = (t: number) => number` — les easings concrets vivent dans `src/core/Math.ts` (easeInQuad, easeOutQuad, easeInOutQuad, easeInCubic, easeOutCubic, easeInOutCubic, easeOutBack, easeOutExpo).
- `type Keyframe = { time: number; pose: Pose; easing: Easing }` — `time` normalisé 0..1, keyframes triées par time croissant, première à 0, dernière à 1.
- `type Clip = { keyframes: readonly Keyframe[] }`.
- `sampleClip(clip, t, out?): Pose` — clamp t dans [0,1], easing du keyframe **gauche** appliqué au segment, lerp par joint ; `squash` interpolé si les deux keyframes du segment en portent un, sinon la clé est supprimée ; `out` fourni → écrit en place (identité conservée) ; clip vide → throw ; ne mute jamais les poses des keyframes.
- Le clip est en 0..1 : la conversion secondes → t (`elapsed / duration`) revient à l'appelant (Animator, T-009).

## src/animation/Animator.ts
- `class Animator` — pilote un clip en temps réel. `constructor(initial?: Pose)` (défaut `idlePose()`).
- `play(clip: Clip, durationSec: number, loop: boolean, speed: number): void` — démarre un blend de `ANIMATION.defaultBlendFrames` frames depuis la pose affichée (clone unique au moment de l'appel). Throw (Error, message français) si `speed <= 0` ou `durationSec <= 0`.
- `playBlend(clip, durationSec, loop, speed, frames: number): void` — N frames explicites (ex. `ANIMATION.transitionToAttack` = 3, `transitionToIdle` = 8) ; `frames <= 0` → pose instantanée.
- `update(dt: number): void` — avance de `dt * TIMING.fixedStepHz` frames ; `t = frames * speed / (durationSec * 60)` ; loop → wrap, sinon clamp à 1 + `finished` ; respiration procédurale sin (head/neck/shoulderL/shoulderR) ; aucune allocation par frame.
- `currentPose(): Pose` — buffer interne **stable** (même identité entre updates) ; ne jamais le stocker long terme sans `clonePose`. Le `squash` est mélangé avec les joints (lerp pondéré par le même w) ; clé absente si le clip est neutre.
- Getters `isPlaying`, `finished` — pour la future FSM (T-010).
- Tunables dans `GameConfig.ANIMATION` : `transitionToAttack: 3`, `transitionToIdle: 8`, `defaultBlendFrames: 3`, `breathAmplitude: 0.02`, `breathPeriodHz: 0.4`.

## src/entities/Fighter.ts
- `type FighterState = 'IDLE' | 'WALK' | 'CROUCH' | 'JUMP' | 'ATTACK' | 'HITSTUN' | 'BLOCKSTUN' | 'RUSH' | 'KO'`.
- `interface InputState` : `moveLeft, moveRight, jump, crouch, blockHigh, blockLow, special, rush` (booleans) ;
  `const NEUTRAL_INPUT` : toutes à `false`.
  **Front montant** : `jump`, `rush`, `special` agissent uniquement sur transition `false → true` entre deux
  appels `applyInput` (Fighter mémorise `prevJump/prevRush/prevSpecial`) ; tenir une touche ne se répète pas
  (pas de bunny-hop). `applyInput` doit être appelé une fois par frame simulée pour que le front soit fidèle.
- `class Fighter` : `constructor(playerId: PlayerId, x: number, facing: 1 | -1)` ; champ public
  `opponent: Fighter | null = null` (à câbler par le scene, les deux sens) ; champs `x, y, vx, vy, health`
  (départ `FIGHTER.maxHealth`), `facing`, `blocking` (lecture seule : garde haute/basse tenue au sol).
  Getters `state: FighterState`, `grounded: boolean` (`y >= PHYSICS.groundY`),
  `isActionable: boolean` (IDLE/WALK/CROUCH).
  Méthodes : `applyInput(input: InputState): void`, `update(dt: number): void`,
  `takeHit(damage, knockback: {x, y}, hitstun: number): void`, `reset(): void` ;
  `static resolvePushOut(a: Fighter, b: Fighter): void`.
  Unités : `PHYSICS` en px et frames à 60 Hz ; `update(dt)` convertit `frames = dt * TIMING.fixedStepHz`.
  Contrats : `applyInput` est ignoré en HITSTUN/BLOCKSTUN/KO ; saut impossible en CROUCH ;
  bloquer ne crée PAS de BLOCKSTUN (simple drapeau `blocking`, T-01x) ; RUSH borné par un cooldown
  (`STATE_TIMING.rush + rushInvuln`) ; facing se retourne seul vers `opponent` au sol en IDLE/WALK/CROUCH ;
  friction appliquée seulement si pas de direction ni RUSH (`vx *= friction^frames`) ; `x` clampé dans
  `[wallMargin, RESOLUTION.width - wallMargin]` ; atterrissage à `PHYSICS.groundY` (JUMP → WALK/IDLE).
  `takeHit` : `health` plancher 0 ; convention knockback `vx = -knockback.x * facing` (x positif repousse
  vers l'arrière) ; `knockback.y !== 0` fixe `vy` ; hitstun via `addState('HITSTUN', {duration: hitstun, next: 'IDLE'})`
  avant `setState` ; `health <= 0` → KO (terminal, takeHit ultérieur = no-op) ; les `setState` sont différés
  au prochain `update()` (cf. StateMachine). Re-hit pendant HITSTUN : durée rafraîchie via
  `setState('HITSTUN', true)` (forcé) + `reset()` (frames=0) — pas de changement d'API StateMachine.
  Contrôle aérien (`applyInput`, non grounded) : `dir !== 0` rapproche `vx` de
  `dir * PHYSICS.walkSpeed * PHYSICS.airControl` sans jamais la dépasser ; `dir === 0` laisse `vx` intact
  (seule l'`airFriction` de `update` l'atténue) → le knockback aérien n'est pas écrasé.
  `resolvePushOut(a, b)` : si `|ax - bx| < PHYSICS.pushOutDistance`, chacun est poussé de
  `(pushOutDistance - dist) * pushOutFactor` en sens opposé (égalité → selon `a.facing`), puis clampé aux murs.

## src/entities/Stickman.ts
- `class Stickman` : `constructor(fighter: Fighter, palette: FighterPalette)` ; `update(dt: number): void` ;
  `render(ctx: CanvasRenderingContext2D): void`. Lit `fighter.state`, `fighter.blocking`, `fighter.facing`,
  `fighter.x`, `fighter.y` à chaque `update`/`render` (ne les écrit jamais).
- Contrat « zéro allocation par frame » : table `Record<FighterState, Clip>` gelée au chargement du module ;
  `Animator` + `SkeletonStyle` + origine alloués au constructeur ; `Animator.play` uniquement sur changement
  d'état logique ou de `blocking` ; `render` ne crée aucun objet (miroir via `translate(2x,0)+scale(-1,1)`).
- Repère (V2.1) : hip à `fighter.y - SKELETON.footDropPx` (68 px) ; les pieds des poses sont ancrés à
  `SKELETON.footDropPx` et reposent donc sur `fighter.y`. `facing === -1` → miroir horizontal autour de `fighter.x`.
- Proportions (V2.1) : toutes les poses de `Stickman` sont exprimées en **px** via le helper privé `at(x, y)`
  (`px → unité logique` avec `SKELETON.px = 1 / RENDER.stickmanScale`) ; ne jamais recopier de px bruts
  dans les joints. Cible : tête Ø14, cou 8, torse 52, bras 2×26, jambes 2×34, épaules 26, bassin 18.
- Garde : le Fighter n'atteint jamais BLOCKSTUN ; la pose de garde est déclenchée par `fighter.blocking`.
  Le clip BLOCKSTUN existe dans la table mais n'est joué que si l'état FSM vaut réellement BLOCKSTUN.
- `RENDER.stickmanScale` (px écran par unité logique) : échelle du stickman, distincte de `FIGHTER.scale`.
- Démo navigateur : `TitleScene` instancie 2 Fighters + 2 Stickmen si l'URL porte `?stickmen`.

## src/config/GameConfig.ts
Sections `as const` (lecture seule) : `RESOLUTION`, `TIMING` (dont `fixedDt`), `PHYSICS`,
`FIGHTER`, `DEFAULT_MOVE_TIMING` / `HEAVY_MOVE_TIMING` / `LIGHT_MOVE_TIMING`, `DAMAGE`,
`KNOCKBACK`, `STATE_TIMING`, `HITBOX`, `PARTICLES`, `ROUND`, `AUDIO`, `RENDER`, `UI`,
`SKELETON` (jointIds, px, headRadius, neckLength, torsoLength, upperArmLength, foreArmLength,
thighLength, shinLength, shoulderWidth, hipWidth, footDropPx, totalHeight, defaultPose).
  Depuis V2.1, `SKELETON` expose aussi les longueurs en **px** (`headRadius` = rayon 7 → Ø14,
  `neckLength` 8, `torsoLength` 52, `upperArmLength`/`foreArmLength` 26, `thighLength`/`shinLength` 34,
  `shoulderWidth` 26, `hipWidth` 18, `footDropPx` 68, `totalHeight` en unités logiques = 135 px / scale) ;
  `px` = 1 / `RENDER.stickmanScale` convertit px → unités logiques.
`ANIMATION` (transitionToAttack, transitionToIdle, defaultBlendFrames, breathAmplitude, breathPeriodHz).
Ajouter une constante = l'ajouter à la bonne section, jamais dans un autre fichier.

## src/config/Colors.ts
- `type FighterPalette` — couleurs d'un combattant (voir fichier pour les champs).
- `PALETTE` : `cyan`, `magenta`, `yellow`, `violet`, `deepBlack`, `white`, `damageRed`,
  `titleCyan`, `titlePink`.
- `P1_PALETTE`, `P2_PALETTE`, `FIGHTER_PALETTES: readonly [FighterPalette, FighterPalette]`.

## index.html
- `<canvas id="game">` : point d'entrée unique, `src/main.ts` le récupère et instancie `Game`.

## src/combat/Move.ts (types, T-012)
- `type MoveId` = `'HP1' | 'HP2' | 'HP3A' | 'HP3B' | 'LP1' | 'LP2' | 'LP3A' | 'LP3B' | 'HK1' | 'HK2' | 'HK3A' | 'HK3B' | 'LK1' | 'LK2' | 'LK3A' | 'LK3B' | 'special' | 'rush'` (18 moves).
- `type MoveLevel = 'high' | 'low'`, `type ClipRef = string` (nom de clip d'animation).
- `type HitboxSpec = { readonly x, y, w, h: number }` : origine aux pieds du fighter, x positif = vers l'avant, y négatif = vers le haut. T-013 miroite x selon le facing.
- `type Move` (tout readonly) : `id, name, startup, active, recovery, damage, chip, hitbox: HitboxSpec, hitstun, blockstun, hitstop, knockback: {x, y}, cancelInto: readonly MoveId[], animation: ClipRef, sfx, level: MoveLevel, launcher: boolean, selfDamage: number, invulnFrames: number`. Unités : frames à 60 Hz, px, knockback px/frame.

## src/combat/MoveSet.ts (T-012)
- `MOVES: Readonly<Record<MoveId, Move>>` : les 18 moves, profondément figés ; `MOVES[id]` garanti pour tout MoveId.
- `MOVE_IDS: readonly MoveId[]` : ordre stable (HP1..HP3B, LP*, HK*, LK*, special, rush).
- `getMove(id: MoveId): Move` : alias de `MOVES[id]`.
- `isChainable(from, to: MoveId): boolean` : `to ∈ MOVES[from].cancelInto`. Chaînes : x1 → [x2], x2 → [x3A, x3B] (HP/LP/HK/LK) ; 3A/3B/special/rush → [].
- `makeMove(id, family, overrides?): Move` : construit un move figé pour une famille (`'light' | 'heavy' | 'special' | 'rush'`) avec surcharges partielles (`MoveOverrides`).
- Valeurs : timings light 4/2/8, heavy 10/4/16, special/rush 6/3/10 ; dégâts light 6, heavy 12, special 10, rush 12 ; knockback light {6,-2}, heavy/special {14,-6}, rush {8,-4} ; hitstun light 12, heavy/special 20, rush `STATE_TIMING.rush` ; chip = damage * `FIGHTER.chipMultiplier` ; blockstun = `STATE_TIMING.blockstunBase` * `blockstunMultiplier` ; hitstop ∈ `TIMING.hitstop` ; launcher true uniquement pour `*3A` ; rush selfDamage = `DAMAGE.rushSelf`, invulnFrames = `STATE_TIMING.rushInvuln` ; hitbox x = `bodyWidth/2`, y = `-bodyHeight` (high) / `-attackHeight` (low), w = portée famille, h = `attackHeight` ; clips attack_punch_high/low, attack_kick_high/low, attack_special, attack_rush (HP/HK high, LP/LK low).

## src/config/GameConfig.ts — section moves (T-012)
- `type MoveFamily = 'light' | 'heavy' | 'special' | 'rush'`, `type MoveClipKey`, `MOVE_CLIP_NAMES: Record<MoveClipKey, string>`.
- `MOVE_DAMAGE, MOVE_KNOCKBACK, MOVE_HITSTUN, MOVE_HITSTOP, MOVE_REACH, MOVE_SFX: Record<MoveFamily, ...>`, `MOVE_DEFS: Record<MoveFamily, MoveFamilyDef>` (timing, damage, knockback, hitstun, hitstop, reach, sfx, selfDamage, invulnFrames).
- Ajouts : `DAMAGE.special = 10`, `KNOCKBACK.special = {x:14, y:-6}`, `KNOCKBACK.rush = {x:8, y:-4}`.

## src/combat/Hitbox.ts (T-013)
Module pur, sans DOM, Node-importable. Repère monde : AABB `(x, y)` = coin supérieur gauche, y croît vers le bas.
- `type Box = { readonly x, y, w, h: number }` — AABB monde.
- `type HitZone = 'head' | 'torso' | 'legs'`, `type HurtboxSet = { readonly head, torso, legs: Box }`.
- `type AttackState = { readonly move: Move | null; readonly frame: number }` — `frame` = frame courante du move (0 = première).
- `type HitboxSource = { readonly x, y: number; readonly facing: 1 | -1; readonly attack: AttackState }` — structurel : un `Fighter` (T-014) doit exposer ces champs ; `x, y` = pieds.
- `isActiveFrame(a: AttackState): boolean` — `move !== null && frame ∈ [startup, startup+active)` (semi-ouverte : la frame `startup+active` est déjà recovery).
- `specToWorld(s: HitboxSpec, src: {x, y, facing}): Box` — miroir : facing 1 → `left = src.x + s.x` ; facing -1 → `left = src.x - s.x - s.w` ; `top = src.y + s.y`.
- `getActiveHitbox(src: HitboxSource): Box | null` — null si pas de move ou frame hors fenêtre active, sinon `specToWorld(move.hitbox, src)`.
- `overlaps(a, b): boolean` — intersection **ouverte** : deux boxes dont les bords se touchent (partagent une arête) ne chevauchent PAS.
- `buildHurtboxSet(x, feetY, facing): HurtboxSet` — centré sur `x`, largeur `HITBOX.bodyWidth` ; `head` = `[feetY-bodyHeight-2*headRadius, feetY-bodyHeight]`, `torso` = `[feetY-bodyHeight, feetY-attackHeight]`, `legs` = `[feetY-attackHeight, feetY]` (y monde, de haut en bas, contigus jusqu'aux pieds). `facing` ignoré (set symétrique).
- `checkHit(hitbox: Box, hurtboxes: HurtboxSet, level: MoveLevel): HitZone | null` — `level 'low'` → legs uniquement ; `'high'` → head puis torso ; ordre de test head, torso, legs ; null si aucune intersection.
- Contrat T-014 : la hitbox offensive est déjà miroitée par `getActiveHitbox` ; `checkHit` ne dépend pas du facing de la victime.

## src/entities/Fighter.ts (T-014)
Classe DOM-free, Node-importable. Expose structurellement `HitboxSource` (`x`, `y` = pieds, `facing`, plus `attack` via `CombatSystem.attackOf`).
- `type FighterState` — états FSM : `IDLE | WALK | JUMP | ATTACK | HITSTUN | BLOCKSTUN | RUSH | KO | ...`.
- `interface InputState` — entrées par frame : `moveLeft, moveRight, jump, crouch, blockHigh, blockLow, special, rush` + `punchHigh, punchLow, kickHigh, kickLow` (états tenus ; les fronts montants sont résolus par le CombatSystem).
- `NEUTRAL_INPUT: InputState` — tout à false.
- `type BlockLevel = 'high' | 'low' | 'none'`.
- `class Fighter` — `constructor(playerId: PlayerId, x: number, facing: 1 | -1)`. Champs publics : `playerId` (readonly), `x, y, vx, vy, facing, health, blocking, blockLevel, opponent`. Getters : `state`, `grounded`, `isActionable`.
  - `applyInput(input)` — integre les entrées (marche, saut, garde, rush, special) ; no-op si KO ou pendant un ATTACK (verrou `inAttack`). Le `special` tenu déclenche `startAttack(MOVES.special)` sur front montant.
  - `startAttack(move: Move)` — entre en ATTACK avec durée `startup+active+recovery` ; no-op si KO. L'attaque n'est pas annulable par l'input pendant sa durée.
  - `update(dt)` — pas physique + FSM (à appeler une fois par frame, après `applyInput`).
  - `takeHit(damage, knockback, hitstun)` — dégâts pleins, `vx = -knockback.x * facing`, hitstun, KO si santé ≤ 0.
  - `takeBlockedHit(chip, knockback, blockstun)` — chip seul, `vx = -knockback.x * facing * KNOCKBACK.blockedMultiplier` (pas de composante y), BLOCKSTUN, KO si santé ≤ 0.
  - `takeSelfDamage(damage)` — dégâts auto (rush), KO si santé ≤ 0.
  - `reset()` — remise à l'état initial (santé, position, FSM, garde).

## src/combat/CombatSystem.ts (T-014)
Orchestrateur de combat DOM-free, Node-importable. Ne mute jamais les `Move` (figés).
- `type HitEvent = { readonly attacker: Fighter; readonly victim: Fighter; readonly zone: HitZone; readonly blocked: boolean; readonly move: Move; readonly damage: number }` — émis par `onHit` sur chaque impact résolu (`damage` = chip si bloqué, sinon dégâts pleins).
- `class CombatSystem` — `constructor(fighters: readonly [Fighter, Fighter])` (câble `opponent` dans les deux sens).
  - `step(inputs: readonly [InputState, InputState])` — une frame de combat (ordre : gel hitstop → détection des fronts montants des 4 boutons → advancement des frames d'attaque → `applyInput`+`update` des deux fighters → détection RUSH (invulnérabilité) → résolution des impacts A→B puis B→A, un move ne touche la victime qu'une fois).
  - Mapping boutons → moves : `punchHigh→HP1`, `punchLow→LP1`, `kickHigh→HK1`, `kickLow→LK1` (front false→true, fighter non-KO et actionable).
  - Blocage : impact bloqué ssi `victim.blocking && victim.blockLevel === move.level` → chip + BLOCKSTUN, `blocked:true`, pas de hitstop ; sinon `takeHit` + hitstop global `move.hitstop` frames, `blocked:false`.
  - `onHit(cb: (e: HitEvent) => void)` / `onKO(cb: (f: Fighter) => void)` — abonnement (KO émis une seule fois par round).
  - `attackOf(f: Fighter): AttackState` — `{move, frame}` du fighter (move null si inactif) ; fournit le champ `attack` manquant pour `HitboxSource`.
  - `get hitstop(): number` — frames de gel restantes.
  - `reset()` — vide attacks/invuln/hitstop/KO et appelle `fighter.reset()` des deux.

## src/config/GameConfig.ts — section combo (T-015)
- `COMBO = { cancelRecoveryFrames: 6, comboTimeout: 90, groundHitstun: 8 } as const` — fenêtre de cancel en frames de recovery après l'active ; timeout du combo (frames sans impact) ; hitstun appliqué au finisher variante B.

## src/combat/MoveSet.ts — getComboFinisher (T-015)
- `type ComboVariant = 'A' | 'B'`.
- `getComboFinisher(id: MoveId, variant: ComboVariant): Move` — `'A'` → `MOVES[id]` (launcher, identique à la table) ; `'B'` → move dérivé mémorisé (`HP3B`/`LP3B`/`HK3B`/`LK3B` : même timing que le `…3A`, mais `hitstun = COMBO.groundHitstun` et `knockback {x:0, y:0}`). Les `Move` retournés sont figés ; `MOVES` n'est jamais muté.

## src/combat/Combo.ts (T-015)
Classe DOM-free, Node-importable.
- `class ComboTracker` — compteur de combo par attaquant. `constructor(timeoutFrames = COMBO.comboTimeout)`.
  - `get count(): number` — coups enchaînés depuis le dernier drop.
  - `canCancel(move: Move, frame: number): boolean` — `frame ∈ [move.startup, move.startup + move.active + COMBO.cancelRecoveryFrames)` (borne haute exclue).
  - `onHit()` — `count++`, remet le chrono de timeout.
  - `onDrop()` — `count = 0` (whiff, timeout, interruption).
  - `update()` — appeler une fois par frame : `sinceHit++` ; si `sinceHit >= timeoutFrames` → drop. No-op si count 0.
  - `reset()` — alias de `onDrop()`.

## src/combat/CombatSystem.ts — combo (T-015)
- `comboCountOf(f: Fighter): number` — compteur de combo de `f` (délégue au `ComboTracker` paresseux par fighter).
- Cancel : front montant d'un bouton pendant qu'un move de `f` est en cours et `canCancel` → remplace l'attaque en cours par le move suivant de la chaîne (`rec.move.cancelInto` filtré par préfixe du move du bouton : `punchHigh→HP*`, etc.). Deux cibles (`3A`/`3B`) → direction : avant relatif = `'A'` (launcher), sinon `'B'` (finisher au sol). L'attaque remplacée repart à frame 0 (`Fighter.startAttack` re-entre via `fsm.reset()`).
- Drop : impact non bloqué → `onHit()` ; expiration du record d'attaque sans hit (`hitDone` false) → `onDrop()` ; timeout `COMBO.comboTimeout` frames sans impact → `onDrop()` ; `f` en HITSTUN/KO → `onDrop()`.
- `reset()` remet aussi les compteurs.

## src/effects/NeonGlow.ts (T-018)
Helpers de dessin néon à double passe (halo : `globalCompositeOperation='lighter'` +
`shadowColor=glow` + `shadowBlur` flou ; core : `'source-over'` + `shadowBlur=0`).
Exports nommés, `ctx` passé en argument (jamais stocké), aucune allocation par frame,
aucun littéral couleur (tout vient de l'appelant / `Colors.ts`).
- `type NeonStyle = { readonly glow: string; readonly core: string; readonly blur?: number;
  readonly width?: number; readonly font?: string; readonly align?: CanvasTextAlign;
  readonly baseline?: CanvasTextBaseline }` — `glow` colore le halo, `core` le trait/texte net.
  Optionnels lus via `??` (compatible `exactOptionalPropertyTypes`) : `blur` défaut
  `RENDER.glowBlur` (lignes/cercles) ou `NEON.textBlur` (texte) ; `width` défaut
  `RENDER.limbWidth` (le halo vaut `width × NEON.haloWidthMultiplier`) ; `font` défaut
  `RENDER.uiFont` ; `align`/`baseline` défauts `'center'`/`'middle'`.
- `drawNeonLine(ctx, x1, y1, x2, y2, style): void` — `lineCap/lineJoin='round'`,
  un seul `beginPath` (moveTo/lineTo), deux `stroke()` (halo puis core) sur le même chemin.
- `drawNeonCircle(ctx, cx, cy, r, style): void` — un `beginPath` + un `arc(cx,cy,r,0,2π)`,
  deux `stroke()`, **aucun `fill()`** : le disque reste transparent (contrat).
- `drawNeonText(ctx, text, x, y, style): void` — deux `fillText` aux mêmes coordonnées
  (halo puis core) ; police/alignement/baseline posés avant le halo.
Chaque helper fait un `save()`/`restore()` équilibré : le contexte est restauré à l'état
précédent (composite, styles, lineWidth, shadow, police, alignements, alpha).

## src/config/GameConfig.ts — section NEON (T-018)
- `NEON = { haloWidthMultiplier: 1.6, textBlur: 12 } as const` — multiplicateur
  d'épaisseur du halo par rapport au core ; flou (shadowBlur) par défaut du texte néon.

## src/audio/AudioManager.ts — AudioManager (T-019)
Gestionnaire audio SFX + BGM, DOM-free au niveau module (aucun `AudioContext` créé
hors navigateur ; `createAudioManager()` renvoie `null` si Web Audio indisponible).

### Types
- `SfxName` = `(typeof SFX_NAMES)[number]` ; `BgmName` = `(typeof BGM_NAMES)[number]`.
- `AudioBufferHandle { readonly duration: number }` — buffer PCM immuable.
- `AudioVoiceHandle { stop(fadeSeconds): void; setVolume(volume): void; onEnded(cb): void }`
  — `stop` idempotent, `fadeSeconds ≤ 0` = arrêt brutal ; `onEnded` appelé une seule fois.
- `AudioBackend { createBuffer(samples); createVoice(buffer, volume, loop); resume(); state(); close() }`
  — point d'injection (Web Audio réel ou faux backend de test).

### Constantes (src/config/GameConfig.ts)
- `AUDIO` : `master`, `hit`, `block`, `music` (legacy) + `sfx: 1`, `bgm: 0.5`,
  `sampleRate: 44100`, `sfxPoolSize: 4`, `sfxFadeSeconds: 0.005`, `bgmFadeSeconds: 0.25`.
- `SFX_NAMES` (14) : `punch_light`, `punch_heavy`, `kick_light`, `kick_heavy`, `block`,
  `special_cast`, `special_hit`, `ko`, `jump`, `land`, `dash`, `combo_tick`,
  `menu_move`, `menu_select`.
- `BGM_NAMES` (2) : `fight_theme`, `menu_theme`.

### Classe AudioManager
- `constructor(backend: AudioBackend)` ; `init(): void` idempotent (synthétise tous les
  buffers, alloue les pools) ; `unlock(): void` — à appeler sur geste utilisateur
  (resume + init, idempotent).
- `playSfx(name: SfxName): void` — no-op si non initialisé/après `dispose()`, ne jette
  jamais ; pool round-robin de `AUDIO.sfxPoolSize` voix par nom, écrasement fondu sur
  `AUDIO.sfxFadeSeconds` ; volume effectif = master × sfx.
- `playBgm(name: BgmName): void` — no-op si même thème actif ; changement de nom = fondu
  de l'ancien sur `AUDIO.bgmFadeSeconds` ; `stopBgm(): void` idempotent.
- `setMasterVolume/setSfxVolume/setBgmVolume(v)` + `getMasterVolume/getSfxVolume/getBgmVolume()`
  — clamp [0,1], NaN/Infinity → 0 ; propagation immédiate aux voix actives.
- `activeSfxVoices(name): number` ; `dispose(): void` idempotent (ferme le backend une fois).

### Fabriques / backend
- `createAudioManager(): AudioManager | null` — `null` hors navigateur.
- `createAudioManagerWith(backend: AudioBackend): AudioManager` — tests/backends alternatifs.
- `src/audio/WebAudioBackend.ts` : `isWebAudioAvailable(): boolean`,
  `synthesizeSfx(name): Float32Array`, `synthesizeBgm(name): Float32Array`,
  `class WebAudioBackend implements AudioBackend` (lazy context, `webkitAudioContext`).

## src/ui/HUD.ts — HUD (T-020)
HUD de combat sans allocation par frame (gradients et styles néon pré-alloués).

### Types
- `HudState` — état instantané fourni par l'appelant chaque frame :
  `p1Health`, `p2Health`, `p1Combo`, `p2Combo`, `timerSeconds`, `p1Wins`, `p2Wins` (nombres).

### Classe HUD
- `sync(state: HudState): void` — pull de l'état ; déclenche les animations
  (traîne de dégâts, flash, pop de combo) uniquement quand une valeur change.
- `update(dt: number): void` — `dt` en secondes ; anime barres, combos, timer, pips, message.
- `render(ctx: CanvasRenderingContext2D): void` — dessine barres miroir (P1 ancrée à
  gauche, P2 ancrée à droite), timer central (rouge ≤ `HUD.timerLowSeconds`), pips
  best-of-3, compteur de combo et message central éventuel.
- `notifyFight()` / `notifyKo()` / `notifyPerfect(): void` — déclenchent le message
  central correspondant (un seul à la fois, le dernier gagne).
- `reset(): void` — ghost = `FIGHTER.maxHealth`, combos et message purgés ; ne réinitialise
  ni `wins` ni le timer (l'appelant les re-synchronise via `sync`).

### Constantes (src/config/GameConfig.ts)
- `HUD` (as const) : `barWidth: 480`, `barHeight: 28`, `barMargin: 40`, `barTop: 36`,
  `ghostDelayFrames: 20`, `ghostDrainPerSecond: 80`, `flashFrames: 6`,
  `comboPopFrames: 8`, `comboFadeFrames: 14`, `comboOffsetY: 44`, `timerFont`,
  `timerLowSeconds: 10`, `pipRadius: 7`, `pipGap: 10`, `fightFrames: 75`,
  `koFrames: 120`, `perfectFrames: 100`, + fraction d'entrée du message.
- `Colors.ts` : `PALETTE.hudTrack` (fond de barre), `PALETTE.hudGhost` (traîne de dégâts).

## src/scenes/MenuScene.ts (T-021)

### Classe MenuScene
- `constructor(ctx: CanvasRenderingContext2D, input: Input, options: MenuSceneOptions, audio: AudioManager | null = null)`
  — `audio` optionnel (défaut `null`) ; SFX `menu_move` / `menu_select`, BGM `menu_theme`.
- Implémente `Scene` : `enter()` (BGM menu, reset sélection), `exit()` (stop BGM),
  `update(dt)` (lit `menuUp`/`menuDown`/`menuConfirm`/`menuBack` via l'`Input`),
  `render(alpha)` (titre néon pulsé + options ; option sélectionnée scalée/glow magenta).
- `type MenuItemId = 'solo' | 'twoPlayers' | 'options' | 'quit'` — ordre d'affichage fixe.
- `interface MenuSceneOptions` : `onSelect(item: MenuItemId)` (menuConfirm),
  `onQuit()` (menuBack / Échap). Le câblage vers FightScene est fait par l'appelant
  (voir `src/main.ts`, TODO T-022).
- Navigation circulaire, identique pour P1 et P2 (mêmes codes).
- Perf (T-022) : en navigateur, les textes néon (titre + options) sont pré-rendus une
  fois dans des canvas offscreen (`makeGlowSprite`, privé) puis composés via
  `drawImage` — évite le `shadowBlur` par frame qui faisait chuter l'e2e sous 50 fps.
  Sous node (tests), le tracé direct `shadowBlur` est conservé.

### Constantes (src/config/GameConfig.ts, src/config/Colors.ts)
- `MENU` (as const) : `titlePulseHz`, `titleBobPx`, `titleBobHz`, `optionsTop` (fraction
  de la hauteur), `optionsGap`, `selectedScale`, `idleAlpha`, `optionFont`, `glowBlurMax`,
  `glowPulseHz`.
- `Colors.ts` : `PALETTE.menuIdle` (cyan, options non sélectionnées),
  `PALETTE.menuSelected` (magenta, option sélectionnée).
- `InputMap.ts` : actions `menuUp` (↑/W), `menuDown` (↓/S), `menuConfirm`
  (Entrée/NumpadEntrée/Espace), `menuBack` (Échap) — mêmes codes pour P1 et P2.

## src/scenes/Arena.ts (T-023)

### Classe Arena
Décor d'arène cyberpunk (rendable pur, pas une `Scene`) : ciel dégradé, skyline lointaine
et proche (silhouettes seedées + fenêtres allumées), panneaux holographiques clignotants,
pluie de néon (pool `Float64Array`), sol réfléchissant, ligne d'horizon néon à
`PHYSICS.groundY`. Déterministe : PRNG `mulberry32(ARENA.seed)`, `reset()` rejoue l'état initial.
Aucune allocation par frame, gradients créés une seule fois, un seul `shadowBlur` (horizon).

- `constructor(ctx: CanvasRenderingContext2D)` — pré-alloue géométrie, pools et tables.
- `update(dt: number, cameraX: number = 0): void` — fait défiler le décor (`scrollSpeed`),
  la pluie (`rainSpeed`) et l'horloge de clignotement ; `cameraX` sert de décalage de parallaxe.
- `render(parallaxX: number = 0): void` — dessine les couches de fond (à appeler AVANT
  stickmen/HUD). Wrap positif `((v % w) + w) % w`.
- `reset(): void` — réinitialise scroll/pluie/clignotement à l'état initial.

### Constantes (src/config/GameConfig.ts, src/config/Colors.ts)
- `ARENA` (as const) : `skylineFarCount`, `skylineNearCount`, `skylineMinHFrac`,
  `skylineMaxHFrac`, `skylineMinWFrac`, `skylineMaxWFrac`, `skylineWindowBudget`,
  `windowSize`, `panelCount`, `panelAlpha`, `rainCount`, `rainSpeed`, `rainLen`,
  `floorStripeAlpha`, `flickerTableSize`, `flickerHz`, `flickerMin`, `scrollSpeed`,
  `parallaxFar` (0.15), `parallaxMid` (0.3), `parallaxNear` (0.5), `seed`.
- `Colors.ts` : `PALETTE.arenaSkyTop`, `arenaSkylineFar`, `arenaSkylineNear`,
  `arenaHorizon`, `arenaFloorTop`, `arenaFloorGlow` (tons sombres, sous la bande des stickmen).

## src/scenes/FightScene.ts (T-022)

### Types
- `type MatchResult = { winner: PlayerId | null; wins: readonly [number, number]; reason: 'ko' | 'timeout' }`
  — `winner: null` si le match se termine sur un timer à égalité de points.
- `interface FightSceneOptions` : `audio?: AudioManager` (optionnel),
  `onMatchEnd?: (result: MatchResult) => void` (appelé exactement une fois, fin de match),
  `onBack?: () => void` (Échap ou délai de fin de match écoulé ; au plus une fois),
  `ai?: Difficulty | null` (T-024 ; `null` ou absent = 2 joueurs, P2 au clavier).

### Classe FightScene
Scène principale de combat : instancie 2 `Fighter` (±`FIGHT_SCENE.startOffsetPx` du centre),
un `CombatSystem`, un `HUD`, une `Arena` ; caméra parallaxe (lerp `FIGHT_SCENE.camLerp`,
décalage borné `FIGHT_SCENE.camMaxOffset`, fourni à `Arena.render`). Phases internes
`intro | fight | roundEnd | matchEnd` ; meilleur de `ROUND.roundsToWin` manches ;
victoire par KO ou timer 0. Boucle : input → fighters → combat resolve (HitEvent →
`ParticleSystem`, `ScreenShake`, `Flash`, SFX) → HUD (objet d'état réutilisé).
Hitstop gère timer/particules mais pas shake/flash. Échap → `onBack` une fois puis gel.
Zéro allocation par frame.

- `constructor(ctx: CanvasRenderingContext2D, input: Input, options: FightSceneOptions = {})`
- Implémente `Scene` : `enter()` (BGM combat, reset), `exit()` (stop BGM),
  `update(dt: number)` (pas fixe, phases), `render(alpha: number)`.
- Getters lecture seule (tests) : `combatants: readonly [Fighter, Fighter]`,
  `currentPhase`, `winsScore: readonly [number, number]`, `timerFramesLeft: number`,
  `currentRound: number`, `lastResult: MatchResult | null`, `isBackRequested: boolean`,
  `aiController: AIController | null` (T-024). L'IA est réinitialisée (`reset()`) à
  chaque `enter()` et chaque `startNextRound()` ; ses entrées écrasent `inputs[1]`.

### Constantes (src/config/GameConfig.ts)
- `FIGHT_SCENE` (as const) : `camLerp` (0.1), `camMaxOffset` (120), `startOffsetPx` (160),
  `matchEndDelayFrames` (120).

### Câblage (src/main.ts)
- MenuScene par défaut ; `onSelect('solo'|'twoPlayers')` → `FightScene`
  (`ai: AI.defaultDifficulty` en solo, `null` en 2 joueurs) ; `onBack` → retour menu ;
  `?stickmen` dans l'URL → TitleScene (legacy).

## src/ai/AIController.ts (T-024)

### Types
- `type Difficulty = 'easy' | 'normal' | 'hard'`.
- `type AiBehavior = 'idle' | 'approach' | 'retreat' | 'attack' | 'block' | 'evade'`.
- `interface AiProfile` : `reactionFrames`, `attackChance`, `comboChance`,
  `blockChance`, `retreatChance`, `jumpChance`, `rushChance`, `specialChance`,
  `minSpacingPx`, `maxSpacingPx`, `holdFrames`, `seed`.

### Fonctions
- `createSeededRng(seed: number): () => number` — mulberry32 ; déterministe, [0,1).

### Classe AIController
IA du joueur 2 (mode solo). `think` retourne un `InputState` **pré-alloué et réécrit
à chaque appel** (zéro allocation par frame) ; ne mute jamais les `Fighter`.
Directions absolues via `Math.sign(opponent.x - self.x)` (jamais le facing).
Porte de réaction : timer + jitter sur tout changement d'état adverse
(`ATTACK`/`HITSTUN`/`JUMP`/`KO`). Priorités : neutralité si `!live` ou KO ;
garde si l'adversaire attaque à portée (jamais blockHigh+blockLow, jamais en
l'air) ; neutralité en HITSTUN/BLOCKSTUN ; plan d'attaque si à portée et
actionnable ; hystérésis d'espacement (approche / retraite, attaque si coincé
dans un coin) ; saut/rush/spécial en impulsions d'1 frame. Combos : pression
1 frame, relâchement `AI.releaseGapFrames`, nouvelle pression pendant
`state === 'ATTACK'`, max `AI.maxComboLinks` maillons. Uniquement du RNG seedé.

- `constructor(difficulty: Difficulty, rng: () => number = createSeededRng(AI_PROFILES[difficulty].seed))`
- `readonly difficulty: Difficulty`
- `get behavior(): AiBehavior`
- `reset(): void` — remet contrôleur et sortie à l'état neutre.
- `think(self: Fighter, opponent: Fighter, live: boolean): InputState`

### Constantes (src/config/GameConfig.ts)
- `AI_PROFILES` (Readonly<Record<Difficulty, AiProfile>>) : easy (réaction 24,
  attaque 0.35, espacement 90–260, seed 1337), normal (10, 0.8, 70–170, 4242),
  hard (4, 0.95, 65–130, 9001).
- `AI` : `defaultDifficulty` (`'normal'`), `maxComboLinks` (3),
  `releaseGapFrames` (6), `cornerMarginPx` (80).

## src/scenes/ResultScene.ts (T-025)

### Types
- `type ResultButtonId = 'replay' | 'menu'` — ordre d'affichage fixe.
- `interface ResultSceneOptions` : `result: MatchResult` (immuable, fourni à la
  construction), `onReplay: () => void`, `onMenu: () => void`.

### Classe ResultScene
Écran de fin de match : titre néon (`WINNER : PLAYER 1` / `WINNER : PLAYER 2` /
`DRAW`), score `wins[0] - wins[1]`, deux boutons (Rejouer / Menu) avec sélection
circulaire. Lit `menuUp`/`menuDown`/`menuConfirm`/`menuBack` (mêmes codes P1/P2
que MenuScene). Garde `fired` : après un confirm, la navigation et les confirms
ultérieurs sont ignorés jusqu'au prochain `enter()`.

- `constructor(ctx: CanvasRenderingContext2D, input: Input, options: ResultSceneOptions, audio: AudioManager | null = null)`
- Implémente `Scene` : `enter()` (reset sélection, BGM `RESULT_SCENE.bgm`),
  `exit()` (stop BGM), `update(dt)` (navigation + confirm), `render(alpha)`
  (titre pulsé via `globalAlpha`, boutons ; pré-rendu offscreen en navigateur,
  tracé direct sous node — même approche que MenuScene).
- `get selectedButton(): ResultButtonId` — sélection courante (tests).

### Constantes (src/config/GameConfig.ts)
- `RESULT_SCENE` (as const) : `neonPulseHz` (1.2), `neonPulseMin` (0.55),
  `floatAmplitudePx` (6), `floatPeriodHz` (0.5), `buttonSpacingPx` (90),
  `buttonWidthPx` (420), `buttonHeightPx` (72), `titleY` (260), `buttonsY` (420),
  `scoreY` (340), `bgm` (`'menu_theme'` — pas de thème dédié au résultat).

### Câblage (src/main.ts)
- `afterMatch()` : si un `MatchResult` est en attente (posé par
  `FightScene.onMatchEnd`), crée un NOUVEAU `ResultScene` par match
  (`options.result` est figé à la construction ; l'ancien est libéré — aucun
  listener/timer, pas de fuite) ; `onReplay` relance `startFight(lastFightItem)`,
  `onMenu`/Échap → `backToMenu()` (qui vide aussi le résultat en attente).

## V2.2 — Système de clips d'animations

### src/core/Math.ts
- `springOvershoot(t, overshoot, peak, tail): number` — easing « ressort » :
  ease-out cubic jusqu'à la cible (atteinte exactement en `t = peak`), bosse
  sin²→linéaire dépassant la cible de `overshoot` au pic, retour exact à 1 en
  `t = 1`. Utilisé pour le snap d'impact des clips de move.

### src/config/GameConfig.ts
- `type AttackMoveKey = 'jab' | 'cross' | 'uppercut' | 'sweep' | 'highKick' |
  'roundhouse' | 'dashAttack' | 'jumpAttack' | 'projectile' | 'rushSuper'` —
  les 10 moves d'attaque (indépendant de l'ancien `MoveClipKey`, conservé).
- `ATTACK_MOVE_CLIP_NAMES: Record<AttackMoveKey, string>` — noms de clips
  (`attack_jab`, …) pour l'audio/debug.
- `MOVE_CLIP_FRAMES: Record<AttackMoveKey, { windup; strike; recovery }>` —
  durée de chaque pose clé en frames (60 Hz) ; `durationSec = somme / 60`.
- `ANIMATION` (champs ajoutés) : `overshootAmount` (0.15), `overshootFrames`
  (4), `trailFrames` (3), `trailSpeedPx` (2.5), `ghostCount` (3),
  `ghostAlphaNear` (0.45), `ghostAlphaFar` (0.08), `walkCycleSec` (0.72),
  `idleGuardSec` (1.6), `jumpClipSec` (0.36), `hitstunClipSec` (0.3),
  `knockdownClipSec` (0.5), `koClipSec` (0.9).

### src/animation/Pose.ts
- `copyPose(src: Pose, dst: Pose): void` — copie in-place (zéro allocation).
- `lerpPose(a: Pose, b: Pose, t: number, out?: Pose): Pose` — interpolation
  composant par composant (squash inclus) ; `out` réutilisable.
- `rotatePose(pose: Pose, pivot: JointId, angle: number, out?: Pose): Pose` —
  rotation rigide autour d'une articulation (knockdown).

### src/animation/Poses.ts (nouveau)
Bibliothèque de poses en px écran (avant = +x, hip à l'origine).
- `type MoveKeyPoses = { windup; strike; recover; settle }` (poses en px).
- `MOVE_KEY_POSES: Record<AttackMoveKey, MoveKeyPoses>` — 10 moves × 4 poses.
  Le windup est dérivé du strike (extrémités racornies 45 %, buste replié
  16 px, squash ×0.88/×1.08) ; le recover est un retour amorti (t = 0.55).
- `walkCyclePoses(): readonly Pose[]` — cycle 4 poses (contact, passing,
  contact inverse, passing) avec bob du bassin.
- `guardPose(up: boolean)`, `jumpPose()`, `landingPose()`,
  `hitstunPose(amount = 1)`, `knockdownPose(angle = π/2)`, `koPose()` —
  poses utilitaires (garde haute/basse, saut, atterrissage squash, stun,
  chute, KO au sol).
- Re-exporte `idlePose`.

### src/animation/MoveClips.ts (nouveau)
- `type MoveClipSet = { clip: Clip; durationSec: number }`.
- `MOVE_CLIPS: Record<AttackMoveKey, MoveClipSet>` — clip 5 keyframes par
  move : windup@0 (easing spring), strike@peak (hold linéaire),
  strike@(windup+strike)/total (easeOutCubic), recover (easeOutQuad),
  settle@1.
- `LOCOMOTION_CLIPS: Record<LocomotionState, MoveClipSet>` où
  `type LocomotionState = 'idle' | 'walk' | 'jump' | 'landing' | 'hitstun' |
  'knockdown' | 'ko'` — idle = boucle garde basse/haute, walk = cycle 4 poses,
  ko = pose au sol + rebond squash.

### src/animation/Skeleton.ts
- `drawGhost(ctx, joints, style, alpha): void` — dessine un squelette en
  additif ('lighter'), sans save/restore ni translate/scale (le ctx doit déjà
  être transformé).
- `drawGhosts(ctx, poses: readonly Pose[], style): void` — `ANIMATION.ghostCount`
  copies fantômes, alpha décroissant near→far (API prête pour V2.4/V2.6).

### src/effects/Trail.ts (nouveau)
- `type TrailStyle = { color; lineWidth; scale; origin }`.
- `class Trail` — traînées des 5 extrémités (`handL/R`, `footL/R`, `head`) :
  `push(pose)` chaque frame (ne trace que les articulations dont le
  déplacement ≥ `trailSpeedPx` px/frame), `render(ctx, style)` en composite
  'lighter' avec fondu, `clear()`, `get isEmpty`. Buffers pré-alloués
  (zéro allocation par frame).

### src/entities/Stickman.ts
- `playMove(key: AttackMoveKey): void` — joue le clip du move
  (`MOVE_CLIPS[key]`) en blend `ANIMATION.transitionToAttack`, puis revient
  automatiquement au clip de l'état courant quand le clip se termine.
- Le rendu dessine fantômes puis traînées APRÈS le squelette (ordre des appels
  de draw garanti pour les tests existants).

## À documenter ici (phases suivantes)
ParticleSystem (`spawnBurst`).
