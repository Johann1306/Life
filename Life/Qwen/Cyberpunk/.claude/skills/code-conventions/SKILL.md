---
name: code-conventions
description: "Conventions de code du projet Cyberpunk Stickman Fighters : TypeScript strict, structure src/, immuabilité Vec2, constantes centralisées, JSDoc. Charger avant d'écrire ou de relire du code du projet."
---

# Conventions de code — Cyberpunk Stickman Fighters

## TypeScript
- `strict: true` + `noUnusedLocals`, `noUnusedParameters`, `noUncheckedIndexedAccess`,
  `exactOptionalPropertyTypes`, `noImplicitOverride`, `noFallthroughCasesInSwitch`,
  `isolatedModules`. Jamais de `any`, jamais de `!` non justifié, jamais de `@ts-ignore`.
- `noUncheckedIndexedAccess` : tout accès tableau `arr[i]` est `T | undefined` → tester ou
  fournir une valeur par défaut.
- Types plutôt qu'enum pour les constantes (`as const`), unions de littéraux pour les états.

## Structure des dossiers
```
src/
  core/      moteur : Loop, Game, Math, Input, StateMachine
  config/    GameConfig.ts (constantes tunables), Colors.ts (palette)
  scenes/    Scene (interface), TitleScene, FightScene, ResultScene
  entities/ combat/ animation/ effects/ audio/ ui/ ai/   (phases suivantes)
tests/       *.unit.mjs (unitaires), e2e.mjs (Puppeteer), reports/ (gitignoré)
```
- Un module = un symbole exporté principal (exceptions : `Math.ts`, `GameConfig.ts`, `Colors.ts`
  qui sont des regroupements par nature).
- Imports relatifs, sans extension pour les `.ts` (Vite résout). Pas de dépendance runtime.

## Nommage
- `PascalCase` : types, classes, interfaces, constantes de configuration (`RESOLUTION`, `PHYSICS`).
- `camelCase` : variables, fonctions, méthodes, paramètres.
- Préfixe `P1_`/`P2_` pour ce qui est spécifique à un joueur.

## Immuabilité et allocations
- `Vec2` est immuable : les fonctions de `src/core/Math.ts` retournent un nouveau vecteur,
  sauf `addVec2(out, a, b)` / `subVec2(out, a, b)` / `scaleVec2(out, a, s)` qui écrivent dans
  `out` et le retournent. Utiliser la forme `out` dans toute boucle de rendu/physique pour éviter
  les pics GC (objectif : 60 fps sans spike, voir PLAN décision n°1).
- Pas d'allocation dans la boucle de rendu chaude (FPS mesuré sans allocation dans `Loop`).

## Constantes
- Toute valeur tunable (résolution, gravité, vitesses, durées d'états, dégâts, knockback,
  timings, hitbox, particules, audio, rendu, UI) vit dans `src/config/GameConfig.ts`
  (sections `as const`) ou `src/config/Colors.ts`. Aucun magic number ailleurs.
- Couleurs uniquement via `PALETTE`, `P1_PALETTE`, `P2_PALETTE` (jamais de hex en dur dans
  les scènes/entités).

## Documentation
- JSDoc sur chaque export public (`/** ... */`) : description, `@param`, `@return` si non évident.
- Toute nouvelle interface publique est ajoutée à `.claude/skills/api-contracts/SKILL.md`.
- Les commentaires de test expliquent ce qui est vérifié et comment lancer le test.

## Vérification avant de conclure une tâche
`npm test` (unitaires + e2e headless) et `npm run build` (tsc strict + vite build) doivent passer.
