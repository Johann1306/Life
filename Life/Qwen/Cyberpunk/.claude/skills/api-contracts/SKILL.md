---
name: api-contracts
description: "Interfaces publiques du projet Cyberpunk Stickman Fighters (Vec2/Math, Scene, Game, Loop, GameConfig, Palette). Règle : toute nouvelle interface publique est documentée ici. Charger avant de modifier une API existante ou d'en ajouter une."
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

## src/core/Loop.ts
- `class Loop` : `constructor(update: (dt: number) => void, render: (alpha: number) => void)`,
  `start()`, `stop()`, `isRunning(): boolean`, `getFps(): number`.
  Contrat : `update` appelé un nombre entier de fois par frame à pas fixe
  (`TIMING.fixedDt`), clampé à `MAX_STEPS_PER_FRAME` steps par frame (anti-spirale).

## src/config/GameConfig.ts
Sections `as const` (lecture seule) : `RESOLUTION`, `TIMING` (dont `fixedDt`), `PHYSICS`,
`FIGHTER`, `DEFAULT_MOVE_TIMING` / `HEAVY_MOVE_TIMING` / `LIGHT_MOVE_TIMING`, `DAMAGE`,
`KNOCKBACK`, `STATE_TIMING`, `HITBOX`, `PARTICLES`, `ROUND`, `AUDIO`, `RENDER`, `UI`.
Ajouter une constante = l'ajouter à la bonne section, jamais dans un autre fichier.

## src/config/Colors.ts
- `type FighterPalette` — couleurs d'un combattant (voir fichier pour les champs).
- `PALETTE` : `cyan`, `magenta`, `yellow`, `violet`, `deepBlack`, `white`, `damageRed`,
  `titleCyan`, `titlePink`.
- `P1_PALETTE`, `P2_PALETTE`, `FIGHTER_PALETTES: readonly [FighterPalette, FighterPalette]`.

## index.html
- `<canvas id="game">` : point d'entrée unique, `src/main.ts` le récupère et instancie `Game`.

## À documenter ici (phases suivantes)
Input (`isHeld`, `justPressed`, `justReleased`), StateMachine, Fighter, Move/MoveSet,
Hitbox (`Box`, `HurtboxSet`, `checkHit`), CombatSystem, Combo, ParticleSystem (`spawnBurst`),
NeonGlow (`drawNeonLine/Circle/Text`), AudioManager, HUD, AIController.
