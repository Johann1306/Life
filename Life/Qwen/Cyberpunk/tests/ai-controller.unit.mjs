/**
 * Test unitaire de l'IA du joueur 2 (T-024) : src/ai/AIController.ts.
 * Compile les modules TS en strict vers un dossier temporaire, les importe dans
 * Node, puis valide : sanity des profils, RNG seedé déterministe, aucune
 * allocation par frame (`think` réécrit le même objet), neutralité hors live /
 * sur K.O., espacement et hors-murs, ports de coups sur P1 inerte, ordering de
 * difficulté, invariant "pas plus de 2 frames de bouton tenu", déterminisme à
 * graine égale, `reset()`, directions absolues, et l'intégration FightScene.
 * Zéro framework : `node tests/ai-controller.unit.mjs`.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const src = join(root, 'src');
const out = mkdtempSync(join(tmpdir(), 'ai-controller-unit-'));

let failures = 0;
const check = (name, cond, detail = '') => {
  if (cond) {
    console.log(`  OK   ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
};
const eq = (name, actual, expected) =>
  check(name, JSON.stringify(actual) === JSON.stringify(expected), `${JSON.stringify(actual)} != ${JSON.stringify(expected)}`);

// 1) Compilation strict (options du projet).
const tscBin = join(root, 'node_modules', 'typescript', 'bin', 'tsc');
try {
  execFileSync(process.execPath, [
    tscBin,
    '--strict', '--target', 'ES2022', '--module', 'CommonJS',
    '--moduleResolution', 'Node10', '--noUncheckedIndexedAccess',
    '--exactOptionalPropertyTypes', '--noEmit', false, '--outDir', out,
    join(src, 'ai', 'AIController.ts'),
    join(src, 'scenes', 'FightScene.ts'),
  ], { stdio: 'pipe' });
  console.log('  OK   tsc --strict compile AIController.ts + FightScene.ts');
} catch (e) {
  failures++;
  console.error('  FAIL tsc --strict compile AIController.ts + FightScene.ts\n' + String(e.stderr ?? e));
}

writeFileSync(join(out, 'package.json'), '{"type":"commonjs"}');
const mod = (p) => import(pathToFileURL(join(out, p)).href);
const { AIController, createSeededRng } = await mod('ai/AIController.js');
const { FightScene } = await mod('scenes/FightScene.js');
const { Input } = await mod('core/Input.js');
const { Fighter, NEUTRAL_INPUT } = await mod('entities/Fighter.js');
const { AI, AI_PROFILES, PHYSICS, RESOLUTION, ROUND, TIMING, FIGHTER, HITBOX } = await mod('config/GameConfig.js');

// --- Harnais -----------------------------------------------------------------
class FakeTarget {
  constructor() {
    this.handlers = new Map();
    /** Code en attente de relâchement (voir {@link FakeTarget.tap}). */
    this.pendingKeyUp = null;
  }
  addEventListener(type, fn) {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set());
    this.handlers.get(type).add(fn);
  }
  removeEventListener(type, fn) {
    this.handlers.get(type)?.delete(fn);
  }
  dispatch(type, event = {}) {
    for (const fn of this.handlers.get(type) ?? []) fn(event);
  }
  key(code) {
    this.dispatch('keydown', { code, repeat: false, preventDefault: () => {} });
  }
  /**
   * Simule un appui bref (un vrai joueur relâche la touche) : le `keyup` est
   * mis en attente et émis par {@link step} après le frame courant. Sans cela,
   * la touche resterait "tenue" et le Fighter (déclenchement sur front montant)
   * ne produirait qu'un seul coup.
   */
  tap(code) {
    this.key(code);
    this.pendingKeyUp = code;
  }
  /** Émet le `keyup` en attente (appelé par `step`, après `clearEdges`). */
  flushKeyUp() {
    const code = this.pendingKeyUp;
    this.pendingKeyUp = null;
    if (code !== null) this.dispatch('keyup', { code });
  }
}

/** Faux contexte 2D : Proxy qui absorbe tout. */
function makeCtx() {
  const target = {};
  return new Proxy(target, {
    get(t, prop) {
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') {
        return () => ({ addColorStop() {} });
      }
      if (typeof prop === 'symbol') return undefined;
      if (!(prop in t)) t[prop] = () => {};
      return t[prop];
    },
    set(t, prop, value) {
      t[prop] = value;
      return true;
    },
  });
}

/** Scène de combat réelle (combat + physique), P1 piloté au clavier. */
function makeFight(ai) {
  const target = new FakeTarget();
  const input = new Input(target);
  const scene = new FightScene(makeCtx(), input, ai === undefined ? {} : { ai });
  return { scene, target, input };
}

/** Un pas de simulation, edges consommées comme dans la boucle du `Game`. */
function step(f, n = 1) {
  for (let i = 0; i < n; i++) {
    f.scene.update(TIMING.fixedDt);
    f.input.clearEdges();
    f.target.flushKeyUp();
  }
}

/** Passe en phase `fight` (franchit le gel d'intro). */
function toFight(f) {
  step(f, ROUND.introFreeze + 1);
}

const ATTACK_KEYS = ['punchHigh', 'punchLow', 'kickHigh', 'kickLow'];
const MOVE_KEYS = ['moveLeft', 'moveRight', 'jump', 'crouch', 'blockHigh', 'blockLow', 'special', 'rush'];
const ALL_KEYS = [...MOVE_KEYS, ...ATTACK_KEYS];

/** Nombre de frames où `keys` est vrai dans un InputState. */
function countKeys(input, keys) {
  let n = 0;
  for (const k of keys) if (input[k]) n++;
  return n;
}

/** Paire de combattants réels (sans scène) pour les tests bas niveau. */
function makePair(p1X, p2X) {
  const cx = RESOLUTION.width / 2;
  const p1 = new Fighter('p1', p1X ?? cx - 160, 1);
  const p2 = new Fighter('p2', p2X ?? cx + 160, -1);
  p1.opponent = p2;
  p2.opponent = p1;
  return [p1, p2];
}

// --- Tests ---------------------------------------------------------------------

// 1) Sanity des profils de configuration.
{
  const diffs = Object.keys(AI_PROFILES);
  eq('1a trois difficultés', diffs, ['easy', 'normal', 'hard']);
  check('1b defaultDifficulty connue', diffs.includes(AI.defaultDifficulty), AI.defaultDifficulty);
  for (const d of diffs) {
    const p = AI_PROFILES[d];
    const probs = ['attackChance', 'comboChance', 'blockChance', 'retreatChance', 'jumpChance', 'rushChance', 'specialChance'];
    check(`1c ${d} probabilités dans [0,1]`, probs.every((k) => p[k] >= 0 && p[k] <= 1), probs.map((k) => `${k}=${p[k]}`).join(','));
    check(`1d ${d} minSpacing >= pushOutDistance`, p.minSpacingPx >= PHYSICS.pushOutDistance, `${p.minSpacingPx} < ${PHYSICS.pushOutDistance}`);
    check(`1e ${d} minSpacing < maxSpacing`, p.minSpacingPx < p.maxSpacingPx);
    check(`1f ${d} minSpacing dans l'arène`, p.maxSpacingPx < RESOLUTION.width - 2 * PHYSICS.wallMargin);
    check(`1g ${d} timings positifs`, p.reactionFrames >= 0 && p.holdFrames >= 1 && Number.isFinite(p.seed));
  }
  check('1h réaction décroît avec la difficulté',
    AI_PROFILES.easy.reactionFrames > AI_PROFILES.normal.reactionFrames && AI_PROFILES.normal.reactionFrames > AI_PROFILES.hard.reactionFrames);
  check('1i agressivité croît avec la difficulté',
    AI_PROFILES.easy.attackChance < AI_PROFILES.normal.attackChance && AI_PROFILES.normal.attackChance < AI_PROFILES.hard.attackChance);
  check('1j garde croît avec la difficulté',
    AI_PROFILES.easy.blockChance < AI_PROFILES.normal.blockChance && AI_PROFILES.normal.blockChance < AI_PROFILES.hard.blockChance);
  check('1k espacement resserré avec la difficulté',
    AI_PROFILES.easy.maxSpacingPx > AI_PROFILES.normal.maxSpacingPx && AI_PROFILES.normal.maxSpacingPx > AI_PROFILES.hard.maxSpacingPx);
  check('1l AI.maxComboLinks >= 2', AI.maxComboLinks >= 2 && AI.releaseGapFrames >= 1 && AI.cornerMarginPx > 0);
}

// 2) RNG seedé : déterministe, dans [0,1), sensible à la graine.
{
  const a = createSeededRng(1234);
  const b = createSeededRng(1234);
  const c = createSeededRng(1235);
  const seqA = Array.from({ length: 200 }, () => a());
  const seqB = Array.from({ length: 200 }, () => b());
  const seqC = Array.from({ length: 200 }, () => c());
  eq('2a même graine → même suite', seqA, seqB);
  check('2b graine différente → suite différente', JSON.stringify(seqA) !== JSON.stringify(seqC));
  check('2c valeurs dans [0,1)', seqA.every((v) => v >= 0 && v < 1));
  check('2d distribution raisonnable', seqA.filter((v) => v < 0.5).length > 60 && seqA.filter((v) => v < 0.5).length < 140);
}

// 3) `think` ne fait aucune allocation : même objet réécrit, sortie neutre hors live.
{
  const [p1, p2] = makePair();
  const ai = new AIController('normal');
  const first = ai.think(p2, p1, false);
  const second = ai.think(p2, p1, false);
  check('3a think retourne le même objet', first === second);
  eq('3b sortie neutre hors live', ALL_KEYS.every((k) => first[k] === false), true);
  eq('3c NEUTRAL_INPUT intact', ALL_KEYS.every((k) => NEUTRAL_INPUT[k] === false), true);
  // L'IA ne mute pas les combattants.
  const x1 = p1.x;
  ai.think(p2, p1, true);
  eq('3d think ne déplace pas P1', p1.x, x1);
}

// 4) Neutralité sur K.O. adverse.
{
  const [p1, p2] = makePair();
  const ai = new AIController('hard');
  for (let i = 0; i < 60; i++) ai.think(p2, p1, true);
  p1.takeHit(FIGHTER.maxHealth * 2, { x: 0, y: 0 }, 0);
  // La FSM applique les transitions en fin d'`update` : un pas est nécessaire.
  p1.update(TIMING.fixedDt);
  check('4a P1 est KO', p1.state === 'KO', p1.state);
  const out = ai.think(p2, p1, true);
  eq('4b sortie neutre sur KO adverse', ALL_KEYS.every((k) => out[k] === false), true);
  eq('4c comportement idle', ai.behavior, 'idle');
}

// 5) Espacement : l'IA bouge, garde une distance >= pushOut, reste dans l'arène.
{
  const f = makeFight('normal');
  f.scene.enter();
  toFight(f);
  const [p1, p2] = f.scene.combatants;
  const xs = [];
  let inBounds = 0;
  let spaced = 0;
  const N = 1800;
  for (let i = 0; i < N; i++) {
    step(f);
    xs.push(p2.x);
    if (p2.x >= PHYSICS.wallMargin && p2.x <= RESOLUTION.width - PHYSICS.wallMargin) inBounds++;
    if (Math.abs(p2.x - p1.x) >= PHYSICS.pushOutDistance) spaced++;
  }
  const distinct = new Set(xs).size;
  const span = Math.max(...xs) - Math.min(...xs);
  check('5a P2 occupe >= 3 positions distinctes', distinct >= 3, String(distinct));
  check(`5b l'étendue dépasse minSpacingPx (${AI_PROFILES.normal.minSpacingPx})`, span > AI_PROFILES.normal.minSpacingPx, String(span));
  check('5c distance >= pushOutDistance dans >= 80% des frames', spaced / N >= 0.8, `${(spaced / N).toFixed(3)}`);
  eq('5d P2 jamais hors de l\'arène', inBounds, N);
}

// 6) L'IA porte des coups : P1 inerte perd de la vie (normal).
{
  const f = makeFight('normal');
  f.scene.enter();
  toFight(f);
  const [p1] = f.scene.combatants;
  // La scène relance un round quand P1 est K.O. (vie remise à 100) : on
  // retient donc le minimum de vie observé, pas la valeur finale.
  let minHealth = FIGHTER.maxHealth;
  for (let i = 0; i < 600; i++) {
    step(f);
    minHealth = Math.min(minHealth, p1.health);
  }
  check('6a P1 inerte a perdu de la vie', minHealth < FIGHTER.maxHealth, String(minHealth));
}

// 7) Ordering de difficulté : hard bloque et attaque plus que easy face à un P1 qui presse.
{
  const run = (d) => {
    const f = makeFight(d);
    f.scene.enter();
    toFight(f);
    const [p1, p2] = f.scene.combatants;
    let blockFrames = 0;
    let attackFrames = 0;
    let maxRun = 0;
    let runLen = 0;
    let minHealth = FIGHTER.maxHealth;
    for (let i = 0; i < 600; i++) {
      if (i % 18 === 0) f.target.tap('KeyF');
      step(f);
      if (p2.blockLevel !== 'none') blockFrames++;
      const pressed = countKeys(f.scene.inputs[1], ATTACK_KEYS);
      attackFrames += pressed;
      runLen = pressed > 0 ? runLen + 1 : 0;
      maxRun = Math.max(maxRun, runLen);
      minHealth = Math.min(minHealth, p1.health);
    }
    // Un K.O. de P1 relance le round (vie à 100) : on retient le minimum.
    return { blockFrames, attackFrames, maxRun, health: minHealth };
  };
  const easy = run('easy');
  const normal = run('normal');
  const hard = run('hard');
  check('7a hard bloque au moins autant qu\'easy', hard.blockFrames >= easy.blockFrames, `${hard.blockFrames} vs ${easy.blockFrames}`);
  check('7b hard bloque plus que easy (strict)', hard.blockFrames > easy.blockFrames, `${hard.blockFrames} vs ${easy.blockFrames}`);
  check('7c hard presse plus de coups qu\'easy', hard.attackFrames >= easy.attackFrames, `${hard.attackFrames} vs ${easy.attackFrames}`);
  check('7d ordering des dégâts sur P1 plausible', hard.health <= normal.health && normal.health <= easy.health + 40,
    `easy=${easy.health} normal=${normal.health} hard=${hard.health}`);
  check('7e invariant 7f : aucun bouton de coup tenu > 2 frames (easy)', easy.maxRun <= 2, String(easy.maxRun));
  check('7g invariant : aucun bouton de coup tenu > 2 frames (hard)', hard.maxRun <= 2, String(hard.maxRun));
}

// 8) Invariant global : jamais plus de 2 frames consécutives de bouton de coup tenu.
{
  const f = makeFight('hard');
  f.scene.enter();
  toFight(f);
  let maxRun = 0;
  let runLen = 0;
  let maxJumpRun = 0;
  let jumpRun = 0;
  for (let i = 0; i < 1200; i++) {
    if (i % 25 === 0) f.target.key('KeyG');
    step(f);
    const pressed = countKeys(f.scene.inputs[1], ATTACK_KEYS);
    runLen = pressed > 0 ? runLen + 1 : 0;
    maxRun = Math.max(maxRun, runLen);
    jumpRun = f.scene.inputs[1].jump ? jumpRun + 1 : 0;
    maxJumpRun = Math.max(maxJumpRun, jumpRun);
  }
  check('8a bouton de coup tenu <= 2 frames', maxRun <= 2, String(maxRun));
  check('8b saut en impulsion 1 frame', maxJumpRun <= 1, String(maxJumpRun));
}

// 9) Déterminisme : même graine → trajectoire identique, graine différente → autre.
{
  const traj = (seed) => {
    const [p1, p2] = makePair();
    const ai = new AIController('normal', createSeededRng(seed));
    const xs = [];
    for (let i = 0; i < 400; i++) {
      p1.applyInput(NEUTRAL_INPUT);
      p1.update(TIMING.fixedDt);
      p2.applyInput(ai.think(p2, p1, true));
      p2.update(TIMING.fixedDt);
      xs.push(Math.round(p2.x * 1000));
    }
    return xs;
  };
  const a = traj(777);
  const b = traj(777);
  const c = traj(778);
  eq('9a même graine → trajectoire identique', a, b);
  check('9b graine différente → trajectoire différente', JSON.stringify(a) !== JSON.stringify(c));
  check('9c l\'IA se déplace', new Set(a).size >= 3, String(new Set(a).size));
}

// 10) reset() : comportement idle et trajectoire identique à un contrôleur neuf.
{
  // Deux paires identiques : A est réinitialisée en cours de route, B reste neuve.
  const [a1, a2] = makePair();
  const [b1, b2] = makePair();
  const ai = new AIController('hard');
  const fresh = new AIController('hard');
  const seqA = [];
  const seqB = [];
  const run = (n, self, opp, ctrl, seq) => {
    for (let i = 0; i < n; i++) {
      seq.push(ctrl.behavior);
      opp.applyInput(NEUTRAL_INPUT);
      opp.update(TIMING.fixedDt);
      self.applyInput(ctrl.think(self, opp, true));
      self.update(TIMING.fixedDt);
    }
  };
  run(300, a2, a1, ai, seqA);
  run(300, b2, b1, fresh, seqB);
  eq('10a trajectoires identiques avant reset', seqA, seqB);
  check('10b comportement actif pendant le run', seqA.some((b) => b !== 'idle'));
  ai.reset();
  fresh.reset();
  eq('10c comportement idle après reset', ai.behavior, 'idle');
  eq('10d comportement idle après reset (neuf)', fresh.behavior, 'idle');
  // Pas de `think` supplémentaire ici : cela consommerait un tirage du RNG
  // et désynchroniserait A par rapport à B.
  run(200, a2, a1, ai, seqA);
  run(200, b2, b1, fresh, seqB);
  eq('10f séquence de comportements identique après reset', seqA, seqB);
}

// 11) Directions absolues : l'IA approche toujours de l'adversaire, peu importe son côté.
{
  const approachFrom = (p2Side) => {
    const [p1, p2] = makePair();
    if (p2Side === 'left') {
      p1.x = RESOLUTION.width / 2 + 200;
      p2.x = RESOLUTION.width / 2 - 200;
    } else {
      p1.x = RESOLUTION.width / 2 - 200;
      p2.x = RESOLUTION.width / 2 + 200;
    }
    const ai = new AIController('normal');
    let moved = 0;
    for (let i = 0; i < 40; i++) {
      const out = ai.think(p2, p1, true);
      moved += out.moveRight ? 1 : out.moveLeft ? -1 : 0;
    }
    return moved;
  };
  const right = approachFrom('right');
  const left = approachFrom('left');
  check('11a P2 à droite → marche à gauche', right < 0, String(right));
  check('11b P2 à gauche → marche à droite', left > 0, String(left));
}

// 12) Bloc : jamais blockHigh et blockLow simultanément, et seulement au sol.
{
  const f = makeFight('hard');
  f.scene.enter();
  toFight(f);
  const [p1, p2] = f.scene.combatants;
  let both = 0;
  let airborneBlock = 0;
  let blocked = 0;
  for (let i = 0; i < 900; i++) {
    if (i % 12 === 0) f.target.tap('KeyF');
    // État vu par l'IA pendant son `think()` : avant le pas de simulation.
    const groundedAtDecision = p2.grounded;
    step(f);
    const inp = f.scene.inputs[1];
    if (inp.blockHigh && inp.blockLow) both++;
    if ((inp.blockHigh || inp.blockLow) && !groundedAtDecision) airborneBlock++;
    if (p2.blockLevel !== 'none') blocked++;
  }
  eq('12a jamais blockHigh + blockLow', both, 0);
  eq('12b jamais de garde en l\'air', airborneBlock, 0);
  check('12c l\'IA a bloqué au moins une fois', blocked > 0, String(blocked));
}

// 13) Intégration FightScene : option `ai` active le contrôleur, absent = null.
{
  const solo = makeFight('normal');
  solo.scene.enter();
  check('13a aiController présent en solo', solo.scene.aiController !== null);
  eq('13b difficulté propagée', solo.scene.aiController?.difficulty, 'normal');
  const duo = makeFight();
  duo.scene.enter();
  eq('13c aiController absent en 2 joueurs', duo.scene.aiController, null);
  const explicitNull = makeFight(null);
  explicitNull.scene.enter();
  eq('13d ai: null accepté', explicitNull.scene.aiController, null);
  // En solo, P2 bouge sans aucune entrée clavier.
  solo.scene.enter();
  toFight(solo);
  const [, p2] = solo.scene.combatants;
  const xs = new Set();
  for (let i = 0; i < 300; i++) {
    step(solo);
    xs.add(Math.round(p2.x));
  }
  check('13e P2 bouge sans clavier', xs.size >= 2, String(xs.size));
  // En 2 joueurs sans clavier, P2 reste immobile.
  duo.scene.enter();
  toFight(duo);
  const [, duoP2] = duo.scene.combatants;
  const startX = duoP2.x;
  step(duo, 120);
  eq('13f P2 immobile sans clavier (2 joueurs)', duoP2.x, startX);
}

// 14) Portée : l'IA n'attaque que lorsqu'elle est à portée de coup.
{
  const [p1, p2] = makePair();
  const ai = new AIController('hard');
  let outOfRangeAttacks = 0;
  for (let i = 0; i < 600; i++) {
    p1.x = RESOLUTION.width / 2 + 400; // P1 toujours loin
    const out = ai.think(p2, p1, true);
    if (countKeys(out, ATTACK_KEYS) > 0 && Math.abs(p1.x - p2.x) > HITBOX.heavyReach) outOfRangeAttacks++;
    p2.applyInput(out);
    p2.update(TIMING.fixedDt);
  }
  eq('14a aucune pression de coup hors de portée', outOfRangeAttacks, 0);
  check('14b l\'IA a fini par rejoindre P1', Math.abs(p2.x - p1.x) <= HITBOX.heavyReach + PHYSICS.pushOutDistance, String(Math.abs(p2.x - p1.x)));
}

// 15) Coincé dans un coin : toujours dans les bornes, pas de plantage.
{
  const f = makeFight('hard');
  f.scene.enter();
  toFight(f);
  const [p1, p2] = f.scene.combatants;
  p2.x = PHYSICS.wallMargin;
  p1.x = p2.x + 70;
  let inBounds = 0;
  for (let i = 0; i < 600; i++) {
    if (i % 15 === 0) f.target.key('KeyF');
    step(f);
    if (p2.x >= PHYSICS.wallMargin - 1 && p2.x <= RESOLUTION.width - PHYSICS.wallMargin + 1) inBounds++;
  }
  eq('15a P2 coincé reste dans l\'arène', inBounds, 600);
  check('15b positions finies', Number.isFinite(p2.x) && Number.isFinite(p2.y), `${p2.x}/${p2.y}`);
}

// 16) L'IA attaque réellement un P1 inactif (régression du blocage T-024 :
//     la première pression d'un plan était gating sur comboPresses === comboTotal,
//     donc aucun plan de 2-3 pressions n'émettait jamais de coup).
{
  const FRAMES = 3600;
  /**
   * Coups encaissés par P1 + pressions de coup (rising edges) de l'IA.
   * Les PV de P1 sont restaurés à chaque frame : pas de KO ni de fin de match,
   * donc les 3600 frames sont toutes "live" pour les trois difficultés.
   */
  function measure(difficulty) {
    const f = makeFight(difficulty);
    f.scene.enter();
    toFight(f);
    const [p1] = f.scene.combatants;
    let hits = 0;
    let presses = 0;
    let prev = 0;
    for (let i = 0; i < FRAMES; i++) {
      const before = p1.health;
      step(f);
      if (p1.health < before) hits++;
      p1.health = FIGHTER.maxHealth;
      const now = countKeys(f.scene.inputs[1], ATTACK_KEYS);
      if (now > prev) presses += now - prev;
      prev = now;
    }
    return { hits, presses };
  }
  /** Frames écoulées avant le premier KO de P1 (-1 si jamais). */
  function framesToKo(difficulty) {
    const f = makeFight(difficulty);
    f.scene.enter();
    toFight(f);
    const [p1] = f.scene.combatants;
    for (let i = 0; i < FRAMES; i++) {
      step(f);
      if (p1.health <= 0) return i;
    }
    return -1;
  }
  const easy = measure('easy');
  const normal = measure('normal');
  const hard = measure('hard');
  check(`16a normal : l'IA porte des coups sur P1 inactif (${normal.hits} hits / ${normal.presses} pressions / ${FRAMES} frames)`,
    normal.hits > 0 && normal.presses > 0, `hits=${normal.hits} presses=${normal.presses}`);
  check(`16b l'IA attaque à toutes les difficultés (${easy.presses}/${normal.presses}/${hard.presses} pressions)`,
    easy.presses > 0 && normal.presses > 0 && hard.presses > 0,
    `${easy.presses}/${normal.presses}/${hard.presses}`);
  // NOTE : le nombre total de pressions ne croît pas strictement avec la
  // difficulté (easy ${easy.presses} < normal ${normal.presses} ~= hard ${hard.presses}) :
  // le débit de pressions est borné par la récupération des coups, pas par
  // attackChance. Le signal de difficulté fiable est le temps de KO (16c).
  check(`16c easy moins agressif que normal en pressions (${easy.presses} < ${normal.presses})`,
    easy.presses < normal.presses, `${easy.presses} >= ${normal.presses}`);
  const koEasy = framesToKo('easy');
  const koNormal = framesToKo('normal');
  const koHard = framesToKo('hard');
  check(`16d KO de P1 : easy >= normal >= hard (${koEasy}/${koNormal}/${koHard} frames)`,
    koEasy > koNormal && koNormal >= koHard && koHard >= 0,
    `${koEasy}/${koNormal}/${koHard}`);
}

rmSync(out, { recursive: true, force: true });
if (failures > 0) {
  console.error(`\n${failures} échec(s) — tests/ai-controller.unit.mjs`);
  process.exit(1);
}
console.log('\nTous les tests AIController passent.');