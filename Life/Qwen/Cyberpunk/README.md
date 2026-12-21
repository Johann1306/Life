# Cyberpunk Stickman Fighters

Jeu de combat 2D de type Mortal Kombat / Street Fighter : deux stickmen néon (rouge-magenta
vs cyan-jaune) s'affrontent dans une arène cyberpunk. Solo (vs IA) ou 2 joueurs en local sur
un seul clavier. Résolution logique 1280×720, physique à pas fixe 60 Hz.

## Stack

- HTML + TypeScript **strict** + CSS, rendu **Canvas 2D** pur
- Build : **Vite** — aucune dépendance runtime
- Tests : scripts Node maison + `puppeteer-core` (Chrome/Edge local, headless)

## Commandes

| Commande | Effet |
|---|---|
| `npm run dev` | serveur de dev Vite (port 5173) |
| `npm run build` | `tsc --noEmit` (strict) puis build de prod dans `dist/` |
| `npm run preview` | sert le build de prod |
| `npm test` | tests unitaires (`tests/math.unit.mjs`) + e2e headless (`tests/e2e.mjs`) |

> **Ne pas ouvrir `index.html` en double-cliquant (`file://`)** : c'est le template source de Vite
> (il référence `/src/main.ts`, un fichier TypeScript non compilé). Les modules ES sont bloqués par
> la politique CORS des navigateurs sur `file://`. Lancer le jeu via `npm run dev`
> (http://localhost:5173) ou `npm run build && npm run preview`.

## Structure

```
src/
  core/      Loop (pas fixe 60 Hz), Game (orchestrateur, setScene), Math (Vec2, easings)
  config/    GameConfig.ts (constantes tunables), Colors.ts (palette néon)
  scenes/    Scene (interface), TitleScene
  main.ts    point d'entrée
tests/
  math.unit.mjs   unitaires de src/core/Math.ts
  e2e.mjs         build + navigateur headless (console, canvas, FPS)
  reports/         rapports (gitignoré)
.claude/
  PLAN.md          plan complet des tâches T-001 → T-026
  TASKS.json       statut des tâches
  skills/          code-conventions, test-patterns, api-contracts
```

## Avancement

| Phase | Contenu | État |
|---|---|---|
| 1 — Fondations | T-001 Setup, T-002 Math, T-003 Config, T-004 Boucle | **Terminée** (validée navigateur headless, 2026-12-20 : 0 erreur console, 59.9 fps) |
| 2 — Input et état | T-005 Input multi-joueurs, T-006 StateMachine | À venir |
| 3 — Squelette et animation | T-007 à T-009 | À venir |
| 4 — Fighter et rendu | T-010, T-011 | À venir |
| 5 — Combat | T-012 à T-015 (moves, hitbox, résolution, combos) | À venir |
| 6 — Effets | T-016 à T-018 (particules, shake, glow néon) | À venir |
| 7 — Audio | T-019 | À venir |
| 8 — HUD | T-020 | À venir |
| 9 — Scènes | T-021 à T-023 (menu, fight, arène) | À venir |
| 10 — Solo et polish | T-024 à T-026 (IA, résultats, tuning) | À venir |

Détail et critères d'acceptation : [.claude/PLAN.md](.claude/PLAN.md).
