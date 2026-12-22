/**
 * Test unitaire de l'écran de résultat (T-025) : src/scenes/ResultScene.ts.
 * Compile le module TS en strict vers un dossier temporaire, l'importe dans Node,
 * puis valide avec un faux contexte 2D (Proxy, journal ordonné), un vrai
 * `Input` branché sur un EventTarget factice et un faux AudioManager :
 * BGM enter/exit, titre selon le vainqueur, score, navigation circulaire
 * (P1 et P2), garde anti double-callback, Échap, 300 frames sans crash et
 * cycle complet FightScene(KO) → Result → Rejouer / Menu.
 * Zéro framework : `node tests/result-scene.unit.mjs`.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const src = join(root, 'src');
const out = mkdtempSync(join(tmpdir(), 'result-scene-unit-'));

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
    join(src, 'scenes', 'ResultScene.ts'), join(src, 'scenes', 'FightScene.ts'),
    join(src, 'config', 'GameConfig.ts'), join(src, 'config', 'Colors.ts'),
    join(src, 'core', 'Math.ts'), join(src, 'core', 'Input.ts'), join(src, 'ui', 'InputMap.ts'),
    join(src, 'effects', 'NeonGlow.ts'),
  ], { stdio: 'pipe' });
  console.log('  OK   tsc --strict compile ResultScene.ts');
} catch (e) {
  failures++;
  console.error('  FAIL tsc --strict compile ResultScene.ts\n' + String(e.stderr ?? e));
}

writeFileSync(join(out, 'package.json'), '{"type":"commonjs"}');
const { ResultScene } = await import(pathToFileURL(join(out, 'scenes', 'ResultScene.js')).href);
const { Input } = await import(pathToFileURL(join(out, 'core', 'Input.js')).href);
const { RESULT_SCENE } = await import(pathToFileURL(join(out, 'config', 'GameConfig.js')).href);

// --- Harnais -----------------------------------------------------------------
class FakeTarget {
  constructor() {
    this.handlers = new Map();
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
  keyUp(code) {
    this.dispatch('keyup', { code, preventDefault: () => {} });
  }
}

/** Faux contexte 2D : journal `calls` de ['set', champ, valeur] / ['call', méthode, args]. */
function makeCtx() {
  const c = { calls: [] };
  const FIELDS = ['fillStyle', 'strokeStyle', 'shadowColor', 'shadowBlur', 'font', 'textAlign',
    'textBaseline', 'globalCompositeOperation', 'lineWidth', 'lineCap', 'lineJoin', 'globalAlpha'];
  const store = {};
  for (const f of FIELDS) store[f] = '';
  store.shadowBlur = 0;
  store.globalAlpha = 1;
  const log = (m, args) => c.calls.push(['call', m, args]);
  const handler = {
    get(target, prop) {
      if (prop === 'calls') return target.calls;
      if (Object.prototype.hasOwnProperty.call(store, prop)) return store[prop];
      if (prop === 'save' || prop === 'restore' || prop === 'beginPath' || prop === 'moveTo' ||
          prop === 'lineTo' || prop === 'stroke' || prop === 'translate' || prop === 'scale' ||
          prop === 'strokeRect') {
        return (...args) => log(prop, args);
      }
      if (prop === 'fillRect' || prop === 'fillText') return (...args) => log(prop, args);
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient' || prop === 'createPattern') {
        return () => ({ addColorStop: () => undefined });
      }
      if (prop === 'measureText') return (t) => ({ width: String(t).length * 10 });
      return () => undefined;
    },
    set(target, prop, value) {
      store[prop] = value;
      c.calls.push(['set', [prop, value]]);
      return true;
    },
  };
  return new Proxy({ calls: c.calls }, handler);
}

/** Faux AudioManager : journal des SFX/BGM joués. */
function makeAudio() {
  return { sfx: [], bgm: [], playSfx(n) { this.sfx.push(n); }, playBgm(n) { this.bgm.push(n); }, stopBgm() { this.bgm.push('stop'); } };
}

/** Monte un écran de résultat frais avec un vrai `Input` et un faux audio. */
function makeResult(result) {
  const target = new FakeTarget();
  const input = new Input(target);
  const audio = makeAudio();
  const calls = { replay: 0, menu: 0 };
  const ctx = makeCtx();
  const scene = new ResultScene(ctx, input, {
    result,
    onReplay: () => { calls.replay++; },
    onMenu: () => { calls.menu++; },
  }, audio);
  return { scene, target, input, audio, calls, ctx };
}

/** Appuie sur un code puis consomme les edges (comme la boucle du `Game`). */
function pressAndStep(m, code, steps = 1) {
  m.target.key(code);
  for (let i = 0; i < steps; i++) {
    m.scene.update(1 / 60);
    m.input.clearEdges();
  }
}

const texts = (ctx) => ctx.calls.filter((c) => c[0] === 'call' && c[1] === 'fillText').map((c) => c[2][0]);

const P1 = { winner: 'p1', wins: [2, 1], reason: 'ko' };
const P2 = { winner: 'p2', wins: [0, 2], reason: 'timeout' };
const DRAW = { winner: null, wins: [1, 1], reason: 'timeout' };

// --- 2. Titre selon le vainqueur ------------------------------------------------
{
  const m = makeResult(P1);
  m.scene.enter();
  m.scene.render(0);
  const t = texts(m.ctx);
  check('winner p1 → titre WINNER : PLAYER 1', t.includes('WINNER : PLAYER 1'), JSON.stringify(t));
  check('rendu : fond rempli', m.ctx.calls.some((c) => c[0] === 'call' && c[1] === 'fillRect'));
}
{
  const m = makeResult(P2);
  m.scene.enter();
  m.scene.render(0);
  check('winner p2 → titre WINNER : PLAYER 2', texts(m.ctx).includes('WINNER : PLAYER 2'));
}
{
  const m = makeResult(DRAW);
  m.scene.enter();
  m.scene.render(0);
  check('winner null → titre DRAW', texts(m.ctx).includes('DRAW'));
}

// --- 3. Score et boutons ---------------------------------------------------------
{
  const m = makeResult(P1);
  m.scene.enter();
  m.scene.render(0);
  const t = texts(m.ctx);
  check('score wins[0] - wins[1] affiché', t.includes('2 - 1'), JSON.stringify(t));
  check('boutons Rejouer et Menu affichés', t.includes('Rejouer') && t.includes('Menu'), JSON.stringify(t));
  check('sélection initiale = replay', m.scene.selectedButton === 'replay');
}

// --- 4. BGM enter/exit -------------------------------------------------------------
{
  const m = makeResult(P1);
  m.scene.enter();
  check('enter joue le BGM RESULT_SCENE.bgm', m.audio.bgm.includes(RESULT_SCENE.bgm), JSON.stringify(m.audio.bgm));
  m.scene.exit();
  check('exit arrête le BGM', m.audio.bgm.includes('stop'));
}

// --- 5. Navigation circulaire (P1 et P2) ---------------------------------------------
{
  const m = makeResult(P1);
  m.scene.enter();
  pressAndStep(m, 'ArrowDown');
  check('menuDown p1 → menu', m.scene.selectedButton === 'menu');
  pressAndStep(m, 'ArrowDown');
  check('menuDown p1 circulaire → replay', m.scene.selectedButton === 'replay');
  pressAndStep(m, 'KeyW');
  check('menuUp p1 → menu', m.scene.selectedButton === 'menu');
  pressAndStep(m, 'ArrowUp');
  check('menuUp p2 circulaire → replay', m.scene.selectedButton === 'replay');
  pressAndStep(m, 'KeyS');
  check('menuDown p2 → menu', m.scene.selectedButton === 'menu');
  check('menu_move joué par changement', m.audio.sfx.filter((s) => s === 'menu_move').length === 5);
  check('aucun callback déclenché par la navigation', m.calls.replay === 0 && m.calls.menu === 0);
}

// --- 6. Confirm sur Rejouer : exactement 1 fois ----------------------------------------
{
  const m = makeResult(P1);
  m.scene.enter();
  pressAndStep(m, 'Enter');
  pressAndStep(m, 'Enter');
  pressAndStep(m, 'Enter');
  eq('confirm → onReplay exactement 1 fois (double ignoré)', m.calls.replay, 1);
  eq('confirm ne déclenche pas onMenu', m.calls.menu, 0);
  check('menu_select joué une fois', m.audio.sfx.filter((s) => s === 'menu_select').length === 1);
}

// --- 7. Confirm sur Menu ----------------------------------------------------------------
{
  const m = makeResult(P1);
  m.scene.enter();
  pressAndStep(m, 'ArrowDown');
  pressAndStep(m, 'Enter');
  eq('confirm sur Menu → onMenu exactement 1 fois', m.calls.menu, 1);
  eq('onReplay non déclenché', m.calls.replay, 0);
}

// --- 8. Échap → onMenu -------------------------------------------------------------------
{
  const m = makeResult(P2);
  m.scene.enter();
  pressAndStep(m, 'Escape');
  eq('Escape → onMenu', m.calls.menu, 1);
  eq('Escape ne déclenche pas onReplay', m.calls.replay, 0);
}

// --- 9. enter() réinitialise ------------------------------------------------------------------
{
  const m = makeResult(P1);
  m.scene.enter();
  pressAndStep(m, 'ArrowDown');
  m.scene.enter();
  check('enter() remet la sélection à replay', m.scene.selectedButton === 'replay');
  pressAndStep(m, 'Enter');
  eq('après enter(), le confirm rejoue', m.calls.replay, 1);
}

// --- 10. 300 frames update+render sans exception ----------------------------------------------
{
  const m = makeResult(P1);
  m.scene.enter();
  let crashed = null;
  try {
    for (let i = 0; i < 300; i++) {
      m.scene.update(1 / 60);
      m.input.clearEdges();
      m.scene.render(i / 60);
    }
  } catch (e) {
    crashed = String(e);
  }
  check('300 frames update+render sans exception', crashed === null, crashed ?? '');
  check('aucun callback déclenché sans entrée', m.calls.replay === 0 && m.calls.menu === 0);
  m.scene.exit();
}

// --- 11. Cycle complet FightScene(KO) → Result → Rejouer / Menu ------------------------------
{
  const { FightScene } = await import(pathToFileURL(join(out, 'scenes', 'FightScene.js')).href);
  const { INPUT_MAP } = await import(pathToFileURL(join(out, 'ui', 'InputMap.js')).href);
  const flow = { matchEnd: null, back: 0 };
  const fightTarget = new FakeTarget();
  const fightInput = new Input(fightTarget);
  const fight = new FightScene(makeCtx(), fightInput, {
    audio: null,
    onMatchEnd: (r) => { flow.matchEnd = r; },
    onBack: () => { flow.back++; },
  });
  fight.enter();
  // Simule un KO : tape sur le joueur 2 jusqu'à la victoire de match.
  let koFrames = 0;
  const dt = 1 / 60;
  // P1 martèle son attaque haute (punchHigh, KeyF selon INPUT_MAP) ; on colle P2
  // à portée et on le laisse à 1 PV pour garantir le KO (comme fight-scene.unit).
  const attackCode = INPUT_MAP.p1.punchHigh?.[0] ?? 'KeyF';
  while (flow.matchEnd === null && koFrames < 60 * 60 * 5) {
    koFrames++;
    const [p1, p2] = fight.combatants;
    p2.x = p1.x + 60;
    p2.health = 1;
    fightTarget.key(attackCode);
    fight.update(dt);
    fightInput.clearEdges();
    fightTarget.keyUp(attackCode);
  }
  check('FightScene KO → onMatchEnd appelé', flow.matchEnd !== null);
  const r = flow.matchEnd;
  check('résultat porte un vainqueur ou null', r === null || r.winner === 'p1' || r.winner === 'p2');

  // Result → Rejouer → nouveau FightScene → onMenu → retour au « menu ».
  const res = makeResult(r ?? DRAW);
  res.scene.enter();
  pressAndStep(res, 'Enter'); // Rejouer (sélection initiale)
  eq('Result → onReplay déclenché', res.calls.replay, 1);
  pressAndStep(res, 'ArrowDown');
  pressAndStep(res, 'Enter'); // Menu — ignoré : garde fired
  eq('confirm ultérieur ignoré (garde fired)', res.calls.menu, 0);
  res.scene.exit();
  check('exit du Result arrête le BGM', res.audio.bgm.includes('stop'));
}

console.log(failures === 0 ? '\nresult-scene : tous les tests passent' : `\nresult-scene : ${failures} échec(s)`);
rmSync(out, { recursive: true, force: true });
process.exit(failures === 0 ? 0 : 1);
