---
name: api-contracts
description: "Interfaces publiques du projet Cyberpunk Stickman Fighters (Vec2/Math, Scene, Game, Loop, Input, InputMap, StateMachine, GameConfig, Palette). Règle : toute nouvelle interface publique est documentée ici. Charger avant de modifier une API existante ou d'en ajouter une."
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
- `type Skeleton = Record<JointId, Vec2>` — pose du squelette, relatif au hip (0,0), y-down
  (tête vers y négatif, pieds vers y positif). 1 unité ≈ 1 unité logique ; `scale` (px/unité)
  est porté par le style, jamais par les joints.
- `interface/type SkeletonStyle` : `{ core, glow, lineWidth, scale, origin: Vec2, glowBlur? }` —
  style de rendu (couleurs néon, épaisseur, échelle px/unité, origine écran).
- `defaultSkeleton(): Skeleton` — copie fraîche de `SKELETON.defaultPose` (ne jamais exposer
  l'objet config directement, sinon mutation partagée).
- `drawSkeleton(ctx, joints, style): void` — os en lignes + tête en cercle, glow 2 passes
  (`lighter` halo puis `source-over` core), `save/restore` garanti. `JointId` est défini dans
  GameConfig (16 ids : head, neck, spine, hip, shoulderL/R, elbowL/R, handL/R, hipL/R,
  kneeL/R, footL/R) ; `SKELETON.jointIds` est la liste canonique.

## src/animation/Pose.ts
- `type Pose` = alias de `Skeleton` (`Record<JointId, Vec2>`, repère hip (0,0), y négatif vers le haut).
- `idlePose(): Pose` — copie fraîche de la pose idle par défaut.
- `armRaisedPose(): Pose` — idle avec bras levés (coudes/hands).
- `clonePose(pose: Pose): Pose` — copie profonde fraîche (jamais d'objet partagé).

## src/animation/Clip.ts
- `type Easing = (t: number) => number` — les easings concrets vivent dans `src/core/Math.ts` (easeInQuad, easeOutQuad, easeInOutQuad, easeInCubic, easeOutCubic, easeInOutCubic, easeOutBack, easeOutExpo).
- `type Keyframe = { time: number; pose: Pose; easing: Easing }` — `time` normalisé 0..1, keyframes triées par time croissant, première à 0, dernière à 1.
- `type Clip = { keyframes: readonly Keyframe[] }`.
- `sampleClip(clip, t, out?): Pose` — clamp t dans [0,1], easing du keyframe **gauche** appliqué au segment, lerp par joint ; `out` fourni → écrit en place (identité conservée) ; clip vide → throw ; ne mute jamais les poses des keyframes.
- Le clip est en 0..1 : la conversion secondes → t (`elapsed / duration`) revient à l'appelant (Animator, T-009).

## src/animation/Animator.ts
- `class Animator` — pilote un clip en temps réel. `constructor(initial?: Pose)` (défaut `idlePose()`).
- `play(clip: Clip, durationSec: number, loop: boolean, speed: number): void` — démarre un blend de `ANIMATION.defaultBlendFrames` frames depuis la pose affichée (clone unique au moment de l'appel). Throw (Error, message français) si `speed <= 0` ou `durationSec <= 0`.
- `playBlend(clip, durationSec, loop, speed, frames: number): void` — N frames explicites (ex. `ANIMATION.transitionToAttack` = 3, `transitionToIdle` = 8) ; `frames <= 0` → pose instantanée.
- `update(dt: number): void` — avance de `dt * TIMING.fixedStepHz` frames ; `t = frames * speed / (durationSec * 60)` ; loop → wrap, sinon clamp à 1 + `finished` ; respiration procédurale sin (head/neck/shoulderL/shoulderR) ; aucune allocation par frame.
- `currentPose(): Pose` — buffer interne **stable** (même identité entre updates) ; ne jamais le stocker long terme sans `clonePose`.
- Getters `isPlaying`, `finished` — pour la future FSM (T-010).
- Tunables dans `GameConfig.ANIMATION` : `transitionToAttack: 3`, `transitionToIdle: 8`, `defaultBlendFrames: 3`, `breathAmplitude: 0.02`, `breathPeriodHz: 0.4`.

## src/config/GameConfig.ts
Sections `as const` (lecture seule) : `RESOLUTION`, `TIMING` (dont `fixedDt`), `PHYSICS`,
`FIGHTER`, `DEFAULT_MOVE_TIMING` / `HEAVY_MOVE_TIMING` / `LIGHT_MOVE_TIMING`, `DAMAGE`,
`KNOCKBACK`, `STATE_TIMING`, `HITBOX`, `PARTICLES`, `ROUND`, `AUDIO`, `RENDER`, `UI`,
`SKELETON` (jointIds, headRadius, shoulderWidth, hipWidth, totalHeight, defaultPose),
`ANIMATION` (transitionToAttack, transitionToIdle, defaultBlendFrames, breathAmplitude, breathPeriodHz).
Ajouter une constante = l'ajouter à la bonne section, jamais dans un autre fichier.

## src/config/Colors.ts
- `type FighterPalette` — couleurs d'un combattant (voir fichier pour les champs).
- `PALETTE` : `cyan`, `magenta`, `yellow`, `violet`, `deepBlack`, `white`, `damageRed`,
  `titleCyan`, `titlePink`.
- `P1_PALETTE`, `P2_PALETTE`, `FIGHTER_PALETTES: readonly [FighterPalette, FighterPalette]`.

## index.html
- `<canvas id="game">` : point d'entrée unique, `src/main.ts` le récupère et instancie `Game`.

## À documenter ici (phases suivantes)
Fighter, Move/MoveSet,
Hitbox (`Box`, `HurtboxSet`, `checkHit`), CombatSystem, Combo, ParticleSystem (`spawnBurst`),
NeonGlow (`drawNeonLine/Circle/Text`), AudioManager, HUD, AIController.
